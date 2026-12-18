import { describe, expect, it } from "vitest";
import { avvioConPscDisponibile, prossimoPassoPos, statoPosCommessa } from "@/lib/sicurezza/posIter";
import { listaControlloCommessa, posDiRiferimento, vocePosDaStato, type DatiControllo } from "@/lib/sicurezza/documentiSicurezza";
import { avvio, CASI, contenuto, psc } from "./posStatoCasi";

const OGGI = "2026-12-18";
const vocePos = (pos: DatiControllo["pos"]) =>
  listaControlloCommessa({ oggi: OGGI, documenti: [], pos, subappaltatori: [], ponteggiMontati: false }).find((v) => v.chiave === "pos")!;

describe("stato del POS rispetto alla commessa: tabella dei casi", () => {
  it.each(CASI)("$nome", (caso) => {
    const stato = statoPosCommessa(caso, caso.avvio, OGGI);
    expect(stato.livello).toBe(caso.livello);
    if (caso.passo) expect(stato.prossimoPasso).toMatch(caso.passo);
    else expect(stato.prossimoPasso).toBeNull();
    // Rosso se e solo se c'è un esito negativo scritto; verde se e solo se non resta niente da fare.
    expect(stato.esitoNegativo).toBe(caso.livello === "negativo");
    expect(stato.livello === "a_posto").toBe(stato.prossimoPasso === null && !stato.esitoNegativo);
  });

  it.each(CASI)("la scheda commessa dà la stessa risposta: $nome", (caso) => {
    const stato = statoPosCommessa(caso, caso.avvio, OGGI);
    const voce = vocePos([vocePosDaStato(caso.status, stato)]);
    expect(voce.stato === "ok").toBe(stato.livello === "a_posto");
    if (stato.esitoNegativo) expect(voce.dettaglio).toMatch(/negativ/i);
    else if (stato.prossimoPasso) expect(voce.dettaglio).toBe(stato.prossimoPasso);
  });

  it.each(CASI)("il testo del passo è lo stesso per chi chiede solo quello: $nome", (caso) => {
    expect(prossimoPassoPos(caso, caso.avvio)).toBe(statoPosCommessa(caso, caso.avvio).prossimoPasso);
  });
});

describe("esito negativo registrato", () => {
  it("non dipende da psc_presente né dal ruolo scritto oggi, e il suo riquadro resta visibile per correggerlo", () => {
    for (const pscNelPos of [undefined, psc("1")]) for (const ruolo of ["affidataria", "esecutrice_subappalto"]) {
      const cse = statoPosCommessa({ status: "approvato", contenuto: contenuto(ruolo, pscNelPos), iter: { cse_esito: "negativo" } }, avvio("non_previsto"), OGGI);
      expect(cse.esitoNegativo).toBe(true);
      expect(cse.verificaCse).toBe(true);
      const aff = statoPosCommessa({ status: "approvato", contenuto: contenuto(ruolo, pscNelPos), iter: { affidataria_esito: "negativo" } }, avvio("non_previsto"), OGGI);
      expect(aff.esitoNegativo).toBe(true);
      expect(aff.verificaAffidataria).toBe(true);
    }
  });
  it("senza esiti negativi i riquadri seguono commessa e ruolo", () => {
    const solo = statoPosCommessa({ status: "approvato", contenuto: contenuto("affidataria"), iter: {} }, avvio("non_previsto"), OGGI);
    expect([solo.verificaCse, solo.verificaAffidataria]).toEqual([false, false]);
    const previsto = statoPosCommessa({ status: "approvato", contenuto: contenuto("esecutrice_subappalto"), iter: {} }, avvio("previsto", psc("1")), OGGI);
    expect([previsto.verificaCse, previsto.verificaAffidataria]).toEqual([true, true]);
  });
  it("contenuto o iter mancanti non fanno cadere la regola", () => {
    expect(statoPosCommessa({ status: "approvato", contenuto: null, iter: null }, null, OGGI).livello).toBe("da_fare");
  });
});

describe("termine scaduto", () => {
  it("né la data di ricezione vecchia né una data d'esito senza esito diventano positivo", () => {
    const base = { status: "approvato", contenuto: contenuto("affidataria", psc("1")) };
    const iter = { firma_datore_il: "2026-01-10", cse_inviato_il: "2026-01-11", cse_ricevuto_il: "2026-01-12" };
    expect(statoPosCommessa({ ...base, iter }, avvio("previsto", psc("1")), OGGI).livello).toBe("da_fare");
    expect(statoPosCommessa({ ...base, iter: { ...iter, cse_esito_il: "2026-02-01" } }, avvio("previsto", psc("1")), OGGI).livello).toBe("da_fare");
  });
  it("una firma o un esito con data futura non valgono", () => {
    const stato = statoPosCommessa({ status: "approvato", contenuto: contenuto("affidataria"), iter: { firma_datore_il: "2027-01-01" } }, avvio("non_previsto"), OGGI);
    expect(stato.prossimoPasso).toMatch(/firma/);
  });
});

describe("PSC dichiarato in Avvio ma file non più disponibile", () => {
  const fonte = (revisione: string) => { const { sha256: _sha, ...f } = psc(revisione); return { ...f, created_at: "" }; };
  it("vale solo se il file è ancora fra quelli della commessa", () => {
    const previsto = avvio("previsto", psc("1"));
    expect(avvioConPscDisponibile(previsto, [fonte("1")])?.psc).toEqual(psc("1"));
    expect(avvioConPscDisponibile(previsto, [fonte("2")])?.psc).toBeNull();
    expect(avvioConPscDisponibile(previsto, [])?.psc).toBeNull();
    expect(avvioConPscDisponibile(previsto, undefined)?.psc).toBeNull();
    expect(avvioConPscDisponibile(avvio("non_previsto"), undefined)?.stato).toBe("non_previsto");
    expect(avvioConPscDisponibile(undefined, [])).toBeNull();
  });
});

describe("scheda commessa con più POS", () => {
  const ok: DatiControllo["pos"][number] = { status: "approvato", verificaNegativa: false, prossimoPasso: null };
  const negativo = { status: "approvato", verificaNegativa: true, prossimoPasso: "Verifica negativa. Prepara una revisione." };
  it("un esito negativo su un POS più vecchio non sparisce dietro l'ultimo creato", () => {
    expect(posDiRiferimento([ok, negativo])).toBe(negativo);
    expect(vocePos([ok, negativo]).stato).toBe("in_corso");
    expect(vocePos([ok, negativo]).dettaglio).toMatch(/negativ/i);
  });
  it("un POS archiviato non decide, nemmeno se è l'ultimo o se ha un esito negativo", () => {
    const archiviato = { status: "archiviato", verificaNegativa: true, prossimoPasso: "Completa e approva la bozza." };
    expect(posDiRiferimento([archiviato, ok])).toBe(ok);
    expect(vocePos([archiviato, ok]).stato).toBe("ok");
  });
  it("senza esiti negativi resta il più recente, e senza POS la voce manca", () => {
    const bozza = { status: "bozza", verificaNegativa: false, prossimoPasso: "Completa e approva la bozza." };
    expect(posDiRiferimento([bozza, ok])).toBe(bozza);
    expect(vocePos([]).stato).toBe("manca");
  });
});
