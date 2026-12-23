import { describe, expect, it } from "vitest";
import { periodoDaCodice, type RigaChiusura } from "@/lib/commercialista/chiusuraPeriodo";
import {
  avanzamentoRevisione, controlliRevisione, motiviRiapertura, nelFiltro, puoVerificare, serveMotivo, situazioneRevisione, testoSollecito, type RigaRevisione,
} from "@/lib/commercialista/revisioneMese";

const nov = periodoDaCodice("2026-11", new Date(2026, 11, 17))!;
const t4 = periodoDaCodice("2026-T4", new Date(2027, 0, 20))!;
const chiusura = (c: Partial<RigaChiusura> = {}): RigaChiusura => ({ company_id: "a", emesse: 10, ricevute: 5, bozze: 0, scartate: 0, da_contabilizzare: 0, senza_importi: 0, possibili_doppioni: 0,
  iva_periodicita: null, iva_regime: null, lipe_confermate: 0, lipe_inviate: 0, mesi_chiusi_azienda: 0, stato: "aperta", controlli: [], nota: null, fotografia: null, chiusa_da: null, chiusa_il: null, revisione: 1, ...c });
const riga = (controllo: RigaRevisione["controllo"], stato: RigaRevisione["stato"], r: Partial<RigaRevisione> = {}): RigaRevisione => ({ company_id: "a", controllo, stato, assegnato_a: null, motivo: null,
  verificato_da: null, verificato_il: null, fonti: null, sollecitato_il: null, revisione: 1, aggiornato_da: null, aggiornato_il: null, ...r });
const per = (c: ReturnType<typeof controlliRevisione>, k: string) => c.find((x) => x.chiave === k)!;

