"use client";
import { useState } from "react";

const QA: [string, string][] = [
  [
    "Does Tally submit my listing to Coingecko?",
    "No. It prepares everything and you submit it yourself on Coingecko's request form. Coingecko also asks projects not to spam them, so a human should send it.",
  ],
  [
    "Do I have to connect my wallet?",
    "Only to prove you own the token. You sign a message with the wallet that launched it. That isn't a transaction, it moves nothing and costs nothing.",
  ],
  [
    "Where does the data come from?",
    "Market and holder data comes from the Coingecko API. Supply, authorities and who controls each wallet are read straight from Solana. Every number links back to its source.",
  ],
  [
    "Does a good score mean I'll get listed?",
    "No. Coingecko keeps its full criteria private. Tally checks the ones they publish and flags the obvious problems, so your application doesn't fail for a fixable reason.",
  ],
  [
    "What is the supply endpoint?",
    "A link that returns your circulating supply as a plain number. Coingecko reads it to show your market cap. Tally's version re-reads Solana on every request.",
  ],
  [
    "Is it free?",
    "During the hackathon, yes.",
  ],
];

export function Faq() {
  const [open, setOpen] = useState(0);
  return (
    <section id="faq" className="mx-auto max-w-[760px] px-5 py-20">
      <h2 className="text-center text-[clamp(2rem,4.5vw,2.75rem)] font-extrabold tracking-[-0.04em]">Questions people ask</h2>
      <div className="mt-10">
        {QA.map(([q, a], i) => (
          <div key={q} className="border-b border-line">
            <button className="flex w-full items-center justify-between gap-4 py-5 text-left font-bold" onClick={() => setOpen(open === i ? -1 : i)}>
              {q}
              <span className="flex-none text-mute">{open === i ? "×" : "+"}</span>
            </button>
            {open === i && <p className="rise -mt-1 pb-5 leading-relaxed text-mute">{a}</p>}
          </div>
        ))}
      </div>
    </section>
  );
}
