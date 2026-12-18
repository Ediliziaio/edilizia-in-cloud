import { describe, expect, it } from "vitest";
import { aziendeOggi, contaOggi } from "@/lib/commercialista/oggiStudio";
import type { VoceScadenzario } from "@/lib/commercialista/scadenzarioStudio";
import type { RigaQuadroStudio } from "@/lib/commercialista/quadroStudio";
import type { RigaChiusura } from "@/lib/commercialista/chiusuraPeriodo";

const voce = (company_id: string, scadenza: string, stato: VoceScadenzario["stato"] = "da_fare") =>
  ({ k: `${company_id}${scadenza}${stato}`, id: null, chiave: null, company_id, cliente: company_id, titolo: "F24", scadenza, tipo: "f24", stato, statoDaAzienda: false, assegnata_a: null, incaricato: null, nota: null, importo: null, chiusa_da: null, chiusa_il: null, superata: false }) as VoceScadenzario;
const quadro = (company_id: string, p: Partial<RigaQuadroStudio> = {}) =>
  ({ company_id, emesse: 0, emesse_imponibile: 0, emesse_iva: 0, emesse_imponibile_prec: 0, ricevute: 0, ricevute_imponibile: 0, ricevute_iva: 0, bozze: 0, scartate: 0, da_contabilizzare: 0, possibili_doppioni: 0, incassi_scaduti: 0, pagamenti_scaduti: 0, iva_periodicita: "mensile", iva_regime: "ordinario", ...p }) as RigaQuadroStudio;
const chiusa = (company_id: string, emesseOra: number, emesseAllora: number) =>
  ({ company_id, emesse: emesseOra, ricevute: 0, bozze: 0, scartate: 0, da_contabilizzare: 0, senza_importi: 0, possibili_doppioni: 0, iva_periodicita: "mensile", iva_regime: "ordinario", lipe_confermate: 0, lipe_inviate: 0, mesi_chiusi_azienda: 0, stato: "chiusa", controlli: [], nota: null, fotografia: { emesse: emesseAllora }, chiusa_da: null, chiusa_il: null, revisione: 1 }) as RigaChiusura;
const nomi = new Map([["alfa", "Edil Alfa"], ["beta", "Impianti Beta"], ["gamma", "Serramenti Gamma"], ["delta", "Costruzioni Delta"]]);
const base = { oggi: "2026-12-17", nomi, scadenze: [] as VoceScadenzario[], quadro: [] as RigaQuadroStudio[], chiusure: [] as RigaChiusura[], inAttesa: [] as { company_id: string }[] };

describe("Oggi del cruscotto dello studio", () => {
  it("una riga per azienda, urgenti prima, attesa dell'impresa in fondo, con motivo e azione", () => {
    const righe = aziendeOggi({ ...base,
      scadenze: [voce("alfa", "2026-12-10"), voce("alfa", "2026-12-16"), voce("alfa", "2026-12-20"), voce("alfa", "2026-12-01", "fatto")],
      quadro: [quadro("alfa", { da_contabilizzare: 2 }), quadro("gamma", { bozze: 1 }), quadro("delta")],
      inAttesa: [{ company_id: "beta" }],
    });
    expect(righe.map((r) => [r.nome, r.stato, r.operazioni])).toEqual([["Edil Alfa", "Urgente", 4], ["Serramenti Gamma", "Da verificare", 1], ["Impianti Beta", "Attesa impresa", 1]]);
    expect(righe[0].motivi[0]).toMatchObject({ testo: "2 attività scadute", azione: "Apri le 2 attività", vai: { studio: "/commercialista/scadenzario?stato=ritardo&cliente=alfa" } });
    expect(righe[0].motivi[1]).toMatchObject({ testo: "2 ricevute da contabilizzare", vai: { azienda: "/azienda/documenti/fatture-ricevute?filtro=da_contabilizzare" } });
    expect(righe[2].motivi[0].vai).toEqual({ studio: "/commercialista/richieste?stato=pending&filtroAzienda=beta" });
  });

  it("un periodo cambiato dopo la chiusura è urgente e dice cosa è cambiato", () => {
    const [r] = aziendeOggi({ ...base, chiusure: [chiusa("delta", 13, 12), chiusa("gamma", 5, 5)] });
    expect(r).toMatchObject({ nome: "Costruzioni Delta", stato: "Urgente" });
    expect(r.motivi[0].testo).toBe("Periodo chiuso cambiato dopo: emesse 12 → 13");
  });

  it("distingue aziende e operazioni, senza contare due volte la stessa azienda", () => {
    const righe = aziendeOggi({ ...base, scadenze: [voce("alfa", "2026-12-10"), voce("alfa", "2026-12-11"), voce("beta", "2026-12-12")], inAttesa: [{ company_id: "alfa" }, { company_id: "alfa" }] });
    const conti = Object.fromEntries(contaOggi(righe).map((c) => [c.value, [c.aziende, c.operazioni]]));
    expect(conti).toEqual({ scadute: [2, 3], messaggi: [0, 0], documenti: [0, 0], banca: [0, 0], riaperta: [0, 0], attesa: [1, 2] });
    expect(righe.find((r) => r.company_id === "alfa")!.operazioni).toBe(4);
  });

  it("il filtro «Chi» toglie le aziende di altri, ma le scadenze arrivano già filtrate per incaricato", () => {
    const righe = aziendeOggi({ ...base, scadenze: [voce("beta", "2026-12-10")], quadro: [quadro("beta", { bozze: 1 }), quadro("alfa", { bozze: 1 })], seguita: (id) => id === "alfa" });
    expect(righe.map((r) => [r.company_id, r.motivi.map((m) => m.categoria)])).toEqual([["beta", ["scadute"]], ["alfa", ["documenti"]]]);
  });
});

describe("«Oggi»: movimenti bancari", () => {
  it("una riga per azienda con i movimenti da lavorare, senza doppi conti; zero non entra", () => {
    const righe = aziendeOggi({ oggi: "2026-12-17", nomi: new Map([["a", "Alfa"]]), scadenze: [], quadro: [], chiusure: [], inAttesa: [],
      banca: [{ company_id: "a", da_lavorare: 7, con_proposta: 0, importo: 100, piu_vecchio: null }, { company_id: "b", da_lavorare: 0, con_proposta: 0, importo: 0, piu_vecchio: null }] });
    expect(righe).toHaveLength(1);
    expect(righe[0]).toMatchObject({ company_id: "a", stato: "Da verificare", operazioni: 7 });
    expect(righe[0].motivi[0]).toMatchObject({ categoria: "banca", testo: "7 movimenti da riconciliare", azione: "Apri la riconciliazione" });
    expect(contaOggi(righe).find((c) => c.value === "banca")).toMatchObject({ aziende: 1, operazioni: 7 });
  });
});
