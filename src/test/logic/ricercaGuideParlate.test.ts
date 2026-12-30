import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { creaRicerca, type EsitoRicerca, type GuidaIndicizzata } from "@/lib/guide/ricerca";
import parlate from "../fixtures/guideDomandeParlate.json";

const { guide } = JSON.parse(readFileSync("public/guide/indice.json", "utf8")) as { guide: GuidaIndicizzata[] };
const { cerca } = creaRicerca(guide);
const mostrate = (e: EsitoRicerca) => (e.tipo === "trovata" ? [e.guida] : e.tipo === "nessuna" ? e.vicine : e.guide).map(g => g.id);

describe("domande scritte come parla il cliente", { timeout: 60_000 }, () => {
  it.each(parlate as [string, string][])("«%s» porta per prima a %s", (domanda, attesa) => {
    expect(mostrate(cerca(domanda))[0]).toBe(attesa);
  });
});

it("ai guai tecnici risponde in breve invece di aprire la guida di un altro lavoro", () => {
  for (const [domanda, parola] of [["pagina bianca", "Ricarica"], ["il programma è lento", "Ricarica"], ["come si installa sul telefono", "schermata Home"], ["non vedo il pulsante salva", "permesso"]]) {
    expect(cerca(domanda), domanda).toMatchObject({ tipo: "nessuna", chiedi: expect.stringContaining(parola) });
  }
  for (const domanda of ["installare gli infissi in cantiere", "carica le foto dal telefono"]) expect(cerca(domanda), domanda).not.toHaveProperty("chiedi");
});

it("capisce le abbreviazioni da messaggino", () => {
  expect(cerca("xke nn parte la fattura")).toEqual(cerca("perche non parte la fattura"));
});
