"""
PV-REGEN Backend API (FastAPI + Gaussian Process Regression + Optimasi Bayesian)

Acuan: Esai PV-REGEN & Outline Pengembangan Website PV-REGEN.
Prinsip utama:
1. Sistem ini adalah alat bantu untuk memandu pemilihan komposisi uji dan mengurangi
   jumlah percobaan; kelulusan campuran tetap ditentukan oleh uji laboratorium.
2. Material hanya layak jalan apabila lolos Pemeriksaan 1 (TCLP) dan Pemeriksaan 2 (AC-WC).
3. Prediksi selalu menyertakan ketidakpastian (SD, 95% CI, peluang lulus) dan versi model.
4. Data literatur awal bukan material panel surya; model awal hanya pemandu.
5. Istilah "hijau" tidak mencakup klaim pengurangan emisi karbon.
"""

from __future__ import annotations

import csv
import io
import json
import math
import os
import uuid
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Literal, Optional

import joblib
import jwt
import numpy as np
import qrcode
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field
from scipy.stats import norm
from sklearn.gaussian_process import GaussianProcessRegressor
from sklearn.gaussian_process.kernels import ConstantKernel, Matern, RBF, WhiteKernel
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import GroupKFold, KFold
from sklearn.preprocessing import StandardScaler

load_dotenv()

APP_ENV = os.getenv("APP_ENV", "development")
CORS_ORIGINS = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()]
JWT_SECRET = os.getenv("JWT_SECRET", "pvregen-dev-secret-change-in-production-32chars")
JWT_ALGORITHM = os.getenv("JWT_ALGORITHM", "HS256")
ARTIFACT_DIR = Path(os.getenv("MODEL_ARTIFACT_DIR", "./model_artifacts"))
ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)

RoleType = Literal["publik", "pengumpul_lapangan", "teknisi_lab", "verifikator_lab", "peneliti", "admin"]

FEATURE_NAMES = [
    "skema_basah",       # 1 = basah, 0 = kering
    "kadar_eva",         # % terhadap berat aspal
    "kadar_kaca",        # % terhadap berat agregat halus
    "gradasi_kaca_mm",   # mm (maks 4.75)
    "kadar_aspal",       # % terhadap berat campuran
    "filler",            # %
    "kapur_padam",       # %
    "is_panel",          # 1 = panel_surya, 0 = bukan_panel
]

TARGET_NAMES = [
    "marshall_kg",
    "flow_mm",
    "vim_persen",
    "vma_persen",
    "vfb_persen",
    "stabilitas_sisa_persen",
]

VALID_MODULE_STATUSES = [
    "dikumpulkan",
    "diperiksa_kelayakan",
    "penggunaan_ulang",
    "pembongkaran",
    "aliran_kaca",
    "aliran_sel_eva",
    "uji_tclp",
    "lulus_pemeriksaan_1",
    "gagal_pemeriksaan_1",
    "masuk_perancangan_campuran",
]


def utcnow_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def default_config() -> dict[str, Any]:
    """Konfigurasi awal v1.0 sesuai draf final esai PV-REGEN."""
    return {
        "versi": "v1.0-esai",
        "tanggal_berlaku": "2026-12-01",
        "aktif": True,
        "deskripsi": "Konfigurasi awal sesuai esai PV-REGEN (TCLP-B PP 22/2021 & AC-WC Bina Marga 2018 Rev. 2).",
        "tclp_pb_maks_mgl": 0.5,
        "tclp_sb_maks_mgl": 1.0,
        "rentang_variabel": {
            "kadar_eva": {"min": 0.0, "max": 6.0, "satuan": "% berat aspal"},
            "kadar_kaca": {"min": 0.0, "max": 15.0, "satuan": "% berat agregat halus"},
            "gradasi_kaca_maks_mm": 4.75,
            "kadar_aspal": {"min": 4.0, "max": 7.5, "satuan": "% berat campuran"},
            "filler": {"min": 0.0, "max": 10.0, "satuan": "%"},
            "kapur_padam": {"min": 0.0, "max": 3.0, "satuan": "%"},
        },
        "batas_pemeriksaan_2": {
            "vim_persen": {"min": 3.0, "max": 5.0, "satuan": "%", "gagal": "Revisi komposisi"},
            "vma_persen": {"min": 15.0, "max": None, "satuan": "%", "gagal": "Revisi gradasi"},
            "vfb_persen": {"min": 65.0, "max": None, "satuan": "%", "gagal": "Revisi kadar aspal"},
            "marshall_kg_kering": {"min": 800.0, "max": None, "satuan": "kg", "gagal": "Revisi komposisi"},
            "marshall_kg_basah": {"min": 1000.0, "max": None, "satuan": "kg", "gagal": "Revisi komposisi"},
            "flow_mm": {"min": 2.0, "max": 4.0, "satuan": "mm", "gagal": "Revisi komposisi"},
            "stabilitas_sisa_persen": {
                "min": 90.0,
                "max": None,
                "satuan": "%",
                "gagal": "Tambah anti-stripping atau turunkan kadar limbah",
            },
            "tidak_dimodelkan": {
                "penetrasi_min_01mm": 40.0,
                "titik_lembek_min_c": 54.0,
                "pemulihan_elastis_min_persen": 60.0,
                "stabilitas_dinamis_min_lintasan_mm": 2500.0,
            },
        },
        "ambang_prediksi": {
            "peluang_lulus_tinggi": 0.75,
            "tidak_pasti": 0.40,
            "konversi_kn_ke_kg": 101.97,
            "minimal_benda_uji": 3,
        },
    }


def default_csi_template() -> dict[str, Any]:
    """Komposisi massa dan langkah pembongkaran modul c-Si (Tabel 2 & Gambar 4 esai)."""
    return {
        "jenis_modul": "c-Si",
        "komposisi_persen": {
            "kaca": {"label": "Kaca", "min_persen": 74.0, "max_persen": 76.0, "kg_per_ton": "740-760"},
            "polimer": {"label": "Polimer (EVA & backsheet)", "min_persen": 9.5, "max_persen": 10.5, "kg_per_ton": "±100"},
            "aluminium": {"label": "Aluminium", "min_persen": 8.0, "max_persen": 10.0, "kg_per_ton": "80-100"},
            "silikon": {"label": "Silikon", "min_persen": 3.0, "max_persen": 5.0, "kg_per_ton": "30-50"},
            "tembaga": {"label": "Tembaga", "min_persen": 0.6, "max_persen": 1.0, "kg_per_ton": "6-10"},
            "perak": {"label": "Perak", "min_persen": 0.06, "max_persen": 0.1, "kg_per_ton": "0,6-1"},
            "lainnya": {"label": "Lainnya (termasuk Pb/Sn solder)", "min_persen": 0.0, "max_persen": 0.1, "kg_per_ton": "<1"},
        },
        "petunjuk_pembongkaran": [
            {"langkah": 1, "judul": "Pemeriksaan kelayakan", "detail": "Jika masih layak pakai, arahkan modul ke Penggunaan Ulang."},
            {"langkah": 2, "judul": "Pelepasan perangkat luar", "detail": "Lepas junction box, kabel, dan rangka aluminium."},
            {"langkah": 3, "judul": "Pengikisan backsheet", "detail": "Kikis lapisan backsheet dan kirim residu ke pengolah limbah B3 berizin."},
            {"langkah": 4, "judul": "Pemisahan kaca depan sebelum pencacahan", "detail": "Pisahkan kaca depan dari laminasi sel (mis. pisau panas) agar solder kaya timbal tidak mencemari fraksi kaca."},
            {"langkah": 5, "judul": "Pemrosesan aliran kaca & sel-EVA", "detail": "Hancurkan kaca hingga maks. 4,75 mm; cacah sel-EVA, pisahkan pita tembaga dengan embusan udara, lalu pisahkan EVA dan silikon dalam NaCl 15% + sentrifugasi."},
        ],
    }


