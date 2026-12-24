"use client";
/* eslint-disable @next/next/no-img-element -- every picture here is a local blob, which next/image cannot optimise */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyCut, bounds, clothColour, count, cutAlong, describe, dyeWontShow, findGarment, hexToRgb, renderGarment, roomLeft,
  type Cut, type GarmentType, type Mask, type Point, type Raster,
} from "@/lib/cloth";
import { canvas, drawChalk, loadRaster, toCanvas, toJpeg } from "@/lib/browser";
import { DYES, type Dye } from "@/lib/dyes";
import { drawCard } from "@/lib/card";
import { useFitting, type Fit } from "./useFitting";

const TYPES: GarmentType[] = ["dress", "top", "jacket", "trousers", "skirt"];
const PAPER: [number, number, number] = [236, 236, 236];
type Piece = { img: Raster; mask: Mask; type: GarmentType };

export default function Workbench() {
  const [piece, setPiece] = useState<Piece | null>(null);
  const [cuts, setCuts] = useState<Cut[]>([]);
  const [dye, setDye] = useState<Dye | null>(null);
  const [strength, setStrength] = useState(0.8);
  const [lengthCm, setLengthCm] = useState("128");
  const [shorten, setShorten] = useState("");
  const [say, setSay] = useState("");
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [consent, setConsent] = useState(false);
  const [view, setView] = useState<"table" | "mirror">("table");
  const { fits, run, clear } = useFitting();

  const place = useCallback(async (src: Blob | string, type: GarmentType, cm: string) => {
    try {
      const img = await loadRaster(src);
      const mask = findGarment(img);
      const share = count(mask) / mask.length;
      if (share < 0.03 || share > 0.9) {
        setSay("The garment doesn't stand out from what's under it. Lay it flat on something plain in a different colour, with space all round.");
        return;
      }
      setPiece({ img, mask, type }); setCuts([]); setDye(null); setLengthCm(cm); setView("table"); clear(); setSay("");
    } catch { setSay("That file couldn't be opened as a photo. Try a JPEG or PNG."); }
  }, [clear]);

  // Opens with a sample on the table, so the first thing anyone can do is draw.
  useEffect(() => { const id = setTimeout(() => place("/samples/dress.jpg", "dress", "128"), 0); return () => clearTimeout(id); }, [place]);

  const box = useMemo(() => piece && bounds(piece.mask, piece.img.width, piece.img.height), [piece]);
  const mask = useMemo(() => piece && cuts.reduce((m, c) => applyCut(m, c), piece.mask), [piece, cuts]);
  const cm = Number(lengthCm) > 0 ? Number(lengthCm) : null;
  const perCm = box && cm ? (box.y1 - box.y0) / cm : null;
  const amount = useCallback((c: Cut) =>
    perCm ? `${Math.round(c.depthPx / perCm)} cm` : box ? `${Math.round((c.depthPx / (box.y1 - box.y0)) * 100)}% of length` : "", [perCm, box]);

  const paint = useMemo(() => dye && { rgb: hexToRgb(dye.hex), strength }, [dye, strength]);
  const layers = useMemo(() => {
    if (!piece || !mask) return null;
    const off = piece.mask.map((v, i) => (v && !mask[i] ? 1 : 0)) as Mask;
    return { kept: toCanvas(renderGarment(piece.img, mask, paint, null, cuts)), off: toCanvas(renderGarment(piece.img, off, null, null)) };
  }, [piece, mask, paint, cuts]);
  const faint = useMemo(() => !!(piece && dye && dyeWontShow(clothColour(piece.img, piece.mask), hexToRgb(dye.hex))), [piece, dye]);

  const room = useMemo(() =>
    piece && mask && perCm && cuts.some((c) => c.kind.includes("side")) ? roomLeft(mask, piece.mask, piece.img.width, piece.img.height, perCm, piece.type) : null, [piece, mask, perCm, cuts]);
  const tightness = room?.tight ? `Only ${room.around} cm is left around the ${room.part}. Most adults couldn\u2019t get into it.` : undefined;

  const title = useMemo(() => {
    if (!piece || !mask || !box) return "";
    const b = bounds(mask, piece.img.width, piece.img.height);
    return describe(piece.type, cuts, (b.y1 - b.y0) / (box.y1 - box.y0), dye?.name ?? null);
  }, [piece, mask, box, cuts, dye]);

  const cut = useCallback((stroke: Point[]) => {
    if (!piece || !mask) return;
    const made = cutAlong(mask, piece.img.width, piece.img.height, stroke, piece.type, piece.mask);
    if (!made) return setSay("That line didn't take anything off. Draw it right across the cloth.");
    setCuts((c) => [...c, made]);
    setSay("");
  }, [piece, mask]);

  const shortenBy = () => {
    if (!piece || !mask || !perCm) return;
    const b = bounds(mask, piece.img.width, piece.img.height);
    const y = b.y1 - Number(shorten) * perCm;
    if (!(Number(shorten) > 0) || y <= b.y0) return setSay("Enter how many centimetres to take off, less than the full length.");
    cut([{ x: b.x0 - 2, y }, { x: (b.x0 + b.x1) / 2, y }, { x: b.x1 + 2, y }]);
    setShorten("");
  };

  const altered = cuts.length > 0 || dye !== null;
  const busy = fits.now.state === "running" || fits.altered.state === "running";

  const fit = async () => {
    if (!piece || !mask) return;
    if (!altered) return setSay("Mark a cut or pick a dye first.");
    if (!photo) return setSay("Add a photo of you, or use our sample model.");
    if (!consent) return setSay("Tick the box to agree to the photo being processed.");
    setSay("");
    const { img } = piece;
    setView("mirror");
    const flat = (m: Mask, p: typeof paint, c: Cut[]) => toJpeg(frame(toCanvas(renderGarment(img, m, p, PAPER, c)), m, img));
    const [now, after] = await Promise.all([flat(piece.mask, null, []), flat(mask, paint, cuts)]);
    run("now", photo.blob, now, piece.type[0].toUpperCase() + piece.type.slice(1));
    run("altered", photo.blob, after, title);
  };

  const choosePhoto = async (src: Blob | string) => {
    try {
      const blob = await toJpeg(toCanvas(await loadRaster(src, 1600)));
      setPhoto({ blob, url: URL.createObjectURL(blob) });
      setSay("");
    } catch { setSay("That file couldn't be opened as a photo. Try a JPEG or PNG."); }
  };

  const saveCard = async () => {
    if (!piece || !layers) return;
    const { width, height } = piece.img;
    const c = canvas(width, height), g = c.getContext("2d")!;
    paintTable(g, layers, cuts, amount, 1, width / 700);
    const has = (part: string) => cuts.some((x) => x.kind.includes(part));
    const spare = [(has("hem") || has("leg")) && "3 cm at the hem", has("sleeve") && "2 cm on sleeves", has("side") && "1.5 cm down the sides", (has("neckline") || has("shoulder")) && "1 cm at the neck and shoulders"].filter(Boolean);
    const notes = [];
    if (cuts.length) notes.push(`Cut outside the chalk line, not on it, to leave cloth for the seam: ${spare.join(", ")}.`);
    if (has("side")) notes.push("Sides: cut front and back together, then sew them closed again along the chalk line. The amount is at the widest point.");
    if (dye) notes.push(`Dye it ${dye.name.toLowerCase()}. Cotton, linen, wool and silk take dye; polyester needs a different kind. Test an offcut first.`);
    notes.push("Measured from a photo, so allow a couple of centimetres either way. Pin it and check on the body before cutting.");
    const card = await drawCard({ title, garment: c, cuts: cuts.map((x) => ({ what: cap(x.kind), amount: `${amount(x)} off` })), notes, warning: tightness, fitted: fits.altered.url });
    const a = document.createElement("a");
    a.href = card.toDataURL("image/png");
    a.download = "chalkmark-cut-card.png";
    a.click();
  };

  return (
    <main className="shop">
      <section className="table" aria-label="Cutting table">
        <header>
          <p className="name">Chalkmark</p>
          {(fits.now.state !== "idle" || fits.altered.state !== "idle") && (
            <div className="views" role="group" aria-label="View">
              <button aria-pressed={view === "table"} onClick={() => setView("table")}>Table</button>
              <button aria-pressed={view === "mirror"} onClick={() => setView("mirror")}>Mirror</button>
            </div>
          )}
        </header>
        {view === "table" ? (
          <>
            {!altered && <h1>Draw the cut before you make it.</h1>}
            {piece && layers && <Table layers={layers} cuts={cuts} size={piece.img} amount={amount} onStroke={cut} />}
            {!altered && piece && <p className="hint">Drag a line across the dress, like chalk.</p>}
          </>
        ) : <Mirror now={fits.now} altered={fits.altered} photo={photo?.url} tight={!!tightness} />}
      </section>

      <aside className="rail">
        <section>
          <h2>The garment</h2>
          <label className="file">Use a photo of yours
            <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) place(f, piece?.type ?? "dress", ""); e.target.value = ""; }} />
          </label>
          <p className="quiet">Lay it flat on something plain, sleeves apart.</p>
          <div className="row">
            <label>It&rsquo;s a
              <select value={piece?.type ?? "dress"} onChange={(e) => piece && setPiece({ ...piece, type: e.target.value as GarmentType })}>
                {TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            <label>Full length, cm
              <input inputMode="decimal" value={lengthCm} placeholder="Measure it" onChange={(e) => setLengthCm(e.target.value.replace(/[^\d.]/g, ""))} />
            </label>
          </div>
        </section>

        <section>
          <h2>The cut</h2>
          {cuts.length === 0 ? <p className="quiet">Draw on the garment, or type an amount.</p> : (
            <ul className="cuts">{cuts.map((c, i) => <li key={i}><span>{cap(c.kind)}</span><b>{amount(c)} off</b></li>)}</ul>
          )}
          {tightness ? <p className="warn">{tightness} Rub out the side cuts and draw them further out.</p>
            : room && <p className="quiet">Leaves about {room.around} cm around the {room.part}. Check that against your own.</p>}
          <div className="row end">
            <label>Shorten by, cm
              <input inputMode="decimal" value={shorten} disabled={!perCm} onChange={(e) => setShorten(e.target.value.replace(/[^\d.]/g, ""))} onKeyDown={(e) => e.key === "Enter" && shortenBy()} />
            </label>
            <button onClick={shortenBy} disabled={!perCm || !shorten}>Mark it</button>
            <button onClick={() => setCuts((c) => c.slice(0, -1))} disabled={!cuts.length}>Rub out last</button>
          </div>
        </section>

        <section>
          <h2>The dye</h2>
          <div className="dyes" role="group" aria-label="Dye colour">
            <button className="swatch none" aria-pressed={!dye} onClick={() => setDye(null)}><i />None</button>
            {DYES.map((d) => (
              <button key={d.name} className="swatch" aria-pressed={dye?.name === d.name} onClick={() => setDye(d)}><i style={{ background: d.hex }} />{d.name}</button>
            ))}
          </div>
          {dye && <label className="slide">Time in the pot<input type="range" min={0.3} max={1} step={0.05} value={strength} onChange={(e) => setStrength(Number(e.target.value))} /></label>}
          {faint && <p className="warn">{dye?.name} will barely show on this cloth. Dye only makes a colour darker.</p>}
        </section>

        <section>
          <h2>The fitting</h2>
          <div className="you">
            {photo && <img src={photo.url} alt="The photo you chose" />}
            <div>
              <label className="file">{photo ? "Change photo" : "Add a photo of you"}
                <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) choosePhoto(f); e.target.value = ""; }} />
              </label>
              <button className="link" onClick={() => choosePhoto("/samples/model.jpg")}>Use our sample model</button>
              <p className="quiet">Standing, facing the camera, head to feet.</p>
            </div>
          </div>
          <label className="tick">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>This is me, or an adult who agreed. Clothsy AI processes the photo to make the picture and deletes it within 35 days.</span>
          </label>
        </section>
        <footer>
          <p className="say" role="status">{say}</p>
          <button className="go" disabled={busy} onClick={fit}>{busy ? "Fitting" : "See it on me"}</button>
                    <button className="save" disabled={!altered} onClick={saveCard}>Save the cut card</button>
        </footer>
      </aside>
    </main>
  );
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Crops to the garment with an even margin, so a cropped jacket and a long dress both fill the frame. */
function frame(c: HTMLCanvasElement, m: Mask, img: Raster) {
  const b = bounds(m, img.width, img.height);
  const pad = Math.round(Math.max(b.x1 - b.x0, b.y1 - b.y0) * 0.08);
  const w = b.x1 - b.x0 + pad * 2, h = b.y1 - b.y0 + pad * 2;
  const k = Math.max(1, 1024 / Math.max(w, h));
  const out = canvas(Math.round(w * k), Math.round(h * k)), g = out.getContext("2d")!;
  g.fillStyle = `rgb(${PAPER})`; g.fillRect(0, 0, out.width, out.height);
  g.imageSmoothingQuality = "high";
  g.drawImage(c, (pad - b.x0) * k, (pad - b.y0) * k, c.width * k, c.height * k);
  return out;
}

