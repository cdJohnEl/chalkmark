// A local stand-in for the Clothsy API, for working on the app without a key.
// It follows the documented request rules but only pastes the garment over the photo.
// It is not a try-on, and the app labels its pictures as stand-ins.
import http from "node:http";
import sharp from "sharp";

const images = new Map(), jobs = new Map(), PORT = 4010, DELAY = Number(process.env.DELAY ?? 5000);
const send = (res, status, body) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
const read = async (req) => { const c = []; for await (const x of req) c.push(x); return Buffer.concat(c); };

http.createServer(async (req, res) => {
  const path = req.url.replace("/api/v1", "");
  if (path.startsWith("/result/")) { res.writeHead(200, { "Content-Type": "image/jpeg" }); return res.end(jobs.get(path.slice(8))?.picture); }
  if (!req.headers.authorization?.startsWith("Bearer ")) return send(res, 401, { error: "No key", code: "INVALID_API_KEY" });
  if (req.method === "POST" && path === "/images") {
    const form = await new Response(await read(req), { headers: { "Content-Type": req.headers["content-type"] } }).formData();
    const id = "img_" + crypto.randomUUID();
    images.set(id, Buffer.from(await form.get("file").arrayBuffer()));
    return send(res, 201, { id, expiresAt: new Date(Date.now() + 864e5).toISOString() });
  }
  if (req.method === "POST" && path === "/tryons") {
    const b = JSON.parse(await read(req)), key = req.headers["idempotency-key"];
    if (!key) return send(res, 400, { error: "No key", code: "MISSING_IDEMPOTENCY_KEY" });
    if (b.consent !== true) return send(res, 403, { error: "Consent", code: "CONSENT_REQUIRED" });
    const p = images.get(b.personImageId), g = images.get(b.garmentImageId);
    if (!p || !g) return send(res, 400, { error: "Unknown image", code: "INVALID_IMAGE_ID" });
    if (!jobs.has(key)) {
      const m = await sharp(p).metadata();
      const cloth = await sharp(g).resize({ width: Math.round(m.width * 0.55) }).toBuffer({ resolveWithObject: true });
      const h = Math.min(cloth.info.height, Math.round(m.height * 0.8));
      const top = await sharp(cloth.data).extract({ left: 0, top: 0, width: cloth.info.width, height: h }).toBuffer();
      jobs.set(key, { at: Date.now(), picture: await sharp(p).composite([{ input: top, blend: "multiply", left: Math.round(m.width * 0.225), top: Math.round(m.height * 0.17) }]).jpeg().toBuffer() });
      console.log("try-on:", b.title);
    }
    return send(res, 202, { id: key, status: "pending", pollUrl: `/api/v1/tryons/${key}` });
  }
  const job = jobs.get(path.replace("/tryons/", ""));
  if (!job) return send(res, 404, { error: "Not found", code: "NOT_FOUND" });
  const done = Date.now() - job.at > DELAY;
  send(res, 200, { id: path.slice(8), status: done ? "success" : "pending", resultUrl: done ? `http://localhost:${PORT}/api/v1/result/${path.slice(8)}` : null });
}).listen(PORT, () => console.log("Stand-in fitting room on", PORT));
