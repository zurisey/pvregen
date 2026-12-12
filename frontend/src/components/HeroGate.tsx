"use client";

import React from "react";
import { ArrowRight, CheckCircle2, Home, QrCode, User } from "lucide-react";

interface HeroGateProps {
  onEnterApp: (initialTab: "campuran" | "camera") => void;
}

export default function HeroGate({ onEnterApp }: HeroGateProps) {
  return (
    <div className="relative min-h-screen overflow-hidden bg-[#F0EAD2] text-[#6C584C] flex flex-col justify-between">
      {/* Latar gradien lembut sesuai palet F0EAD2 - DDE5B6 - ADC178 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 h-96 w-96 rounded-full bg-[#DDE5B6] opacity-70 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 -left-20 h-80 w-80 rounded-full bg-[#ADC178]/30 blur-3xl"
      />

      {/* Konten Utama Hero: Split Layout Bersih */}
      <main className="relative z-10 mx-auto my-auto grid w-full max-w-6xl grid-cols-1 items-center gap-10 px-6 py-12 sm:px-10 lg:grid-cols-12">
        {/* Kolom Kiri: Judul Besar + Penjelasan + 1 CTA Buka Aplikasi */}
        <div className="lg:col-span-6 space-y-6">
          <h1 className="text-5xl font-extrabold leading-[1.03] tracking-tight text-[#6C584C] sm:text-6xl lg:text-7xl">
            Panel Bekas.
            <br />
            <span className="text-[#A98467]">Jadi Aspal.</span>
          </h1>

          <p className="max-w-lg text-sm leading-relaxed text-[#6C584C]/90 sm:text-base">
            <strong>PV-REGEN</strong> adalah platform terpadu untuk menelusuri modul surya purnapakai lewat{" "}
            <strong>Paspor Material Digital (QR)</strong>, memverifikasi keamanan pelindian timbal{" "}
            <strong>(TCLP)</strong>, serta memandu perancangan komposisi campuran aspal berbasis{" "}
            <strong>Gaussian Process Regression &amp; Optimasi Bayesian</strong>.
          </p>

          {/* Satu Tombol CTA Utama */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => onEnterApp("campuran")}
              className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-[#6C584C] px-7 py-3.5 text-sm font-bold text-[#F0EAD2] shadow-md transition hover:bg-[#57463c] active:scale-[0.99]"
            >
              Buka Aplikasi
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Kolom Kanan: Dua Mockup Ponsel Miring */}
        <div className="lg:col-span-6 flex items-center justify-center py-4">
          <div className="relative flex items-center justify-center w-full max-w-md h-[360px] sm:h-[420px]">
            {/* Mockup Ponsel Belakang (Kanan): Camera QR & Hasil Paspor */}
            <div className="absolute right-2 sm:right-4 top-2 w-48 sm:w-56 rotate-[5deg] rounded-xl border-[5px] border-[#6C584C] bg-[#F0EAD2] p-3 shadow-2xl">
              <div className="mx-auto mb-2.5 h-2.5 w-14 rounded bg-[#6C584C]" />
              <div className="space-y-2">
                <div className="rounded-md bg-[#6C584C] p-2.5 text-[#F0EAD2]">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-bold">Scan Paspor QR</span>
                    <QrCode className="h-3.5 w-3.5 text-[#ADC178]" />
                  </div>
                  <div className="mt-2 flex h-24 items-center justify-center rounded border-2 border-dashed border-[#ADC178]/80 bg-[#6C584C]/60">
                    <div className="text-center">
                      <QrCode className="mx-auto h-7 w-7 text-[#ADC178]" />
                      <span className="mt-1 block text-[9px] text-[#DDE5B6]">Arahkan ke stiker PV</span>
                    </div>
                  </div>
                </div>

                <div className="rounded-md bg-[#DDE5B6] p-2.5 border border-[#ADC178]">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold text-[#6C584C]">PV-2026-1847</span>
                    <span className="inline-flex items-center gap-0.5 rounded bg-[#ADC178] px-1.5 py-0.5 text-[9px] font-bold text-[#6C584C]">
                      <CheckCircle2 className="h-2.5 w-2.5" /> Lulus TCLP
                    </span>
                  </div>
                  <p className="mt-1 text-[9px] text-[#6C584C]/80">
                    c-Si · Kaca 74–76% · Pisah sebelum pencacahan
                  </p>
                </div>
              </div>
            </div>

            {/* Mockup Ponsel Depan (Kiri): Menu Campuran & Prediksi GPR */}
            <div className="relative z-10 -translate-x-10 sm:-translate-x-14 translate-y-6 w-52 sm:w-60 -rotate-[4deg] rounded-xl border-[5px] border-[#6C584C] bg-[#F0EAD2] p-3.5 shadow-2xl">
              <div className="mx-auto mb-3 h-2.5 w-14 rounded bg-[#6C584C]" />
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#6C584C]">PV-REGEN</span>
                  <span className="rounded bg-[#ADC178] px-2 py-0.5 text-[9px] font-bold text-[#6C584C]">
                    GPR v1
                  </span>
                </div>

                <div className="rounded-md bg-[#6C584C] p-3 text-[#F0EAD2]">
                  <div className="text-[9px] uppercase tracking-wider text-[#DDE5B6]">
                    Prediksi Stabilitas Marshall
                  </div>
                  <div className="mt-1 text-lg font-extrabold">1.084 ± 42 kg</div>
                  <div className="mt-1.5 flex items-center justify-between text-[9px] text-[#ADC178]">
                    <span>Peluang Lulus AC-WC</span>
                    <strong>86%</strong>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 text-[9px]">
                  <div className="rounded bg-[#DDE5B6] p-2">
                    <div className="text-[#A98467] font-semibold">Kadar Kaca</div>
                    <div className="font-extrabold text-[#6C584C]">10,0%</div>
                  </div>
                  <div className="rounded bg-[#DDE5B6] p-2">
                    <div className="text-[#A98467] font-semibold">Kadar EVA</div>
                    <div className="font-extrabold text-[#6C584C]">2,0%</div>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-around rounded-md border border-[#A98467]/30 bg-white/80 py-1.5 text-[9px] font-bold text-[#6C584C]">
                  <span className="flex flex-col items-center">
                    <Home className="h-3 w-3" /> Campuran
                  </span>
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#ADC178]">
                    <QrCode className="h-3.5 w-3.5 text-[#6C584C]" />
                  </span>
                  <span className="flex flex-col items-center opacity-70">
                    <User className="h-3 w-3" /> Profile
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Footer Kiri Bersih */}
      <footer className="relative z-10 mx-auto w-full max-w-6xl px-6 pb-6 text-[11px] text-[#6C584C]/80 sm:px-10">
        <span>© 2026 PV-REGEN · Sistem Sirkular Panel Surya Indonesia</span>
      </footer>
    </div>
  );
}