def build_initial_store() -> dict[str, Any]:
    """Inisialisasi store lokal dengan data awal dan contoh kalibrasi literatur."""
    cfg = default_config()
    seed_mix = [
        # Data contoh kalibrasi awal berbasis rentang studi literatur (bukan panel surya)
        # Digunakan untuk demonstrasi awal alur GPR & GroupKFold lintas studi.
        ("STD-ABU-2017", "kering", 0.0, 0.0, 4.75, 5.4, 5.0, 1.0, "bukan_panel", "literatur", "Contoh kalibrasi berbasis rentang Abu Salem et al. (2017) [kontrol 0% kaca]", 10.8, "kN", 2.9, 4.1, 15.8, 74.1, 93.0, 3),
        ("STD-ABU-2017", "kering", 0.0, 5.0, 4.75, 5.4, 5.0, 1.0, "bukan_panel", "literatur", "Contoh kalibrasi berbasis rentang Abu Salem et al. (2017) [5% kaca]", 11.4, "kN", 3.1, 3.9, 15.6, 75.0, 92.4, 3),
        ("STD-ABU-2017", "kering", 0.0, 10.0, 4.75, 5.4, 5.0, 1.0, "bukan_panel", "literatur", "Contoh kalibrasi berbasis rentang Abu Salem et al. (2017) [10% kaca]", 12.0, "kN", 3.2, 3.8, 15.5, 75.5, 91.5, 3),
        ("STD-ABU-2017", "kering", 0.0, 15.0, 4.75, 5.4, 5.0, 1.0, "bukan_panel", "literatur", "Contoh kalibrasi berbasis rentang Abu Salem et al. (2017) [15% kaca]", 11.2, "kN", 3.4, 4.0, 15.7, 74.5, 90.2, 3),
        ("STD-ARB-2011", "kering", 0.0, 5.0, 2.36, 5.6, 4.5, 1.5, "bukan_panel", "literatur", "Contoh kalibrasi berbasis studi kaca Arabani (2011) [5% kaca]", 1060.0, "kg", 2.8, 4.2, 16.0, 73.8, 92.8, 3),
        ("STD-ARB-2011", "kering", 0.0, 10.0, 2.36, 5.6, 4.5, 1.5, "bukan_panel", "literatur", "Contoh kalibrasi berbasis studi kaca Arabani (2011) [10% kaca]", 1130.0, "kg", 3.0, 4.0, 15.9, 74.8, 91.9, 3),
        ("STD-ARB-2011", "kering", 0.0, 15.0, 2.36, 5.6, 4.5, 1.5, "bukan_panel", "literatur", "Contoh kalibrasi berbasis studi kaca Arabani (2011) [15% kaca]", 1175.0, "kg", 3.1, 3.9, 15.7, 75.2, 91.0, 3),
        ("STD-GHL-2022", "basah", 0.0, 0.0, 4.75, 5.5, 5.0, 1.0, "bukan_panel", "literatur", "Contoh kalibrasi berbasis Ghally et al. (2022) [kontrol 0% EVA]", 960.0, "kg", 3.2, 4.2, 16.1, 73.9, 92.0, 3),
        ("STD-GHL-2022", "basah", 2.0, 0.0, 4.75, 5.5, 5.0, 1.0, "bukan_panel", "literatur", "Contoh kalibrasi berbasis Ghally et al. (2022) [2% EVA]", 1090.0, "kg", 3.0, 3.9, 15.8, 75.3, 93.4, 3),
        ("STD-GHL-2022", "basah", 4.0, 0.0, 4.75, 5.5, 5.0, 1.0, "bukan_panel", "literatur", "Contoh kalibrasi berbasis Ghally et al. (2022) [4% EVA optimum]", 1210.0, "kg", 2.7, 3.7, 15.6, 76.3, 94.5, 3),
        ("STD-GHL-2022", "basah", 6.0, 0.0, 4.75, 5.5, 5.0, 1.0, "bukan_panel", "literatur", "Contoh kalibrasi berbasis Ghally et al. (2022) [6% EVA]", 1160.0, "kg", 2.5, 4.1, 16.2, 74.7, 93.8, 3),
        ("STD-KAM-2025", "kering", 1.5, 10.0, 4.75, 5.5, 5.0, 1.5, "bukan_panel", "literatur", "Contoh kalibrasi campuran kaca+polimer dengan kapur padam anti-stripping", 1120.0, "kg", 3.1, 3.8, 15.5, 75.5, 90.8, 3),
    ]

    mix_tests = []
    conv = cfg["ambang_prediksi"]["konversi_kn_ke_kg"]
    for idx, row in enumerate(seed_mix, start=1):
        (
            studi_id, skema, eva, kaca, grad, aspal, filler, kapur,
            jmat, sumber, sitasi, m_val, m_unit, flow, vim, vma, vfb, stab_sisa, n_obj
        ) = row
        marshall_kg = round(m_val * conv, 3) if m_unit == "kN" else float(m_val)
        mix_tests.append({
            "id": f"MIX-SEED-{idx:03d}",
            "studi_id": studi_id,
            "skema": skema,
            "kadar_eva": eva,
            "kadar_kaca": kaca,
            "gradasi_kaca_mm": grad,
            "kadar_aspal": aspal,
            "filler": filler,
            "kapur_padam": kapur,
            "jenis_material": jmat,
            "sumber": sumber,
            "sitasi_atau_lab": sitasi,
            "batch_kaca_id": None,
            "batch_eva_id": None,
            "marshall_kg": marshall_kg,
            "marshall_nilai_asli": m_val,
            "marshall_satuan_asli": m_unit,
            "faktor_konversi_dipakai": conv if m_unit == "kN" else 1.0,
            "flow_mm": flow,
            "vim_persen": vim,
            "vma_persen": vma,
            "vfb_persen": vfb,
            "stabilitas_sisa_persen": stab_sisa,
            "n_benda_uji": n_obj,
            "sd_json": {"catatan": "Contoh awal terverifikasi untuk demonstrasi model pemandu"},
            "metode": "Marshall AC-WC",
            "tanggal": "2026-12-01",
            "flag_kewajaran": False,
            "catatan_kewajaran": None,
            "status_verifikasi": "terverifikasi",
            "verifikator": "Sistem Seed v1",
            "binder_test": None,
        })

    return {
        "configs": [cfg],
        "templates": {"c-Si": default_csi_template()},
        "batches": {
            "BATCH-2026-KACA-01": {
                "id": "BATCH-2026-KACA-01",
                "deskripsi": "Batch kaca hasil pemisahan pisau panas PLTS komersial",
                "aliran": "kaca",
                "tanggal": "2026-12-01",
            },
            "BATCH-2026-EVA-01": {
                "id": "BATCH-2026-EVA-01",
                "deskripsi": "Batch serbuk EVA hasil pemisahan NaCl 15% + sentrifugasi",
                "aliran": "sel_eva",
                "tanggal": "2026-12-01",
            },
        },
        "modules": {
            "PV-2026-1847": {
                "id": "PV-2026-1847",
                "jenis_modul": "c-Si",
                "tahun_pasang": 2016,
                "kondisi_fisik": "rusak_laminasi",
                "pemilik_atau_plts": "PLTS Atap Komersial A",
                "lokasi_asal": "Jawa Barat",
                "batch_id": "BATCH-2026-KACA-01",
                "status_saat_ini": "lulus_pemeriksaan_1",
                "waktu_dibuat": "2026-12-01T08:00:00+00:00",
            },
            "PV-2026-1848": {
                "id": "PV-2026-1848",
                "jenis_modul": "c-Si",
                "tahun_pasang": 2018,
                "kondisi_fisik": "baik_layak_pakai",
                "pemilik_atau_plts": "PLTS Skala Menengah B",
                "lokasi_asal": "Jawa Tengah",
                "batch_id": None,
                "status_saat_ini": "penggunaan_ulang",
                "waktu_dibuat": "2026-12-01T09:00:00+00:00",
            },
            "PV-2026-1849": {
                "id": "PV-2026-1849",
                "jenis_modul": "c-Si",
                "tahun_pasang": 2015,
                "kondisi_fisik": "purnapakai_berat",
                "pemilik_atau_plts": "PLTS Komersial C",
                "lokasi_asal": "Banten",
                "batch_id": "BATCH-2026-KACA-01",
                "status_saat_ini": "gagal_pemeriksaan_1",
                "waktu_dibuat": "2026-12-01T10:00:00+00:00",
            },
        },
        "module_events": [
            {"id": str(uuid.uuid4()), "module_id": "PV-2026-1847", "status": "dikumpulkan", "catatan": "Modul diterima dari mitra PLTS komersial.", "oleh": "Petugas Lapangan", "waktu": "2026-12-01T08:00:00+00:00"},
            {"id": str(uuid.uuid4()), "module_id": "PV-2026-1847", "status": "pembongkaran", "catatan": "Kaca depan dipisahkan dengan pisau panas sebelum pencacahan.", "oleh": "Teknisi Pemisahan", "waktu": "2026-12-02T10:30:00+00:00"},
            {"id": str(uuid.uuid4()), "module_id": "PV-2026-1847", "status": "lulus_pemeriksaan_1", "catatan": "Hasil TCLP-B memenuhi baku mutu (Pb 0,18 mg/L; Sb 0,22 mg/L).", "oleh": "Verifikator Lab", "waktu": "2026-12-03T14:00:00+00:00"},
            {"id": str(uuid.uuid4()), "module_id": "PV-2026-1848", "status": "penggunaan_ulang", "catatan": "Modul layak pakai diarahkan ke penggunaan ulang.", "oleh": "Petugas Lapangan", "waktu": "2026-12-01T09:15:00+00:00"},
            {"id": str(uuid.uuid4()), "module_id": "PV-2026-1849", "status": "gagal_pemeriksaan_1", "catatan": "Pb TCLP 1,45 mg/L melebihi 0,5 mg/L; proses ulang atau kelola sebagai limbah B3.", "oleh": "Verifikator Lab", "waktu": "2026-12-03T15:00:00+00:00"},
        ],
        "leach_tests": [
            {
                "id": str(uuid.uuid4()),
                "module_id": "PV-2026-1847",
                "batch_id": "BATCH-2026-KACA-01",
                "material": "kaca",
                "pb_mgl": 0.18,
                "sb_mgl": 0.22,
                "tanggal": "2026-12-03",
                "lab": "Lab Lingkungan Terakreditasi",
                "config_versi": "v1.0-esai",
                "lulus_pemeriksaan_1": True,
            },
            {
                "id": str(uuid.uuid4()),
                "module_id": "PV-2026-1849",
                "batch_id": "BATCH-2026-KACA-01",
                "material": "campuran",
                "pb_mgl": 1.45,
                "sb_mgl": 0.35,
                "tanggal": "2026-12-03",
                "lab": "Lab Lingkungan Terakreditasi",
                "config_versi": "v1.0-esai",
                "lulus_pemeriksaan_1": False,
            },
        ],
        "mix_tests": mix_tests,
        "models": [],
        "opt_runs": [],
        "candidates": [],
        "audit_log": [],
    }


