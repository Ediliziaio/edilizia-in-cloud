import { describe, expect, it } from "vitest";
import { incarichiSottofasi, selezionaLavorazione, ambitiOperativi, giorniPrevisti, previsionalePersone, vociDelSubappalto } from "@/lib/orders/previsionaleLavoro";
import { calendarioCantiere } from "@/lib/orders/sottofasi";

describe("pianificazione delle lavorazioni", () => {
  const fase = { id: "fase", faseId: "fase", nome: "Serramenti" };
  const voce = { id: "voce-1", faseId: fase.id, sottofaseId: "posatura", voceId: "v1", nome: "Posa" };
  const voce2 = { ...voce, id: "voce-2", voceId: "v2" };
  const altraFase = { id: "f2", faseId: "f2", nome: "Finiture" };
  const altraVoce = { id: "voce-3", faseId: "f2", voceId: "v3", nome: "Tinteggio" };

  it("mantiene il focus sulle destinazioni e sostituisce fase e figli senza sovrapporli", () => {
    const albero = [fase, voce, voce2, altraFase];
    const scelta = selezionaLavorazione(albero, { ids: [fase.id, altraFase.id], attiva: fase.id }, voce, true);
    expect(scelta).toEqual({ ids: [altraFase.id, voce.id], attiva: voce.id });
    const tutte = selezionaLavorazione(albero, scelta, voce2, true);
    expect(selezionaLavorazione(albero, tutte, fase, true)).toEqual({ ids: [altraFase.id, fase.id], attiva: fase.id });
    expect(selezionaLavorazione(albero, scelta, voce, false)).toEqual({ ids: [altraFase.id], attiva: altraFase.id });
    expect(selezionaLavorazione(albero, scelta, { id: "commessa", nome: "Tutto", faseId: null }, true).ids).toEqual(["commessa"]);
  });

  it("raggruppa 29 sottofasi per risorsa e salta incarichi esistenti e doppioni", () => {
    const righe = Array.from({ length: 29 }, (_, i) => ({ ...voce, id: String(i), sottofaseId: "s" + i }));
    const gruppi = incarichiSottofasi([...righe, righe[0], altraFase], ["a", "a", "b"], ["team"],
      (id, _, a) => id === "b" || (id === "a" && a.id === "0"));
    expect(gruppi.map(g => [g.id, g.tipo, g.sottofaseIds.length])).toEqual([["a", "persona", 28], ["team", "squadra", 29]]);
    expect(gruppi[0].sottofaseIds).not.toContain("s0");
  });

  it("normalizza fase e figli, ma nel computo conserva tutte le voci misurabili", () => {
    const albero = [fase, voce, voce2, altraFase, altraVoce];
    expect(ambitiOperativi([fase, voce, voce2])).toEqual([fase]);
    expect(ambitiOperativi([voce, voce2])).toEqual([voce]);
    expect(vociDelSubappalto([fase, voce], albero).sort()).toEqual(["v1", "v2"]);
    expect(vociDelSubappalto([voce], albero)).toEqual(["v1"]);
  });

  it("conta estremi, festività e fine settimana nel calendario di cantiere", () => {
    const chiusure = new Set(["2026-04-06"]);
    expect(giorniPrevisti("2026-04-03", "2026-04-07", calendarioCantiere({ sabato: false, chiusure }))).toBe(2);
    expect(giorniPrevisti("2026-04-03", "2026-04-07", calendarioCantiere({ sabato: true, chiusure }))).toBe(3);
    expect(giorniPrevisti("2026-02-30", "2026-03-02", () => true)).toBeNull();
    expect(giorniPrevisti("2026-04-07", "2026-04-03", () => true)).toBeNull();
  });

  it("ripartisce il monte ore senza contare due volte il componente di una squadra", () => {
    const persona = { id: "mario", tariffa: 25 };
    const esito = previsionalePersone([persona, persona, { id: "luca", tariffa: 30 }], 24, 3);
    expect(esito).toEqual({ costo: 1320, mancanti: 0, ripartizione: [8, 8, 8] });
    const frazioni = previsionalePersone([persona], 8, 3).ripartizione;
    expect(Math.round(frazioni.reduce((a, b) => a + b, 0) * 1e6)).toBe(8e6);
  });

  it("mantiene visibile una tariffa mancante", () => {
    expect(previsionalePersone([{ id: "mario", tariffa: 25 }, { id: "luca", tariffa: null }], 16, 1))
      .toEqual({ costo: 400, mancanti: 1, ripartizione: [16] });
  });
});

it("non inventa costi per voci, operai senza tariffa o assegnazioni esistenti", async () => {
  const { nuoviIncarichiDiretti } = await import("@/lib/orders/previsionaleLavoro");
  const fase = { id: "f", nome: "Fase", faseId: "f" };
  const risultato = nuoviIncarichiDiretti([fase, { ...fase, id: "s", sottofaseId: "s" }],
    ["p", "p", "q", "r"], [3, 5], new Map([["p", 25], ["r", 20]]), id => id === "r");
  expect(risultato).toEqual({ righe: [{ persona: "p", ambito: fase, ore: 3 }, { persona: "q", ambito: fase, ore: null }],
    ore: 3, costo: 75, senzaStima: 1 });
});
