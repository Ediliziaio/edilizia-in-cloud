import { webcrypto } from "node:crypto";
import { expect, it, vi } from "vitest";
import { idPostCsv, isUuid } from "@/lib/social/storage";

it("un nuovo tentativo CSV mantiene la stessa chiave solo per la stessa azienda, destinazione e contenuto", async () => {
  vi.stubGlobal("crypto", webcrypto);
  try {
    const post = { id: "bulk-1", contentType: "post", text: "Cantiere", hashtags: ["#casa"],
      created_at: "2026-03-01", scheduled_at: "2026-04-04T10:00:00Z", platforms: ["facebook", "instagram"],
      targetPageIds: { facebook: "a", instagram: "b" }, status: "scheduled" as const };
    const id = await idPostCsv("A", post);
    expect(isUuid(id)).toBe(true);
    expect(await idPostCsv("A", { ...post, platforms: [...post.platforms].reverse(), created_at: "2026-03-02", id: "bulk-2" })).toBe(id);
    expect(await idPostCsv("B", post)).not.toBe(id);
    expect(await idPostCsv("A", { ...post, text: "Altro" })).not.toBe(id);
    expect(await idPostCsv("A", { ...post, scheduled_at: "2026-04-05T10:00:00Z" })).not.toBe(id);
    expect(await idPostCsv("A", { ...post, targetPageIds: { facebook: "c", instagram: "b" } })).not.toBe(id);
  } finally { vi.unstubAllGlobals(); }
});
