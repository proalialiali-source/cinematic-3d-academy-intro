import * as THREE from "three";
import { rng } from "./timing";

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

function toTexture(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export type Scene = "sunset" | "city" | "dunes" | "ocean" | "portrait" | "forest";

/** Paints one "frame of footage" into the rect. */
function paintFrame(g: CanvasRenderingContext2D, kind: Scene, x: number, y: number, w: number, h: number, seed: number) {
  const r = rng(seed * 977 + 13);
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.translate(x, y);
  const grad = (stops: [number, string][]) => {
    const l = g.createLinearGradient(0, 0, 0, h);
    stops.forEach(([o, c]) => l.addColorStop(o, c));
    g.fillStyle = l;
    g.fillRect(0, 0, w, h);
  };
  const glow = (cx: number, cy: number, rad: number, color: string) => {
    const rg = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
    rg.addColorStop(0, color);
    rg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = rg;
    g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  };
  const ridge = (base: number, amp: number, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, h);
    const p = r() * 6;
    for (let i = 0; i <= w + 8; i += 8) {
      const n = Math.sin(i / (w * 0.17) + p) * 0.6 + Math.sin(i / (w * 0.06) + p * 2) * 0.3 + (r() - 0.5) * 0.12;
      g.lineTo(i, h * base - n * h * amp);
    }
    g.lineTo(w, h);
    g.fill();
  };

  if (kind === "sunset") {
    grad([[0, "#1d1a3d"], [0.45, "#a8445a"], [0.7, "#f59e0b"], [1, "#fde68a"]]);
    const sx = w * (0.35 + r() * 0.3);
    glow(sx, h * 0.6, h * 0.6, "rgba(255,226,160,0.9)");
    g.fillStyle = "#fff3c9";
    g.beginPath();
    g.arc(sx, h * 0.6, h * 0.13, 0, 7);
    g.fill();
    ridge(0.72, 0.16, "#6b2a3a");
    ridge(0.84, 0.12, "#31121f");
    ridge(0.96, 0.08, "#12070c");
  } else if (kind === "city") {
    grad([[0, "#0a1030"], [0.6, "#3b2a6e"], [1, "#d9668a"]]);
    for (let i = 0; i < 16; i++) {
      const bw = w * (0.05 + r() * 0.07);
      const bh = h * (0.2 + r() * 0.55);
      const bx = r() * w;
      g.fillStyle = "#0b0a1c";
      g.fillRect(bx, h - bh, bw, bh);
      for (let k = 0; k < 14; k++) {
        g.fillStyle = r() > 0.4 ? "#ffd27a" : "#67e8f9";
        g.fillRect(bx + r() * (bw - 4), h - bh + 6 + r() * (bh - 12), 3, 3);
      }
    }
    for (let i = 0; i < 12; i++) glow(r() * w, h * (0.6 + r() * 0.4), h * (0.06 + r() * 0.1), r() > 0.5 ? "rgba(255,180,90,0.5)" : "rgba(120,220,255,0.4)");
  } else if (kind === "dunes") {
    grad([[0, "#2c6e91"], [0.5, "#f2b36b"], [1, "#ffdca8"]]);
    glow(w * 0.75, h * 0.3, h * 0.45, "rgba(255,240,200,0.95)");
    ridge(0.66, 0.12, "#d18a45");
    ridge(0.8, 0.16, "#a4592a");
    ridge(0.98, 0.14, "#5e2c16");
    g.fillStyle = "#1c0d07";
    const cx = w * (0.3 + r() * 0.2);
    g.beginPath();
    g.arc(cx, h * 0.57, h * 0.035, 0, 7);
    g.fill();
    g.fillRect(cx - h * 0.03, h * 0.59, h * 0.06, h * 0.14);
  } else if (kind === "ocean") {
    grad([[0, "#0e2a47"], [0.5, "#4fb3c4"], [0.52, "#135a73"], [1, "#041824"]]);
    glow(w * 0.5, h * 0.48, h * 0.55, "rgba(255,214,150,0.85)");
    for (let i = 0; i < 90; i++) {
      const yy = h * (0.54 + r() * 0.44);
      const spread = (yy / h - 0.5) * w;
      g.fillStyle = `rgba(255,226,170,${0.2 + r() * 0.6})`;
      g.fillRect(w * 0.5 + (r() - 0.5) * spread, yy, 4 + r() * 18, 2);
    }
  } else if (kind === "portrait") {
    grad([[0, "#10242b"], [1, "#0a0d12"]]);
    for (let i = 0; i < 18; i++) glow(r() * w, r() * h, h * (0.08 + r() * 0.14), r() > 0.5 ? "rgba(245,158,11,0.55)" : "rgba(34,211,238,0.35)");
    const cx = w * 0.55;
    const head = () => {
      g.beginPath();
      g.ellipse(cx, h * 0.45, h * 0.17, h * 0.22, 0, 0, 7);
      g.fill();
      g.beginPath();
      g.ellipse(cx, h * 1.05, h * 0.48, h * 0.36, 0, 0, 7);
      g.fill();
    };
    g.translate(h * 0.025, -h * 0.01);
    g.fillStyle = "#f6a85a";
    head();
    g.translate(-h * 0.025, h * 0.01);
    g.fillStyle = "#140c0d";
    head();
  } else {
    grad([[0, "#7fb8a4"], [0.6, "#2d6a55"], [1, "#0b2019"]]);
    glow(w * 0.3, 0, h, "rgba(255,238,180,0.8)");
    for (let layer = 0; layer < 3; layer++) {
      g.fillStyle = ["#2f5d4a", "#173c30", "#081a14"][layer];
      for (let i = 0; i < 22; i++) {
        const tx = r() * w;
        const th = h * (0.25 + r() * 0.35) + layer * h * 0.05;
        const by = h * (0.8 + layer * 0.12);
        g.beginPath();
        g.moveTo(tx, by - th);
        g.lineTo(tx + th * 0.2, by);
        g.lineTo(tx - th * 0.2, by);
        g.fill();
      }
    }
  }
  const v = g.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,0.5)");
  g.fillStyle = v;
  g.fillRect(0, 0, w, h);
  g.restore();
}

