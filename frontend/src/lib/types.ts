export interface PassportData {
  tingkat_akses: "publik_ringkas" | "penuh";
  identitas: {
    id: string;
    jenis_modul: string;
    tahun_pasang: number;
    kondisi_fisik: string;
    status_saat_ini: string;
    pemilik_atau_plts?: string;
    lokasi_asal?: string;
  };
  perkiraan_komposisi_massa: Record<
    string,
    { label: string; min_persen: number; max_persen: number; kg_per_ton: string }
  >;
  petunjuk_pembongkaran: Array<{ langkah: number; judul: string; detail: string }>;
  pemeriksaan_1_ringkas: { status: string; catatan_wajib: string };
  keputusan_alur: { jalur: string; ringkasan: string; layak_jalan: boolean };
  kelompok_batch?: {
    batch_id: string | null;
    batch_info?: { id: string; deskripsi: string; aliran: string } | null;
    rekan_satu_batch: string[];
  };
  pemeriksaan_1_detail?: {
    status: string;
    latest?: { pb_mgl: number; sb_mgl: number; tanggal: string; lab: string; config_versi: string };
  };
  riwayat_status?: Array<{ id: string; status: string; catatan: string; oleh: string; waktu: string }>;
}

export interface ModuleSummary {
  id: string;
  jenis_modul: string;
  tahun_pasang: number;
  kondisi_fisik: string;
  batch_id: string | null;
  status_saat_ini: string;
  status_pemeriksaan_1: string;
}

export interface MixTestRow {
  id: string;
  studi_id: string;
  skema: "basah" | "kering";
  kadar_eva: number;
  kadar_kaca: number;
  gradasi_kaca_mm: number;
  kadar_aspal: number;
  filler: number;
  kapur_padam: number;
  jenis_material: "panel_surya" | "bukan_panel";
  sumber: "lab_sendiri" | "literatur";
  sitasi_atau_lab: string;
  marshall_kg: number;
  marshall_nilai_asli: number;
  marshall_satuan_asli: string;
  flow_mm: number;
  vim_persen: number;
  vma_persen: number;
  vfb_persen: number;
  stabilitas_sisa_persen: number;
  n_benda_uji: number;
  flag_kewajaran: boolean;
  catatan_kewajaran?: string;
  status_verifikasi: string;
}

export interface ModelMeta {
  id: string;
  versi: string;
  tanggal: string;
  jumlah_data: number;
  jumlah_data_panel: number;
  jumlah_data_literatur: number;
  config_versi: string;
  peringatan_pemandu: boolean;
  pesan_peringatan: string;
  hiperparameter: Record<string, { kernel_teroptimasi: string; ard_length_scales: Record<string, number> }>;
  metrik: Record<
    string,
    {
      cv_mode: string;
      keseluruhan: { n: number; r2: number | null; rmse: number; mae: number; cakupan_ci95: number } | null;
      literatur_bukan_panel: { n: number; r2: number | null; rmse: number; mae: number; cakupan_ci95: number } | null;
      panel_surya: { n: number; r2: number | null; rmse: number; mae: number; cakupan_ci95: number } | null;
      actual_vs_predicted: Array<{ actual: number; predicted: number; sd: number; is_panel: boolean; studi_id: string }>;
    }
  >;
}

export interface PredictionResult {
  model_versi: string;
  config_versi: string;
  peringatan_pemandu: string;
  catatan_sistem: string;
  peluang_lulus_gabungan: number;
  kategori: string;
  ekstrapolasi: string[];
  tindakan_perbaikan_disarankan: string[];
  catatan_tidak_dimodelkan: string;
  outputs: Record<
    string,
    {
      prediksi: number;
      sd: number;
      ci95: [number, number];
      peluang_lulus: number;
      syarat_min: number | null;
      syarat_max: number | null;
      satuan: string;
      tindakan_jika_gagal: string;
    }
  >;
}

export interface CandidateItem {
  id: string;
  skema: string;
  jenis_rekomendasi: "eksploitasi" | "eksplorasi";
  variabel_desain: Record<string, number>;
  prediksi: Record<string, number>;
  sd: Record<string, number>;
  peluang_lulus: number;
  status: "diusulkan" | "sedang_diuji" | "hasil_dimasukkan";
}
