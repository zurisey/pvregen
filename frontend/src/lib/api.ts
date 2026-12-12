export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

export type UserRole =
  | "publik"
  | "pengumpul_lapangan"
  | "teknisi_lab"
  | "verifikator_lab"
  | "peneliti"
  | "admin";

export interface AuthSession {
  token: string;
  nama: string;
  peran: UserRole;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  publik: "Publik (Tanpa Login)",
  pengumpul_lapangan: "Pengumpul Lapangan",
  teknisi_lab: "Teknisi Lab",
  verifikator_lab: "Verifikator Lab",
  peneliti: "Peneliti",
  admin: "Admin",
};

export const KONDISI_FISIK_LABELS: Record<string, string> = {
  baik_layak_pakai: "Baik (Layak Pakai)",
  retak_ringan: "Retak Ringan",
  rusak_laminasi: "Rusak Laminasi",
  purnapakai_berat: "Purnapakai Berat",
};

export const STATUS_ALUR_ORDER = [
  { key: "dikumpulkan", label: "Dikumpulkan" },
  { key: "diperiksa_kelayakan", label: "Diperiksa Kelayakan" },
  { key: "penggunaan_ulang", label: "Penggunaan Ulang" },
  { key: "pembongkaran", label: "Pembongkaran" },
  { key: "aliran_kaca", label: "Aliran Kaca" },
  { key: "aliran_sel_eva", label: "Aliran Sel-EVA" },
  { key: "uji_tclp", label: "Uji TCLP (Pemeriksaan 1)" },
  { key: "lulus_pemeriksaan_1", label: "Lulus Pemeriksaan 1" },
  { key: "gagal_pemeriksaan_1", label: "Gagal Pemeriksaan 1 (Proses Ulang / B3)" },
  { key: "masuk_perancangan_campuran", label: "Masuk Perancangan Campuran" },
];

export const TARGET_LABELS: Record<string, { label: string; satuan: string }> = {
  marshall_kg: { label: "Stabilitas Marshall", satuan: "kg" },
  flow_mm: { label: "Flow", satuan: "mm" },
  vim_persen: { label: "VIM", satuan: "%" },
  vma_persen: { label: "VMA", satuan: "%" },
  vfb_persen: { label: "VFB", satuan: "%" },
  stabilitas_sisa_persen: { label: "Stabilitas Sisa (24j, 60°C)", satuan: "%" },
};

export const PRINSIP_KEHATI_HATIAN = {
  alatBantu:
    "Website ini adalah alat bantu untuk memandu pemilihan komposisi uji dan mengurangi jumlah percobaan. Kelulusan campuran tetap ditentukan oleh uji laboratorium.",
  kelayakanJalan:
    "Material hanya boleh ditandai layak ke aplikasi jalan apabila lolos Pemeriksaan 1 (TCLP) dan Pemeriksaan 2 (Mutu Campuran AC-WC).",
  nonKlaimKarbon:
    "Istilah 'Indonesian Green Asphalt' / 'hijau' dalam sistem ini tidak mencakup klaim pengurangan emisi karbon.",
  catatanB3:
    "Lulus TCLP tidak otomatis membebaskan material dari status limbah B3; izin pemanfaatan tetap harus diurus.",
};

const STORAGE_KEY = "pvregen_auth_session";

export function getSavedSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthSession;
  } catch {
    return null;
  }
}

export function saveSession(session: AuthSession | null): void {
  if (typeof window === "undefined") return;
  if (!session) {
    window.localStorage.removeItem(STORAGE_KEY);
  } else {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  }
  window.dispatchEvent(new Event("pvregen-auth-changed"));
}

export function extractModuleIdFromQr(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    const parts = url.pathname.split("/").filter(Boolean);
    return parts[parts.length - 1] || trimmed;
  } catch {
    const parts = trimmed.split("/").filter(Boolean);
    return parts[parts.length - 1] || trimmed;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const session = getSavedSession();
  const headers = new Headers(options.headers || {});
  if (session?.token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${session.token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      message = errBody.detail || errBody.message || message;
    } catch {
      // Abaikan jika bukan JSON
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}