STORE: dict[str, Any] = build_initial_store()


def active_config() -> dict[str, Any]:
    for cfg in reversed(STORE["configs"]):
        if cfg.get("aktif"):
            return cfg
    return STORE["configs"][-1]


def log_audit(tabel: str, rekam_id: str, aksi: str, ringkasan: str, oleh: str) -> None:
    STORE["audit_log"].append({
        "id": str(uuid.uuid4()),
        "tabel": tabel,
        "rekam_id": rekam_id,
        "aksi": aksi,
        "ringkasan": ringkasan,
        "oleh": oleh,
        "waktu": utcnow_iso(),
    })


# ============================================================================
# Autentikasi & Otorisasi Peran (RBAC)
# ============================================================================

class AuthUser(BaseModel):
    sub: str
    nama: str
    peran: RoleType


def decode_optional_user(authorization: Optional[str] = Header(default=None)) -> Optional[AuthUser]:
    if not authorization or not authorization.startswith("Bearer "):
        return None
    token = authorization.split(" ", 1)[1].strip()
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        return AuthUser(
            sub=str(payload.get("sub", "user")),
            nama=str(payload.get("nama", "Pengguna")),
            peran=payload.get("peran", "publik"),
        )
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=f"Token tidak valid: {exc}") from exc


def require_roles(*allowed_roles: RoleType):
    def dependency(user: Optional[AuthUser] = Depends(decode_optional_user)) -> AuthUser:
        if user is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Autentikasi diperlukan untuk fitur ini.")
        if user.peran not in allowed_roles and user.peran != "admin":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Peran '{user.peran}' tidak memiliki hak akses.")
        return user
    return dependency


# ============================================================================
# Skema Pydantic Request / Response
# ============================================================================

class DemoLoginRequest(BaseModel):
    nama: str = Field(..., min_length=2)
    peran: RoleType


class ModuleCreateRequest(BaseModel):
    id: Optional[str] = None
    jenis_modul: str = "c-Si"
    tahun_pasang: int = Field(..., ge=1990, le=2100)
    kondisi_fisik: Literal["baik_layak_pakai", "retak_ringan", "rusak_laminasi", "purnapakai_berat"]
    pemilik_atau_plts: Optional[str] = None
    lokasi_asal: Optional[str] = None
    batch_id: Optional[str] = None


class ModuleStatusUpdateRequest(BaseModel):
    status: str
    catatan: Optional[str] = None


class BatchCreateRequest(BaseModel):
    id: str
    deskripsi: str
    aliran: Literal["kaca", "sel_eva", "campuran"] = "kaca"


class LeachTestCreateRequest(BaseModel):
    module_id: Optional[str] = None
    batch_id: Optional[str] = None
    material: Literal["kaca", "eva", "campuran"]
    pb_mgl: float = Field(..., ge=0.0)
    sb_mgl: float = Field(..., ge=0.0)
    tanggal: Optional[str] = None
    lab: str = Field(..., min_length=2)


class MixTestCreateRequest(BaseModel):
    studi_id: str = Field(..., min_length=2)
    skema: Literal["basah", "kering"]
    kadar_eva: float = Field(..., ge=0.0)
    kadar_kaca: float = Field(..., ge=0.0)
    gradasi_kaca_mm: float = Field(default=4.75, gt=0.0)
    kadar_aspal: float = Field(..., gt=0.0)
    filler: float = Field(default=0.0, ge=0.0)
    kapur_padam: float = Field(default=0.0, ge=0.0)
    jenis_material: Literal["panel_surya", "bukan_panel"]
    sumber: Literal["lab_sendiri", "literatur"]
    sitasi_atau_lab: str = Field(..., min_length=2)
    batch_kaca_id: Optional[str] = None
    batch_eva_id: Optional[str] = None
    marshall_nilai: float = Field(..., gt=0.0)
    marshall_satuan: Literal["kg", "kN"] = "kg"
    flow_mm: float = Field(..., gt=0.0)
    vim_persen: float = Field(..., ge=0.0)
    vma_persen: float = Field(..., ge=0.0)
    vfb_persen: float = Field(..., ge=0.0)
    stabilitas_sisa_persen: float = Field(..., ge=0.0)
    n_benda_uji: int = Field(..., ge=1)
    sd_json: Optional[dict[str, Any]] = None
    metode: str = "Marshall AC-WC"
    tanggal: Optional[str] = None
    ajukan_verifikasi: bool = True
    # Data opsional (tidak dimodelkan GPR)
    penetrasi_01mm: Optional[float] = None
    titik_lembek_c: Optional[float] = None
    elastic_recovery_persen: Optional[float] = None
    stabilitas_dinamis_lintasan_mm: Optional[float] = None


class VerifyRequest(BaseModel):
    keputusan: Literal["terverifikasi", "ditolak"]
    catatan: Optional[str] = None


class TrainModelRequest(BaseModel):
    kernel_type: Literal["Matern", "RBF"] = "Matern"
    n_restarts_optimizer: int = Field(default=2, ge=0, le=10)


class PredictRequest(BaseModel):
    skema: Literal["basah", "kering"]
    kadar_eva: float = Field(..., ge=0.0)
    kadar_kaca: float = Field(..., ge=0.0)
    gradasi_kaca_mm: float = Field(default=4.75, gt=0.0)
    kadar_aspal: float = Field(..., gt=0.0)
    filler: float = Field(default=0.0, ge=0.0)
    kapur_padam: float = Field(default=0.0, ge=0.0)
    jenis_material: Literal["panel_surya", "bukan_panel"] = "panel_surya"


class OptimizeRequest(BaseModel):
    skema: Literal["basah", "kering"]
    ambang_peluang_lulus: float = Field(..., gt=0.0, le=1.0)
    gradasi_kaca_mm: float = Field(default=4.75, gt=0.0)
    jumlah_kandidat_eksploitasi: int = Field(default=3, ge=1, le=10)
    jumlah_kandidat_eksplorasi: int = Field(default=2, ge=1, le=10)
    n_sampel_acak: int = Field(default=250, ge=50, le=2000)


class CandidateStatusRequest(BaseModel):
    status: Literal["diusulkan", "sedang_diuji", "hasil_dimasukkan"]
    hasil_mix_test_id: Optional[str] = None


class ConfigUpdateRequest(BaseModel):
    versi: str
    deskripsi: Optional[str] = None
    tclp_pb_maks_mgl: float = Field(..., gt=0.0)
    tclp_sb_maks_mgl: float = Field(..., gt=0.0)
    rentang_variabel: dict[str, Any]
    batas_pemeriksaan_2: dict[str, Any]
    ambang_prediksi: dict[str, Any]


# ============================================================================
# Helper Domain: Paspor, Pemeriksaan 1 & 2, Normalisasi, GPR & Optimasi
# ============================================================================

def summarize_module_leach(module_id: str, batch_id: Optional[str]) -> dict[str, Any]:
    """Cari uji TCLP terbaru untuk modul atau batch terkait."""
    matches = [
        t for t in STORE["leach_tests"]
        if t.get("module_id") == module_id or (batch_id and t.get("batch_id") == batch_id)
    ]
    if not matches:
        return {"status": "belum_diuji", "tests": []}
    latest = matches[-1]
    return {
        "status": "lulus" if latest["lulus_pemeriksaan_1"] else "gagal",
        "latest": latest,
        "tests": matches,
    }


def compute_workflow_decision(kondisi_fisik: str, status_saat_ini: str) -> dict[str, Any]:
    """Keputusan alur otomatis sesuai Gambar 2 & Bagian 4.2 Outline."""
    if kondisi_fisik == "baik_layak_pakai" or status_saat_ini == "penggunaan_ulang":
        return {
            "jalur": "Penggunaan Ulang",
            "ringkasan": "Modul masih layak pakai. Arahkan ke inspeksi kelistrikan dan penggunaan ulang.",
            "layak_jalan": False,
        }
    return {
        "jalur": "Pembongkaran dan Pemisahan",
        "ringkasan": (
            "Modul purnapakai: jalankan pelepasan komponen dan pemisahan kaca depan sebelum pencacahan, "
            "lalu uji TCLP (Pemeriksaan 1)."
        ),
        "layak_jalan": status_saat_ini == "masuk_perancangan_campuran",
    }


