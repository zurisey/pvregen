"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  FlaskConical,
  History,
  Layers,
  PlusCircle,
  QrCode,
  ShieldAlert,
  X,
  XCircle,
} from "lucide-react";
import {
  API_BASE_URL,
  apiFetch,
  AuthSession,
  KONDISI_FISIK_LABELS,
  PRINSIP_KEHATI_HATIAN,
  STATUS_ALUR_ORDER,
} from "@/lib/api";
import { PassportData } from "@/lib/types";

interface PasporOverlayProps {
  open: boolean;
  loading: boolean;
  passport: PassportData | null;
  notFoundId: string | null;
  errorMsg: string | null;
  session: AuthSession | null;
  initialRegisterMode?: boolean;
  onClose: () => void;
  onReloadPassport: (id: string) => Promise<void>;
  onModulesChanged: () => Promise<void>;
}

export default function PasporOverlay({
  open,
  loading,
  passport,
  notFoundId,
  errorMsg,
  session,
  initialRegisterMode = false,
  onClose,
  onReloadPassport,
  onModulesChanged,
}: PasporOverlayProps) {
  const [activeAction, setActiveAction] = useState<"none" | "register" | "tclp" | "status">(
    initialRegisterMode ? "register" : "none"
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [regForm, setRegForm] = useState({
    id: "",
    jenis_modul: "c-Si",
    tahun_pasang: 2018,
    kondisi_fisik: "rusak_laminasi",
    pemilik_atau_plts: "",
    lokasi_asal: "",
    batch_id: "BATCH-2026-KACA-01",
  });
  const [tclpForm, setTclpForm] = useState({
    material: "kaca",
    pb_mgl: 0.15,
    sb_mgl: 0.2,
    lab: "Lab Lingkungan Terakreditasi",
  });
  const [statusForm, setStatusForm] = useState({
    status: "pembongkaran",
    catatan: "",
  });

  React.useEffect(() => {
    if (open && initialRegisterMode) {
      setActiveAction("register");
    } else if (!open) {
      setActiveAction("none");
    }
  }, [open, initialRegisterMode]);

  if (!open) return null;

  const canRegister = Boolean(session && session.peran !== "publik");
  const canTclp = Boolean(session && ["teknisi_lab", "verifikator_lab", "admin"].includes(session.peran));

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    try {
      const targetId = regForm.id.trim() || notFoundId || "";
      const created = await apiFetch<{ id: string }>("/api/modules", {
        method: "POST",
        body: JSON.stringify({
          ...regForm,
          id: targetId || undefined,
          batch_id: regForm.batch_id.trim() || undefined,
        }),
      });
      setActiveAction("none");
      await onModulesChanged();
      await onReloadPassport(created.id);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Gagal mendaftarkan modul");
    }
  }

  async function handleSubmitTclp(e: React.FormEvent) {
    e.preventDefault();
    if (!passport) return;
    setActionError(null);
    try {
      await apiFetch("/api/leach-tests", {
        method: "POST",
        body: JSON.stringify({
          module_id: passport.identitas.id,
          batch_id: passport.kelompok_batch?.batch_id || undefined,
          ...tclpForm,
        }),
      });
      setActiveAction("none");
      await onModulesChanged();
      await onReloadPassport(passport.identitas.id);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Gagal menyimpan uji TCLP");
    }
  }

  async function handleUpdateStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!passport) return;
    setActionError(null);
    try {
      await apiFetch(`/api/modules/${encodeURIComponent(passport.identitas.id)}/status`, {
        method: "POST",
        body: JSON.stringify(statusForm),
      });
      setActiveAction("none");
      await onModulesChanged();
      await onReloadPassport(passport.identitas.id);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : "Gagal memperbarui status");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#6C584C]/60 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-lg bg-[#F0EAD2] text-[#6C584C] shadow-2xl border border-[#A98467]/40 sm:rounded-lg">
        {/* Header Overlapping Sheet dengan Tombol Silang (X) di Atas */}
        <div className="flex items-center justify-between border-b border-[#A98467]/30 bg-[#DDE5B6] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-[#6C584C]" />
            <div>
              <h2 className="text-sm font-extrabold text-[#6C584C]">Paspor Material Digital</h2>
              <p className="text-[11px] text-[#6C584C]/75">
                {passport ? `ID Modul: ${passport.identitas.id}` : "Hasil Pemindaian / Pencarian"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveAction("none");
              onClose();
            }}
            aria-label="Tutup paspor"
            className="flex h-8 w-8 items-center justify-center rounded-md bg-[#6C584C] text-[#F0EAD2] transition hover:bg-[#57463c]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Konten Scrollable */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {loading && (
            <div className="rounded-md bg-white/80 p-6 text-center text-sm font-semibold text-[#6C584C]">
              Memuat data paspor modul...
            </div>
          )}

          {(errorMsg || actionError) && (
            <div className="rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-900">
              {errorMsg || actionError}
            </div>
          )}

          {notFoundId && !loading && (
            <div className="rounded-md border border-[#A98467] bg-white/90 p-4 space-y-3">
              <div className="text-sm font-bold text-[#6C584C]">
                Modul <span className="underline">{notFoundId}</span> tidak ditemukan.
              </div>
              <p className="text-xs text-[#6C584C]/80">
                Pastikan QR atau ID modul sudah benar. Jika ini modul baru dari PLTS/mitra, daftarkan ke sistem.
              </p>
              {canRegister ? (
                <button
                  type="button"
                  onClick={() => {
                    setRegForm((prev) => ({ ...prev, id: notFoundId }));
                    setActiveAction("register");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#6C584C] px-4 py-2 text-xs font-bold text-[#F0EAD2]"
                >
                  <PlusCircle className="h-4 w-4" /> Daftarkan Modul ({notFoundId})
                </button>
              ) : (
                <p className="text-xs font-semibold text-[#A98467]">
                  Masuk lewat menu Profile (Pengumpul / Teknisi / Admin) untuk mendaftarkan modul baru.
                </p>
              )}
            </div>
          )}

          {activeAction === "register" && canRegister && (
            <form onSubmit={handleRegister} className="rounded-md border border-[#ADC178] bg-white p-4 space-y-3 text-xs">
              <div className="font-extrabold text-sm text-[#6C584C]">Registrasi Modul Baru</div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  value={regForm.id}
                  onChange={(e) => setRegForm({ ...regForm, id: e.target.value })}
                  placeholder="ID Modul (mis. PV-2026-1850)"
                  className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/40 px-3 py-2"
                />
                <input
                  type="number"
                  value={regForm.tahun_pasang}
                  onChange={(e) => setRegForm({ ...regForm, tahun_pasang: Number(e.target.value) })}
                  placeholder="Tahun pasang"
                  className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/40 px-3 py-2"
                />
                <select
                  value={regForm.kondisi_fisik}
                  onChange={(e) => setRegForm({ ...regForm, kondisi_fisik: e.target.value })}
                  className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/40 px-3 py-2"
                >
                  {Object.entries(KONDISI_FISIK_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={regForm.batch_id}
                  onChange={(e) => setRegForm({ ...regForm, batch_id: e.target.value })}
                  placeholder="Batch ID (opsional)"
                  className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/40 px-3 py-2"
                />
                <input
                  type="text"
                  value={regForm.pemilik_atau_plts}
                  onChange={(e) => setRegForm({ ...regForm, pemilik_atau_plts: e.target.value })}
                  placeholder="Nama PLTS / Pemilik"
                  className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/40 px-3 py-2"
                />
                <input
                  type="text"
                  value={regForm.lokasi_asal}
                  onChange={(e) => setRegForm({ ...regForm, lokasi_asal: e.target.value })}
                  placeholder="Lokasi asal"
                  className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/40 px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveAction("none")}
                  className="rounded-md border border-[#A98467]/40 px-3 py-2 font-semibold"
                >
                  Batal
                </button>
                <button type="submit" className="rounded-md bg-[#6C584C] px-4 py-2 font-bold text-[#F0EAD2]">
                  Simpan Modul
                </button>
              </div>
            </form>
          )}

          {passport && !loading && (
            <>
              {/* Identitas & Tombol Aksi */}
              <div className="rounded-md bg-white/90 p-4 border border-[#A98467]/25 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-[#6C584C] px-2.5 py-1 text-xs font-extrabold text-[#F0EAD2]">
                      {passport.identitas.id}
                    </span>
                    <span className="rounded bg-[#DDE5B6] px-2.5 py-1 text-[11px] font-bold text-[#6C584C]">
                      {passport.identitas.jenis_modul} · {passport.identitas.tahun_pasang}
                    </span>
                    <span className="rounded bg-[#ADC178]/50 px-2.5 py-1 text-[11px] font-bold text-[#6C584C]">
                      {passport.tingkat_akses === "penuh" ? "Akses Petugas" : "Publik Ringkas"}
                    </span>
                  </div>
                </div>

                <div className="text-xs space-y-1 text-[#6C584C]">
                  <div>
                    Kondisi fisik: <strong>{KONDISI_FISIK_LABELS[passport.identitas.kondisi_fisik] || passport.identitas.kondisi_fisik}</strong>{" "}
                    · Status alur: <strong>{passport.identitas.status_saat_ini}</strong>
                  </div>
                  {passport.tingkat_akses === "penuh" && passport.identitas.pemilik_atau_plts && (
                    <div>
                      PLTS Asal: <strong>{passport.identitas.pemilik_atau_plts}</strong> ({passport.identitas.lokasi_asal || "-"})
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <a
                    href={`${API_BASE_URL}/api/modules/${encodeURIComponent(passport.identitas.id)}/qr?base_url=${encodeURIComponent(
                      typeof window !== "undefined" ? `${window.location.origin}/paspor` : "http://localhost:3000/paspor"
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#A98467]/50 bg-[#F0EAD2] px-3 py-1.5 text-xs font-bold text-[#6C584C]"
                  >
                    <QrCode className="h-3.5 w-3.5" /> Unduh Stiker QR
                  </a>
                  {canTclp && (
                    <button
                      type="button"
                      onClick={() => setActiveAction(activeAction === "tclp" ? "none" : "tclp")}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#ADC178] px-3 py-1.5 text-xs font-bold text-[#6C584C]"
                    >
                      <FlaskConical className="h-3.5 w-3.5" /> Input TCLP
                    </button>
                  )}
                  {canRegister && (
                    <button
                      type="button"
                      onClick={() => setActiveAction(activeAction === "status" ? "none" : "status")}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#6C584C] px-3 py-1.5 text-xs font-bold text-[#F0EAD2]"
                    >
                      <History className="h-3.5 w-3.5" /> Ubah Status
                    </button>
                  )}
                </div>
              </div>

              {activeAction === "tclp" && canTclp && (
                <form onSubmit={handleSubmitTclp} className="rounded-md border border-[#ADC178] bg-[#DDE5B6]/60 p-4 space-y-2.5 text-xs">
                  <div className="font-bold">Input Uji Pelindian TCLP (Pemeriksaan 1)</div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                    <select
                      value={tclpForm.material}
                      onChange={(e) => setTclpForm({ ...tclpForm, material: e.target.value })}
                      className="rounded-md border border-[#A98467]/40 bg-white px-2.5 py-2"
                    >
                      <option value="kaca">Fraksi Kaca</option>
                      <option value="eva">Fraksi EVA</option>
                      <option value="campuran">Campuran</option>
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      value={tclpForm.pb_mgl}
                      onChange={(e) => setTclpForm({ ...tclpForm, pb_mgl: Number(e.target.value) })}
                      placeholder="Pb (mg/L)"
                      className="rounded-md border border-[#A98467]/40 bg-white px-2.5 py-2"
                    />
                    <input
                      type="number"
                      step="0.01"
                      value={tclpForm.sb_mgl}
                      onChange={(e) => setTclpForm({ ...tclpForm, sb_mgl: Number(e.target.value) })}
                      placeholder="Sb (mg/L)"
                      className="rounded-md border border-[#A98467]/40 bg-white px-2.5 py-2"
                    />
                    <input
                      type="text"
                      value={tclpForm.lab}
                      onChange={(e) => setTclpForm({ ...tclpForm, lab: e.target.value })}
                      placeholder="Nama Lab"
                      className="rounded-md border border-[#A98467]/40 bg-white px-2.5 py-2"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button type="submit" className="rounded-md bg-[#6C584C] px-4 py-2 font-bold text-[#F0EAD2]">
                      Simpan TCLP
                    </button>
                  </div>
                </form>
              )}

              {activeAction === "status" && canRegister && (
                <form onSubmit={handleUpdateStatus} className="rounded-md border border-[#A98467]/40 bg-white p-4 space-y-2.5 text-xs">
                  <div className="font-bold">Perbarui Status Alur Modul</div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      value={statusForm.status}
                      onChange={(e) => setStatusForm({ ...statusForm, status: e.target.value })}
                      className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/40 px-2.5 py-2"
                    >
                      {STATUS_ALUR_ORDER.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={statusForm.catatan}
                      onChange={(e) => setStatusForm({ ...statusForm, catatan: e.target.value })}
                      placeholder="Catatan proses"
                      className="rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/40 px-2.5 py-2"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button type="submit" className="rounded-md bg-[#6C584C] px-4 py-2 font-bold text-[#F0EAD2]">
                      Simpan Status
                    </button>
                  </div>
                </form>
              )}

              {/* Keputusan Alur Otomatis */}
              <div className="rounded-md border border-[#ADC178] bg-[#DDE5B6] p-4">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#6C584C]/75">
                  Keputusan Alur Otomatis
                </div>
                <div className="mt-0.5 text-base font-extrabold text-[#6C584C]">
                  {passport.keputusan_alur.jalur}
                </div>
                <p className="mt-1 text-xs text-[#6C584C]/90">{passport.keputusan_alur.ringkasan}</p>
              </div>

              {/* Pemeriksaan 1 TCLP */}
              <div className="rounded-md border border-[#A98467]/30 bg-white/90 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-[#6C584C]">
                    Pemeriksaan 1: Uji TCLP-B (PP 22/2021)
                  </span>
                  {passport.pemeriksaan_1_ringkas.status === "lulus" ? (
                    <span className="inline-flex items-center gap-1 rounded bg-[#ADC178] px-2.5 py-0.5 text-xs font-bold text-[#6C584C]">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Lulus
                    </span>
                  ) : passport.pemeriksaan_1_ringkas.status === "gagal" ? (
                    <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">
                      <XCircle className="h-3.5 w-3.5" /> Gagal (Limbah B3)
                    </span>
                  ) : (
                    <span className="rounded bg-[#F0EAD2] px-2.5 py-0.5 text-xs font-semibold">Belum Diuji</span>
                  )}
                </div>

                {passport.tingkat_akses === "penuh" && passport.pemeriksaan_1_detail?.latest && (
                  <div className="grid grid-cols-2 gap-2 rounded bg-[#F0EAD2]/70 p-2.5 text-xs sm:grid-cols-4">
                    <div>Pb: <strong>{passport.pemeriksaan_1_detail.latest.pb_mgl} mg/L</strong></div>
                    <div>Sb: <strong>{passport.pemeriksaan_1_detail.latest.sb_mgl} mg/L</strong></div>
                    <div>Tgl: <strong>{passport.pemeriksaan_1_detail.latest.tanggal}</strong></div>
                    <div>Lab: <strong>{passport.pemeriksaan_1_detail.latest.lab}</strong></div>
                  </div>
                )}

                <p className="flex items-start gap-1.5 rounded bg-[#F0EAD2] p-2.5 text-[11px] text-[#6C584C] border border-[#A98467]/30">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A98467]" />
                  <span>{PRINSIP_KEHATI_HATIAN.catatanB3}</span>
                </p>
              </div>

              {/* Komposisi Massa & Petunjuk Pembongkaran */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-[#A98467]/25 bg-white/90 p-3.5">
                  <h3 className="mb-2 text-xs font-extrabold uppercase text-[#6C584C]">
                    Komposisi Massa (per 1 ton)
                  </h3>
                  <div className="space-y-1.5 text-xs">
                    {Object.entries(passport.perkiraan_komposisi_massa).map(([k, item]) => (
                      <div key={k} className="flex justify-between border-b border-[#F0EAD2] pb-1 last:border-0">
                        <span>{item.label}</span>
                        <span className="font-bold">
                          {item.min_persen === item.max_persen
                            ? `${item.min_persen}%`
                            : `${item.min_persen}–${item.max_persen}%`}{" "}
                          <span className="font-normal text-[#A98467]">({item.kg_per_ton} kg)</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-md border border-[#A98467]/25 bg-white/90 p-3.5">
                  <h3 className="mb-2 text-xs font-extrabold uppercase text-[#6C584C]">
                    Langkah Pembongkaran
                  </h3>
                  <ol className="space-y-2 text-xs">
                    {passport.petunjuk_pembongkaran.map((step) => (
                      <li key={step.langkah} className="flex gap-2">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#6C584C] text-[10px] font-bold text-[#F0EAD2]">
                          {step.langkah}
                        </span>
                        <div>
                          <div className="font-bold">{step.judul}</div>
                          <div className="text-[#6C584C]/80">{step.detail}</div>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>

              {/* Batch & Riwayat Status saat Login */}
              {passport.tingkat_akses === "penuh" && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-md border border-[#A98467]/25 bg-white/90 p-3.5 text-xs">
                    <h3 className="mb-1.5 flex items-center gap-1.5 font-extrabold uppercase text-[#6C584C]">
                      <Layers className="h-3.5 w-3.5" /> Batch Modul
                    </h3>
                    {passport.kelompok_batch?.batch_id ? (
                      <div className="space-y-1">
                        <div>Batch: <strong>{passport.kelompok_batch.batch_id}</strong></div>
                        <div className="text-[#6C584C]/80">{passport.kelompok_batch.batch_info?.deskripsi}</div>
                        <div className="text-[#6C584C]/80">
                          Rekan: {passport.kelompok_batch.rekan_satu_batch.join(", ") || "-"}
                        </div>
                      </div>
                    ) : (
                      <span className="text-[#A98467]">Belum masuk kelompok batch.</span>
                    )}
                  </div>

                  <div className="rounded-md border border-[#A98467]/25 bg-white/90 p-3.5 text-xs">
                    <h3 className="mb-1.5 flex items-center gap-1.5 font-extrabold uppercase text-[#6C584C]">
                      <History className="h-3.5 w-3.5" /> Riwayat Status
                    </h3>
                    <ul className="space-y-1.5">
                      {passport.riwayat_status?.map((ev) => (
                        <li key={ev.id} className="border-l-2 border-[#ADC178] pl-2">
                          <div className="font-bold">{ev.status}</div>
                          <div className="text-[#6C584C]/80">{ev.catatan || "-"}</div>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
