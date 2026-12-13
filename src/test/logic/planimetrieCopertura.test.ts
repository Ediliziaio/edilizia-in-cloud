import { it, expect } from "vitest";
import {
  coperturaRender,
  chiaveStanza,
} from "@/lib/planimetrie/render/copertura";
import { lavoriDaFare } from "@/lib/planimetrie/render/renderInSerie";
import { IDEE_PRONTE } from "@/modules/render-stanza/lib/ideePronte";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import type { RenderDellaPianta } from "@/lib/planimetrie/render/renderDallaPianta";
const doc = {
  livelli: [
    { id: "pt", proposte: [{ id: "A" }] },
    { id: "p1", proposte: [] },
  ],
} as unknown as Planimetria;
function sessione(
  id: string,
  livello_id: string,
  versione = 3,
  materiali_ambito = "progetto:A",
): RenderDellaPianta {
  return {
    id,
    status: "completed",
    result_urls: [id],
    created_at: new Date().toISOString(),
    saved_to_gallery: false,
    planimetria: {
      planimetria_id: "p",
      livello_id,
      versione,
      locale_id: "a",
      ambito: livello_id === "pt" ? "progetto:A" : "fatto",
      materiali_ambito,
      partenza: "vista_3d",
    },
  };
}
it("separa piani, versioni e finiture di progetto", () => {
  const c = coperturaRender(doc, 3, "progetto:A", [
    sessione("vecchia", "pt", 2),
    sessione("altra", "p1", 3, "fatto"),
    sessione("sopra", "p1"),
    sessione("sotto", "pt"),
  ]);
  expect(c.attuali.get(chiaveStanza("pt", "a"))).toBe("sotto");
  expect(c.attuali.get(chiaveStanza("p1", "a"))).toBe("sopra");
  expect(c.gallerie.get(chiaveStanza("pt", "a"))).toHaveLength(2);
  const jobs = lavoriDaFare(
    ["pt", "p1"].map((livelloId) => ({ id: "a", nome: "Camera", livelloId })),
    IDEE_PRONTE.slice(0, 1),
  );
  expect(jobs[0].chiave).not.toBe(jobs[1].chiave);
});
it("ignora risultati vuoti e richieste scadute", () => {
  const c = coperturaRender(doc, 3, "progetto:A", [
    { ...sessione("vuota", "pt"), result_urls: [] },
    { ...sessione("ferma", "pt"), status: "pending", created_at: "2020-01-01" },
    { ...sessione("attiva", "p1"), status: "processing" },
  ]);
  expect(c.attuali.size).toBe(0);
  expect([...c.inCorso]).toEqual([chiaveStanza("p1", "a")]);
});