def check_plausibility(payload: MixTestCreateRequest, cfg: dict[str, Any]) -> tuple[bool, Optional[str]]:
    """Pemeriksaan kewajaran nilai input terhadap rentang fisik konfigurasi."""
    rv = cfg["rentang_variabel"]
    warnings: list[str] = []
    if not (rv["kadar_eva"]["min"] <= payload.kadar_eva <= rv["kadar_eva"]["max"]):
        warnings.append(f"kadar_eva={payload.kadar_eva}% di luar rentang konfigurasi ({rv['kadar_eva']['min']}-{rv['kadar_eva']['max']}%)")
    if not (rv["kadar_kaca"]["min"] <= payload.kadar_kaca <= rv["kadar_kaca"]["max"]):
        warnings.append(f"kadar_kaca={payload.kadar_kaca}% di luar rentang konfigurasi ({rv['kadar_kaca']['min']}-{rv['kadar_kaca']['max']}%)")
    if payload.gradasi_kaca_mm > rv["gradasi_kaca_maks_mm"]:
        warnings.append(f"gradasi_kaca={payload.gradasi_kaca_mm} mm melebihi batas {rv['gradasi_kaca_maks_mm']} mm")
    if not (2.0 <= payload.kadar_aspal <= 10.0):
        warnings.append(f"kadar_aspal={payload.kadar_aspal}% tidak lazim untuk AC-WC")
    if not (1.0 <= payload.vim_persen <= 12.0):
        warnings.append(f"VIM={payload.vim_persen}% di luar rentang fisik wajar")
    return (len(warnings) > 0, "; ".join(warnings) if warnings else None)


def row_to_features(row: dict[str, Any]) -> list[float]:
    return [
        1.0 if row["skema"] == "basah" else 0.0,
        float(row["kadar_eva"]),
        float(row["kadar_kaca"]),
        float(row["gradasi_kaca_mm"]),
        float(row["kadar_aspal"]),
        float(row["filler"]),
        float(row["kapur_padam"]),
        1.0 if row["jenis_material"] == "panel_surya" else 0.0,
    ]


def build_kernel(kernel_type: str, n_features: int):
    if kernel_type == "RBF":
        base = RBF(length_scale=np.ones(n_features), length_scale_bounds=(1e-2, 1e3))
    else:
        base = Matern(length_scale=np.ones(n_features), length_scale_bounds=(1e-2, 1e3), nu=2.5)
    return ConstantKernel(1.0, (1e-2, 1e2)) * base + WhiteKernel(noise_level=0.1, noise_level_bounds=(1e-4, 5.0))


def evaluate_nested_group_cv(
    X: np.ndarray,
    y: np.ndarray,
    groups: np.ndarray,
    is_panel_mask: np.ndarray,
    kernel_type: str,
) -> dict[str, Any]:
    """Evaluasi validasi silang berdasar studi (GroupKFold) dengan metrik R2, RMSE, MAE."""
    unique_groups = np.unique(groups)
    n_samples = len(y)
    if len(unique_groups) >= 3:
        splitter = GroupKFold(n_splits=min(4, len(unique_groups)))
        splits = list(splitter.split(X, y, groups))
        cv_mode = "GroupKFold per studi_id"
    else:
        n_splits = min(3, n_samples)
        splitter = KFold(n_splits=n_splits, shuffle=True, random_state=42)
        splits = list(splitter.split(X, y))
        cv_mode = "KFold fallback (jumlah studi < 3)"

    oof_pred = np.zeros(n_samples, dtype=float)
    oof_std = np.zeros(n_samples, dtype=float)

    for train_idx, test_idx in splits:
        sx = StandardScaler().fit(X[train_idx])
        sy = StandardScaler().fit(y[train_idx].reshape(-1, 1))
        X_tr = sx.transform(X[train_idx])
        y_tr = sy.transform(y[train_idx].reshape(-1, 1)).ravel()
        X_te = sx.transform(X[test_idx])

        gpr = GaussianProcessRegressor(
            kernel=build_kernel(kernel_type, X.shape[1]),
            n_restarts_optimizer=1,
            random_state=42,
            normalize_y=False,
        )
        gpr.fit(X_tr, y_tr)
        mean_scaled, std_scaled = gpr.predict(X_te, return_std=True)
        oof_pred[test_idx] = sy.inverse_transform(mean_scaled.reshape(-1, 1)).ravel()
        oof_std[test_idx] = std_scaled * float(sy.scale_[0])

    def calc_metrics(mask: np.ndarray) -> Optional[dict[str, Any]]:
        if not np.any(mask):
            return None
        yt = y[mask]
        yp = oof_pred[mask]
        ys = oof_std[mask]
        in_ci = np.abs(yt - yp) <= 1.96 * ys
        return {
            "n": int(np.sum(mask)),
            "r2": round(float(r2_score(yt, yp)), 4) if len(yt) >= 2 else None,
            "rmse": round(float(math.sqrt(mean_squared_error(yt, yp))), 4),
            "mae": round(float(mean_absolute_error(yt, yp)), 4),
            "cakupan_ci95": round(float(np.mean(in_ci)), 4),
        }

    return {
        "cv_mode": cv_mode,
        "keseluruhan": calc_metrics(np.ones(n_samples, dtype=bool)),
        "literatur_bukan_panel": calc_metrics(~is_panel_mask),
        "panel_surya": calc_metrics(is_panel_mask),
        "actual_vs_predicted": [
            {
                "actual": round(float(y[i]), 3),
                "predicted": round(float(oof_pred[i]), 3),
                "sd": round(float(oof_std[i]), 3),
                "is_panel": bool(is_panel_mask[i]),
                "studi_id": str(groups[i]),
            }
            for i in range(n_samples)
        ],
    }


def extract_ard_length_scales(gpr: GaussianProcessRegressor) -> dict[str, float]:
    """Ambil panjang skala ARD per variabel masukan dari kernel terlatih."""
    try:
        # Struktur: (Constant * Kernel) + WhiteKernel -> k1.k2.length_scale
        ls = gpr.kernel_.k1.k2.length_scale
        return {name: round(float(val), 4) for name, val in zip(FEATURE_NAMES, np.atleast_1d(ls))}
    except Exception:
        return {name: 1.0 for name in FEATURE_NAMES}


def load_latest_model_bundle() -> tuple[dict[str, Any], dict[str, Any]]:
    if not STORE["models"]:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Belum ada model GPR terlatih. Jalankan pelatihan terlebih dahulu di submenu Model.",
        )
    model_meta = STORE["models"][-1]
    bundle = joblib.load(model_meta["file_model"])
    return model_meta, bundle


def gaussian_pass_probability(mean: float, sd: float, low: Optional[float], high: Optional[float]) -> float:
    """Hitung peluang lulus P(low <= Y <= high) dengan asumsi distribusi Normal."""
    if sd <= 1e-9:
        ok_low = True if low is None else mean >= low
        ok_high = True if high is None else mean <= high
        return 1.0 if (ok_low and ok_high) else 0.0
    p_upper = 1.0 if high is None else float(norm.cdf((high - mean) / sd))
    p_lower = 0.0 if low is None else float(norm.cdf((low - mean) / sd))
    return max(0.0, min(1.0, p_upper - p_lower))