type Layers = { kept: HTMLCanvasElement; off: HTMLCanvasElement };

function paintTable(g: CanvasRenderingContext2D, l: Layers, cuts: Cut[], amount: (c: Cut) => string, fall: number, unit: number) {
  const { width: w, height: h } = l.kept;
  g.clearRect(0, 0, w, h);
  g.globalAlpha = 1 - 0.7 * fall;
  g.drawImage(l.off, 0, 0);
  g.globalAlpha = 1;
  g.drawImage(l.kept, 0, 0);
  for (const c of cuts) {
    drawChalk(g, c.stroke, 3.2 * unit);
    let sx = 0, sy = 0, n = 0;
    for (let i = 0; i < c.removed.length; i += 13) if (c.removed[i]) { const x = i % w; sx += x; sy += (i - x) / w; n++; }
    const size = 30 * unit, text = amount(c);
    g.font = `700 ${size}px Gaegu, cursive`;
    g.textAlign = "center"; g.textBaseline = "middle";
    const half = g.measureText(text).width / 2 + 6 * unit;
    const x = Math.min(w - half, Math.max(half, sx / n)), y = Math.min(h - size, Math.max(size, sy / n));
    g.lineWidth = 6 * unit; g.lineJoin = "round"; g.strokeStyle = "rgba(20,51,40,.85)";
    g.strokeText(text, x, y);
    g.fillStyle = "#f7f9fa"; g.fillText(text, x, y);
  }
}

