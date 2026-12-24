"use client";
import { useCallback, useRef, useState } from "react";
import { hashBlobs } from "@/lib/browser";

export type Fit = { state: "idle" | "running" | "done" | "failed"; url?: string; seconds?: number; startedAt?: number; error?: string; standIn?: boolean };
export type Slot = "now" | "altered";
const IDLE: Fit = { state: "idle" };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs the two try-ons side by side. A garment and photo already fitted are reused, not paid for again. */
export function useFitting() {
  const [fits, setFits] = useState<Record<Slot, Fit>>({ now: IDLE, altered: IDLE });
  const cache = useRef(new Map<string, Fit>());
  const turn = useRef<Record<Slot, number>>({ now: 0, altered: 0 });

  const run = useCallback(async (slot: Slot, photo: Blob, garment: Blob, title: string) => {
    const mine = ++turn.current[slot];
    const set = (f: Fit) => { if (turn.current[slot] === mine) setFits((s) => ({ ...s, [slot]: f })); };
    const key = await hashBlobs(photo, garment, new Blob([title]));
    const known = cache.current.get(key);
    if (known) return set(known);
    const startedAt = Date.now();
    set({ state: "running", startedAt });
    try {
      const form = new FormData();
      form.set("photo", photo, "photo.jpg");
      form.set("garment", garment, "garment.jpg");
      form.set("title", title);
      form.set("consent", "true");
      form.set("requestId", crypto.randomUUID());
      const res = await fetch("/api/fit", { method: "POST", body: form });
      const start = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(start.message ?? "The fitting didn't start. Try again.");
      for (;;) {
        await wait(2500);
        if (turn.current[slot] !== mine) return;
        if (Date.now() - startedAt > 180_000) throw new Error("This fitting is taking too long. Try again.");
        const poll = await fetch(`/api/fit/${start.id}`).then((r) => r.json()).catch(() => ({ status: "pending" }));
        if (poll.status === "success") break;
        if (poll.status === "failed") throw new Error(poll.message ?? "That fitting didn't work. Try a clearer, full-length photo.");
      }
      const img = await fetch(`/api/fit/${start.id}/image`);
      if (!img.ok) throw new Error("The fitting finished but the picture didn't load. Try again.");
      const done: Fit = { state: "done", url: URL.createObjectURL(await img.blob()), seconds: Math.round((Date.now() - startedAt) / 1000), standIn: start.standIn };
      cache.current.set(key, done);
      set(done);
    } catch (e) {
      set({ state: "failed", error: e instanceof Error ? e.message : "Try again." });
    }
  }, []);

  const clear = useCallback(() => { turn.current.now++; turn.current.altered++; setFits({ now: IDLE, altered: IDLE }); }, []);
  return { fits, run, clear };
}