def evaluate_prediction_bundle(
    bundle: dict[str, Any],
    req: PredictRequest,
    cfg: dict[str, Any],
) -> dict[str, Any]:
    x_vec = np.array([[
        1.0 if req.skema == "basah" else 0.0,
        req.kadar_eva,
        req.kadar_kaca,
        req.gradasi_kaca_mm,
        req.kadar_aspal,
        req.filler,
        req.kapur_padam,
        1.0 if req.jenis_material == "panel_surya" else 0.0,
    ]], dtype=float)

    # Deteksi ekstrapolasi di luar rentang min-max data latih
    train_bounds = bundle["train_bounds"]
    ekstrapolasi: list[str] = []
    for idx, fname in enumerate(FEATURE_NAMES[:-1]):  # selain is_panel
        val = float(x_vec[0, idx])
        lo, hi = train_bounds[fname]["min"], train_bounds[fname]["max"]
        if val < lo or val > hi:
            ekstrapolasi.append(f"{fname}={val} di luar rentang data latih [{lo}, {hi}]")

    batas2 = cfg["batas_pemeriksaan_2"]
    target_limits = {
        "marshall_kg": batas2["marshall_kg_basah"] if req.skema == "basah" else batas2["marshall_kg_kering"],
        "flow_mm": batas2["flow_mm"],
        "vim_persen": batas2["vim_persen"],
        "vma_persen": batas2["vma_persen"],
        "vfb_persen": batas2["vfb_persen"],
        "stabilitas_sisa_persen": batas2["stabilitas_sisa_persen"],
    }

    outputs: dict[str, Any] = {}
    joint_prob = 1.0
    tindakan_perbaikan: list[str] = []

    for target in TARGET_NAMES:
        pipe = bundle["targets"][target]
        sx: StandardScaler = pipe["sx"]
        sy: StandardScaler = pipe["sy"]
        gpr: GaussianProcessRegressor = pipe["gpr"]

        mean_s, std_s = gpr.predict(sx.transform(x_vec), return_std=True)
        mean_val = float(sy.inverse_transform(mean_s.reshape(-1, 1))[0, 0])
        sd_val = float(std_s[0] * sy.scale_[0])
        ci95 = [round(mean_val - 1.96 * sd_val, 3), round(mean_val + 1.96 * sd_val, 3)]

        lim = target_limits[target]
        p_pass = gaussian_pass_probability(mean_val, sd_val, lim.get("min"), lim.get("max"))
        joint_prob *= p_pass

        if p_pass < cfg["ambang_prediksi"]["tidak_pasti"]:
            tindakan_perbaikan.append(f"{target}: {lim['gagal']}")

        outputs[target] = {
            "prediksi": round(mean_val, 3),
            "sd": round(sd_val, 3),
            "ci95": ci95,
            "peluang_lulus": round(p_pass, 4),
            "syarat_min": lim.get("min"),
            "syarat_max": lim.get("max"),
            "satuan": lim.get("satuan"),
            "tindakan_jika_gagal": lim.get("gagal"),
        }

    ambang = cfg["ambang_prediksi"]
    if joint_prob >= ambang["peluang_lulus_tinggi"]:
        kategori = "berpeluang lulus tinggi"
    elif joint_prob >= ambang["tidak_pasti"]:
        kategori = "tidak pasti"
    else:
        kategori = "berpeluang gagal"

    return {
        "outputs": outputs,
        "peluang_lulus_gabungan": round(joint_prob, 4),
        "kategori": kategori,
        "ekstrapolasi": ekstrapolasi,
        "tindakan_perbaikan_disarankan": tindakan_perbaikan,
        "catatan_tidak_dimodelkan": (
            "Parameter aspal pengikat (penetrasi >= 40, titik lembek >= 54°C, pemulihan elastis >= 60%) "
            "dan stabilitas dinamis (>= 2.500 lintasan/mm pada skema basah) TIDAK dimodelkan dan harus diuji langsung di lab."
        ),
    }


# ============================================================================
# Aplikasi FastAPI & Rute API
# ============================================================================

app = FastAPI(
    title="PV-REGEN API",
    description="API Paspor Material Digital & Perancangan Campuran Aspal Berbasis GPR + Optimasi Bayesian",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "pvregen-api",
        "config_versi": active_config()["versi"],
        "jumlah_modul": len(STORE["modules"]),
        "jumlah_mix_tests": len(STORE["mix_tests"]),
        "jumlah_model": len(STORE["models"]),
    }


@app.post("/api/auth/demo-login")
def demo_login(req: DemoLoginRequest) -> dict[str, Any]:
    """Login token JWT untuk simulasi peran pengguna pada fase pengembangan."""
    token = jwt.encode(
        {
            "sub": f"user-{req.peran}",
            "nama": req.nama,
            "peran": req.peran,
            "iat": int(datetime.now(timezone.utc).timestamp()),
        },
        JWT_SECRET,
        algorithm=JWT_ALGORITHM,
    )
    return {"access_token": token, "token_type": "bearer", "nama": req.nama, "peran": req.peran}


# --- MENU 1: PASPOR MATERIAL DIGITAL ---

@app.get("/api/modules")
def list_modules(
    status_filter: Optional[str] = Query(default=None),
    batch_id: Optional[str] = Query(default=None),
    tahun_pasang: Optional[int] = Query(default=None),
    q: Optional[str] = Query(default=None),
    user: Optional[AuthUser] = Depends(decode_optional_user),
) -> dict[str, Any]:
    rows = []
    for mod in STORE["modules"].values():
        if status_filter and mod["status_saat_ini"] != status_filter:
            continue
        if batch_id and mod.get("batch_id") != batch_id:
            continue
        if tahun_pasang and mod.get("tahun_pasang") != tahun_pasang:
            continue
        if q and q.lower() not in mod["id"].lower():
            continue
        leach = summarize_module_leach(mod["id"], mod.get("batch_id"))
        item = {
            "id": mod["id"],
            "jenis_modul": mod["jenis_modul"],
            "tahun_pasang": mod["tahun_pasang"],
            "kondisi_fisik": mod["kondisi_fisik"],
            "batch_id": mod.get("batch_id"),
            "status_saat_ini": mod["status_saat_ini"],
            "status_pemeriksaan_1": leach["status"],
        }
        if user is not None:
            item["pemilik_atau_plts"] = mod.get("pemilik_atau_plts")
            item["lokasi_asal"] = mod.get("lokasi_asal")
        rows.append(item)
    return {"items": rows, "total": len(rows)}


@app.get("/api/modules/export/csv")
def export_modules_csv(user: AuthUser = Depends(require_roles("pengumpul_lapangan", "teknisi_lab", "verifikator_lab", "peneliti", "admin"))):
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["id", "jenis_modul", "tahun_pasang", "kondisi_fisik", "batch_id", "status_saat_ini", "pemilik_atau_plts", "lokasi_asal", "status_pemeriksaan_1"])
    for mod in STORE["modules"].values():
        leach = summarize_module_leach(mod["id"], mod.get("batch_id"))
        writer.writerow([
            mod["id"], mod["jenis_modul"], mod["tahun_pasang"], mod["kondisi_fisik"],
            mod.get("batch_id") or "", mod["status_saat_ini"],
            mod.get("pemilik_atau_plts") or "", mod.get("lokasi_asal") or "", leach["status"],
        ])
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=pvregen_modules.csv"},
    )


@app.get("/api/modules/{module_id}")
def get_module_passport(module_id: str, user: Optional[AuthUser] = Depends(decode_optional_user)) -> dict[str, Any]:
    mod = STORE["modules"].get(module_id)
    if not mod:
        raise HTTPException(status_code=404, detail=f"Modul '{module_id}' tidak ditemukan.")

    tpl = STORE["templates"].get(mod["jenis_modul"], default_csi_template())
    leach = summarize_module_leach(module_id, mod.get("batch_id"))
    rekan_batch = [
        m["id"] for m in STORE["modules"].values()
        if mod.get("batch_id") and m.get("batch_id") == mod.get("batch_id") and m["id"] != module_id
    ]

    passport: dict[str, Any] = {
        "tingkat_akses": "penuh" if user else "publik_ringkas",
        "identitas": {
            "id": mod["id"],
            "jenis_modul": mod["jenis_modul"],
            "tahun_pasang": mod["tahun_pasang"],
            "kondisi_fisik": mod["kondisi_fisik"],
            "status_saat_ini": mod["status_saat_ini"],
        },
        "perkiraan_komposisi_massa": tpl["komposisi_persen"],
        "petunjuk_pembongkaran": tpl["petunjuk_pembongkaran"],
        "pemeriksaan_1_ringkas": {
            "status": leach["status"],
            "catatan_wajib": "Lulus TCLP tidak otomatis membebaskan material dari status limbah B3; izin pemanfaatan tetap harus diurus.",
        },
        "keputusan_alur": compute_workflow_decision(mod["kondisi_fisik"], mod["status_saat_ini"]),
    }

    if user is not None:
        passport["identitas"]["pemilik_atau_plts"] = mod.get("pemilik_atau_plts")
        passport["identitas"]["lokasi_asal"] = mod.get("lokasi_asal")
        passport["kelompok_batch"] = {
            "batch_id": mod.get("batch_id"),
            "batch_info": STORE["batches"].get(mod.get("batch_id") or ""),
            "rekan_satu_batch": rekan_batch,
        }
        passport["pemeriksaan_1_detail"] = leach
        passport["riwayat_status"] = [e for e in STORE["module_events"] if e["module_id"] == module_id]

    return passport


@app.post("/api/modules", status_code=201)
def register_module(
    req: ModuleCreateRequest,
    user: AuthUser = Depends(require_roles("pengumpul_lapangan", "teknisi_lab", "verifikator_lab", "admin")),
) -> dict[str, Any]:
    mod_id = req.id.strip() if req.id else f"PV-{date.today().year}-{len(STORE['modules']) + 1850}"
    if mod_id in STORE["modules"]:
        raise HTTPException(status_code=409, detail=f"ID modul '{mod_id}' sudah terdaftar.")

    initial_status = "penggunaan_ulang" if req.kondisi_fisik == "baik_layak_pakai" else "dikumpulkan"
    new_mod = {
        "id": mod_id,
        "jenis_modul": req.jenis_modul,
        "tahun_pasang": req.tahun_pasang,
        "kondisi_fisik": req.kondisi_fisik,
        "pemilik_atau_plts": req.pemilik_atau_plts,
        "lokasi_asal": req.lokasi_asal,
        "batch_id": req.batch_id,
        "status_saat_ini": initial_status,
        "waktu_dibuat": utcnow_iso(),
    }
    STORE["modules"][mod_id] = new_mod
    STORE["module_events"].append({
        "id": str(uuid.uuid4()),
        "module_id": mod_id,
        "status": initial_status,
        "catatan": "Registrasi modul baru.",
        "oleh": user.nama,
        "waktu": utcnow_iso(),
    })
    log_audit("modules", mod_id, "INSERT", f"Registrasi modul {mod_id}", user.nama)
    return new_mod


