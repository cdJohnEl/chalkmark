import { fittingRoom } from "@/lib/fitting";

/** Passes the finished picture through our own address so it can be drawn onto the cut card. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const room = fittingRoom();
  if (!room || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return new Response(null, { status: 404 });
  try {
    const t = await room.clothsy.tryons.retrieve(id);
    if (t.status !== "success" || !t.resultUrl) return new Response(null, { status: 404 });
    const img = await fetch(t.resultUrl);
    const type = img.headers.get("content-type") ?? "";
    if (!img.ok || !type.startsWith("image/")) return new Response(null, { status: 502 });
    return new Response(img.body, { headers: { "Content-Type": type, "Cache-Control": "private, max-age=3600" } });
  } catch {
    return new Response(null, { status: 502 });
  }
}
