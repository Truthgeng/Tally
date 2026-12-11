import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { Attribution } from "@/components/Attribution";

export const metadata: Metadata = {
  title: "Tally · the listing agent for Solana tokens",
  description:
    "Paste a Solana mint. Tally checks listing readiness, labels the big wallets, works out circulating supply the Coingecko way, hosts your supply endpoint and keeps watching after you list.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen">
        <div className="glow" aria-hidden />
        <div className="grain" aria-hidden />
        <header className="fixed inset-x-0 top-0 z-30 border-b border-line bg-ink/70 backdrop-blur-xl">
          <nav className="mx-auto flex h-16 max-w-[1240px] flex-nowrap items-center gap-3 px-5">
            <Link href="/" className="flex flex-none items-center gap-2 font-bold tracking-tight">
              <Mark />
              <span className="text-lg">Tally</span>
            </Link>
            <span className="chip hidden flex-none border-sol/40 text-[#c9a6ff] sm:inline-flex">● Solana</span>
            <div className="ml-auto flex flex-nowrap items-center gap-2">
              <Link href="/#scout" className="btn btn-ghost hidden md:inline-flex">
                Unlisted tokens
              </Link>
              <Link href="/#run" className="btn btn-primary">
                Run the agent
              </Link>
            </div>
          </nav>
        </header>
        <main className="relative z-10 pt-16">{children}</main>
        <footer className="relative z-10 mt-24 border-t border-line">
          <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-mute">
            <span>Tally drafts. The founder decides what to submit to Coingecko.</span>
            <Attribution />
          </div>
        </footer>
      </body>
    </html>
  );
}

function Mark() {
  return (
    <svg width="26" height="26" viewBox="0 0 26 26" className="flex-none" aria-hidden>
      <rect width="26" height="26" rx="8" fill="#4BCC00" />
      <path d="M7 8h12M13 8v11M8.5 13.5h3M14.5 13.5h3" stroke="#062100" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}