/** Filmstrip face of a timeline clip: header bar + sequence of frames. */
export function clipTexture(width: number, height: number, scenes: Scene[], name: string, accent: string, seed: number) {
  const H = 320;
  const W = Math.min(2048, Math.round((width / height) * H));
  const [c, g] = canvas(W, H);
  g.fillStyle = "#120c09";
  g.fillRect(0, 0, W, H);
  const header = 56;
  const n = Math.max(1, Math.round(W / ((H - header) * 1.7)));
  const fw = W / n;
  for (let i = 0; i < n; i++) {
    paintFrame(g, scenes[i % scenes.length], i * fw + 2, header, fw - 4, H - header - 14, seed + i);
  }
  g.fillStyle = accent;
  g.globalAlpha = 0.2;
  g.fillRect(0, 0, W, header - 4);
  g.globalAlpha = 1;
  g.fillRect(18, 17, 20, 20);
  g.fillStyle = "#fff7e8";
  g.font = "600 26px ui-monospace, SFMono-Regular, Menlo, monospace";
  g.textBaseline = "middle";
  g.fillText(name, 52, 28, W - 70);
  g.fillStyle = "rgba(255,240,215,0.35)";
  for (let x = 6; x < W; x += 24) g.fillRect(x, H - 10, 11, 6);
  return toTexture(c);
}

export function textTexture(text: string, color: string, w = 256, h = 128, font = "700 62px ui-monospace, Menlo, monospace") {
  const [c, g] = canvas(w, h);
  g.font = font;
  g.fillStyle = color;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, w / 2, h / 2);
  return toTexture(c);
}

export function rulerTexture() {
  const [c, g] = canvas(2048, 64);
  g.font = "500 20px ui-monospace, Menlo, monospace";
  for (let i = 0; i <= 180; i++) {
    const x = (i / 180) * 2040 + 4;
    const major = i % 15 === 0;
    g.fillStyle = major ? "rgba(252,211,77,0.9)" : "rgba(255,235,200,0.35)";
    g.fillRect(x, major ? 34 : 48, 2, major ? 30 : 16);
    if (major && i < 180) g.fillText(`00:${String(i / 3).padStart(2, "0")}:00`, x + 6, 26);
  }
  return toTexture(c);
}

/** soft radial sprite used for particles, halos and floor glow */
export function glowTexture(hard = 0.0) {
  const [c, g] = canvas(128, 128);
  const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, "rgba(255,255,255,1)");
  rg.addColorStop(0.08 + hard, "rgba(255,255,255,0.75)");
  rg.addColorStop(0.45, "rgba(255,255,255,0.14)");
  rg.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = rg;
  g.fillRect(0, 0, 128, 128);
  return toTexture(c);
}

/** horizontal falloff strip for the playhead light sheet */
export function beamTexture() {
  const [c, g] = canvas(256, 256);
  const img = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const dx = Math.abs(x - 127.5) / 127.5;
      const fy = Math.min(1, y / 90) * Math.min(1, (255 - y) / 40);
      const a = (Math.exp(-dx * dx * 90) * 0.8 + Math.exp(-dx * 4.5) * 0.25) * fy * (1 - dx);
      const i = (y * 256 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(Math.min(1, a) * 255);
    }
  }
  g.putImageData(img, 0, 0);
  return toTexture(c);
}
