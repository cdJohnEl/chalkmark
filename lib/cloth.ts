// Pure image work: finding the garment, cutting it along a chalk stroke, dyeing it, measuring it.
// No DOM here, so every rule can be tested in Node.

export type Raster = { data: Uint8ClampedArray; width: number; height: number };
export type Point = { x: number; y: number };
export type Mask = Uint8Array; // 1 = garment, 0 = background

/**
 * Finds the garment on a plain surface.
 * The surface colour is modelled as a plane across the photo (light falls off over a bed or a
 * floor), fitted to the border pixels. Anything reachable from the border that stays close to
 * that plane is surface; the largest thing left is the garment.
 */
export function findGarment(img: Raster, tolerance = 34): Mask {
  const { data, width: w, height: h } = img;
  const samples: number[] = [];
  const step = Math.max(1, Math.floor((w + h) / 400));
  for (let x = 0; x < w; x += step) samples.push(x, 0, x, h - 1);
  for (let y = 0; y < h; y += step) samples.push(0, y, w - 1, y);
  const planes = [0, 1, 2].map((c) => fitPlane(samples, w, h, (x, y) => data[(y * w + x) * 4 + c]));

  const near = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    const u = x / w, v = y / h;
    let d = 0, lo = Infinity, hi = -Infinity;
    for (let c = 0; c < 3; c++) {
      const p = planes[c];
      const e = data[i + c] - (p[0] + p[1] * u + p[2] * v);
      d += e * e;
      if (e < lo) lo = e;
      if (e > hi) hi = e;
    }
    // The second test is about hue: a shaded fold can match the surface in brightness, not in colour.
    return d < tolerance * tolerance && hi - lo < 20;
  };

  const surface = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (x: number, y: number) => {
    const i = y * w + x;
    if (!surface[i] && near(x, y)) { surface[i] = 1; stack.push(i); }
  };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w, y = (i - x) / w;
    if (x > 0) push(x - 1, y);
    if (x < w - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < h - 1) push(x, y + 1);
  }
  const mask: Mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = surface[i] ? 0 : 1;
  const garment = keepLargest(mask, w, h);

  // A garment lying down throws a shadow: the surface's own colour, only darker. Eat into it from
  // the outside, a short way. Skipped when the cloth itself is that colour, or it would be eaten too.
  const shadowy = (r: number, g: number, b: number, x: number, y: number) => {
    const at = planes.map((p) => Math.max(1, p[0] + (p[1] * x) / w + (p[2] * y) / h));
    const k = [r / at[0], g / at[1], b / at[2]];
    const mean = (k[0] + k[1] + k[2]) / 3;
    return mean > 0.3 && mean < 1.05 && Math.max(...k) - Math.min(...k) < 0.1;
  };
  const cloth = clothColour(img, garment);
  if (!shadowy(cloth[0], cloth[1], cloth[2], w / 2, h / 2)) {
    const reach = Math.round(Math.max(w, h) * 0.045);
    let edge: number[] = [];
    for (let i = 0; i < garment.length; i++) if (!garment[i]) edge.push(i);
    for (let r = 0; r < reach && edge.length; r++) {
      const next: number[] = [];
      for (const i of edge) {
        const x = i % w;
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
          if (j < 0 || j >= garment.length || !garment[j]) continue;
          if (!shadowy(data[j * 4], data[j * 4 + 1], data[j * 4 + 2], j % w, Math.floor(j / w))) continue;
          garment[j] = 0;
          next.push(j);
        }
      }
      edge = next;
    }
  }
  return keepLargest(soften(garment, w, h), w, h);
}

/** Majority vote over a 5x5 window, twice: removes single-pixel teeth along the edge. */
function soften(mask: Mask, w: number, h: number): Mask {
  let m = mask;
  for (let pass = 0; pass < 2; pass++) {
    const out = m.slice();
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      if (m[i] === m[i - 2] && m[i] === m[i + 2] && m[i] === m[i - 2 * w] && m[i] === m[i + 2 * w]) continue;
      let n = 0;
      for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) n += m[i + oy * w + ox];
      out[i] = n > 12 ? 1 : 0;
    }
    m = out;
  }
  return m;
}