describe("revisione del mese", () => {
  it("una spunta di prima vale verificato senza traccia; senza niente si parte da «da iniziare»", () => {
    const c = controlliRevisione(chiusura({ controlli: ["banca"] }), [], {}, nov);
    expect(per(c, "banca")).toMatchObject({ stato: "verificato", spuntaVecchia: true });
    expect(per(c, "f24")).toMatchObject({ stato: "da_iniziare", spuntaVecchia: false });
    expect(avanzamentoRevisione(c)).toEqual({ fatti: 1, totale: 5 });
  });

  it("la riga di revisione vince sulla spunta e ogni controllo porta i suoi segnali, con la pagina dove si sistemano", () => {
    const c = controlliRevisione(chiusura({ controlli: ["banca"], bozze: 2, da_contabilizzare: 3, iva_regime: "ordinario", iva_periodicita: "trimestrale" }),
      [riga("banca", "in_lavorazione")], { banca: { da_lavorare: 4, con_proposta: 1 }, scadute: 2 }, t4);
    expect(per(c, "banca")).toMatchObject({ stato: "in_lavorazione", spuntaVecchia: false, aperti: 4 });
    expect(per(c, "banca").segnali[0]).toMatchObject({ testo: "4 movimenti da riconciliare (1 con una proposta pronta)", pagina: "/azienda/tesoreria?tab=riconciliazione" });
    expect(per(c, "documenti_ricevuti").segnali.map((s) => s.testo)).toEqual(["2 fatture in bozza"]);
    expect(per(c, "prima_nota").segnali.map((s) => s.testo)).toEqual(["3 ricevute da contabilizzare"]);
    expect(per(c, "registri_iva").segnali.map((s) => s.testo)).toEqual(["LIPE da confermare"]);
    expect(per(c, "f24").segnali[0]).toMatchObject({ testo: "2 scadenze arretrate", studio: true });
    // La banca non letta non si finge a posto.
    expect(per(controlliRevisione(chiusura(), [], {}, nov), "banca").info).toEqual(["Movimenti bancari non letti"]);
  });

  it("dopo la verifica: un problema che cresce o una fattura in più riapre, un miglioramento no", () => {
    expect(motiviRiapertura({ da_contabilizzare: 0 }, { da_contabilizzare: 2 })).toEqual(["ricevute da contabilizzare 0 → 2"]);
    expect(motiviRiapertura({ da_contabilizzare: 3 }, { da_contabilizzare: 1 })).toEqual([]);
    expect(motiviRiapertura({ emesse: 10 }, { emesse: 9 })).toEqual(["fatture emesse 10 → 9"]);
    expect(motiviRiapertura({ lipe_confermate: 1 }, { lipe_confermate: 0 })).toEqual(["LIPE confermate 1 → 0"]);
    // La banca non letta adesso non riapre niente.
    expect(motiviRiapertura({ movimenti: 0 }, {})).toEqual([]);

    const fonti = { emesse: 10, ricevute: 5, scartate: 0, bozze: 0, senza_importi: 0, possibili_doppioni: 0 };
    const r = chiusura({ emesse: 11 });
    const c = controlliRevisione(r, [riga("documenti_ricevuti", "verificato", { fonti, verificato_il: "2026-12-03T10:00:00Z" })], {}, nov);
    expect(per(c, "documenti_ricevuti")).toMatchObject({ stato: "da_verificare", salvato: "verificato", riaperto: ["fatture emesse 10 → 11"] });
    expect(nelFiltro("riaperti", c)).toBe(true);
    expect(nelFiltro("da_verificare", c)).toBe(true);
  });

  it("fuori incarico vale «non applicabile» in ogni periodo; la riga del periodo vince, la spunta di prima no", () => {
    const fuori = [{ company_id: "a", controllo: "f24" as const, motivo: "Niente dipendenti", deciso_da: "Anna", deciso_il: "2026-09-01T10:00:00Z" }];
    const c = controlliRevisione(chiusura({ controlli: ["f24"] }), [], {}, nov, fuori);
    expect(per(c, "f24")).toMatchObject({ stato: "non_applicabile", spuntaVecchia: false, fuoriIncarico: { motivo: "Niente dipendenti" } });
    expect(per(controlliRevisione(chiusura(), [riga("f24", "in_lavorazione")], {}, nov, fuori), "f24").stato).toBe("in_lavorazione");
    const tutti = (["documenti_ricevuti", "prima_nota", "banca", "registri_iva"] as const).map((k) => riga(k, "verificato"));
    expect(situazioneRevisione(chiusura(), controlliRevisione(chiusura(), tutti, {}, nov, fuori))).toBe("pronta");
  });

  it("pronta solo con tutti i controlli conclusi; chiusa e poi riaperta diventa «cambiata»", () => {
    const tutti = (["documenti_ricevuti", "prima_nota", "banca", "registri_iva"] as const).map((k) => riga(k, "verificato"));
    const c = controlliRevisione(chiusura(), [...tutti, riga("f24", "non_applicabile", { motivo: "Nessun dipendente" })], {}, nov);
    expect(situazioneRevisione(chiusura(), c)).toBe("pronta");
    expect(situazioneRevisione(chiusura(), controlliRevisione(chiusura(), tutti, {}, nov))).toBe("da_lavorare");
    const chiusa = chiusura({ stato: "chiusa", emesse: 11 });
    const riaperta = controlliRevisione(chiusa, [riga("documenti_ricevuti", "verificato", { fonti: { emesse: 10 } })], {}, nov);
    expect(situazioneRevisione(chiusa, riaperta)).toBe("cambiata");
  });

  it("verifica chi segue il cliente o un amministratore; il motivo serve per «non applicabile» e per verificare con cose aperte", () => {
    expect(puoVerificare({ user_id: "io", ruolo: "collaborator" }, "io")).toBe(true);
    expect(puoVerificare({ user_id: "io", ruolo: "collaborator" }, "luca")).toBe(false);
    expect(puoVerificare({ user_id: "io", ruolo: "admin" }, null)).toBe(true);
    expect(puoVerificare({ user_id: "io", ruolo: "viewer" }, "io")).toBe(false);
    expect(puoVerificare(undefined, "io")).toBe(false);
    expect(serveMotivo("non_applicabile", { aperti: 0 })).toBe(true);
    expect(serveMotivo("verificato", { aperti: 2 })).toBe(true);
    expect(serveMotivo("verificato", { aperti: 0 })).toBe(false);
    expect(serveMotivo("in_lavorazione", { aperti: 2 })).toBe(false);
  });

  it("i filtri e un solo sollecito per impresa con tutto ciò che si aspetta", () => {
    const c = controlliRevisione(chiusura({ bozze: 1 }), [riga("documenti_ricevuti", "attesa_impresa", { assegnato_a: "io", motivo: "Mancano le fatture dei ponteggi" }), riga("banca", "attesa_impresa", { motivo: "Manca l’estratto conto di BCC" }), riga("f24", "attesa_impresa")], {}, nov);
    expect(nelFiltro("miei", c, "io")).toBe(true);
    expect(nelFiltro("miei", c, "luca")).toBe(false);
    expect(nelFiltro("attesa", c)).toBe(true);
    expect(testoSollecito("Impresa Alfa", nov, c)).toBe([
      "Buongiorno, per completare la revisione di novembre 2026 di Impresa Alfa ci servono ancora:",
      "- Documenti del periodo: Mancano le fatture dei ponteggi; 1 fattura in bozza",
      "- Banca: Manca l’estratto conto di BCC",
      "- Scadenze e F24",
      "", "Grazie.",
    ].join("\n"));
    expect(testoSollecito("Impresa Alfa", nov, controlliRevisione(chiusura(), [], {}, nov))).toBeNull();
  });
});
