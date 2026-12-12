import React from "react";
import "./globals.css";

export const metadata = {
  title: "PV-REGEN | Paspor Material Digital & Perancangan Campuran Aspal",
  description:
    "Sistem sirkular panel surya purnapakai menjadi material jalan berbasis paspor QR, Gaussian Process Regression, dan Optimasi Bayesian.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
      </head>
      <body className="min-h-screen bg-[#F0EAD2] text-[#6C584C]">{children}</body>
    </html>
  );
}
