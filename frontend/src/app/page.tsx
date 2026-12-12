"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Home, QrCode, Sparkles, User } from "lucide-react";
import {
  apiFetch,
  AuthSession,
  extractModuleIdFromQr,
  getSavedSession,
  ROLE_LABELS,
} from "@/lib/api";
import { ModuleSummary, PassportData } from "@/lib/types";
import HeroGate from "@/components/HeroGate";
import CampuranView from "@/components/CampuranView";
import CameraScannerView from "@/components/CameraScannerView";
import ProfileView from "@/components/ProfileView";
import PasporOverlay from "@/components/PasporOverlay";
import ModulesListOverlay from "@/components/ModulesListOverlay";

type AppTab = "campuran" | "camera" | "profile";

export default function PvRegenRootPage() {
  const [enteredApp, setEnteredApp] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>("campuran");
  const [session, setSession] = useState<AuthSession | null>(null);

  // Data modul & state overlay
  const [modules, setModules] = useState<ModuleSummary[]>([]);
  const [showAllModules, setShowAllModules] = useState(false);

  const [pasporOpen, setPasporOpen] = useState(false);
  const [pasporRegisterMode, setPasporRegisterMode] = useState(false);
  const [pasporLoading, setPasporLoading] = useState(false);
  const [passport, setPassport] = useState<PassportData | null>(null);
  const [notFoundId, setNotFoundId] = useState<string | null>(null);
  const [pasporError, setPasporError] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setSession(getSavedSession());
    sync();
    window.addEventListener("pvregen-auth-changed", sync);
    return () => window.removeEventListener("pvregen-auth-changed", sync);
  }, []);

  const fetchModules = useCallback(async () => {
    try {
      const data = await apiFetch<{ items: ModuleSummary[] }>("/api/modules");
      setModules(data.items);
    } catch {
      // Abaikan jika backend belum aktif
    }
  }, []);

  const openPassportOverlay = useCallback(async (rawId: string) => {
    const modId = extractModuleIdFromQr(rawId);
    if (!modId) return;
    setPasporRegisterMode(false);
    setPasporOpen(true);
    setPasporLoading(true);
    setPasporError(null);
    setNotFoundId(null);
    try {
      const data = await apiFetch<PassportData>(`/api/modules/${encodeURIComponent(modId)}`);
      setPassport(data);
    } catch (err: unknown) {
      setPassport(null);
      const msg = err instanceof Error ? err.message : "Gagal memuat paspor";
      if (msg.toLowerCase().includes("tidak ditemukan")) {
        setNotFoundId(modId);
      } else {
        setPasporError(msg);
      }
    } finally {
      setPasporLoading(false);
    }
  }, []);

  // Tangani tautan langsung (?id=PV-2026-1847 atau ?mode=app&tab=...)
  useEffect(() => {
    fetchModules();
    const params = new URLSearchParams(window.location.search);
    const paramId = params.get("id");
    const paramMode = params.get("mode");
    const paramTab = params.get("tab") as AppTab | null;

    if (paramId) {
      setEnteredApp(true);
      setActiveTab("campuran");
      openPassportOverlay(paramId);
    } else if (paramMode === "app") {
      setEnteredApp(true);
      if (paramTab && ["campuran", "camera", "profile"].includes(paramTab)) {
        setActiveTab(paramTab);
      }
    }
  }, [fetchModules, openPassportOverlay]);

  // Reload paspor jika user mengganti peran saat overlay sedang terbuka
  useEffect(() => {
    if (pasporOpen && passport?.identitas.id) {
      openPassportOverlay(passport.identitas.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  if (!enteredApp) {
    return (
      <HeroGate
        onEnterApp={(initialTab) => {
          setEnteredApp(true);
          setActiveTab(initialTab);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F0EAD2] text-[#6C584C] pb-24 md:pb-28">
      {/* Top Bar Ringkas Mode Aplikasi */}
      <header className="sticky top-0 z-30 border-b border-[#A98467]/25 bg-[#F0EAD2]/95 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-2.5">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#6C584C] text-xs font-extrabold text-[#F0EAD2]">
              PV
            </div>
            <div>
              <div className="text-sm font-extrabold leading-tight text-[#6C584C]">PV-REGEN</div>
              <div className="text-[10px] font-semibold text-[#A98467]">Sirkular Panel Surya → Aspal</div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab("profile")}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#ADC178] bg-[#DDE5B6] px-3 py-1 text-[11px] font-bold text-[#6C584C]"
          >
            <Sparkles className="h-3 w-3" />
            {session ? `${session.nama} · ${ROLE_LABELS[session.peran]}` : "Publik (Tanpa Login)"}
          </button>
        </div>
      </header>

      {/* Area Konten Utama Inti Aplikasi */}
      <main className="mx-auto max-w-4xl px-3 py-4 sm:px-6">
        {activeTab === "campuran" && (
          <CampuranView
            session={session}
            modules={modules}
            onSelectModule={(id) => openPassportOverlay(id)}
            onOpenAllModules={() => setShowAllModules(true)}
          />
        )}

        {activeTab === "camera" && (
          <CameraScannerView
            onModuleResolved={(modId) => {
              setActiveTab("campuran");
              openPassportOverlay(modId);
            }}
            onCancelToCampuran={() => setActiveTab("campuran")}
          />
        )}

        {activeTab === "profile" && <ProfileView session={session} />}
      </main>

      {/* Footer Navigation Bar (3 Menu: Campuran - Paspor Camera QR - Profile) */}
      <footer className="fixed bottom-0 left-0 right-0 z-30 md:bottom-4 md:flex md:justify-center md:pointer-events-none">
        <nav
          aria-label="Navigasi Utama PV-REGEN"
          className="pointer-events-auto grid w-full grid-cols-3 items-center border-t border-[#A98467]/30 bg-white/95 px-2 py-1.5 shadow-xl backdrop-blur md:max-w-md md:rounded-full md:border md:border-[#A98467]/40 md:px-4"
        >
          {/* 1. Menu Campuran (Icon Rumah) */}
          <button
            type="button"
            onClick={() => setActiveTab("campuran")}
            className={`flex flex-col items-center justify-center rounded-2xl py-1.5 text-[11px] font-bold transition ${
              activeTab === "campuran"
                ? "text-[#6C584C] bg-[#DDE5B6]/70"
                : "text-[#A98467] hover:text-[#6C584C]"
            }`}
          >
            <Home className="mb-0.5 h-5 w-5" />
            Campuran
          </button>

          {/* 2. Menu Paspor Panel / Camera (Icon QR menonjol di tengah) */}
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setActiveTab("camera")}
              className={`-mt-5 flex h-14 w-14 flex-col items-center justify-center rounded-full border-4 border-[#F0EAD2] shadow-lg transition ${
                activeTab === "camera"
                  ? "bg-[#6C584C] text-[#F0EAD2]"
                  : "bg-[#ADC178] text-[#6C584C] hover:bg-[#9bb164]"
              }`}
              aria-label="Scan Paspor QR"
            >
              <QrCode className="h-6 w-6" />
            </button>
          </div>

          {/* 3. Menu Profile (Icon People) */}
          <button
            type="button"
            onClick={() => setActiveTab("profile")}
            className={`flex flex-col items-center justify-center rounded-2xl py-1.5 text-[11px] font-bold transition ${
              activeTab === "profile"
                ? "text-[#6C584C] bg-[#DDE5B6]/70"
                : "text-[#A98467] hover:text-[#6C584C]"
            }`}
          >
            <User className="mb-0.5 h-5 w-5" />
            Profile
          </button>
        </nav>
      </footer>

      {/* Overlapping Daftar Modul Lengkap ("Lainnya") */}
      <ModulesListOverlay
        open={showAllModules}
        modules={modules}
        session={session}
        onClose={() => setShowAllModules(false)}
        onSelectModule={(id) => openPassportOverlay(id)}
        onRequestRegister={() => {
          setPassport(null);
          setNotFoundId(null);
          setPasporError(null);
          setPasporRegisterMode(true);
          setPasporOpen(true);
        }}
      />

      {/* Overlapping Kartu Paspor Material Digital (hasil Scan/Unggah/Cari/Klik) */}
      <PasporOverlay
        open={pasporOpen}
        loading={pasporLoading}
        passport={passport}
        notFoundId={notFoundId}
        errorMsg={pasporError}
        session={session}
        initialRegisterMode={pasporRegisterMode}
        onClose={() => {
          setPasporOpen(false);
          setPasporRegisterMode(false);
        }}
        onReloadPassport={openPassportOverlay}
        onModulesChanged={fetchModules}
      />
    </div>
  );
}