function fitPlane(s: number[], w: number, h: number, value: (x: number, y: number) => number) {
  // Fit, drop the worst outliers (a sleeve touching the edge), fit again.
  let pts = [] as { u: number; v: number; z: number }[];
  for (let i = 0; i < s.length; i += 2) pts.push({ u: s[i] / w, v: s[i + 1] / h, z: value(s[i], s[i + 1]) });
  let p = [median(pts.map((q) => q.z)), 0, 0];
  for (let round = 0; round < 3; round++) {
    const err = (q: (typeof pts)[number]) => Math.abs(q.z - (p[0] + p[1] * q.u + p[2] * q.v));
    const cut = Math.max(6, median(pts.map(err)) * 3);
    const kept = pts.filter((q) => err(q) <= cut);
    if (kept.length < 12) break;
    pts = kept;
    p = leastSquares(pts) ?? p;
  }
  return p;
}

function median(a: number[]) {
  const s = [...a].sort((x, y) => x - y);
  return s[s.length >> 1] ?? 0;
}

function leastSquares(pts: { u: number; v: number; z: number }[]) {
  let n = 0, su = 0, sv = 0, sz = 0, uu = 0, vv = 0, uv = 0, uz = 0, vz = 0;
  for (const { u, v, z } of pts) { n++; su += u; sv += v; sz += z; uu += u * u; vv += v * v; uv += u * v; uz += u * z; vz += v * z; }
  const det = (a: number[]) =>
    a[0] * (a[4] * a[8] - a[5] * a[7]) - a[1] * (a[3] * a[8] - a[5] * a[6]) + a[2] * (a[3] * a[7] - a[4] * a[6]);
  const D = det([n, su, sv, su, uu, uv, sv, uv, vv]);
  if (Math.abs(D) < 1e-6) return null;
  return [
    det([sz, su, sv, uz, uu, uv, vz, uv, vv]) / D,
    det([n, sz, sv, su, uz, uv, sv, vz, vv]) / D,
    det([n, su, sz, su, uu, uz, sv, uv, vz]) / D,
  ];
}

export function components(mask: Mask, w: number, h: number) {
  const label = new Int32Array(w * h);
  const sizes = [0];
  const stack: number[] = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    const id = sizes.length;
    let size = 0;
    label[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % w;
      if (x > 0 && mask[i - 1] && !label[i - 1]) { label[i - 1] = id; stack.push(i - 1); }
      if (x < w - 1 && mask[i + 1] && !label[i + 1]) { label[i + 1] = id; stack.push(i + 1); }
      if (i >= w && mask[i - w] && !label[i - w]) { label[i - w] = id; stack.push(i - w); }
      if (i < w * (h - 1) && mask[i + w] && !label[i + w]) { label[i + w] = id; stack.push(i + w); }
    }
    sizes.push(size);
  }
  return { label, sizes };
}

function keepLargest(mask: Mask, w: number, h: number): Mask {
  const { label, sizes } = components(mask, w, h);
  if (sizes.length < 2) return mask;
  let best = 1;
  for (let i = 2; i < sizes.length; i++) if (sizes[i] > sizes[best]) best = i;
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < out.length; i++) out[i] = label[i] === best ? 1 : 0;
  return out;
}

export type CutKind = "hem" | "left sleeve" | "right sleeve" | "left leg" | "right leg" | "neckline"
  | "left shoulder" | "right shoulder" | "left side" | "right side";
export type GarmentType = "dress" | "top" | "jacket" | "trousers" | "skirt";
export type Cut = {
  stroke: Point[]; // smoothed, extended to the garment's edges
  removed: Mask;
  kind: CutKind;
  depthPx: number; // how much comes off, measured square to the cut
};

/** Cuts the garment along a stroke. Returns null when the stroke doesn't take anything off. */
export function cutAlong(mask: Mask, w: number, h: number, raw: Point[], type: GarmentType, original: Mask): Cut | null {
  const stroke = extend(smooth(raw), mask, w, h);
  if (stroke.length < 2) return null;
  const blocked = mask.slice();
  for (let i = 1; i < stroke.length; i++) drawBlock(blocked, w, h, stroke[i - 1], stroke[i]);
  const { label, sizes } = components(blocked, w, h);
  if (sizes.length < 3) return null;
  let keep = 1;
  for (let i = 2; i < sizes.length; i++) if (sizes[i] > sizes[keep]) keep = i;
  const total = count(mask);
  const removed = new Uint8Array(mask.length);
  let off = 0;
  for (let i = 0; i < mask.length; i++) if (label[i] && label[i] !== keep) { removed[i] = 1; off++; }
  if (off < total * 0.0008) return null;

  // How much comes off: the thickness of the offcut at its deepest, measured from the chalk line itself
  // (not from a straight line between its ends, which overstates a curved side seam).
  const line = densify(stroke, 6);
  const dist: number[] = [];
  for (let i = 0; i < removed.length; i += 23) {
    if (!removed[i]) continue;
    const x = i % w, y = (i - x) / w;
    let near = Infinity;
    for (const p of line) near = Math.min(near, (p.x - x) ** 2 + (p.y - y) ** 2);
    dist.push(Math.sqrt(near));
  }
  dist.sort((p, q) => p - q);
  // 99th percentile rather than the maximum: one stray pixel shouldn't change a tailor's number.
  const depthPx = dist[Math.min(dist.length - 1, Math.floor(dist.length * 0.99))] ?? 0;
  const onCloth = stroke.filter((p) => mask[Math.round(p.y) * w + Math.round(p.x)] === 1);
  return { stroke, removed, depthPx, kind: nameCut(removed, onCloth, depthPx, bounds(original, w, h), w, h, type) };
}