@app.post("/api/modules/{module_id}/status")
def add_module_status(
    module_id: str,
    req: ModuleStatusUpdateRequest,
    user: AuthUser = Depends(require_roles("pengumpul_lapangan", "teknisi_lab", "verifikator_lab", "admin")),
) -> dict[str, Any]:
    mod = STORE["modules"].get(module_id)
    if not mod:
        raise HTTPException(status_code=404, detail="Modul tidak ditemukan.")
    if req.status not in VALID_MODULE_STATUSES:
        raise HTTPException(status_code=400, detail=f"Status tidak dikenal. Pilihan: {VALID_MODULE_STATUSES}")
    if req.status in {"lulus_pemeriksaan_1", "gagal_pemeriksaan_1", "masuk_perancangan_campuran"} and user.peran not in {"verifikator_lab", "admin"}:
        raise HTTPException(status_code=403, detail="Perubahan status Pemeriksaan 1 hanya boleh dilakukan Verifikator Lab atau Admin.")

    mod["status_saat_ini"] = req.status
    event = {
        "id": str(uuid.uuid4()),
        "module_id": module_id,
        "status": req.status,
        "catatan": req.catatan or "",
        "oleh": user.nama,
        "waktu": utcnow_iso(),
    }
    STORE["module_events"].append(event)
    log_audit("module_status_events", module_id, "UPDATE", f"Status -> {req.status}", user.nama)
    return {"module": mod, "event": event}


@app.get("/api/modules/{module_id}/qr")
def generate_module_qr(module_id: str, base_url: str = Query(default="https://pvregen.local/paspor")) -> Response:
    """QR hanya menyimpan URL/ID modul (bukan data lengkap) agar data dapat diperbarui tanpa ganti stiker."""
    if module_id not in STORE["modules"]:
        raise HTTPException(status_code=404, detail="Modul tidak ditemukan.")
    qr_payload = f"{base_url.rstrip('/')}/{module_id}"
    img = qrcode.make(qr_payload)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return Response(
        content=buf.getvalue(),
        media_type="image/png",
        headers={"Content-Disposition": f"inline; filename=qr_{module_id}.png"},
    )


@app.get("/api/batches")
def list_batches() -> dict[str, Any]:
    return {"items": list(STORE["batches"].values())}


@app.post("/api/batches", status_code=201)
def create_batch(
    req: BatchCreateRequest,
    user: AuthUser = Depends(require_roles("pengumpul_lapangan", "teknisi_lab", "verifikator_lab", "admin")),
) -> dict[str, Any]:
    if req.id in STORE["batches"]:
        raise HTTPException(status_code=409, detail="ID batch sudah ada.")
    batch = {"id": req.id, "deskripsi": req.deskripsi, "aliran": req.aliran, "tanggal": str(date.today())}
    STORE["batches"][req.id] = batch
    log_audit("batches", req.id, "INSERT", f"Buat batch {req.id}", user.nama)
    return batch


@app.post("/api/leach-tests", status_code=201)
def create_leach_test(
    req: LeachTestCreateRequest,
    user: AuthUser = Depends(require_roles("teknisi_lab", "verifikator_lab", "admin")),
) -> dict[str, Any]:
    if not req.module_id and not req.batch_id:
        raise HTTPException(status_code=400, detail="Wajib mengisi module_id atau batch_id.")
    cfg = active_config()
    lulus = req.pb_mgl <= cfg["tclp_pb_maks_mgl"] and req.sb_mgl <= cfg["tclp_sb_maks_mgl"]

    record = {
        "id": str(uuid.uuid4()),
        "module_id": req.module_id,
        "batch_id": req.batch_id,
        "material": req.material,
        "pb_mgl": req.pb_mgl,
        "sb_mgl": req.sb_mgl,
        "tanggal": req.tanggal or str(date.today()),
        "lab": req.lab,
        "config_versi": cfg["versi"],
        "lulus_pemeriksaan_1": lulus,
        "diinput_oleh": user.nama,
    }
    STORE["leach_tests"].append(record)

    # Sinkronkan status modul terkait jika terikat
    target_status = "lulus_pemeriksaan_1" if lulus else "gagal_pemeriksaan_1"
    for mod in STORE["modules"].values():
        if mod["id"] == req.module_id or (req.batch_id and mod.get("batch_id") == req.batch_id):
            mod["status_saat_ini"] = target_status
            STORE["module_events"].append({
                "id": str(uuid.uuid4()),
                "module_id": mod["id"],
                "status": target_status,
                "catatan": f"Uji TCLP ({req.material}): Pb={req.pb_mgl} mg/L, Sb={req.sb_mgl} mg/L (Config {cfg['versi']}).",
                "oleh": user.nama,
                "waktu": utcnow_iso(),
            })

    log_audit("leach_tests", record["id"], "INSERT", f"TCLP lulus={lulus}", user.nama)
    return record


# --- MENU 2: INPUT DATA UJI & DATASET ---

@app.post("/api/mix-tests", status_code=201)
def create_mix_test(
    req: MixTestCreateRequest,
    user: AuthUser = Depends(require_roles("teknisi_lab", "verifikator_lab", "peneliti", "admin")),
) -> dict[str, Any]:
    cfg = active_config()
    min_n = cfg["ambang_prediksi"]["minimal_benda_uji"]
    if req.n_benda_uji < min_n:
        raise HTTPException(
            status_code=400,
            detail=f"Sesuai standar mutu data esai, setiap komposisi wajib diuji minimal {min_n} benda uji.",
        )

    conv = cfg["ambang_prediksi"]["konversi_kn_ke_kg"]
    marshall_kg = round(req.marshall_nilai * conv, 3) if req.marshall_satuan == "kN" else req.marshall_nilai
    flagged, flag_note = check_plausibility(req, cfg)

    status_ver = "menunggu_verifikasi" if req.ajukan_verifikasi else "draf"
    rec_id = f"MIX-{len(STORE['mix_tests']) + 1:04d}"

    binder_data = None
    if any(v is not None for v in [req.penetrasi_01mm, req.titik_lembek_c, req.elastic_recovery_persen, req.stabilitas_dinamis_lintasan_mm]):
        binder_data = {
            "penetrasi_01mm": req.penetrasi_01mm,
            "titik_lembek_c": req.titik_lembek_c,
            "elastic_recovery_persen": req.elastic_recovery_persen,
            "stabilitas_dinamis_lintasan_mm": req.stabilitas_dinamis_lintasan_mm,
        }

    record = {
        "id": rec_id,
        "studi_id": req.studi_id,
        "skema": req.skema,
        "kadar_eva": req.kadar_eva,
        "kadar_kaca": req.kadar_kaca,
        "gradasi_kaca_mm": req.gradasi_kaca_mm,
        "kadar_aspal": req.kadar_aspal,
        "filler": req.filler,
        "kapur_padam": req.kapur_padam,
        "jenis_material": req.jenis_material,
        "sumber": req.sumber,
        "sitasi_atau_lab": req.sitasi_atau_lab,
        "batch_kaca_id": req.batch_kaca_id,
        "batch_eva_id": req.batch_eva_id,
        "marshall_kg": marshall_kg,
        "marshall_nilai_asli": req.marshall_nilai,
        "marshall_satuan_asli": req.marshall_satuan,
        "faktor_konversi_dipakai": conv if req.marshall_satuan == "kN" else 1.0,
        "flow_mm": req.flow_mm,
        "vim_persen": req.vim_persen,
        "vma_persen": req.vma_persen,
        "vfb_persen": req.vfb_persen,
        "stabilitas_sisa_persen": req.stabilitas_sisa_persen,
        "n_benda_uji": req.n_benda_uji,
        "sd_json": req.sd_json,
        "metode": req.metode,
        "tanggal": req.tanggal or str(date.today()),
        "flag_kewajaran": flagged,
        "catatan_kewajaran": flag_note,
        "status_verifikasi": status_ver,
        "verifikator": None,
        "binder_test": binder_data,
    }
    STORE["mix_tests"].append(record)
    log_audit("mix_tests", rec_id, "INSERT", f"Input mix test ({status_ver})", user.nama)
    return record


@app.get("/api/mix-tests/template-csv")
def download_mix_csv_template() -> StreamingResponse:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "studi_id", "skema", "kadar_eva", "kadar_kaca", "gradasi_kaca_mm", "kadar_aspal",
        "filler", "kapur_padam", "jenis_material", "sumber", "sitasi_atau_lab",
        "marshall_nilai", "marshall_satuan", "flow_mm", "vim_persen", "vma_persen",
        "vfb_persen", "stabilitas_sisa_persen", "n_benda_uji", "metode", "tanggal",
    ])
    writer.writerow([
        "STD-LAB-2026-01", "kering", "0", "10", "4.75", "5.5",
        "5.0", "1.5", "panel_surya", "lab_sendiri", "Lab Jalan BRIN",
        "1050", "kg", "3.1", "3.9", "15.6", "75.0", "91.8", "3", "Marshall AC-WC", "2026-12-10",
    ])
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=template_mix_tests_pvregen.csv"},
    )


