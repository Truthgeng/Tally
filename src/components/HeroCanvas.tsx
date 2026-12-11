"use client";
import { useEffect, useRef } from "react";

// The mechanism, animated: tokens leave holder wallets (left), the agent sorts
// them. Pool and holder tokens flow into circulating supply (centre ring);
// locked tokens drop into the lock vault; burned tokens fade out.
type P = { x: number; y: number; vx: number; vy: number; kind: "circ" | "lock" | "burn"; t: number; sx: number; sy: number };

export function HeroCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext("2d")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0,
      h = 0,
      raf = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      w = c.clientWidth;
      h = c.clientHeight;
      c.width = w * dpr;
      c.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);
    const ps: P[] = [];
    const wallets = Array.from({ length: 7 }, (_, i) => i);
    let circ = 0;
    let pulse = 0;
    const spawn = () => {
      const i = wallets[Math.floor(Math.random() * wallets.length)];
      const sx = w * 0.08;
      const sy = h * (0.15 + (i / (wallets.length - 1)) * 0.7);
      const r = Math.random();
      ps.push({ x: sx, y: sy, vx: 0, vy: 0, kind: r < 0.72 ? "circ" : r < 0.92 ? "lock" : "burn", t: 0, sx, sy });
    };
    const frame = () => {
      ctx.clearRect(0, 0, w, h);
      const cx = w * 0.62,
        cy = h * 0.42,
        R = Math.min(h * 0.28, 70);
      const vx = w * 0.62,
        vy = h * 0.9;
      // wallets
      wallets.forEach((i) => {
        const y = h * (0.15 + (i / (wallets.length - 1)) * 0.7);
        ctx.fillStyle = "rgba(148,163,184,0.25)";
        ctx.beginPath();
        ctx.roundRect(w * 0.08 - 14, y - 7, 28, 14, 7);
        ctx.fill();
      });
      // agent gate
      const gx = w * 0.34;
      ctx.strokeStyle = "rgba(75,204,0,0.35)";
      ctx.setLineDash([3, 6]);
      ctx.beginPath();
      ctx.moveTo(gx, h * 0.08);
      ctx.lineTo(gx, h * 0.92);
      ctx.stroke();
      ctx.setLineDash([]);
      // circulating ring
      ctx.lineWidth = 2;
      ctx.strokeStyle = `rgba(75,204,0,${0.5 + pulse * 0.5})`;
      ctx.beginPath();
      ctx.arc(cx, cy, R + pulse * 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.fillStyle = "rgba(75,204,0,0.08)";
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#e8fcc9";
      ctx.font = "600 12px Inter, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("circulating", cx, cy - 4);
      ctx.font = "700 15px 'JetBrains Mono', monospace";
      ctx.fillText(String(circ).padStart(5, "0"), cx, cy + 16);
      // lock vault
      ctx.strokeStyle = "rgba(245,179,1,0.55)";
      ctx.beginPath();
      ctx.roundRect(vx - 46, vy - 16, 92, 26, 8);
      ctx.stroke();
      ctx.fillStyle = "rgba(245,179,1,0.9)";
      ctx.font = "600 11px Inter, sans-serif";
      ctx.fillText("locked / vested", vx, vy + 2);
      pulse *= 0.92;
      // particles
      for (let k = ps.length - 1; k >= 0; k--) {
        const p = ps[k];
        p.t += 0.012;
        const tx = p.kind === "lock" ? vx : p.kind === "burn" ? w * 0.9 : cx;
        const ty = p.kind === "lock" ? vy : p.kind === "burn" ? h * 0.12 : cy;
        // pass through the agent gate first
        const midx = gx,
          midy = p.sy;
        const e = Math.min(1, p.t);
        const a = e < 0.4 ? e / 0.4 : 1;
        const b = e < 0.4 ? 0 : (e - 0.4) / 0.6;
        p.x = a < 1 ? p.sx + (midx - p.sx) * a : midx + (tx - midx) * ease(b);
        p.y = a < 1 ? p.sy + (midy - p.sy) * a : midy + (ty - midy) * ease(b);
        const col = p.kind === "circ" ? "75,204,0" : p.kind === "lock" ? "245,179,1" : "255,58,51";
        const alpha = p.kind === "burn" ? Math.max(0, 1 - b) : 1;
        ctx.fillStyle = `rgba(${col},${alpha})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fill();
        if (e >= 1) {
          if (p.kind === "circ") {
            circ++;
            pulse = 1;
          }
          ps.splice(k, 1);
        }
      }
      if (Math.random() < 0.14) spawn();
      raf = requestAnimationFrame(frame);
    };
    if (reduce) {
      for (let i = 0; i < 30; i++) spawn();
      frame();
      cancelAnimationFrame(raf);
    } else frame();
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);
  return <canvas ref={ref} className="h-full w-full" aria-label="Animation: the agent sorting tokens into circulating, locked and burned" />;
}

const ease = (t: number) => 1 - Math.pow(1 - t, 3);