export function applyCut(mask: Mask, cut: Cut): Mask {
  const out = mask.slice();
  for (let i = 0; i < out.length; i++) if (cut.removed[i]) out[i] = 0;
  return out;
}

/** Names a cut by how it was made as well as where the offcut lies. A tailor acts on this word. */
function nameCut(removed: Mask, line: Point[], depth: number, b: Bounds, w: number, h: number, type: GarmentType): CutKind {
  const r = bounds(removed, w, h);
  let sx = 0, sy = 0, n = 0;
  for (let i = 0; i < removed.length; i += 5) if (removed[i]) { const x = i % w; sx += x; sy += (i - x) / w; n++; }
  const H = b.y1 - b.y0;
  const u = (sx / n - b.x0) / (b.x1 - b.x0), v = (sy / n - b.y0) / H;
  // The photo faces us, so the wearer's right is on the left of the picture.
  const hand = u < 0.5 ? "right" : "left";

  const ends = line.length > 1 ? [line[0], line[line.length - 1]] : null;
  const rise = ends ? Math.abs(ends[1].y - ends[0].y) : 0, run = ends ? Math.abs(ends[1].x - ends[0].x) : 0;
  // A long, mostly upright line that shaves off a strip is a side seam. A whole sleeve cut off at the
  // armhole is upright too, but the piece is far deeper than the line is long.
  if (rise > H * 0.25 && rise > run * 1.5 && depth < rise * 0.6) return `${hand} side`;

  if (type === "trousers") return v < 0.3 ? `${hand} side` : u < 0.42 ? "right leg" : u > 0.58 ? "left leg" : "hem";
  if (type !== "skirt") {
    if (v < 0.22) return u > 0.36 && u < 0.64 ? "neckline" : depth < H * 0.12 && r.y1 < b.y0 + H * 0.3 ? `${hand} shoulder` : `${hand} sleeve`;
    if (u < 0.27 || u > 0.73) return `${hand} sleeve`;
  }
  return v > 0.45 ? "hem" : `${hand} side`;
}

export type Bounds = { x0: number; y0: number; x1: number; y1: number };
export function bounds(mask: Mask, w: number, h: number): Bounds {
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const x = i % w, y = (i - x) / w;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

export function count(mask: Mask) {
  let n = 0;
  for (let i = 0; i < mask.length; i++) n += mask[i];
  return n;
}

export function smooth(raw: Point[]): Point[] {
  if (raw.length < 3) return raw.slice();
  // Resample evenly, then average neighbours: takes the wobble out of a hand, keeps the curve.
  const n = 48;
  const d = [0];
  for (let i = 1; i < raw.length; i++) d.push(d[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y));
  const total = d[d.length - 1];
  if (total < 1) return [raw[0]];
  let pts: Point[] = [];
  let j = 1;
  for (let k = 0; k < n; k++) {
    const t = (k / (n - 1)) * total;
    while (j < d.length - 1 && d[j] < t) j++;
    const f = (t - d[j - 1]) / (d[j] - d[j - 1] || 1);
    pts.push({ x: raw[j - 1].x + (raw[j].x - raw[j - 1].x) * f, y: raw[j - 1].y + (raw[j].y - raw[j - 1].y) * f });
  }
  for (let r = 0; r < 6; r++) {
    pts = pts.map((p, i) =>
      i === 0 || i === n - 1 ? p : { x: (pts[i - 1].x + 2 * p.x + pts[i + 1].x) / 4, y: (pts[i - 1].y + 2 * p.y + pts[i + 1].y) / 4 });
  }
  return pts;
}

/** A stroke that stops short of the edge is carried on in the same direction until it leaves the cloth. */
function extend(pts: Point[], mask: Mask, w: number, h: number): Point[] {
  if (pts.length < 2) return pts;
  const inside = (p: Point) => {
    const x = Math.round(p.x), y = Math.round(p.y);
    return x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  };
  const run = (from: Point, back: Point) => {
    const l = Math.hypot(from.x - back.x, from.y - back.y) || 1;
    const dx = (from.x - back.x) / l, dy = (from.y - back.y) / l;
    let p = from;
    const limit = w + h;
    for (let i = 0; i < limit && inside(p); i++) p = { x: p.x + dx, y: p.y + dy };
    return { x: p.x + dx * 2, y: p.y + dy * 2 };
  };
  const k = Math.min(pts.length - 1, 10);
  const out = pts.slice();
  if (inside(pts[0])) out.unshift(run(pts[0], pts[k]));
  if (inside(pts[pts.length - 1])) out.push(run(pts[pts.length - 1], pts[pts.length - 1 - k]));
  return out;
}

function drawBlock(m: Mask, w: number, h: number, a: Point, b: Point) {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2) + 1;
  for (let i = 0; i <= n; i++) {
    const x = Math.round(a.x + ((b.x - a.x) * i) / n), y = Math.round(a.y + ((b.y - a.y) * i) / n);
    for (let oy = 0; oy <= 1; oy++) for (let ox = 0; ox <= 1; ox++) {
      const px = x + ox, py = y + oy;
      if (px >= 0 && py >= 0 && px < w && py < h) m[py * w + px] = 0;
    }
  }
}

