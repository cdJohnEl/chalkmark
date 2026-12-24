import "server-only";
import { Clothsy } from "clothsy-ai";

const standIn = process.env.CLOTHSY_BASE_URL?.startsWith("http://localhost") ?? false;
let client: Clothsy | undefined;

/** The one place the API key is read. Null means no key is set, and the UI says so. */
export function fittingRoom() {
  if (!process.env.CLOTHSY_API_KEY) return null;
  client ??= new Clothsy({ baseUrl: process.env.CLOTHSY_BASE_URL });
  return { clothsy: client, standIn };
}

// Keeps one visitor from spending every credit. In memory: enough for one small server.
const hits = new Map<string, number[]>();
export function allow(ip: string, limit = Number(process.env.FITTINGS_PER_HOUR ?? 12)) {
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= limit) { hits.set(ip, recent); return false; }
  recent.push(now);
  hits.set(ip, recent);
  return true;
}
