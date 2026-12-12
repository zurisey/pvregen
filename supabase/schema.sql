-- ============================================================================
-- PV-REGEN: Skema Database Supabase (PostgreSQL)
-- Acuan: Esai PV-REGEN & Outline Pengembangan Website PV-REGEN
-- Catatan: Nilai batas dan rentang disimpan di tabel `config` (terversi),
--          tidak ditulis permanen di kode aplikasi.
-- ============================================================================

-- Ekstensi UUID
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. USERS & PROFIL PERAN (terintegrasi dengan Supabase Auth atau berdiri sendiri)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id UUID UNIQUE, -- Opsional: tautan ke auth.users(id) di Supabase
    email TEXT UNIQUE NOT NULL,
    nama_lengkap TEXT NOT NULL,
    instansi TEXT,
    peran TEXT NOT NULL CHECK (peran IN (
        'publik',
        'pengumpul_lapangan',
        'teknisi_lab',
        'verifikator_lab',
        'peneliti',
        'admin'
    )) DEFAULT 'pengumpul_lapangan',
    aktif BOOLEAN NOT NULL DEFAULT TRUE,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 2. CONFIG (Batas lulus, rentang variabel, ambang, faktor konversi terversi)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.config (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    versi TEXT NOT NULL UNIQUE,
    tanggal_berlaku DATE NOT NULL DEFAULT CURRENT_DATE,
    aktif BOOLEAN NOT NULL DEFAULT FALSE,
    deskripsi TEXT,
    -- Pemeriksaan 1: TCLP (PP No. 22 Tahun 2021 Lampiran XI - TCLP-B)
    tclp_pb_maks_mgl NUMERIC(10, 4) NOT NULL DEFAULT 0.5,
    tclp_sb_maks_mgl NUMERIC(10, 4) NOT NULL DEFAULT 1.0,
    -- Rentang variabel masukan model
    rentang_variabel JSONB NOT NULL DEFAULT '{
        "kadar_eva": {"min": 0, "max": 6, "satuan": "% berat aspal"},
        "kadar_kaca": {"min": 0, "max": 15, "satuan": "% berat agregat halus"},
        "gradasi_kaca_maks_mm": 4.75,
        "kadar_aspal": {"min": 4.0, "max": 7.5, "satuan": "% berat campuran"},
        "filler": {"min": 0.0, "max": 10.0, "satuan": "%"},
        "kapur_padam": {"min": 0.0, "max": 3.0, "satuan": "%"}
    }'::jsonb,
    -- Pemeriksaan 2: Spesifikasi Umum Bina Marga 2018 Revisi 2 (AC-WC) & Aspal Polimer
    batas_pemeriksaan_2 JSONB NOT NULL DEFAULT '{
        "vim": {"min": 3.0, "max": 5.0, "satuan": "%", "gagal": "Revisi komposisi"},
        "vma": {"min": 15.0, "max": null, "satuan": "%", "gagal": "Revisi gradasi"},
        "vfb": {"min": 65.0, "max": null, "satuan": "%", "gagal": "Revisi kadar aspal"},
        "marshall_kering": {"min": 800.0, "max": null, "satuan": "kg", "gagal": "Revisi komposisi"},
        "marshall_basah": {"min": 1000.0, "max": null, "satuan": "kg", "gagal": "Revisi komposisi"},
        "flow": {"min": 2.0, "max": 4.0, "satuan": "mm", "gagal": "Revisi komposisi"},
        "stabilitas_sisa": {"min": 90.0, "max": null, "satuan": "%", "gagal": "Tambah anti-stripping atau turunkan kadar limbah"},
        "binder_tidak_dimodelkan": {
            "penetrasi_min_01mm": 40.0,
            "titik_lembek_min_c": 54.0,
            "pemulihan_elastis_min_persen": 60.0,
            "stabilitas_dinamis_min_lintasan_mm": 2500.0
        }
    }'::jsonb,
    -- Ambang keputusan prediksi & konversi satuan
    ambang_prediksi JSONB NOT NULL DEFAULT '{
        "peluang_lulus_tinggi": 0.75,
        "tidak_pasti": 0.40,
        "konversi_kn_ke_kg": 101.97,
        "minimal_benda_uji": 3
    }'::jsonb,
    diubah_oleh UUID REFERENCES public.users(id),
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 3. COMPOSITION_TEMPLATES (Komposisi massa & langkah pembongkaran per jenis modul)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.composition_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    jenis_modul TEXT NOT NULL UNIQUE,
    deskripsi TEXT,
    komposisi_persen JSONB NOT NULL, -- min-max % dan perkiraan kg per 1 ton
    petunjuk_pembongkaran JSONB NOT NULL, -- langkah bernomor
    diperbarui_pada TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 4. BATCHES (Pengelompokan modul sebelum uji pelindian TCLP)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.batches (
    id TEXT PRIMARY KEY, -- Contoh: BATCH-2026-001
    deskripsi TEXT NOT NULL,
    aliran TEXT CHECK (aliran IN ('kaca', 'sel_eva', 'campuran')) DEFAULT 'kaca',
    tanggal DATE NOT NULL DEFAULT CURRENT_DATE,
    dibuat_oleh UUID REFERENCES public.users(id),
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 5. MODULES (Identitas & status terkini modul panel surya purnapakai)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.modules (
    id TEXT PRIMARY KEY, -- Contoh: PV-2026-1847
    jenis_modul TEXT NOT NULL REFERENCES public.composition_templates(jenis_modul),
    tahun_pasang INTEGER CHECK (tahun_pasang >= 1990 AND tahun_pasang <= 2100),
    kondisi_fisik TEXT NOT NULL CHECK (kondisi_fisik IN (
        'baik_layak_pakai',
        'retak_ringan',
        'rusak_laminasi',
        'purnapakai_berat'
    )),
    pemilik_atau_plts TEXT, -- Disembunyikan dari tampilan publik tanpa login
    lokasi_asal TEXT,        -- Disembunyikan dari tampilan publik tanpa login
    batch_id TEXT REFERENCES public.batches(id) ON DELETE SET NULL,
    status_saat_ini TEXT NOT NULL CHECK (status_saat_ini IN (
        'dikumpulkan',
        'diperiksa_kelayakan',
        'penggunaan_ulang',
        'pembongkaran',
        'aliran_kaca',
        'aliran_sel_eva',
        'uji_tclp',
        'lulus_pemeriksaan_1',
        'gagal_pemeriksaan_1',
        'masuk_perancangan_campuran'
    )) DEFAULT 'dikumpulkan',
    dibuat_oleh UUID REFERENCES public.users(id),
    waktu_dibuat TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 6. MODULE_STATUS_EVENTS (Riwayat perubahan status - append-only)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.module_status_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module_id TEXT NOT NULL REFERENCES public.modules(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    catatan TEXT,
    oleh UUID REFERENCES public.users(id),
    waktu TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 7. LEACH_TESTS (Pemeriksaan 1: Uji pelindian TCLP per modul atau per batch)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.leach_tests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module_id TEXT REFERENCES public.modules(id) ON DELETE CASCADE,
    batch_id TEXT REFERENCES public.batches(id) ON DELETE CASCADE,
    material TEXT NOT NULL CHECK (material IN ('kaca', 'eva', 'campuran')),
    pb_mgl NUMERIC(10, 4) NOT NULL CHECK (pb_mgl >= 0),
    sb_mgl NUMERIC(10, 4) NOT NULL CHECK (sb_mgl >= 0),
    tanggal DATE NOT NULL DEFAULT CURRENT_DATE,
    lab TEXT NOT NULL,
    config_versi TEXT REFERENCES public.config(versi),
    lulus_pemeriksaan_1 BOOLEAN NOT NULL,
    catatan_b3 TEXT DEFAULT 'Lulus TCLP tidak otomatis membebaskan material dari status limbah B3; izin pemanfaatan tetap harus diurus.',
    diinput_oleh UUID REFERENCES public.users(id),
    diverifikasi_oleh UUID REFERENCES public.users(id),
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_target_leach CHECK (module_id IS NOT NULL OR batch_id IS NOT NULL)
);

-- ============================================================================
-- 8. MIX_TESTS (Data uji laboratorium & literatur untuk dataset GPR)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.mix_tests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    studi_id TEXT NOT NULL, -- Digunakan untuk GroupKFold per studi
    skema TEXT NOT NULL CHECK (skema IN ('basah', 'kering')),
    -- Fitur masukan model (satuan baku: kadar EVA % berat aspal, kadar kaca % berat agregat halus)
    kadar_eva NUMERIC(6, 3) NOT NULL CHECK (kadar_eva >= 0),
    kadar_kaca NUMERIC(6, 3) NOT NULL CHECK (kadar_kaca >= 0),
    gradasi_kaca_mm NUMERIC(6, 3) NOT NULL DEFAULT 4.75,
    kadar_aspal NUMERIC(6, 3) NOT NULL CHECK (kadar_aspal > 0),
    filler NUMERIC(6, 3) NOT NULL DEFAULT 0 CHECK (filler >= 0),
    kapur_padam NUMERIC(6, 3) NOT NULL DEFAULT 0 CHECK (kapur_padam >= 0),
    jenis_material TEXT NOT NULL CHECK (jenis_material IN ('panel_surya', 'bukan_panel')),
    sumber TEXT NOT NULL CHECK (sumber IN ('lab_sendiri', 'literatur')),
    sitasi_atau_lab TEXT NOT NULL,
    batch_kaca_id TEXT REFERENCES public.batches(id),
    batch_eva_id TEXT REFERENCES public.batches(id),
    -- Enam keluaran yang dimodelkan GPR (satuan baku)
    marshall_kg NUMERIC(10, 3) NOT NULL CHECK (marshall_kg > 0),
    marshall_nilai_asli NUMERIC(10, 3),
    marshall_satuan_asli TEXT CHECK (marshall_satuan_asli IN ('kg', 'kN')) DEFAULT 'kg',
    faktor_konversi_dipakai NUMERIC(8, 4) DEFAULT 1.0,
    flow_mm NUMERIC(6, 3) NOT NULL CHECK (flow_mm > 0),
    vim_persen NUMERIC(6, 3) NOT NULL CHECK (vim_persen >= 0),
    vma_persen NUMERIC(6, 3) NOT NULL CHECK (vma_persen >= 0),
    vfb_persen NUMERIC(6, 3) NOT NULL CHECK (vfb_persen >= 0),
    stabilitas_sisa_persen NUMERIC(6, 3) NOT NULL CHECK (stabilitas_sisa_persen >= 0),
    -- Pengendalian mutu data
    n_benda_uji INTEGER NOT NULL CHECK (n_benda_uji >= 3),
    sd_json JSONB, -- Simpangan baku tiap parameter atau nilai tiap benda uji
    metode TEXT NOT NULL,
    tanggal DATE NOT NULL DEFAULT CURRENT_DATE,
    flag_kewajaran BOOLEAN NOT NULL DEFAULT FALSE,
    catatan_kewajaran TEXT,
    status_verifikasi TEXT NOT NULL CHECK (status_verifikasi IN (
        'draf',
        'menunggu_verifikasi',
        'terverifikasi',
        'ditolak'
    )) DEFAULT 'draf',
    diinput_oleh UUID REFERENCES public.users(id),
    verifikator UUID REFERENCES public.users(id),
    diverifikasi_pada TIMESTAMPTZ,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 9. BINDER_TESTS (Opsional: parameter aspal pengikat & stabilitas dinamis - TIDAK dimodelkan)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.binder_tests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mix_test_id UUID NOT NULL REFERENCES public.mix_tests(id) ON DELETE CASCADE,
    penetrasi_01mm NUMERIC(8, 2),
    titik_lembek_c NUMERIC(6, 2),
    elastic_recovery_persen NUMERIC(6, 2),
    viskositas_pa_s NUMERIC(10, 4),
    dsr_kpa NUMERIC(10, 4),
    stabilitas_dinamis_lintasan_mm NUMERIC(10, 2),
    tclp_campuran_pb_mgl NUMERIC(10, 4),
    tclp_campuran_sb_mgl NUMERIC(10, 4),
    catatan TEXT,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 10. MODELS (Versi model GPR, metadata pelatihan, hiperparameter, metrik CV)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.models (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    versi TEXT NOT NULL UNIQUE,
    tanggal TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    jumlah_data INTEGER NOT NULL,
    jumlah_data_panel INTEGER NOT NULL DEFAULT 0,
    jumlah_data_literatur INTEGER NOT NULL DEFAULT 0,
    id_data_dipakai JSONB NOT NULL,
    config_versi TEXT REFERENCES public.config(versi),
    hiperparameter JSONB NOT NULL, -- Kernel, length scales ARD, noise level
    metrik JSONB NOT NULL,         -- R2, RMSE, MAE (nested CV per studi, terpisah literatur vs panel)
    file_model TEXT NOT NULL,      -- Path artefak model (.joblib)
    peringatan_pemandu BOOLEAN NOT NULL DEFAULT TRUE,
    dilatih_oleh UUID REFERENCES public.users(id)
);

-- ============================================================================
-- 11. OPT_RUNS & CANDIDATES (Optimasi Bayesian Multiobjektif & Siklus Lab)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.opt_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    model_id UUID NOT NULL REFERENCES public.models(id) ON DELETE CASCADE,
    config_versi TEXT NOT NULL REFERENCES public.config(versi),
    skema TEXT NOT NULL CHECK (skema IN ('basah', 'kering')),
    ambang_peluang_lulus NUMERIC(5, 4) NOT NULL CHECK (ambang_peluang_lulus > 0 AND ambang_peluang_lulus <= 1),
    sasaran JSONB NOT NULL,
    konfigurasi JSONB NOT NULL,
    dijalankan_oleh UUID REFERENCES public.users(id),
    waktu TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.candidates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id UUID NOT NULL REFERENCES public.opt_runs(id) ON DELETE CASCADE,
    skema TEXT NOT NULL CHECK (skema IN ('basah', 'kering')),
    jenis_rekomendasi TEXT NOT NULL CHECK (jenis_rekomendasi IN ('eksploitasi', 'eksplorasi')),
    variabel_desain JSONB NOT NULL,
    prediksi JSONB NOT NULL,
    sd JSONB NOT NULL,
    peluang_lulus NUMERIC(5, 4) NOT NULL,
    status TEXT NOT NULL CHECK (status IN (
        'diusulkan',
        'sedang_diuji',
        'hasil_dimasukkan'
    )) DEFAULT 'diusulkan',
    hasil_mix_test_id UUID REFERENCES public.mix_tests(id) ON DELETE SET NULL,
    perbandingan_prediksi_nyata JSONB,
    dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 12. AUDIT_LOG (Jejak audit perubahan data uji, status modul, dan konfigurasi)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tabel TEXT NOT NULL,
    rekam_id TEXT NOT NULL,
    aksi TEXT NOT NULL CHECK (aksi IN ('INSERT', 'UPDATE', 'DELETE', 'VERIFY', 'CONFIG_CHANGE')),
    ringkasan TEXT,
    data_lama JSONB,
    data_baru JSONB,
    oleh UUID REFERENCES public.users(id),
    waktu TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- INDEKS KINERJA
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_modules_status ON public.modules(status_saat_ini);
CREATE INDEX IF NOT EXISTS idx_modules_batch ON public.modules(batch_id);
CREATE INDEX IF NOT EXISTS idx_events_module ON public.module_status_events(module_id, waktu DESC);
CREATE INDEX IF NOT EXISTS idx_leach_module ON public.leach_tests(module_id);
CREATE INDEX IF NOT EXISTS idx_leach_batch ON public.leach_tests(batch_id);
CREATE INDEX IF NOT EXISTS idx_mix_status_studi ON public.mix_tests(status_verifikasi, studi_id);
CREATE INDEX IF NOT EXISTS idx_mix_material_skema ON public.mix_tests(jenis_material, skema);
CREATE INDEX IF NOT EXISTS idx_candidates_run ON public.candidates(run_id, status);
CREATE INDEX IF NOT EXISTS idx_audit_waktu ON public.audit_log(waktu DESC);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) - Kebijakan Akses Publik vs Terautentikasi
-- ============================================================================
ALTER TABLE public.modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.module_status_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leach_tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mix_tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

-- Publik hanya dapat membaca katalog dasar modul (view publik dianjurkan untuk memfilter pemilik/lokasi)
CREATE POLICY "Publik baca modul dasar" ON public.modules
    FOR SELECT USING (TRUE);

-- Data uji terverifikasi dapat dibaca untuk transparansi data terbuka
CREATE POLICY "Publik baca dataset terverifikasi" ON public.mix_tests
    FOR SELECT USING (status_verifikasi = 'terverifikasi');

-- Konfigurasi aktif dapat dibaca semua pengguna untuk menampilkan syarat batas
CREATE POLICY "Baca konfigurasi" ON public.config
    FOR SELECT USING (TRUE);

-- Kebijakan tulis penuh melalui backend service_role atau peran terverifikasi
CREATE POLICY "Backend service penuh modules" ON public.modules
    FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "Backend service penuh events" ON public.module_status_events
    FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "Backend service penuh leach" ON public.leach_tests
    FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "Backend service penuh mix" ON public.mix_tests
    FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "Backend service penuh audit" ON public.audit_log
    FOR ALL USING (auth.role() = 'service_role');

-- ============================================================================
-- SEED DATA AWAL (Sesuai Esai PV-REGEN)
-- ============================================================================
INSERT INTO public.config (versi, aktif, deskripsi)
VALUES (
    'v1.0-esai',
    TRUE,
    'Konfigurasi awal sesuai draf final esai PV-REGEN: TCLP-B PP 22/2021, AC-WC Bina Marga 2018 Rev. 2, Kaca 0-15%, EVA 0-6%.'
) ON CONFLICT (versi) DO NOTHING;

INSERT INTO public.composition_templates (jenis_modul, deskripsi, komposisi_persen, petunjuk_pembongkaran)
VALUES (
    'c-Si',
    'Modul surya silikon kristalin (Tabel 2 Esai PV-REGEN, Sandanayake et al., 2022)',
    '{
        "kaca": {"min_persen": 74.0, "max_persen": 76.0, "kg_per_ton": "740-760"},
        "polimer_eva_backsheet": {"min_persen": 9.5, "max_persen": 10.5, "kg_per_ton": "±100"},
        "aluminium": {"min_persen": 8.0, "max_persen": 10.0, "kg_per_ton": "80-100"},
        "silikon": {"min_persen": 3.0, "max_persen": 5.0, "kg_per_ton": "30-50"},
        "tembaga": {"min_persen": 0.6, "max_persen": 1.0, "kg_per_ton": "6-10"},
        "perak": {"min_persen": 0.06, "max_persen": 0.1, "kg_per_ton": "0,6-1"},
        "lainnya": {"min_persen": 0.0, "max_persen": 0.1, "kg_per_ton": "<1"}
    }'::jsonb,
    '[
        {"langkah": 1, "judul": "Periksa kelayakan pakai", "detail": "Jika modul masih berfungsi dan aman secara kelistrikan, arahkan ke Penggunaan Ulang."},
        {"langkah": 2, "judul": "Pelepasan komponen luar", "detail": "Lepas kotak sambungan (junction box), kabel, dan rangka aluminium."},
        {"langkah": 3, "judul": "Pengikisan lapisan belakang", "detail": "Kikis lapisan backsheet secara terkendali dan tangani residu sebagai aliran pengolah berizin."},
        {"langkah": 4, "judul": "Pemisahan kaca depan sebelum pencacahan", "detail": "Pisahkan kaca depan dari laminasi sel (misalnya dengan pisau panas) agar timbal pada solder tidak tercampur ke kaca."},
        {"langkah": 5, "judul": "Pengayakan & pemisahan aliran sel-EVA", "detail": "Hancurkan kaca hingga maks. 4,75 mm (Aliran Kaca). Cacah sel-EVA, pisahkan pita tembaga dengan embusan udara, lalu pisahkan EVA dan silikon dalam larutan NaCl 15% + sentrifugasi."}
    ]'::jsonb
) ON CONFLICT (jenis_modul) DO NOTHING;

