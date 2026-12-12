"use client";

import React, { useEffect, useState } from "react";
import { Check, ChevronRight, HelpCircle, LogOut, ShieldCheck, UserCheck, UserCog, X } from "lucide-react";
import {
  apiFetch,
  AuthSession,
  PRINSIP_KEHATI_HATIAN,
  ROLE_LABELS,
  saveSession,
  UserRole,
} from "@/lib/api";

interface ProfileViewProps {
  session: AuthSession | null;
}

const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  publik: "Melihat paspor ringkas modul, komposisi massa, langkah pembongkaran, dan mencoba halaman Prediksi.",
  pengumpul_lapangan: "Mendaftarkan modul baru, melihat info PLTS/batch, serta memperbarui status pengumpulan/pembongkaran.",
  teknisi_lab: "Menginput hasil uji pelindian TCLP dan data uji campuran aspal (status draf/menunggu verifikasi).",
  verifikator_lab: "Menyetujui/menolak data uji campuran sebelum melatih model GPR dan memvalidasi status Pemeriksaan 1.",
  peneliti: "Melatih ulang model GPR, meninjau metrik Nested CV, dan menjalankan Optimasi Bayesian.",
  admin: "Akses penuh seluruh fitur termasuk manajemen peran dan konfigurasi versi batas kelulusan.",
};

const SELECTABLE_ROLES: Array<{ role: UserRole; label: string; desc: string }> = [
  { role: "pengumpul_lapangan", label: ROLE_LABELS.pengumpul_lapangan, desc: ROLE_DESCRIPTIONS.pengumpul_lapangan },
  { role: "teknisi_lab", label: ROLE_LABELS.teknisi_lab, desc: ROLE_DESCRIPTIONS.teknisi_lab },
  { role: "verifikator_lab", label: ROLE_LABELS.verifikator_lab, desc: ROLE_DESCRIPTIONS.verifikator_lab },
  { role: "peneliti", label: ROLE_LABELS.peneliti, desc: ROLE_DESCRIPTIONS.peneliti },
  { role: "admin", label: ROLE_LABELS.admin, desc: ROLE_DESCRIPTIONS.admin },
];

const FAQ_ITEMS = [
  {
    q: "Apakah prediksi GPR menggantikan uji laboratorium?",
    a: "Tidak. Website ini adalah alat bantu untuk memandu pemilihan komposisi uji dan mengurangi jumlah percobaan. Kelulusan campuran tetap ditentukan oleh uji laboratorium fisik.",
  },
  {
    q: "Kapan material limbah panel surya boleh digunakan untuk jalan?",
    a: "Material hanya layak ke aplikasi jalan apabila lolos Pemeriksaan 1 (keamanan lingkungan TCLP-B PP 22/2021: Pb <= 0,5 mg/L dan Sb <= 1,0 mg/L) dan Pemeriksaan 2 (mutu campuran AC-WC Bina Marga 2018 Rev. 2). Lulus TCLP juga tidak otomatis membebaskan status limbah B3 sehingga izin pemanfaatan tetap harus diurus.",
  },
  {
    q: "Mengapa kaca depan harus dipisahkan sebelum pencacahan?",
    a: "Timbal (Pb) terutama berasal dari solder pada lapisan sel. Pemisahan kaca sebelum pencacahan (misalnya dengan pisau panas) mencegah solder mencemari fraksi kaca.",
  },
  {
    q: "Apakah istilah 'Indonesian Green Asphalt' berarti bebas emisi karbon?",
    a: "Tidak. Istilah 'hijau' dalam sistem PV-REGEN merujuk pada pemanfaatan material sekunder yang lolos uji keamanan lingkungan dan mutu teknis, dan tidak mencakup klaim pengurangan emisi karbon.",
  },
  {
    q: "Parameter apa yang tidak dimodelkan oleh GPR?",
    a: "Parameter aspal pengikat pada skema basah (penetrasi >= 40, titik lembek >= 54°C, pemulihan elastis >= 60%) dan stabilitas dinamis (>= 2.500 lintasan/mm) tidak dimodelkan dan harus dinilai langsung melalui uji laboratorium.",
  },
];

