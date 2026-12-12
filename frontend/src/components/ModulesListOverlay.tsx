"use client";

import React, { useState } from "react";
import { FileSpreadsheet, PlusCircle, X } from "lucide-react";
import { API_BASE_URL, AuthSession, STATUS_ALUR_ORDER } from "@/lib/api";
import { ModuleSummary } from "@/lib/types";

interface ModulesListOverlayProps {
  open: boolean;
  modules: ModuleSummary[];
  session: AuthSession | null;
  onClose: () => void;
  onSelectModule: (id: string) => void;
  onRequestRegister: () => void;
}

export default function ModulesListOverlay({
  open,
  modules,
  session,
  onClose,
  onSelectModule,
  onRequestRegister,
}: ModulesListOverlayProps) {
  const [statusFilter, setStatusFilter] = useState("");

  if (!open) return null;

  const filtered = modules.filter((m) => !statusFilter || m.status_saat_ini === statusFilter);
  const canRegister = Boolean(session && session.peran !== "publik");

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-[#6C584C]/60 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-lg bg-[#F0EAD2] text-[#6C584C] shadow-2xl border border-[#A98467]/40 sm:rounded-lg">
        <div className="flex items-center justify-between border-b border-[#A98467]/30 bg-[#DDE5B6] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-extrabold text-[#6C584C]">
              Seluruh Daftar Modul Panel Surya ({filtered.length})
            </h2>
            <p className="text-[11px] text-[#6C584C]/75">
              Ketuk modul untuk membuka kartu paspor lengkap secara overlapping.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup daftar modul"
            className="flex h-8 w-8 items-center justify-center rounded-md bg-[#6C584C] text-[#F0EAD2]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[#A98467]/20 bg-white/70 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="flex-1 min-w-[160px] rounded-md border border-[#A98467]/40 bg-[#F0EAD2]/50 px-2.5 py-2 text-xs"
          >
            <option value="">Semua Status Alur</option>
            {STATUS_ALUR_ORDER.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            {canRegister && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequestRegister();
                }}
                className="inline-flex items-center gap-1 rounded-md bg-[#ADC178] px-3 py-2 font-bold text-[#6C584C]"
              >
                <PlusCircle className="h-3.5 w-3.5" /> Daftar Baru
              </button>
            )}
            {session && (
              <a
                href={`${API_BASE_URL}/api/modules/export/csv`}
                className="inline-flex items-center gap-1 rounded-md border border-[#A98467]/40 bg-white px-3 py-2 font-bold text-[#6C584C]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> CSV
              </a>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {filtered.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                onClose();
                onSelectModule(m.id);
              }}
              className="flex flex-col rounded-md border border-[#A98467]/30 bg-white/90 p-3.5 text-left transition hover:border-[#6C584C] hover:bg-[#DDE5B6]/40"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#6C584C]">{m.id}</span>
                <span className="rounded bg-[#DDE5B6] px-2 py-0.5 text-[10px] font-bold">
                  {m.tahun_pasang}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-[#6C584C]/80">{m.status_saat_ini}</div>
              <div className="mt-1.5 text-[11px] font-semibold">
                TCLP:{" "}
                <span
                  className={
                    m.status_pemeriksaan_1 === "lulus"
                      ? "text-emerald-700"
                      : m.status_pemeriksaan_1 === "gagal"
                      ? "text-red-700"
                      : "text-[#A98467]"
                  }
                >
                  {m.status_pemeriksaan_1}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