INSERT INTO public.batches (id, deskripsi, aliran)
VALUES
    ('BATCH-2026-KACA-01', 'Batch kaca hasil pemisahan pisau panas PLTS komersial', 'kaca'),
    ('BATCH-2026-EVA-01', 'Batch serbuk EVA hasil pemisahan densitas NaCl 15%', 'sel_eva')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.modules (id, jenis_modul, tahun_pasang, kondisi_fisik, pemilik_atau_plts, lokasi_asal, batch_id, status_saat_ini)
VALUES
    ('PV-2026-1847', 'c-Si', 2016, 'rusak_laminasi', 'PLTS Atap Komersial A', 'Jawa Barat', 'BATCH-2026-KACA-01', 'lulus_pemeriksaan_1'),
    ('PV-2026-1848', 'c-Si', 2018, 'baik_layak_pakai', 'PLTS Skala Menengah B', 'Jawa Tengah', NULL, 'penggunaan_ulang'),
    ('PV-2026-1849', 'c-Si', 2015, 'purnapakai_berat', 'PLTS Komersial C', 'Banten', 'BATCH-2026-KACA-01', 'gagal_pemeriksaan_1')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.module_status_events (module_id, status, catatan)
VALUES
    ('PV-2026-1847', 'dikumpulkan', 'Modul diterima dari mitra PLTS komersial.'),
    ('PV-2026-1847', 'pembongkaran', 'Rangka aluminium, junction box, dan kaca depan dipisahkan sebelum pencacahan.'),
    ('PV-2026-1847', 'lulus_pemeriksaan_1', 'Uji TCLP batch BATCH-2026-KACA-01 memenuhi batas TCLP-B (Pb <= 0,5 mg/L).'),
    ('PV-2026-1848', 'dikumpulkan', 'Inspeksi awal menunjukkan kelayakan fungsi masih baik.'),
    ('PV-2026-1848', 'penggunaan_ulang', 'Dialokasikan untuk penggunaan ulang modul.'),
    ('PV-2026-1849', 'gagal_pemeriksaan_1', 'Konsentrasi Pb melebihi 0,5 mg/L; diarahkan untuk proses ulang / pengelolaan limbah B3.');

INSERT INTO public.leach_tests (module_id, batch_id, material, pb_mgl, sb_mgl, lab, config_versi, lulus_pemeriksaan_1)
VALUES
    ('PV-2026-1847', 'BATCH-2026-KACA-01', 'kaca', 0.1800, 0.2200, 'Lab Lingkungan Terakreditasi', 'v1.0-esai', TRUE),
    ('PV-2026-1849', 'BATCH-2026-KACA-01', 'campuran', 1.4500, 0.3500, 'Lab Lingkungan Terakreditasi', 'v1.0-esai', FALSE);