@app.post("/api/mix-tests/import")
async def import_mix_tests_csv(
    file: UploadFile = File(...),
    user: AuthUser = Depends(require_roles("teknisi_lab", "verifikator_lab", "peneliti", "admin")),
) -> dict[str, Any]:
    raw = (await file.read()).decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(raw))
    inserted = []
    errors = []

    for row_num, row in enumerate(reader, start=2):
        try:
            payload = MixTestCreateRequest(
                studi_id=row["studi_id"].strip(),
                skema=row["skema"].strip(),  # type: ignore[arg-type]
                kadar_eva=float(row["kadar_eva"]),
                kadar_kaca=float(row["kadar_kaca"]),
                gradasi_kaca_mm=float(row.get("gradasi_kaca_mm") or 4.75),
                kadar_aspal=float(row["kadar_aspal"]),
                filler=float(row.get("filler") or 0),
                kapur_padam=float(row.get("kapur_padam") or 0),
                jenis_material=row["jenis_material"].strip(),  # type: ignore[arg-type]
                sumber=row["sumber"].strip(),  # type: ignore[arg-type]
                sitasi_atau_lab=row["sitasi_atau_lab"].strip(),
                marshall_nilai=float(row["marshall_nilai"]),
                marshall_satuan=(row.get("marshall_satuan") or "kg").strip(),  # type: ignore[arg-type]
                flow_mm=float(row["flow_mm"]),
                vim_persen=float(row["vim_persen"]),
                vma_persen=float(row["vma_persen"]),
                vfb_persen=float(row["vfb_persen"]),
                stabilitas_sisa_persen=float(row["stabilitas_sisa_persen"]),
                n_benda_uji=int(row["n_benda_uji"]),
                metode=(row.get("metode") or "Marshall AC-WC").strip(),
                tanggal=(row.get("tanggal") or str(date.today())).strip(),
            )
            created = create_mix_test(payload, user)
            inserted.append(created["id"])
        except Exception as exc:
            errors.append({"baris": row_num, "galat": str(exc)})

    return {"berhasil": len(inserted), "id_tersimpan": inserted, "gagal": errors}


@app.patch("/api/mix-tests/{test_id}/verify")
def verify_mix_test(
    test_id: str,
    req: VerifyRequest,
    user: AuthUser = Depends(require_roles("verifikator_lab", "admin")),
) -> dict[str, Any]:
    for row in STORE["mix_tests"]:
        if row["id"] == test_id:
            row["status_verifikasi"] = req.keputusan
            row["verifikator"] = user.nama
            if req.catatan:
                row["catatan_kewajaran"] = req.catatan
            log_audit("mix_tests", test_id, "VERIFY", f"Status -> {req.keputusan}", user.nama)
            return row
    raise HTTPException(status_code=404, detail="Data uji campuran tidak ditemukan.")


@app.get("/api/dataset")
def get_dataset(
    skema: Optional[str] = Query(default=None),
    sumber: Optional[str] = Query(default=None),
    jenis_material: Optional[str] = Query(default=None),
    status_verifikasi: Optional[str] = Query(default=None),
    studi_id: Optional[str] = Query(default=None),
    format: Literal["json", "csv"] = Query(default="json"),
):
    rows = [
        r for r in STORE["mix_tests"]
        if (not skema or r["skema"] == skema)
        and (not sumber or r["sumber"] == sumber)
        and (not jenis_material or r["jenis_material"] == jenis_material)
        and (not status_verifikasi or r["status_verifikasi"] == status_verifikasi)
        and (not studi_id or r["studi_id"] == studi_id)
    ]

    if format == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "id", "studi_id", "skema", "kadar_eva", "kadar_kaca", "gradasi_kaca_mm",
            "kadar_aspal", "filler", "kapur_padam", "jenis_material", "sumber",
            "sitasi_atau_lab", "marshall_kg", "marshall_nilai_asli", "marshall_satuan_asli",
            "faktor_konversi_dipakai", "flow_mm", "vim_persen", "vma_persen",
            "vfb_persen", "stabilitas_sisa_persen", "n_benda_uji", "status_verifikasi",
        ])
        for r in rows:
            writer.writerow([
                r["id"], r["studi_id"], r["skema"], r["kadar_eva"], r["kadar_kaca"], r["gradasi_kaca_mm"],
                r["kadar_aspal"], r["filler"], r["kapur_padam"], r["jenis_material"], r["sumber"],
                r["sitasi_atau_lab"], r["marshall_kg"], r["marshall_nilai_asli"], r["marshall_satuan_asli"],
                r["faktor_konversi_dipakai"], r["flow_mm"], r["vim_persen"], r["vma_persen"],
                r["vfb_persen"], r["stabilitas_sisa_persen"], r["n_benda_uji"], r["status_verifikasi"],
            ])
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=pvregen_dataset_terbuka.csv"},
        )

    total_verif = [r for r in STORE["mix_tests"] if r["status_verifikasi"] == "terverifikasi"]
    panel_count = sum(1 for r in total_verif if r["jenis_material"] == "panel_surya")
    lit_count = sum(1 for r in total_verif if r["sumber"] == "literatur")

    return {
        "ringkasan": {
            "total_baris": len(rows),
            "terverifikasi": len(total_verif),
            "terverifikasi_panel_surya": panel_count,
            "terverifikasi_literatur": lit_count,
            "terverifikasi_lab_sendiri": sum(1 for r in total_verif if r["sumber"] == "lab_sendiri"),
        },
        "items": rows,
    }


# --- MENU 2: MODEL GPR, PREDIKSI, & OPTIMASI BAYESIAN ---

@app.post("/api/models/train")
def train_gpr_models(
    req: TrainModelRequest,
    user: AuthUser = Depends(require_roles("peneliti", "admin")),
) -> dict[str, Any]:
    """Melatih 6 model GPR independen hanya dari data berstatus 'terverifikasi'."""
    verified = [r for r in STORE["mix_tests"] if r["status_verifikasi"] == "terverifikasi"]
    if len(verified) < 6:
        raise HTTPException(status_code=400, detail="Minimal 6 data terverifikasi diperlukan untuk melatih GPR.")

    X = np.array([row_to_features(r) for r in verified], dtype=float)
    groups = np.array([r["studi_id"] for r in verified])
    is_panel_mask = np.array([r["jenis_material"] == "panel_surya" for r in verified], dtype=bool)
    cfg = active_config()

    train_bounds = {
        fname: {"min": float(np.min(X[:, idx])), "max": float(np.max(X[:, idx]))}
        for idx, fname in enumerate(FEATURE_NAMES[:-1])
    }

    trained_targets: dict[str, Any] = {}
    evaluations: dict[str, Any] = {}
    hyperparams: dict[str, Any] = {}

    for target in TARGET_NAMES:
        y = np.array([float(r[target]) for r in verified], dtype=float)
        eval_res = evaluate_nested_group_cv(X, y, groups, is_panel_mask, req.kernel_type)

        sx = StandardScaler().fit(X)
        sy = StandardScaler().fit(y.reshape(-1, 1))
        gpr = GaussianProcessRegressor(
            kernel=build_kernel(req.kernel_type, X.shape[1]),
            n_restarts_optimizer=req.n_restarts_optimizer,
            random_state=42,
            normalize_y=False,
        )
        gpr.fit(sx.transform(X), sy.transform(y.reshape(-1, 1)).ravel())

        trained_targets[target] = {"sx": sx, "sy": sy, "gpr": gpr}
        evaluations[target] = eval_res
        hyperparams[target] = {
            "kernel_teroptimasi": str(gpr.kernel_),
            "ard_length_scales": extract_ard_length_scales(gpr),
        }

    versi = f"gpr-v{len(STORE['models']) + 1}"
    model_id = str(uuid.uuid4())
    artifact_path = ARTIFACT_DIR / f"{versi}.joblib"
    joblib.dump({"targets": trained_targets, "train_bounds": train_bounds}, artifact_path)

    n_panel = int(np.sum(is_panel_mask))
    model_meta = {
        "id": model_id,
        "versi": versi,
        "tanggal": utcnow_iso(),
        "jumlah_data": len(verified),
        "jumlah_data_panel": n_panel,
        "jumlah_data_literatur": int(len(verified) - n_panel),
        "id_data_dipakai": [r["id"] for r in verified],
        "config_versi": cfg["versi"],
        "hiperparameter": hyperparams,
        "metrik": evaluations,
        "file_model": str(artifact_path),
        "peringatan_pemandu": n_panel < 5,
        "pesan_peringatan": (
            "Model dilatih terutama dari data bukan panel surya; gunakan sebagai pemandu pemilihan komposisi uji."
            if n_panel < 5
            else "Data panel surya tersedia; tetap verifikasi dengan uji fisik laboratorium."
        ),
        "dilatih_oleh": user.nama,
    }
    STORE["models"].append(model_meta)
    log_audit("models", model_id, "INSERT", f"Latih model {versi} (n={len(verified)})", user.nama)
    return model_meta


