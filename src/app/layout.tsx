import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { Attribution } from "@/components/Attribution";
import { Logo } from "@/components/Logo";

export const metadata: Metadata = {
  metadataBase: new URL("https://tally-agent-iota.vercel.app"),
  openGraph: { title: "Tally · get your Solana token listed on Coingecko", description: "The AI listing agent for Solana tokens.", url: "/", siteName: "Tally", type: "website" },
  twitter: { card: "summary_large_image", title: "Tally · get your Solana token listed on Coingecko", description: "The AI listing agent for Solana tokens." },
  title: "Tally · get your Solana token listed on Coingecko",
  description:
    "Chat with Tally, an agent that prepares your Solana token for a Coingecko listing: readiness, holder labels, circulating supply, supply endpoints, an unlock calendar and Telegram alerts.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen">
        <header className="sticky top-0 z-30 border-b border-line bg-ink/85 backdrop-blur">
          <nav className="mx-auto flex h-16 max-w-[1120px] flex-nowrap items-center gap-6 px-5">
            <Link href="/" className="flex flex-none items-center gap-2.5">
              <Logo />
              <span className="text-[17px] font-extrabold tracking-wide">TALLY</span>
            </Link>
            <div className="hidden flex-1 justify-center gap-7 text-sm font-medium text-mute md:flex">
              <Link href="/#unlisted" className="hover:text-text">
                Unlisted tokens
              </Link>
              <Link href="/#how" className="hover:text-text">
                How it works
              </Link>
              <Link href="/#next" className="hover:text-text">
                What&apos;s next
              </Link>
              <Link href="/#faq" className="hover:text-text">
                FAQ
              </Link>
            </div>
            <Link href="/#start" className="btn btn-light ml-auto md:ml-0">
              Check a token
            </Link>
          </nav>
        </header>
        <main>{children}</main>
        <footer className="mt-20 border-t border-line">
          <div className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-mute">
            <span>Tally drafts. The founder decides what to submit to Coingecko.</span>
            <Attribution />
          </div>
        </footer>
      </body>
    </html>
  );
}
