import { expect, it } from "vitest";
import { simulaLavorazione } from "@/lib/controlloGestione/simulaLavorazione";
import { riepilogoContratto } from "@/lib/subappaltatori/riconciliazioneContratto";
import { subcontractStatistics } from "@/lib/orders/subcontractStatistics";
import { daSalvareImport, proponiImport } from "@/lib/subappaltatori/importaListinoDitta";

const base = { cliente: "1000", vendita: "42", ditta: "1000", costo: "25", interno: "1000", materiali: "5", altri: "2" };
it("distingue ricarico, marginalità e quantità non confrontabili", () => {
  const preventivo = simulaLavorazione(base, true)!;
  expect(preventivo).toMatchObject({ ricavi: 42000, costi: 32000, margine: 10000, ricarico: 31.25 });
  expect(preventivo.marginalita).toBeCloseTo(23.81);
  const maturato = { ...base, cliente: "400", ditta: "400", interno: "400" };
  expect(simulaLavorazione(maturato, true)).toMatchObject({ ricavi: 16800, margine: 4000 });
  const variante = { ...maturato, ditta: "420" };
  expect(simulaLavorazione(variante, true)).toMatchObject({ differenza: 20, extra: 500, margine: 3500 });
  expect(simulaLavorazione(variante, false)).toMatchObject({ differenza: null, extra: 0, margine: 3500 });
});
it("gestisce zero, perdita, arrotondamento per riga e prezzo mancante", () => {
  expect(simulaLavorazione({ ...base, vendita: "" }, true)).toBeNull();
  expect(simulaLavorazione({ ...base, vendita: "0" }, true)).toMatchObject({ marginalita: null, margine: -32000 });
  expect(simulaLavorazione({ ...base, cliente: "1", vendita: "1,005", ditta: "0", interno: "0" }, true)).toMatchObject({ ricavi: 1.01, ricarico: null });
});
it("valorizza solo le ore vendibili", () => {
  const ore = { ...base, cliente: "8", vendita: "38", interno: "8", materiali: "0", altri: "22", ditta: "0" };
  expect(simulaLavorazione(ore, true)).toMatchObject({ ricavi: 304, costi: 176, margine: 128 });
  expect(simulaLavorazione({ ...ore, cliente: "4" }, true)).toMatchObject({ ricavi: 152, costi: 176, margine: -24 });
});
it("non somma la fattura al SAL, riconcilia pagamenti e note di credito", () => {
  const c = { id: "c", stato: "attivo", importo_contrattuale: 18000 };
  const s = { id: "s", contratto_id: "c", stato: "verificato", importo_lordo: 5400, ritenuta_importo: 0, importo_netto: 5400, pagato_registrato: 1500 };
  const f = { id: "f", imponibile_totale: 4000 };
  expect(riepilogoContratto(c, [s,s], [f,f], [])).toMatchObject({ approvato: 5400, fatturato: 4000, maturatoNonFatturato: 1400, residuoSuApprovato: 12600, daPagare: 3900 });
  const sal = [{ ...s, oneri_quota: 100 }, { ...s, id: "x", stato: "contestato" }];
  const contratto = { ...c, oneri_sicurezza: 100 };
  const r = riepilogoContratto(contratto, sal, [f, { ...f, id: "z", stato: "rifiutata" }, { tipo_documento: "TD04", imponibile_totale: 100 }], []);
  expect(r).toMatchObject({ approvato: 5500, fatturato: 3900, maturatoNonFatturato: 1600 });
  expect(subcontractStatistics([contratto], sal)).toMatchObject({ verified: r.approvato, contracted: r.valore, paid: r.pagato });
});
it("blocca duplicati di voci nuove anche con unità equivalenti", () => {
  const riga = { riga: 2, codice: null as string | null, descrizione: "Posa", unita: "mq", prezzo: 18 };
  const righe = proponiImport([riga, { ...riga, riga: 3, unita: "m²" }], [], "d");
  expect(daSalvareImport(righe, () => true).errori).toHaveLength(1);
});
