import { friendlyMessage, RateLimitError } from "clothsy-ai";
import { fittingRoom } from "@/lib/fitting";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const room = fittingRoom();
  if (!room || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return Response.json({ message: "That fitting could not be found." }, { status: 404 });
  try {
    const t = await room.clothsy.tryons.retrieve(id);
    return Response.json({ status: t.status, message: t.message }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    // Being told to slow down is not a failed fitting; the browser just asks again.
    if (error instanceof RateLimitError) return Response.json({ status: "pending" });
    return Response.json({ message: friendlyMessage(error) }, { status: 503 });
  }
}
