import { renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useGuideAmmesse } from "@/components/guide/useGuideAmmesse";

const stato = vi.hoisted(() => ({ url: ["/azienda/documenti"] }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: false }) }));
// Come nella pagina vera: a ogni disegno un elenco nuovo con lo stesso contenuto.
vi.mock("@/hooks/useVociImpostazioni", () => ({ useVociImpostazioni: () => ({ voci: stato.url.map(url => ({ url })), isMobile: false }) }));
vi.mock("@/lib/guide/archivio", async originale => ({
  ...(await originale<typeof import("@/lib/guide/archivio")>()),
  filtroPermessi: ({ impostazioni }: { impostazioni: string[] }) => (p: string) => impostazioni.includes(p),
  caricaArchivio: async () => ({ guide: [{ id: "a", percorso: "/azienda/documenti" }, { id: "b", percorso: "/azienda/clienti" }] }),
}));

it("l'elenco resta lo stesso finché non cambiano i permessi", async () => {
  const { result, rerender } = renderHook(() => useGuideAmmesse());
  await waitFor(() => expect(result.current.guide.map(g => g.id)).toEqual(["a"]));
  const prima = result.current.guide;
  rerender();
  expect(result.current.guide).toBe(prima);
  stato.url = ["/azienda/documenti", "/azienda/clienti"];
  rerender();
  expect(result.current.guide.map(g => g.id)).toEqual(["a", "b"]);
});
