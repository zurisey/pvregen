"use client";

import React, { useEffect, useRef, useState } from "react";
import { Flashlight, ImagePlus, X } from "lucide-react";
import { extractModuleIdFromQr } from "@/lib/api";

interface CameraScannerViewProps {
  onModuleResolved: (moduleId: string) => void;
  onCancelToCampuran: () => void;
}

export default function CameraScannerView({
  onModuleResolved,
  onCancelToCampuran,
}: CameraScannerViewProps) {
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [flashOn, setFlashOn] = useState(false);
  const [flashNotice, setFlashNotice] = useState<string | null>(null);

  const scannerRef = useRef<{
    stop: () => Promise<void>;
    clear: () => void;
  } | null>(null);
  const resolvedOnceRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCameraSafe = async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (!inst) return;
    try {
      await inst.stop();
      inst.clear();
    } catch {
      // Abaikan jika stream sudah tertutup
    }
  };

  useEffect(() => {
    let active = true;
    resolvedOnceRef.current = false;

    async function initCamera() {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (!active) return;
        const qr = new Html5Qrcode("pvregen-live-camera");
        scannerRef.current = qr as unknown as typeof scannerRef.current;
        await qr.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 230, height: 230 } },
          async (decodedText) => {
            if (resolvedOnceRef.current) return;
            resolvedOnceRef.current = true;
            const modId = extractModuleIdFromQr(decodedText);
            await stopCameraSafe();
            onModuleResolved(modId);
          },
          () => {}
        );
      } catch (err: unknown) {
        if (!active) return;
        setCameraError(
          err instanceof Error
            ? `Kamera belum aktif (${err.message}). Gunakan Unggah QR di kiri bawah, atau tutup (X) untuk mencari ID di Daftar Modul.`
            : "Kamera tidak tersedia di perangkat ini."
        );
      }
    }

    initCamera();
    return () => {
      active = false;
      stopCameraSafe();
    };
  }, [onModuleResolved]);

  async function handleUploadQr(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFlashNotice(null);
    setCameraError(null);
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const tempScanner = new Html5Qrcode("pvregen-upload-qr-helper");
      const decoded = await tempScanner.scanFile(file, true);
      tempScanner.clear();
      const modId = extractModuleIdFromQr(decoded);
      await stopCameraSafe();
      onModuleResolved(modId);
    } catch {
      setCameraError("Kode QR pada foto tidak terbaca. Pastikan gambar fokus atau tutup (X) untuk cari ID manual.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleToggleFlash() {
    setFlashNotice(null);
    const nextState = !flashOn;
    try {
      const videoEl = document.querySelector("#pvregen-live-camera video") as HTMLVideoElement | null;
      const stream = videoEl?.srcObject as MediaStream | null;
      const track = stream?.getVideoTracks()?.[0];
      if (!track) {
        setFlashNotice("Kamera belum aktif untuk menyalakan flash.");
        return;
      }
      await track.applyConstraints({
        advanced: [{ torch: nextState } as MediaTrackConstraintSet],
      });
      setFlashOn(nextState);
    } catch {
      setFlashNotice("Flash/torch tidak didukung oleh browser atau kamera perangkat ini.");
    }
  }

  return (
    <div className="relative flex min-h-[calc(100vh-88px)] flex-col justify-between overflow-hidden rounded-lg bg-[#241d19] text-[#F0EAD2] shadow-xl border border-[#A98467]/40">
      {/* Bagian Atas: Judul & Tombol Tutup */}
      <div className="relative z-20 flex items-center justify-between p-4 bg-gradient-to-b from-[#241d19]/95 to-transparent">
        <span className="text-xs font-extrabold tracking-wide text-[#ADC178]">
          MENU 1 · SCAN PASPOR PANEL
        </span>
        <button
          type="button"
          onClick={async () => {
            await stopCameraSafe();
            onCancelToCampuran();
          }}
          className="flex h-8 w-8 items-center justify-center rounded-md bg-[#F0EAD2]/15 text-[#F0EAD2] hover:bg-[#F0EAD2]/25"
          aria-label="Kembali ke Menu Campuran"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Tengah: Viewfinder Kamera */}
      <div className="relative flex flex-1 flex-col items-center justify-center px-4">
        <div
          id="pvregen-live-camera"
          className="w-full max-w-sm overflow-hidden rounded-md border-2 border-[#ADC178]/80 bg-black/40"
        />
        <div id="pvregen-upload-qr-helper" className="hidden" />

        {cameraError && (
          <div className="mt-3 max-w-sm rounded-md border border-[#A98467]/50 bg-[#6C584C]/90 p-3 text-center text-xs text-[#F0EAD2]">
            {cameraError}
          </div>
        )}
        {flashNotice && (
          <div className="mt-2 max-w-sm rounded bg-[#A98467] px-3 py-1.5 text-center text-[11px] font-semibold text-[#F0EAD2]">
            {flashNotice}
          </div>
        )}
        <p className="mt-3 text-center text-[11px] text-[#DDE5B6]/85 max-w-xs">
          Arahkan kamera ke stiker QR modul. Hasil scan otomatis membuka kartu paspor di atas Menu Campuran.
        </p>
      </div>

      {/* Bawah: Kiri Unggah Foto QR, Kanan Flash */}
      <div className="relative z-20 flex items-center justify-between px-5 pb-6 pt-4 bg-gradient-to-t from-[#241d19]/95 to-transparent">
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md bg-[#F0EAD2] px-4 py-2 text-xs font-extrabold text-[#6C584C] shadow-lg transition hover:bg-[#DDE5B6]">
          <ImagePlus className="h-4 w-4" />
          Unggah QR
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleUploadQr}
            className="hidden"
          />
        </label>

        <button
          type="button"
          onClick={handleToggleFlash}
          className={`inline-flex min-h-10 items-center gap-2 rounded-md px-4 py-2 text-xs font-extrabold shadow-lg transition ${
            flashOn
              ? "bg-[#ADC178] text-[#6C584C]"
              : "bg-[#6C584C] text-[#F0EAD2] border border-[#A98467]/50"
          }`}
        >
          <Flashlight className="h-4 w-4" />
          {flashOn ? "Flash Nyala" : "Flash"}
        </button>
      </div>
    </div>
  );
}