const toLin = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const toSrgb = (l: number) => 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);

export type Rgb = [number, number, number];
export const hexToRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** Dye absorbs light, so it multiplies with the colour already in the cloth: it can only go darker. */
export function dyePixel(src: Rgb, dye: Rgb, strength: number): Rgb {
  return src.map((v, c) => toSrgb(toLin[Math.round(v)] * (1 + (toLin[dye[c]] - 1) * strength))) as Rgb;
}

/** Garment colour, taken as the middle pixel by brightness of the cloth that is left. */
export function clothColour(img: Raster, mask: Mask): Rgb {
  const r: number[] = [], g: number[] = [], b: number[] = [];
  for (let i = 0; i < mask.length; i += 11) if (mask[i]) { r.push(img.data[i * 4]); g.push(img.data[i * 4 + 1]); b.push(img.data[i * 4 + 2]); }
  return [median(r), median(g), median(b)];
}

const luminance = (c: Rgb) => 0.2126 * toLin[Math.round(c[0])] + 0.7152 * toLin[Math.round(c[1])] + 0.0722 * toLin[Math.round(c[2])];

/** True when the dye would barely show, so we can say so before anyone buys a packet. */
export function dyeWontShow(cloth: Rgb, dye: Rgb) {
  const after = dyePixel(cloth, dye, 1);
  const d = Math.hypot(after[0] - cloth[0], after[1] - cloth[1], after[2] - cloth[2]);
  return d < 28 || luminance(cloth) < 0.03;
}

/** Paints the altered garment. Outside the mask becomes `paper` (or transparent when null). */
export function renderGarment(img: Raster, mask: Mask, dye: { rgb: Rgb; strength: number } | null, paper: Rgb | null, cuts: Cut[] = []): Raster {
  const { width: w, height: h, data } = img;
  const out = new Uint8ClampedArray(w * h * 4);
  const mul = dye ? dye.rgb.map((v) => 1 + (toLin[v] - 1) * dye.strength) : null;
  const luts = mul?.map((m) => Uint8ClampedArray.from({ length: 256 }, (_, i) => toSrgb(toLin[i] * m)));
  for (let i = 0; i < mask.length; i++) {
    const o = i * 4;
    if (mask[i]) {
      // Edge pixels are part cloth, part background: blend them by how much cloth surrounds them.
      const x = i % w, y = (i - x) / w;
      let a = 1;
      if (x > 0 && y > 0 && x < w - 1 && y < h - 1) {
        const n = mask[i - 1] + mask[i + 1] + mask[i - w] + mask[i + w] + mask[i - w - 1] + mask[i - w + 1] + mask[i + w - 1] + mask[i + w + 1];
        a = n / 8;
      }
      for (let c = 0; c < 3; c++) {
        const v = luts ? luts[c][data[o + c]] : data[o + c];
        out[o + c] = paper ? v * a + paper[c] * (1 - a) : v;
      }
      out[o + 3] = paper ? 255 : 255 * a;
    } else if (paper) {
      out[o] = paper[0]; out[o + 1] = paper[1]; out[o + 2] = paper[2]; out[o + 3] = 255;
    }
  }
  // A turned edge catches a little shadow. Without it a cut reads as a cropped photo, not a hem.
  for (const cut of cuts) {
    const reach = Math.max(2, Math.round(h * 0.006));
    for (const p of densify(cut.stroke)) {
      for (let oy = -reach; oy <= reach; oy++) for (let ox = -reach; ox <= reach; ox++) {
        const x = Math.round(p.x) + ox, y = Math.round(p.y) + oy;
        if (x < 0 || y < 0 || x >= w || y >= h || !mask[y * w + x]) continue;
        const o = (y * w + x) * 4;
        const near = 1 - Math.hypot(ox, oy) / (reach + 1);
        if (near <= 0) continue;
        const k = 1 - 0.05 * near;
        out[o] *= k; out[o + 1] *= k; out[o + 2] *= k;
      }
    }
  }
  return { data: out, width: w, height: h };
}

