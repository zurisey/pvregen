"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Database,
  Download,
  FileUp,
  Layers,
  Play,
  Search,
  Sliders,
  Sparkles,
  X,
} from "lucide-react";
import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  API_BASE_URL,
  apiFetch,
  AuthSession,
  extractModuleIdFromQr,
  PRINSIP_KEHATI_HATIAN,
  TARGET_LABELS,
} from "@/lib/api";
import {
  CandidateItem,
  MixTestRow,
  ModelMeta,
  ModuleSummary,
  PredictionResult,
} from "@/lib/types";

type SubMenu = "prediksi" | "input" | "dataset" | "model" | "optimasi";

interface CampuranViewProps {
  session: AuthSession | null;
  modules: ModuleSummary[];
  onSelectModule: (id: string) => void;
  onOpenAllModules: () => void;
}

export default function CampuranView({
  session,
  modules,
  onSelectModule,
  onOpenAllModules,
}: CampuranViewProps) {
  const [tab, setTab] = useState<SubMenu>("prediksi");
  const [moduleSearch, setModuleSearch] = useState("");
  const [showCautionAlert, setShowCautionAlert] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [datasetRows, setDatasetRows] = useState<MixTestRow[]>([]);
  const [datasetSummary, setDatasetSummary] = useState<Record<string, number>>({});
  const [filterSkema, setFilterSkema] = useState("");
  const [filterMaterial, setFilterMaterial] = useState("");

  const [inputForm, setInputForm] = useState({
    studi_id: "STD-LAB-2026-01",
    skema: "kering" as "basah" | "kering",
    kadar_eva: 2.0,
    kadar_kaca: 10.0,
    gradasi_kaca_mm: 4.75,
    kadar_aspal: 5.5,
    filler: 5.0,
    kapur_padam: 1.5,
    jenis_material: "panel_surya" as "panel_surya" | "bukan_panel",
    sumber: "lab_sendiri" as "lab_sendiri" | "literatur",
    sitasi_atau_lab: "Lab Perkerasan Jalan BRIN",
    marshall_nilai: 1050,
    marshall_satuan: "kg" as "kg" | "kN",
    flow_mm: 3.1,
    vim_persen: 3.9,
    vma_persen: 15.6,
    vfb_persen: 75.0,
    stabilitas_sisa_persen: 91.8,
    n_benda_uji: 3,
  });

  const [models, setModels] = useState<ModelMeta[]>([]);
  const [selectedTargetChart, setSelectedTargetChart] = useState("marshall_kg");
  const [kernelType, setKernelType] = useState<"Matern" | "RBF">("Matern");
  const [training, setTraining] = useState(false);

  const [predForm, setPredForm] = useState({
    skema: "kering" as "basah" | "kering",
    kadar_eva: 2.0,
    kadar_kaca: 10.0,
    gradasi_kaca_mm: 4.75,
    kadar_aspal: 5.5,
    filler: 5.0,
    kapur_padam: 1.5,
    jenis_material: "panel_surya" as "panel_surya" | "bukan_panel",
  });
  const [predResult, setPredResult] = useState<PredictionResult | null>(null);
  const [predicting, setPredicting] = useState(false);

  const [optForm, setOptForm] = useState({
    skema: "kering" as "basah" | "kering",
    ambang_peluang_lulus: 0.65,
    gradasi_kaca_mm: 4.75,
  });
  const [candidates, setCandidates] = useState<CandidateItem[]>([]);
  const [optimizing, setOptimizing] = useState(false);

  // Tampilkan alert prinsip kehati-hatian sekali per sesi tab agar halaman tetap bersih
  useEffect(() => {
    if (typeof window === "undefined") return;
    const seen = window.sessionStorage.getItem("pvregen_caution_alert_seen");
    if (!seen) {
      setShowCautionAlert(true);
    }
  }, []);

  function dismissCautionAlert() {
    setShowCautionAlert(false);
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem("pvregen_caution_alert_seen", "1");
    }
  }

  const fetchDataset = useCallback(async () => {
    try {
      const p = new URLSearchParams();
      if (filterSkema) p.set("skema", filterSkema);
      if (filterMaterial) p.set("jenis_material", filterMaterial);
      const data = await apiFetch<{ ringkasan: Record<string, number>; items: MixTestRow[] }>(
        `/api/dataset?${p.toString()}`
      );
      setDatasetSummary(data.ringkasan);
      setDatasetRows(data.items);
    } catch {
      // Abaikan jika backend belum aktif
    }
  }, [filterSkema, filterMaterial]);

  const fetchModels = useCallback(async () => {
    try {
      const data = await apiFetch<{ items: ModelMeta[] }>("/api/models");
      setModels(data.items);
    } catch {
      // Abaikan
    }
  }, []);

  const fetchCandidates = useCallback(async () => {
    try {
      const data = await apiFetch<{ items: CandidateItem[] }>("/api/candidates");
      setCandidates(data.items);
    } catch {
      // Abaikan
    }
  }, []);

  useEffect(() => {
    fetchDataset();
    fetchModels();
    fetchCandidates();
  }, [fetchDataset, fetchModels, fetchCandidates]);

  async function handleSubmitMix(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await apiFetch<MixTestRow>("/api/mix-tests", {
        method: "POST",
        body: JSON.stringify(inputForm),
      });
      setInfoMsg(`Data uji ${res.id} tersimpan (${res.status_verifikasi}).`);
      await fetchDataset();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menyimpan data uji");
    }
  }

  async function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setInfoMsg(null);
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await apiFetch<{ berhasil: number; gagal: Array<{ baris: number; galat: string }> }>(
        "/api/mix-tests/import",
        { method: "POST", body: fd }
      );
      setInfoMsg(`Import CSV selesai: ${res.berhasil} berhasil, ${res.gagal.length} gagal.`);
      await fetchDataset();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal mengunggah CSV");
    }
  }

  async function handleVerify(id: string, keputusan: "terverifikasi" | "ditolak") {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/mix-tests/${id}/verify`, {
        method: "PATCH",
        body: JSON.stringify({ keputusan }),
      });
      await fetchDataset();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal verifikasi");
    }
  }

  async function handleTrainModel() {
    setErrorMsg(null);
    setInfoMsg(null);
    setTraining(true);
    try {
      const res = await apiFetch<ModelMeta>("/api/models/train", {
        method: "POST",
        body: JSON.stringify({ kernel_type: kernelType, n_restarts_optimizer: 2 }),
      });
      setInfoMsg(`Model ${res.versi} selesai dilatih dari ${res.jumlah_data} data terverifikasi.`);
      await fetchModels();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal melatih model");
    } finally {
      setTraining(false);
    }
  }

  async function handlePredict(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setPredicting(true);
    try {
      const res = await apiFetch<PredictionResult>("/api/predict", {
        method: "POST",
        body: JSON.stringify(predForm),
      });
      setPredResult(res);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menjalankan prediksi");
    } finally {
      setPredicting(false);
    }
  }

  async function handleOptimize(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setOptimizing(true);
    try {
      const res = await apiFetch<{ total_kandidat_lolos_ambang: number; kandidat_terpilih: CandidateItem[] }>(
        "/api/optimize",
        { method: "POST", body: JSON.stringify(optForm) }
      );
      setInfoMsg(
        `Optimasi selesai: ${res.total_kandidat_lolos_ambang} titik memenuhi ambang; ${res.kandidat_terpilih.length} kandidat diusulkan.`
      );
      await fetchCandidates();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menjalankan optimasi");
    } finally {
      setOptimizing(false);
    }
  }

  async function handleCandidateStatus(id: string, status: CandidateItem["status"]) {
    try {
      await apiFetch(`/api/candidates/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await fetchCandidates();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal ubah status kandidat");
    }
  }

  const latestModel = models.length > 0 ? models[models.length - 1] : null;
  const canVerify = Boolean(session && ["verifikator_lab", "admin"].includes(session.peran));
  const canTrainOrOpt = Boolean(session && ["peneliti", "admin"].includes(session.peran));
  const filteredModules = modules.filter((m) =>
    !moduleSearch.trim()
      ? true
      : m.id.toLowerCase().includes(moduleSearch.trim().toLowerCase()) ||
        m.status_saat_ini.toLowerCase().includes(moduleSearch.trim().toLowerCase())
  );
  const previewModules = filteredModules.slice(0, 3);

  const submenus: Array<{ id: SubMenu; label: string; icon: React.ReactNode }> = [
    { id: "prediksi", label: "Prediksi Mutu", icon: <BarChart3 className="h-3.5 w-3.5" /> },
    { id: "input", label: "Input Uji", icon: <FileUp className="h-3.5 w-3.5" /> },
    { id: "dataset", label: "Dataset", icon: <Database className="h-3.5 w-3.5" /> },
    { id: "model", label: "Model GPR", icon: <Cpu className="h-3.5 w-3.5" /> },
    { id: "optimasi", label: "Optimasi", icon: <Sparkles className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="space-y-4">
      {/* Alert Pop-up Prinsip Kehati-hatian (Menggantikan banner statis) */}
      {showCautionAlert && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#6C584C]/60 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-lg border border-[#A98467]/50 bg-[#F0EAD2] p-5 text-[#6C584C] shadow-2xl space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#ADC178] text-[#6C584C]">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <h2 className="text-sm font-extrabold">Peringatan Prinsip Kehati-hatian</h2>
              </div>
              <button
                type="button"
                onClick={dismissCautionAlert}
                aria-label="Tutup peringatan"
                className="rounded-md p-1 text-[#6C584C] hover:bg-[#DDE5B6]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 rounded-md border border-[#ADC178] bg-[#DDE5B6]/70 p-3 text-xs leading-relaxed">
              <p>{PRINSIP_KEHATI_HATIAN.alatBantu}</p>
              <p>{PRINSIP_KEHATI_HATIAN.nonKlaimKarbon}</p>
            </div>
            <button
              type="button"
              onClick={dismissCautionAlert}
              className="w-full rounded-md bg-[#6C584C] py-2.5 text-xs font-extrabold text-[#F0EAD2] hover:bg-[#57463c]"
            >
              Saya Mengerti
            </button>
          </div>
        </div>
      )}

      {/* Ringkasan Daftar Modul Panel Surya + Search di Luar + Tombol Lainnya */}
      <section className="rounded-lg border border-[#A98467]/30 bg-white/85 p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#6C584C]" />
            <div>
              <h2 className="text-sm font-extrabold text-[#6C584C]">Daftar Modul Panel Surya</h2>
              <p className="text-[11px] text-[#A98467]">Ketuk kartu untuk melihat paspor &amp; status TCLP</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAllModules}
            className="inline-flex items-center gap-1 rounded-md bg-[#DDE5B6] px-3 py-1.5 text-xs font-bold text-[#6C584C] border border-[#ADC178] hover:bg-[#ADC178]/70"
          >
            Lainnya ({modules.length})
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Search Bar di Luar Kartu Daftar Modul */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const targetId = extractModuleIdFromQr(moduleSearch);
            if (targetId) onSelectModule(targetId);
          }}
          className="flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#A98467]" />
            <input
              type="text"
              value={moduleSearch}
              onChange={(e) => setModuleSearch(e.target.value)}
              placeholder="Cari ID Modul (mis. PV-2026-1847)..."
              className="min-h-9 w-full rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/60 pl-9 pr-3 text-xs font-semibold text-[#6C584C] placeholder:text-[#A98467]"
            />
          </div>
          <button
            type="submit"
            disabled={!moduleSearch.trim()}
            className="min-h-9 rounded-md bg-[#6C584C] px-4 text-xs font-extrabold text-[#F0EAD2] hover:bg-[#57463c] disabled:opacity-40"
          >
            Cari
          </button>
        </form>

        {previewModules.length > 0 ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {previewModules.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectModule(m.id)}
                className="flex flex-col rounded-md border border-[#A98467]/25 bg-[#F0EAD2]/60 p-3 text-left transition hover:border-[#6C584C] hover:bg-[#DDE5B6]/50"
              >
                <div className="flex w-full items-center justify-between">
                  <span className="text-xs font-extrabold text-[#6C584C]">{m.id}</span>
                  <span className="rounded bg-[#DDE5B6] px-2 py-0.5 text-[10px] font-bold text-[#6C584C]">
                    {m.tahun_pasang}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-[#6C584C]/80 truncate w-full">{m.status_saat_ini}</div>
                <div className="mt-1 text-[11px]">
                  Pemeriksaan 1:{" "}
                  <strong
                    className={
                      m.status_pemeriksaan_1 === "lulus"
                        ? "text-emerald-800"
                        : m.status_pemeriksaan_1 === "gagal"
                        ? "text-red-700"
                        : "text-[#A98467]"
                    }
                  >
                    {m.status_pemeriksaan_1}
                  </strong>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="rounded-md border border-dashed border-[#A98467]/50 p-3 text-center text-xs text-[#A98467]">
            Tidak ada modul yang cocok di daftar pratinjau. Tekan <strong>Cari</strong> untuk membuka/mendaftarkan ID tersebut.
          </div>
        )}
      </section>

      {/* Header Submenu Perancangan Campuran (GPR) */}
      <section className="rounded-lg border border-[#A98467]/30 bg-white/85 p-4 shadow-sm space-y-3">
        <div>
          <h1 className="text-base font-extrabold text-[#6C584C]">
            Perancangan Campuran Aspal (Regresi GPR) &amp; Prediksi Mutu
          </h1>
          <p className="text-xs text-[#A98467]">
            Memandu pemilihan komposisi uji Indonesian Green Asphalt (AC-WC).
          </p>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {submenus.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-bold transition ${
                tab === item.id
                  ? "bg-[#6C584C] text-[#F0EAD2]"
                  : "border border-[#A98467]/30 bg-[#F0EAD2] text-[#6C584C] hover:bg-[#DDE5B6]"
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {errorMsg && (
        <div className="rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-900">{errorMsg}</div>
      )}
      {infoMsg && (
        <div className="rounded-md border border-[#ADC178] bg-[#DDE5B6] p-3 text-xs text-[#6C584C] font-semibold">
          {infoMsg}
        </div>
      )}

      {/* SUBMENU: PREDIKSI MUTU & PELUANG LULUS */}
      {tab === "prediksi" && (
        <section className="rounded-lg border border-[#A98467]/30 bg-white/90 p-4 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[#6C584C]" />
            <h2 className="text-sm font-extrabold text-[#6C584C]">
              Prediksi Mutu Campuran &amp; Peluang Lulus Pemeriksaan 2
            </h2>
          </div>

          <form onSubmit={handlePredict} className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
            <div>
              <label className="mb-1 block font-bold">Skema</label>
              <select
                value={predForm.skema}
                onChange={(e) => setPredForm({ ...predForm, skema: e.target.value as "basah" | "kering" })}
                className="w-full rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-2.5 py-2"
              >
                <option value="kering">Kering (Pen 60/70)</option>
                <option value="basah">Basah (Aspal Polimer)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-bold">Kadar EVA (%)</label>
              <input
                type="number"
                step="0.1"
                value={predForm.kadar_eva}
                onChange={(e) => setPredForm({ ...predForm, kadar_eva: Number(e.target.value) })}
                className="w-full rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-2.5 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold">Kadar Kaca (%)</label>
              <input
                type="number"
                step="0.1"
                value={predForm.kadar_kaca}
                onChange={(e) => setPredForm({ ...predForm, kadar_kaca: Number(e.target.value) })}
                className="w-full rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-2.5 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold">Kadar Aspal (%)</label>
              <input
                type="number"
                step="0.1"
                value={predForm.kadar_aspal}
                onChange={(e) => setPredForm({ ...predForm, kadar_aspal: Number(e.target.value) })}
                className="w-full rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-2.5 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold">Gradasi Kaca (mm)</label>
              <input
                type="number"
                step="0.01"
                value={predForm.gradasi_kaca_mm}
                onChange={(e) => setPredForm({ ...predForm, gradasi_kaca_mm: Number(e.target.value) })}
                className="w-full rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-2.5 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold">Filler (%)</label>
              <input
                type="number"
                step="0.1"
                value={predForm.filler}
                onChange={(e) => setPredForm({ ...predForm, filler: Number(e.target.value) })}
                className="w-full rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-2.5 py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-bold">Kapur Padam (%)</label>
              <input
                type="number"
                step="0.1"
                value={predForm.kapur_padam}
                onChange={(e) => setPredForm({ ...predForm, kapur_padam: Number(e.target.value) })}
                className="w-full rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-2.5 py-2"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={predicting}
                className="w-full min-h-10 rounded-md bg-[#6C584C] py-2 text-xs font-extrabold text-[#F0EAD2] hover:bg-[#57463c] disabled:opacity-50"
              >
                {predicting ? "Menghitung..." : "Hitung Prediksi"}
              </button>
            </div>
          </form>

          {predResult && (
            <div className="space-y-3 border-t border-[#F0EAD2] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[#6C584C] p-3.5 text-[#F0EAD2]">
                <div>
                  <div className="text-[11px] text-[#DDE5B6]">
                    Model: <strong>{predResult.model_versi}</strong> · Config:{" "}
                    <strong>{predResult.config_versi}</strong>
                  </div>
                  <div className="text-sm font-extrabold">
                    Indikasi: <span className="uppercase text-[#ADC178]">{predResult.kategori}</span> (Peluang Gabungan:{" "}
                    {Math.round(predResult.peluang_lulus_gabungan * 100)}%)
                  </div>
                </div>
                <span className="rounded bg-[#ADC178] px-2.5 py-1 text-[10px] font-extrabold text-[#6C584C]">
                  Bukan Pengganti Uji Lab
                </span>
              </div>

              <div className="rounded-md border border-[#ADC178] bg-[#DDE5B6] p-3 text-xs text-[#6C584C]">
                <strong>Pemandu:</strong> {predResult.peringatan_pemandu}
              </div>

              {predResult.ekstrapolasi.length > 0 && (
                <div className="rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-900">
                  <strong>Peringatan Ekstrapolasi:</strong> {predResult.ekstrapolasi.join("; ")}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {Object.entries(predResult.outputs).map(([key, out]) => (
                  <div key={key} className="rounded-md border border-[#A98467]/30 bg-[#F0EAD2]/50 p-3 text-xs">
                    <div className="font-extrabold text-[#6C584C]">{TARGET_LABELS[key]?.label || key}</div>
                    <div className="mt-1 text-base font-extrabold text-[#6C584C]">
                      {out.prediksi} ± {out.sd} <span className="text-xs font-normal text-[#A98467]">{out.satuan}</span>
                    </div>
                    <div className="text-[11px] text-[#A98467]">
                      CI 95%: [{out.ci95[0]}, {out.ci95[1]}]
                    </div>
                    <div className="mt-1 text-[11px]">
                      Peluang lulus: <strong>{Math.round(out.peluang_lulus * 100)}%</strong>
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-md border border-[#A98467]/30 bg-[#F0EAD2] p-3 text-[11px] text-[#6C584C]">
                {predResult.catatan_tidak_dimodelkan}
              </div>
            </div>
          )}
        </section>
      )}

      {/* SUBMENU: INPUT UJI */}
      {tab === "input" && (
        <section className="rounded-lg border border-[#A98467]/30 bg-white/90 p-4 shadow-sm space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-extrabold">Input Hasil Uji Laboratorium</h2>
              <p className="text-xs text-[#A98467]">Minimal 3 benda uji; konversi kN → kg (×101,97) otomatis.</p>
            </div>
            <div className="flex gap-2">
              <a
                href={`${API_BASE_URL}/api/mix-tests/template-csv`}
                className="inline-flex items-center gap-1 rounded-md border border-[#A98467]/40 bg-[#F0EAD2] px-3 py-1.5 text-xs font-bold"
              >
                <Download className="h-3.5 w-3.5" /> Template CSV
              </a>
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-[#6C584C] px-3 py-1.5 text-xs font-bold text-[#F0EAD2]">
                <FileUp className="h-3.5 w-3.5" /> Unggah CSV
                <input type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" />
              </label>
            </div>
          </div>

          <form onSubmit={handleSubmitMix} className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
            <input
              type="text"
              required
              value={inputForm.studi_id}
              onChange={(e) => setInputForm({ ...inputForm, studi_id: e.target.value })}
              placeholder="ID Studi"
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            />
            <select
              value={inputForm.skema}
              onChange={(e) => setInputForm({ ...inputForm, skema: e.target.value as "basah" | "kering" })}
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            >
              <option value="kering">Skema Kering</option>
              <option value="basah">Skema Basah</option>
            </select>
            <select
              value={inputForm.jenis_material}
              onChange={(e) =>
                setInputForm({ ...inputForm, jenis_material: e.target.value as "panel_surya" | "bukan_panel" })
              }
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            >
              <option value="panel_surya">Panel Surya</option>
              <option value="bukan_panel">Bukan Panel (Literatur)</option>
            </select>
            <input
              type="number"
              step="0.1"
              value={inputForm.kadar_eva}
              onChange={(e) => setInputForm({ ...inputForm, kadar_eva: Number(e.target.value) })}
              placeholder="Kadar EVA (%)"
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            />
            <input
              type="number"
              step="0.1"
              value={inputForm.kadar_kaca}
              onChange={(e) => setInputForm({ ...inputForm, kadar_kaca: Number(e.target.value) })}
              placeholder="Kadar Kaca (%)"
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            />
            <input
              type="number"
              step="0.1"
              value={inputForm.kadar_aspal}
              onChange={(e) => setInputForm({ ...inputForm, kadar_aspal: Number(e.target.value) })}
              placeholder="Kadar Aspal (%)"
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            />
            <div className="flex gap-1">
              <input
                type="number"
                step="0.1"
                value={inputForm.marshall_nilai}
                onChange={(e) => setInputForm({ ...inputForm, marshall_nilai: Number(e.target.value) })}
                placeholder="Marshall"
                className="w-full rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
              />
              <select
                value={inputForm.marshall_satuan}
                onChange={(e) => setInputForm({ ...inputForm, marshall_satuan: e.target.value as "kg" | "kN" })}
                className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-2 py-2"
              >
                <option value="kg">kg</option>
                <option value="kN">kN</option>
              </select>
            </div>
            <input
              type="number"
              step="0.1"
              value={inputForm.flow_mm}
              onChange={(e) => setInputForm({ ...inputForm, flow_mm: Number(e.target.value) })}
              placeholder="Flow (mm)"
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            />
            <input
              type="number"
              step="0.1"
              value={inputForm.vim_persen}
              onChange={(e) => setInputForm({ ...inputForm, vim_persen: Number(e.target.value) })}
              placeholder="VIM (%)"
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            />
            <input
              type="number"
              step="0.1"
              value={inputForm.vma_persen}
              onChange={(e) => setInputForm({ ...inputForm, vma_persen: Number(e.target.value) })}
              placeholder="VMA (%)"
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            />
            <input
              type="number"
              step="0.1"
              value={inputForm.vfb_persen}
              onChange={(e) => setInputForm({ ...inputForm, vfb_persen: Number(e.target.value) })}
              placeholder="VFB (%)"
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            />
            <input
              type="number"
              step="0.1"
              value={inputForm.stabilitas_sisa_persen}
              onChange={(e) => setInputForm({ ...inputForm, stabilitas_sisa_persen: Number(e.target.value) })}
              placeholder="Stabilitas Sisa (%)"
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            />
            <input
              type="number"
              min={1}
              value={inputForm.n_benda_uji}
              onChange={(e) => setInputForm({ ...inputForm, n_benda_uji: Number(e.target.value) })}
              placeholder="Jumlah Benda Uji (min 3)"
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            />
            <input
              type="text"
              value={inputForm.sitasi_atau_lab}
              onChange={(e) => setInputForm({ ...inputForm, sitasi_atau_lab: e.target.value })}
              placeholder="Lab / Sitasi"
              className="sm:col-span-2 rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            />
            <div className="sm:col-span-3 flex justify-end">
              <button
                type="submit"
                className="rounded-md bg-[#6C584C] px-5 py-2.5 text-xs font-extrabold text-[#F0EAD2]"
              >
                Simpan &amp; Ajukan Verifikasi
              </button>
            </div>
          </form>
        </section>
      )}

      {/* SUBMENU: DATASET */}
      {tab === "dataset" && (
        <section className="rounded-lg border border-[#A98467]/30 bg-white/90 p-4 shadow-sm space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
            <div className="rounded-md bg-[#F0EAD2] p-3 border border-[#A98467]/30">
              <div className="text-[#A98467]">Terverifikasi</div>
              <div className="text-lg font-extrabold">{datasetSummary.terverifikasi ?? 0}</div>
            </div>
            <div className="rounded-md bg-[#DDE5B6] p-3 border border-[#ADC178]">
              <div className="text-[#6C584C]">Panel Surya</div>
              <div className="text-lg font-extrabold">{datasetSummary.terverifikasi_panel_surya ?? 0}</div>
            </div>
            <div className="rounded-md bg-[#F0EAD2] p-3 border border-[#A98467]/30">
              <div className="text-[#A98467]">Literatur</div>
              <div className="text-lg font-extrabold">{datasetSummary.terverifikasi_literatur ?? 0}</div>
            </div>
            <div className="rounded-md bg-[#F0EAD2] p-3 border border-[#A98467]/30">
              <div className="text-[#A98467]">Lab Sendiri</div>
              <div className="text-lg font-extrabold">{datasetSummary.terverifikasi_lab_sendiri ?? 0}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex gap-2">
              <select
                value={filterSkema}
                onChange={(e) => setFilterSkema(e.target.value)}
                className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-2.5 py-1.5"
              >
                <option value="">Semua Skema</option>
                <option value="kering">Kering</option>
                <option value="basah">Basah</option>
              </select>
              <select
                value={filterMaterial}
                onChange={(e) => setFilterMaterial(e.target.value)}
                className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-2.5 py-1.5"
              >
                <option value="">Semua Material</option>
                <option value="panel_surya">Panel Surya</option>
                <option value="bukan_panel">Bukan Panel</option>
              </select>
            </div>
            <a
              href={`${API_BASE_URL}/api/dataset?format=csv`}
              className="inline-flex items-center gap-1 rounded-md border border-[#A98467]/40 bg-[#F0EAD2] px-3 py-1.5 font-bold"
            >
              <Download className="h-3.5 w-3.5" /> Ekspor CSV
            </a>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#A98467]/30 bg-[#F0EAD2]">
                  <th className="p-2">ID / Studi</th>
                  <th className="p-2">Skema &amp; Material</th>
                  <th className="p-2">EVA / Kaca</th>
                  <th className="p-2">Marshall</th>
                  <th className="p-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {datasetRows.map((row) => (
                  <tr key={row.id} className="border-b border-[#F0EAD2]">
                    <td className="p-2">
                      <div className="font-bold">{row.id}</div>
                      <div className="text-[10px] text-[#A98467]">{row.studi_id}</div>
                    </td>
                    <td className="p-2">
                      <div>{row.skema}</div>
                      <div className="text-[10px] text-[#A98467]">{row.jenis_material}</div>
                    </td>
                    <td className="p-2">
                      {row.kadar_eva}% / {row.kadar_kaca}%
                    </td>
                    <td className="p-2 font-bold">{row.marshall_kg} kg</td>
                    <td className="p-2">
                      <span className="rounded bg-[#DDE5B6] px-2 py-0.5 text-[10px] font-bold">
                        {row.status_verifikasi}
                      </span>
                      {canVerify && row.status_verifikasi !== "terverifikasi" && (
                        <div className="mt-1 flex gap-1">
                          <button
                            type="button"
                            onClick={() => handleVerify(row.id, "terverifikasi")}
                            className="rounded bg-[#ADC178] px-1.5 py-0.5 text-[10px] font-bold"
                          >
                            Setujui
                          </button>
                          <button
                            type="button"
                            onClick={() => handleVerify(row.id, "ditolak")}
                            className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] text-white"
                          >
                            Tolak
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* SUBMENU: MODEL GPR */}
      {tab === "model" && (
        <section className="rounded-lg border border-[#A98467]/30 bg-white/90 p-4 shadow-sm space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-extrabold">Pelatihan &amp; Evaluasi Nested CV (GPR)</h2>
              <p className="text-xs text-[#A98467]">GroupKFold berdasarkan ID studi.</p>
            </div>
            <div className="flex gap-2">
              <select
                value={kernelType}
                onChange={(e) => setKernelType(e.target.value as "Matern" | "RBF")}
                className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-2.5 py-2 text-xs"
              >
                <option value="Matern">Matérn 2.5 ARD</option>
                <option value="RBF">RBF ARD</option>
              </select>
              <button
                type="button"
                disabled={training || !canTrainOrOpt}
                onClick={handleTrainModel}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#6C584C] px-4 py-2 text-xs font-extrabold text-[#F0EAD2] disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {training ? "Melatih..." : "Latih Ulang"}
              </button>
            </div>
          </div>

          {!canTrainOrOpt && (
            <div className="rounded-md bg-[#F0EAD2] p-2.5 text-xs">
              Masuk sebagai <strong>Peneliti</strong> atau <strong>Admin</strong> di menu Profile untuk melatih model.
            </div>
          )}

          {latestModel ? (
            <div className="space-y-3">
              {latestModel.peringatan_pemandu && (
                <div className="rounded-md border border-[#ADC178] bg-[#DDE5B6] p-3 text-xs">
                  <strong>Peringatan Model:</strong> {latestModel.pesan_peringatan}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
                {Object.entries(latestModel.metrik).map(([tKey, m]) => (
                  <button
                    key={tKey}
                    type="button"
                    onClick={() => setSelectedTargetChart(tKey)}
                    className={`rounded-md border p-3 text-left ${
                      selectedTargetChart === tKey
                        ? "border-[#6C584C] bg-[#DDE5B6]/60"
                        : "border-[#A98467]/30 bg-[#F0EAD2]/40"
                    }`}
                  >
                    <div className="font-extrabold">{TARGET_LABELS[tKey]?.label || tKey}</div>
                    <div className="mt-1 text-[11px]">
                      R²: <strong>{m.keseluruhan?.r2 ?? "-"}</strong> · RMSE: <strong>{m.keseluruhan?.rmse ?? "-"}</strong>
                    </div>
                    <div className="text-[11px] text-[#A98467]">
                      MAE: {m.keseluruhan?.mae ?? "-"} · CI95:{" "}
                      {m.keseluruhan ? `${Math.round(m.keseluruhan.cakupan_ci95 * 100)}%` : "-"}
                    </div>
                  </button>
                ))}
              </div>

              {latestModel.metrik[selectedTargetChart] && (
                <div className="rounded-md border border-[#A98467]/30 p-3">
                  <div className="mb-2 text-xs font-extrabold">
                    Actual vs Predicted ({TARGET_LABELS[selectedTargetChart]?.label}) — {latestModel.versi}
                  </div>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ScatterChart margin={{ top: 10, right: 16, bottom: 10, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#DDE5B6" />
                        <XAxis type="number" dataKey="actual" name="Aktual" tick={{ fontSize: 11, fill: "#6C584C" }} />
                        <YAxis type="number" dataKey="predicted" name="Prediksi" tick={{ fontSize: 11, fill: "#6C584C" }} />
                        <Tooltip cursor={{ strokeDasharray: "3 3" }} />
                        <Scatter
                          name="Data Uji"
                          data={latestModel.metrik[selectedTargetChart].actual_vs_predicted}
                          fill="#6C584C"
                        />
                      </ScatterChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-md border border-dashed border-[#A98467] p-6 text-center text-xs text-[#A98467]">
              Belum ada model GPR terlatih. Klik <strong>Latih Ulang</strong> sebagai Peneliti/Admin.
            </div>
          )}
        </section>
      )}

      {/* SUBMENU: OPTIMASI BAYESIAN */}
      {tab === "optimasi" && (
        <section className="rounded-lg border border-[#A98467]/30 bg-white/90 p-4 shadow-sm space-y-4">
          <div>
            <h2 className="text-sm font-extrabold">Optimasi Bayesian Multiobjektif</h2>
            <p className="text-xs text-[#A98467]">
              Memaksimalkan kadar limbah (kaca + EVA) &amp; stabilitas di atas ambang peluang lulus wajib.
            </p>
          </div>

          <form onSubmit={handleOptimize} className="grid grid-cols-1 gap-3 sm:grid-cols-4 text-xs">
            <select
              value={optForm.skema}
              onChange={(e) => setOptForm({ ...optForm, skema: e.target.value as "basah" | "kering" })}
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            >
              <option value="kering">Skema Kering</option>
              <option value="basah">Skema Basah</option>
            </select>
            <input
              type="number"
              step="0.05"
              min={0.1}
              max={0.99}
              required
              value={optForm.ambang_peluang_lulus}
              onChange={(e) => setOptForm({ ...optForm, ambang_peluang_lulus: Number(e.target.value) })}
              placeholder="Ambang peluang lulus"
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            />
            <input
              type="number"
              step="0.01"
              value={optForm.gradasi_kaca_mm}
              onChange={(e) => setOptForm({ ...optForm, gradasi_kaca_mm: Number(e.target.value) })}
              placeholder="Gradasi (mm)"
              className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-3 py-2"
            />
            <button
              type="submit"
              disabled={optimizing || !canTrainOrOpt}
              className="rounded-md bg-[#6C584C] py-2 font-extrabold text-[#F0EAD2] disabled:opacity-50"
            >
              {optimizing ? "Mengoptimasi..." : "Jalankan Optimasi"}
            </button>
          </form>

          <div className="space-y-2">
            {candidates.map((c) => (
              <div key={c.id} className="rounded-md border border-[#A98467]/30 bg-[#F0EAD2]/50 p-3 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold">{c.id}</span>
                    <span className="rounded bg-[#ADC178] px-2 py-0.5 text-[10px] font-bold">
                      {c.jenis_rekomendasi}
                    </span>
                    <span>
                      Peluang: <strong>{Math.round(c.peluang_lulus * 100)}%</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-[#DDE5B6] px-2 py-0.5 text-[10px] font-bold">{c.status}</span>
                    {session && c.status === "diusulkan" && (
                      <button
                        type="button"
                        onClick={() => handleCandidateStatus(c.id, "sedang_diuji")}
                        className="rounded bg-[#6C584C] px-2 py-1 text-[10px] font-bold text-[#F0EAD2]"
                      >
                        Uji di Lab
                      </button>
                    )}
                    {session && c.status === "sedang_diuji" && (
                      <button
                        type="button"
                        onClick={() => handleCandidateStatus(c.id, "hasil_dimasukkan")}
                        className="inline-flex items-center gap-1 rounded bg-[#ADC178] px-2 py-1 text-[10px] font-bold"
                      >
                        <CheckCircle2 className="h-3 w-3" /> Selesai
                      </button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 bg-white/80 rounded p-2">
                  <div>EVA: <strong>{c.variabel_desain.kadar_eva}%</strong></div>
                  <div>Kaca: <strong>{c.variabel_desain.kadar_kaca}%</strong></div>
                  <div>Aspal: <strong>{c.variabel_desain.kadar_aspal}%</strong></div>
                  <div>Marshall: <strong>{c.prediksi.marshall_kg} ± {c.sd.marshall_kg} kg</strong></div>
                  <div>Stab. Sisa: <strong>{c.prediksi.stabilitas_sisa_persen}%</strong></div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