export default function ProfileView({ session }: ProfileViewProps) {
  const [namaInput, setNamaInput] = useState(session?.nama || "Petugas Lab PV-REGEN");
  const [roleInput, setRoleInput] = useState<UserRole>(
    session && session.peran !== "publik" ? session.peran : "peneliti"
  );
  const [configVersion, setConfigVersion] = useState("v1.0-esai");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [faqOpen, setFaqOpen] = useState(false);

  useEffect(() => {
    apiFetch<{ versi: string }>("/api/config")
      .then((cfg) => setConfigVersion(cfg.versi))
      .catch(() => {});
  }, []);

  async function handleSwitchRole(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setMessage(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ access_token: string; nama: string; peran: UserRole }>(
        "/api/auth/demo-login",
        {
          method: "POST",
          body: JSON.stringify({ nama: namaInput, peran: roleInput }),
        }
      );
      saveSession({ token: res.access_token, nama: res.nama, peran: res.peran });
      setMessage(`Berhasil masuk sebagai ${res.nama} (${ROLE_LABELS[res.peran]}).`);
      setEditProfileOpen(false);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal mengganti peran");
    } finally {
      setLoading(false);
    }
  }

  function handleLogout() {
    saveSession(null);
    setMessage("Anda telah keluar. Sesi kembali ke akses Publik (Tanpa Login).");
  }

  const activeRole: UserRole = session?.peran || "publik";

  return (
    <div className="space-y-3">
      {/* Kartu Status Login Saat Ini */}
      <section className="rounded-lg border border-[#A98467]/30 bg-white/90 p-4 shadow-sm space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-md bg-[#6C584C] text-[#F0EAD2]">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#A98467]">
                Status Sesi Aktif
              </div>
              <h1 className="text-base font-extrabold text-[#6C584C]">
                {session ? session.nama : "Pengguna Publik"}
              </h1>
              <span className="mt-1 inline-block rounded-md bg-[#ADC178] px-2.5 py-0.5 text-xs font-bold text-[#6C584C]">
                {ROLE_LABELS[activeRole]}
              </span>
            </div>
          </div>

          {session && (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-800 hover:bg-red-100"
            >
              <LogOut className="h-3.5 w-3.5" /> Logout
            </button>
          )}
        </div>

        <div className="rounded-md bg-[#DDE5B6]/70 border border-[#ADC178] p-3 text-xs text-[#6C584C]">
          <strong>Hak Akses Peran Ini:</strong> {ROLE_DESCRIPTIONS[activeRole]}
        </div>

        {message && (
          <div className="rounded-md border border-[#ADC178] bg-[#DDE5B6] p-3 text-xs font-semibold text-[#6C584C]">
            {message}
          </div>
        )}
        {errorMsg && (
          <div className="rounded-md border border-red-300 bg-red-50 p-3 text-xs text-red-900">
            {errorMsg}
          </div>
        )}
      </section>

      {/* Tombol Edit Profile (Membuka Daftar Peran secara Overlapping) */}
      <button
        type="button"
        onClick={() => {
          setErrorMsg(null);
          setEditProfileOpen(true);
        }}
        className="flex w-full items-center justify-between rounded-lg border border-[#A98467]/40 bg-white/90 px-4 py-3 text-xs font-extrabold text-[#6C584C] shadow-sm transition hover:bg-[#DDE5B6]/60"
      >
        <span className="inline-flex items-center gap-2">
          <UserCog className="h-4 w-4 text-[#6C584C]" />
          Edit Profile
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded bg-[#DDE5B6] px-2 py-0.5 text-[11px] font-bold">
            {session ? ROLE_LABELS[activeRole] : "Pilih Peran"}
          </span>
          <ChevronRight className="h-4 w-4 text-[#A98467]" />
        </span>
      </button>

      {/* Tombol FAQ di Bawah Profile */}
      <button
        type="button"
        onClick={() => setFaqOpen(true)}
        className="flex w-full items-center justify-between rounded-lg border border-[#A98467]/40 bg-white/90 px-4 py-3 text-xs font-extrabold text-[#6C584C] shadow-sm transition hover:bg-[#DDE5B6]/60"
      >
        <span className="inline-flex items-center gap-2">
          <HelpCircle className="h-4 w-4 text-[#6C584C]" />
          FAQ, Konfigurasi &amp; Prinsip Sistem
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded bg-[#DDE5B6] px-2 py-0.5 text-[11px] font-bold">
            {configVersion}
          </span>
          <ChevronRight className="h-4 w-4 text-[#A98467]" />
        </span>
      </button>

      {/* Overlapping Modal Edit Profile & Pilih Peran */}
      {editProfileOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#6C584C]/60 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-t-lg border border-[#A98467]/40 bg-[#F0EAD2] text-[#6C584C] shadow-2xl sm:rounded-lg">
            <div className="flex items-center justify-between border-b border-[#A98467]/30 bg-[#DDE5B6] px-4 py-3">
              <div className="flex items-center gap-2">
                <UserCog className="h-4 w-4 text-[#6C584C]" />
                <h2 className="text-sm font-extrabold">Edit Profile &amp; Daftar Peran</h2>
              </div>
              <button
                type="button"
                onClick={() => setEditProfileOpen(false)}
                aria-label="Tutup Edit Profile"
                className="flex h-8 w-8 items-center justify-center rounded-md bg-[#6C584C] text-[#F0EAD2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSwitchRole} className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              <div>
                <label className="mb-1 block font-bold">Nama Petugas / Peneliti</label>
                <input
                  type="text"
                  required
                  value={namaInput}
                  onChange={(e) => setNamaInput(e.target.value)}
                  className="w-full rounded-md border border-[#A98467]/40 bg-white px-3 py-2.5"
                />
              </div>

              <div className="space-y-2">
                <div className="font-bold">Pilih Peran yang Tersedia</div>
                {SELECTABLE_ROLES.map((item) => {
                  const selected = roleInput === item.role;
                  return (
                    <button
                      key={item.role}
                      type="button"
                      onClick={() => setRoleInput(item.role)}
                      className={`flex w-full items-start justify-between gap-3 rounded-md border p-3 text-left transition ${
                        selected
                          ? "border-[#6C584C] bg-[#DDE5B6]"
                          : "border-[#A98467]/30 bg-white/90 hover:bg-[#DDE5B6]/40"
                      }`}
                    >
                      <div>
                        <div className="font-extrabold text-[#6C584C]">{item.label}</div>
                        <div className="mt-0.5 text-[11px] text-[#6C584C]/80">{item.desc}</div>
                      </div>
                      <span
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded ${
                          selected ? "bg-[#6C584C] text-[#F0EAD2]" : "border border-[#A98467]/50 bg-white"
                        }`}
                      >
                        {selected && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              {errorMsg && (
                <div className="rounded-md border border-red-300 bg-red-50 p-2.5 text-xs text-red-900">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-10 rounded-md bg-[#6C584C] py-2.5 text-xs font-extrabold text-[#F0EAD2] hover:bg-[#57463c] disabled:opacity-50"
              >
                {loading ? "Memproses..." : session ? "Simpan & Terapkan Peran" : "Masuk dengan Peran Ini"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Overlapping Modal FAQ + Konfigurasi & Prinsip Sistem */}
      {faqOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#6C584C]/60 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-t-lg border border-[#A98467]/40 bg-[#F0EAD2] text-[#6C584C] shadow-2xl sm:rounded-lg">
            <div className="flex items-center justify-between border-b border-[#A98467]/30 bg-[#DDE5B6] px-4 py-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#6C584C]" />
                <h2 className="text-sm font-extrabold">FAQ &amp; Konfigurasi Sistem</h2>
              </div>
              <button
                type="button"
                onClick={() => setFaqOpen(false)}
                aria-label="Tutup FAQ"
                className="flex h-8 w-8 items-center justify-center rounded-md bg-[#6C584C] text-[#F0EAD2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              <div className="rounded-md border border-[#ADC178] bg-[#DDE5B6]/70 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold">Konfigurasi &amp; Prinsip Sistem</span>
                  <span className="rounded bg-white/80 px-2 py-0.5 text-[11px] font-bold">
                    Config: {configVersion}
                  </span>
                </div>
                <ul className="list-disc pl-4 space-y-1 text-[#6C584C]/90">
                  <li>{PRINSIP_KEHATI_HATIAN.alatBantu}</li>
                  <li>{PRINSIP_KEHATI_HATIAN.kelayakanJalan}</li>
                  <li>{PRINSIP_KEHATI_HATIAN.nonKlaimKarbon}</li>
                </ul>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#A98467]">
                  Pertanyaan Umum (FAQ)
                </h3>
                {FAQ_ITEMS.map((item, idx) => (
                  <div
                    key={idx}
                    className="rounded-md border border-[#A98467]/30 bg-white/90 p-3 space-y-1"
                  >
                    <div className="font-extrabold text-[#6C584C]">{item.q}</div>
                    <p className="leading-relaxed text-[#6C584C]/85">{item.a}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
