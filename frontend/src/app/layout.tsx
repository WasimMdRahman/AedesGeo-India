import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Navbar } from "@/components/Navbar";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "AedesGeo India — Geospatial Dengue Outbreak Surveillance",
  description:
    "AI-based geospatial dengue outbreak prediction system for India integrating NASA POWER satellite climate data, Open-Meteo live forecasts, population density, and NCVBDC epidemiological records.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-[#F0F7FF] text-slate-900 font-sans antialiased">
        <Navbar />
        <main className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-6">{children}</main>
        <footer className="mt-10 border-t border-[#DBEAFE] bg-white">
          <div className="w-full px-6 py-4 grid grid-cols-1 sm:grid-cols-3 items-center gap-2 text-xs font-medium text-slate-800">
            <div className="sm:text-left">Mohammed Rehan Khan</div>
            <div className="sm:text-center">Dr. C. Gokulnath</div>
            <div className="sm:text-right">Wasim Mahmudur Rahman</div>
          </div>
        </footer>
      </body>
    </html>
  );
}
