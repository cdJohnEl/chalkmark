import { describe as suite, expect, it } from "vitest";
import { applyCut, bounds, count, cutAlong, describe, dyePixel, dyeWontShow, findGarment, hexToRgb, renderGarment, roomLeft, type Raster } from "../lib/cloth";

const W = 200, H = 300;
// A dress: body x 70-130, y 30-270; sleeves reaching out to x 20 and x 180 at y 40-70. Light falls off left to right.
function dress(): Raster {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const on = (x >= 70 && x < 130 && y >= 30 && y < 270) || (x >= 20 && x < 180 && y >= 40 && y < 70);
    const bg = 150 + (x / W) * 60;
    const c = on ? [90, 130, 190] : [bg, bg, bg];
    data.set([...c, 255], (y * W + x) * 4);
  }
  return { data, width: W, height: H };
}
const img = dress();
const mask = findGarment(img);

suite("cloth", () => {
  it("finds the garment despite uneven light", () => {
    expect(Math.abs(count(mask) - (60 * 240 + 100 * 30))).toBeLessThan(40); // corners are rounded a little
    expect(bounds(mask, W, H)).toEqual({ x0: 20, y0: 30, x1: 179, y1: 269 });
  });
  it("leaves out the shadow the garment throws", () => {
    const shaded = dress();
    for (let y = 80; y < 270; y++) for (let x = 130; x < 134; x++) for (let c = 0; c < 3; c++) shaded.data[(y * W + x) * 4 + c] *= 0.6;
    const m = findGarment(shaded);
    expect(m[150 * W + 128]).toBe(1);
    expect(m[150 * W + 131]).toBe(0);
  });
  it("keeps a shaded fold that is as dark as the surface but a different hue", () => {
    const fold = dress();
    for (let y = 30; y < 40; y++) for (let x = 90; x < 110; x++) fold.data.set([154, 169, 192], (y * W + x) * 4);
    expect(findGarment(fold)[34 * W + 100]).toBe(1);
  });
  it("keeps a garment that is a darker shade of the surface", () => {
    const grey = dress();
    for (let i = 0; i < mask.length; i++) if (mask[i]) grey.data.set([70, 70, 70], i * 4);
    expect(count(findGarment(grey))).toBeGreaterThan(count(mask) * 0.97);
  });
  it("cuts a hem from a stroke that stops short of both edges, and measures it", () => {
    const cut = cutAlong(mask, W, H, [{ x: 85, y: 200 }, { x: 100, y: 200 }, { x: 115, y: 200 }], "dress", mask)!;
    expect(cut.kind).toBe("hem");
    expect(Math.abs(cut.depthPx - 69)).toBeLessThan(3);
    expect(bounds(applyCut(mask, cut), W, H).y1).toBeLessThanOrEqual(201);
  });
  it("cuts only the sleeve it crosses, named from the wearer's side", () => {
    const cut = cutAlong(mask, W, H, [{ x: 50, y: 35 }, { x: 50, y: 55 }, { x: 50, y: 75 }], "dress", mask)!;
    expect(cut.kind).toBe("right sleeve");
    const b = bounds(applyCut(mask, cut), W, H);
    expect(b.x1).toBe(179);
    expect(b.y1).toBe(269);
  });
  it("calls a long curved cut down the skirt a side, not a sleeve, and measures its real width", () => {
    // From the user test of 24 December: side panels came out as "Right sleeve" on the cut card.
    const cut = cutAlong(mask, W, H, [{ x: 66, y: 100 }, { x: 80, y: 150 }, { x: 84, y: 200 }, { x: 82, y: 275 }], "dress", mask)!;
    expect(cut.kind).toBe("right side");
    expect(cut.depthPx).toBeGreaterThan(9);
    expect(cut.depthPx).toBeLessThan(16);
    const left = cutAlong(mask, W, H, [{ x: 134, y: 100 }, { x: 118, y: 160 }, { x: 118, y: 275 }], "dress", mask)!;
    expect(left.kind).toBe("left side");
  });
  it("tells a shoulder opening from a neckline", () => {
    expect(cutAlong(mask, W, H, [{ x: 54, y: 36 }, { x: 66, y: 58 }, { x: 82, y: 26 }], "dress", mask)!.kind).toBe("right shoulder");
    expect(cutAlong(mask, W, H, [{ x: 85, y: 26 }, { x: 100, y: 45 }, { x: 115, y: 26 }], "dress", mask)!.kind).toBe("neckline");
  });
  it("warns when side cuts leave less than a body needs", () => {
    const perCm = 240 / 128; // a 128 cm dress, 60 px (32 cm) wide lying flat
    const wide = mask.slice();
    for (let y = 70; y < 270; y++) for (let x = 50; x < 150; x++) wide[y * W + x] = 1;
    expect(roomLeft(wide, wide, W, H, perCm, "dress")).toEqual({ around: 107, part: "hips", tight: false });
    expect(roomLeft(mask, mask, W, H, perCm, "dress")).toEqual({ around: 64, part: "hips", tight: true });
  });
  it("still calls a sleeve taken off at the armhole a sleeve", () => {
    expect(cutAlong(mask, W, H, [{ x: 68, y: 36 }, { x: 68, y: 55 }, { x: 68, y: 74 }], "dress", mask)!.kind).toBe("right sleeve");
  });
  it("ignores a stroke that never touches the cloth", () => {
    expect(cutAlong(mask, W, H, [{ x: 5, y: 200 }, { x: 10, y: 220 }, { x: 15, y: 240 }], "dress", mask)).toBeNull();
  });
  it("dye never lightens cloth, and says when it won't show", () => {
    for (const hex of ["#e2b93b", "#1c1c20", "#a8392f"]) {
      const out = dyePixel([120, 140, 160], hexToRgb(hex), 0.8);
      out.forEach((v, i) => expect(v).toBeLessThanOrEqual([120, 140, 160][i] + 0.5));
    }
    expect(dyeWontShow([20, 20, 24], hexToRgb("#e2b93b"))).toBe(true);
    expect(dyeWontShow([230, 230, 230], hexToRgb("#e2b93b"))).toBe(false);
  });
  it("renders paper outside the garment", () => {
    const r = renderGarment(img, mask, null, [240, 240, 240]);
    expect([...r.data.slice(0, 4)]).toEqual([240, 240, 240, 255]);
  });
  it("describes the altered garment", () => {
    expect(describe("dress", [{ kind: "hem" }, { kind: "left sleeve" }, { kind: "right sleeve" }], 0.7, "Indigo")).toBe("Knee-length short-sleeved indigo dress");
    expect(describe("top", [], 1, null)).toBe("Top");
  });
});
