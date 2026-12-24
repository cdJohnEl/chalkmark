import type { Point, Raster } from "./cloth";

export async function loadRaster(src: Blob | string, max = 1100): Promise<Raster> {
  const blob = typeof src === "string" ? await (await fetch(src)).blob() : src;
  const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = canvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return { data: g.getImageData(0, 0, c.width, c.height).data as Uint8ClampedArray, width: c.width, height: c.height };
}

export function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

export function toCanvas(r: Raster) {
  const c = canvas(r.width, r.height);
  c.getContext("2d")!.putImageData(new ImageData(r.data as Uint8ClampedArray<ArrayBuffer>, r.width, r.height), 0, 0);
  return c;
}

export const toJpeg = (c: HTMLCanvasElement) =>
  new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("encode"))), "image/jpeg", 0.92));

export async function hashBlobs(...blobs: Blob[]) {
  const buf = await new Blob(blobs).arrayBuffer();
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  return [...d.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Chalk: a dry, broken line. Seeded by position so it doesn't shimmer between frames. */
export function drawChalk(g: CanvasRenderingContext2D, pts: Point[], width: number, colour = "247,249,250") {
  let n = 0;
  const rnd = () => { n = (n * 1103515245 + 12345) & 0x7fffffff; return n / 0x7fffffff; };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    n = (Math.round(a.x * 31 + a.y * 17) * 2654435) & 0x7fffffff;
    const steps = Math.max(1, Math.round(len * 1.6));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      for (let m = 0; m < 4; m++) {
        const ox = (rnd() - 0.5) * width, oy = (rnd() - 0.5) * width;
        g.fillStyle = `rgba(${colour},${0.35 + rnd() * 0.6})`;
        const s = width * (0.12 + rnd() * 0.26);
        g.fillRect(a.x + (b.x - a.x) * t + ox, a.y + (b.y - a.y) * t + oy, s, s);
      }
    }
  }
}