function densify(s: Point[], gap = 2) {
  const out: Point[] = [];
  for (let i = 1; i < s.length; i++) {
    const n = Math.max(1, Math.round(Math.hypot(s[i].x - s[i - 1].x, s[i].y - s[i - 1].y) / gap));
    for (let k = 0; k < n; k++) out.push({ x: s[i - 1].x + ((s[i].x - s[i - 1].x) * k) / n, y: s[i - 1].y + ((s[i].y - s[i - 1].y) * k) / n });
  }
  return out;
}

// Where the widest part of the body sits, in cm below the garment's top edge, and the least that part can be
// around for most adults to get into it. Generous on purpose: it should only speak up when it's sure.
const BODY: Partial<Record<GarmentType, { from: number; to: number; least: number; part: string }>> = {
  dress: { from: 50, to: 78, least: 84, part: "hips" },
  skirt: { from: 12, to: 32, least: 84, part: "hips" },
  top: { from: 34, to: 50, least: 74, part: "chest" },
  jacket: { from: 34, to: 50, least: 78, part: "chest" },
};

/** How far around the garment is at the hips or chest, reading the flat width twice (front and back). */
export function roomLeft(mask: Mask, original: Mask, w: number, h: number, perCm: number, type: GarmentType) {
  const zone = BODY[type];
  if (!zone) return null;
  const b = bounds(original, w, h);
  const mid = Math.round((b.x0 + b.x1) / 2);
  let least = Infinity;
  for (let y = Math.round(b.y0 + zone.from * perCm); y <= Math.min(b.y1, b.y0 + zone.to * perCm); y++) {
    if (!mask[y * w + mid]) continue; // cut off above here, so there is nothing to squeeze into
    let l = mid, r = mid;
    while (l > 0 && mask[y * w + l - 1]) l--;
    while (r < w - 1 && mask[y * w + r + 1]) r++;
    least = Math.min(least, r - l + 1);
  }
  if (least === Infinity) return null;
  const around = Math.round((least * 2) / perCm);
  return { around, part: zone.part, tight: around < zone.least };
}

const NOUN: Record<GarmentType, string> = { dress: "dress", top: "top", jacket: "jacket", trousers: "trousers", skirt: "skirt" };

/** The product title sent with the try-on. Clothsy uses it to place the garment, so it says what changed. */
export function describe(type: GarmentType, cuts: { kind: CutKind }[], keptLength: number, dyeName: string | null): string {
  const has = (k: CutKind) => cuts.some((c) => c.kind === k);
  const words: string[] = [];
  const shortened = has("hem") || (has("left leg") && has("right leg"));
  if (shortened) {
    if (type === "dress") words.push(keptLength < 0.62 ? "short" : keptLength < 0.8 ? "knee-length" : "midi");
    else if (type === "trousers") words.push(keptLength < 0.55 ? "short" : "cropped");
    else words.push(type === "skirt" ? "shortened" : "cropped");
  }
  if (has("left shoulder") && has("right shoulder")) words.push("cold-shoulder");
  if (has("left sleeve") && has("right sleeve")) words.push("short-sleeved");
  if (has("left side") && has("right side")) words.push(type === "dress" || type === "skirt" ? "narrow straight column" : "slim-fit");
  if (dyeName) words.push(dyeName.toLowerCase());
  const text = [...words, NOUN[type]].join(" ");
  return (text[0].toUpperCase() + text.slice(1)).slice(0, 120);
}