function Table({ layers, cuts, size, amount, onStroke }: { layers: Layers; cuts: Cut[]; size: Raster; amount: (c: Cut) => string; onStroke: (p: Point[]) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef<Point[]>([]);
  const seen = useRef(cuts.length);
  const unit = size.width / 700;

  useEffect(() => {
    const g = ref.current?.getContext("2d");
    if (!g) return;
    const fresh = cuts.length > seen.current && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    seen.current = cuts.length;
    let id = 0;
    const from = performance.now();
    const step = (t: number) => {
      const p = fresh ? Math.min(1, Math.max(0, (t - from) / 420)) : 1;
      paintTable(g, layers, cuts, amount, 1 - (1 - p) ** 3, unit);
      if (p < 1) id = requestAnimationFrame(step);
    };
    step(from);
    document.fonts.load("700 30px Gaegu").then(() => { if (!fresh) step(from); });
    return () => cancelAnimationFrame(id);
  }, [layers, cuts, amount, unit]);

  const at = (e: React.PointerEvent): Point => {
    const r = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * size.width, y: ((e.clientY - r.top) / r.height) * size.height };
  };
  const end = () => {
    const pts = live.current;
    live.current = [];
    if (pts.length > 2) {
      paintTable(ref.current!.getContext("2d")!, layers, cuts, amount, 1, unit);
      onStroke(pts);
    }
  };
  return (
    <canvas ref={ref} width={size.width} height={size.height} aria-label="Your garment. Drag across it to mark a cut, or use the shorten box."
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); live.current = [at(e)]; }}
      onPointerMove={(e) => {
        if (!live.current.length) return;
        const p = at(e), last = live.current[live.current.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) < 2) return;
        live.current.push(p);
        drawChalk(ref.current!.getContext("2d")!, [last, p], 3.2 * unit);
      }}
      onPointerUp={end} onPointerCancel={end} />
  );
}

