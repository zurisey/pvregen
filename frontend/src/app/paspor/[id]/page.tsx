"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";

export default function PasporRedirectPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();

  useEffect(() => {
    if (params?.id) {
      router.replace(`/?id=${encodeURIComponent(params.id)}`);
    }
  }, [params, router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F0EAD2] p-6 text-center text-sm font-semibold text-[#6C584C]">
      Memuat paspor modul <strong>{params?.id}</strong>...
    </div>
  );
}
