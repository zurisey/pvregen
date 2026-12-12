"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function CampuranRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/?mode=app&tab=campuran");
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F0EAD2] text-sm font-semibold text-[#6C584C]">
      Membuka Menu Campuran PV-REGEN...
    </div>
  );
}
