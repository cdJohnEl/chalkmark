import sharp from "sharp";
import { ClothsyError, friendlyMessage } from "clothsy-ai";
import { allow, fittingRoom } from "@/lib/fitting";

export const maxDuration = 60;
const MAX = 4 * 1024 * 1024;
const say = (message: string, status: number) => Response.json({ message }, { status });

/** Starts one try-on: the wearer's photo plus the altered garment drawn in their browser. */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && URL.parse(origin)?.host !== request.headers.get("host")) return say("This request isn't allowed.", 403);
  const room = fittingRoom();
  if (!room) return say("The fitting room isn't connected yet. You can still chalk, dye and save a cut card.", 503);

  let form: FormData;
  try { form = await request.formData(); } catch { return say("Add a photo of yourself to try this on.", 400); }
  const photo = form.get("photo"), garment = form.get("garment");
  const requestId = String(form.get("requestId") ?? ""), title = String(form.get("title") ?? "").slice(0, 120);
  if (form.get("consent") !== "true") return say("Tick the box to agree to your photo being processed.", 400);
  if (!(photo instanceof Blob) || !(garment instanceof Blob)) return say("Add a photo of yourself to try this on.", 400);
  if (photo.size > MAX || garment.size > MAX) return say("That photo is over 4 MB. Try a smaller one.", 413);
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(requestId)) return say("Reload the page and try again.", 400);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  if (!allow(ip)) return say("You've used this hour's fittings. Your chalk marks are still here; come back in a bit.", 429);

  try {
    // Re-encoding proves these are images and drops any location data still attached.
    const [p, g] = await Promise.all([clean(photo), clean(garment)]);
    const [person, cloth] = await Promise.all([room.clothsy.images.upload(p), room.clothsy.images.upload(g)]);
    const started = await room.clothsy.tryons.create({
      person: { imageId: person.id },
      garment: { imageId: cloth.id },
      title: title || undefined,
      consent: true,
      idempotencyKey: requestId,
    });
    return Response.json({ id: started.id, standIn: room.standIn }, { status: 202 });
  } catch (error) {
    if (!(error instanceof ClothsyError)) return say("That file couldn't be read as a photo. Try a JPEG or PNG.", 415);
    console.error("[fit] start failed", error.code, error.status);
    return say(friendlyMessage(error), error.status && error.status < 500 && error.status !== 401 && error.status !== 402 ? error.status : 503);
  }
}

async function clean(file: Blob) {
  const out = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 40_000_000 })
    .rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
  return new Uint8Array(out);
}