@app.get("/api/models")
def list_models() -> dict[str, Any]:
    return {"items": STORE["models"]}


@app.get("/api/models/{model_id}/evaluation")
def get_model_evaluation(model_id: str) -> dict[str, Any]:
    for m in STORE["models"]:
        if m["id"] == model_id or m["versi"] == model_id:
            return m
    raise HTTPException(status_code=404, detail="Versi model tidak ditemukan.")


@app.post("/api/predict")
def predict_mix(req: PredictRequest) -> dict[str, Any]:
    model_meta, bundle = load_latest_model_bundle()
    cfg = active_config()
    result = evaluate_prediction_bundle(bundle, req, cfg)
    return {
        "model_id": model_meta["id"],
        "model_versi": model_meta["versi"],
        "config_versi": cfg["versi"],
        "peringatan_pemandu": model_meta["pesan_peringatan"],
        "catatan_sistem": "Alat bantu pemandu uji laboratorium, bukan pengganti uji fisik.",
        **result,
    }


@app.post("/api/optimize")
def run_bayesian_optimization(
    req: OptimizeRequest,
    user: AuthUser = Depends(require_roles("peneliti", "admin")),
) -> dict[str, Any]:
    """
    Optimasi Bayesian multiobjektif (kadar limbah kaca+EVA & stabilitas Marshall)
    dengan kendala seluruh batas AC-WC yang dimodelkan.
    """
    model_meta, bundle = load_latest_model_bundle()
    cfg = active_config()
    rv = cfg["rentang_variabel"]

    rng = np.random.default_rng(seed=42)
    eva_min, eva_max = (0.0, 0.0) if req.skema == "kering" and False else (rv["kadar_eva"]["min"], rv["kadar_eva"]["max"])

    evaluated: list[dict[str, Any]] = []
    for _ in range(req.n_sampel_acak):
        k_eva = round(float(rng.uniform(eva_min, eva_max)), 2)
        k_kaca = round(float(rng.uniform(rv["kadar_kaca"]["min"], rv["kadar_kaca"]["max"])), 2)
        k_aspal = round(float(rng.uniform(rv["kadar_aspal"]["min"], rv["kadar_aspal"]["max"])), 2)
        k_filler = round(float(rng.uniform(rv["filler"]["min"], rv["filler"]["max"])), 2)
        k_kapur = round(float(rng.uniform(rv["kapur_padam"]["min"], rv["kapur_padam"]["max"])), 2)

        pred_req = PredictRequest(
            skema=req.skema,
            kadar_eva=k_eva,
            kadar_kaca=k_kaca,
            gradasi_kaca_mm=req.gradasi_kaca_mm,
            kadar_aspal=k_aspal,
            filler=k_filler,
            kapur_padam=k_kapur,
            jenis_material="panel_surya",
        )
        res = evaluate_prediction_bundle(bundle, pred_req, cfg)
        if res["peluang_lulus_gabungan"] < req.ambang_peluang_lulus:
            continue

        marshall_mean = res["outputs"]["marshall_kg"]["prediksi"]
        marshall_sd = res["outputs"]["marshall_kg"]["sd"]
        # Skor multiobjektif eksploitasi: pemanfaatan limbah + stabilitas ternormalisasi
        limbah_norm = (k_kaca / max(1.0, rv["kadar_kaca"]["max"])) + (k_eva / max(1.0, rv["kadar_eva"]["max"]))
        stab_norm = marshall_mean / 1200.0
        exploit_score = 0.5 * limbah_norm + 0.5 * stab_norm
        # Skor eksplorasi: jumlah ketidakpastian relatif pada 6 keluaran yang tetap di atas ambang lulus
        explore_score = sum(res["outputs"][t]["sd"] for t in TARGET_NAMES)

        evaluated.append({
            "variabel_desain": {
                "kadar_eva": k_eva,
                "kadar_kaca": k_kaca,
                "gradasi_kaca_mm": req.gradasi_kaca_mm,
                "kadar_aspal": k_aspal,
                "filler": k_filler,
                "kapur_padam": k_kapur,
            },
            "prediksi": {t: res["outputs"][t]["prediksi"] for t in TARGET_NAMES},
            "sd": {t: res["outputs"][t]["sd"] for t in TARGET_NAMES},
            "peluang_lulus": res["peluang_lulus_gabungan"],
            "exploit_score": exploit_score,
            "explore_score": explore_score,
            "marshall_sd": marshall_sd,
        })

    run_id = str(uuid.uuid4())
    opt_run = {
        "id": run_id,
        "model_id": model_meta["id"],
        "model_versi": model_meta["versi"],
        "config_versi": cfg["versi"],
        "skema": req.skema,
        "ambang_peluang_lulus": req.ambang_peluang_lulus,
        "sasaran": ["maks_kadar_limbah_kaca_eva", "maks_stabilitas_marshall"],
        "dijalankan_oleh": user.nama,
        "waktu": utcnow_iso(),
    }
    STORE["opt_runs"].append(opt_run)

    exploit_picks = sorted(evaluated, key=lambda x: x["exploit_score"], reverse=True)[: req.jumlah_kandidat_eksploitasi]
    picked_keys = {json.dumps(x["variabel_desain"], sort_keys=True) for x in exploit_picks}
    remaining = [x for x in evaluated if json.dumps(x["variabel_desain"], sort_keys=True) not in picked_keys]
    explore_picks = sorted(remaining, key=lambda x: x["explore_score"], reverse=True)[: req.jumlah_kandidat_eksplorasi]

    created_candidates = []
    for kind, group in [("eksploitasi", exploit_picks), ("eksplorasi", explore_picks)]:
        for item in group:
            cand = {
                "id": f"CAND-{len(STORE['candidates']) + 1:04d}",
                "run_id": run_id,
                "skema": req.skema,
                "jenis_rekomendasi": kind,
                "variabel_desain": item["variabel_desain"],
                "prediksi": item["prediksi"],
                "sd": item["sd"],
                "peluang_lulus": item["peluang_lulus"],
                "status": "diusulkan",
                "hasil_mix_test_id": None,
                "perbandingan_prediksi_nyata": None,
            }
            STORE["candidates"].append(cand)
            created_candidates.append(cand)

    log_audit("opt_runs", run_id, "INSERT", f"Optimasi {req.skema} ambang={req.ambang_peluang_lulus}", user.nama)
    return {
        "opt_run": opt_run,
        "total_kandidat_lolos_ambang": len(evaluated),
        "kandidat_terpilih": created_candidates,
    }


@app.get("/api/candidates")
def list_candidates() -> dict[str, Any]:
    return {"opt_runs": STORE["opt_runs"], "items": STORE["candidates"]}


@app.patch("/api/candidates/{candidate_id}")
def update_candidate_status(
    candidate_id: str,
    req: CandidateStatusRequest,
    user: AuthUser = Depends(require_roles("teknisi_lab", "verifikator_lab", "peneliti", "admin")),
) -> dict[str, Any]:
    for cand in STORE["candidates"]:
        if cand["id"] == candidate_id:
            cand["status"] = req.status
            if req.hasil_mix_test_id:
                cand["hasil_mix_test_id"] = req.hasil_mix_test_id
                matched = next((m for m in STORE["mix_tests"] if m["id"] == req.hasil_mix_test_id), None)
                if matched:
                    cand["perbandingan_prediksi_nyata"] = {
                        t: {
                            "prediksi": cand["prediksi"][t],
                            "aktual": matched[t],
                            "selisih": round(float(matched[t]) - float(cand["prediksi"][t]), 3),
                        }
                        for t in TARGET_NAMES
                    }
            log_audit("candidates", candidate_id, "UPDATE", f"Status -> {req.status}", user.nama)
            return cand
    raise HTTPException(status_code=404, detail="Kandidat tidak ditemukan.")


# --- KONFIGURASI TERVERIFIKASI ADMIN ---

@app.get("/api/config")
def get_config() -> dict[str, Any]:
    return active_config()


@app.put("/api/config")
def update_config(
    req: ConfigUpdateRequest,
    user: AuthUser = Depends(require_roles("admin")),
) -> dict[str, Any]:
    for c in STORE["configs"]:
        c["aktif"] = False
    new_cfg = {
        "versi": req.versi,
        "tanggal_berlaku": str(date.today()),
        "aktif": True,
        "deskripsi": req.deskripsi or f"Pembaruan konfigurasi oleh {user.nama}",
        "tclp_pb_maks_mgl": req.tclp_pb_maks_mgl,
        "tclp_sb_maks_mgl": req.tclp_sb_maks_mgl,
        "rentang_variabel": req.rentang_variabel,
        "batas_pemeriksaan_2": req.batas_pemeriksaan_2,
        "ambang_prediksi": req.ambang_prediksi,
    }
    STORE["configs"].append(new_cfg)
    log_audit("config", req.versi, "CONFIG_CHANGE", f"Konfigurasi aktif diubah ke {req.versi}", user.nama)
    return new_cfg