function Mirror({ now, altered, photo, tight }: { now: Fit; altered: Fit; photo?: string; tight: boolean }) {
  const [split, setSplit] = useState(50);
  const [clock, setClock] = useState(0);
  const running = now.state === "running" || altered.state === "running";
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);
  const started = altered.startedAt ?? now.startedAt;
  const both = now.state === "done" && altered.state === "done";

  if (altered.state === "failed") return <div className="mirror"><p className="message">{altered.error}</p></div>;
  if (altered.state !== "done") {
    return (
      <div className="mirror">
        {photo && <img className="waiting" src={photo} alt="Your photo" />}
        <p className="message">Pinning it on you. {started && clock > started ? Math.round((clock - started) / 1000) : 0} seconds so far; most take under 30.</p>
      </div>
    );
  }
  return (
    <div className="mirror">
      <figure>
        <img src={altered.url} alt="You wearing the altered garment (AI-generated)" />
        {both && <img className="over" src={now.url} style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} alt="You wearing the garment as it is now (AI-generated)" />}
        {both && <><span className="seam" style={{ left: `${split}%` }} /><span className="tag l">As it is</span><span className="tag r">After</span>
          <input type="range" min={0} max={100} value={split} onChange={(e) => setSplit(Number(e.target.value))} aria-label="Compare the garment as it is with the altered one" /></>}
      </figure>
      <p className="message">
        {altered.standIn ? "Stand-in picture for development, not a real try-on." : `AI-generated by Clothsy AI in ${altered.seconds} seconds.`}
        {tight && " Your side cuts are too narrow to wear, so the picture shows it fuller than you drew it."}
        {now.state === "running" && " Still fitting it as it is now, to compare."}
        {now.state === "failed" && " The as-it-is-now picture didn't work, so there's nothing to compare with."}
      </p>
    </div>
  );
}
