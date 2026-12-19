import { expect, it } from "vitest";
import { controlliFatturaSdi } from "../../../supabase/functions/_shared/controlliFatturaSdi";

function verifica(provincia: string, paese = "IT", tipo = "fattura") {
  return controlliFatturaSdi({ tipo, cliente_snapshot: {
    indirizzo_comune: "Milano", indirizzo_nazione: paese, indirizzo_provincia: provincia,
  }}).find(p => p.field === "cliente_snapshot.indirizzo_provincia");
}
it("segnala la provincia omessa o non rappresentabile nell'XML italiano", () => {
  for (const p of ["M1", "RM", "ZZ"]) expect(verifica(p)?.severity).toBe("error");
  for (const p of ["", " ", "Milano"]) expect(verifica(p)).toBeUndefined();
  expect(verifica(" mi ")).toBeUndefined();
});
it("esclude sedi estere e integrazioni estere", () => {
  expect(verifica("", "FR")).toBeUndefined();
  expect(verifica("", "", "integrazione_beni_ue")).toBeUndefined();
});

it("controlla le rate sul netto senza sostituire il lordo o alterare gli importi", () => {
  const blocca = (netto: number, ...rate: number[]) => controlliFatturaSdi({
    metodo_pagamento_codice: "MP12", totale_documento: 122, totale_da_pagare: netto,
    scadenze_pagamento: rate.map(importo => ({ importo })),
  }).some(p => p.field === "scadenze_pagamento" && p.severity === "error");
  expect(blocca(100, 0)).toBe(true);
  expect(blocca(100, 100, 0)).toBe(true);
  expect(blocca(100, 99.99)).toBe(true);
  expect(blocca(100, 30, 70)).toBe(false);
  expect(blocca(0, 0)).toBe(false);
});

import { sedeFiscale, normalizzaSede } from "../../../supabase/functions/_shared/sedeFiscale";
it("riconosce Varese e VA, senza cambiare la fonte o dedurre dati italiani per esteri", () => {
  for (const p of ["", " va ", "Varese", "VARESE"]) {
    const s = {indirizzo_comune:"Varese", indirizzo_cap:"21100", indirizzo_provincia:p};
    expect(sedeFiscale(s)).toMatchObject({sigla:"VA",regione:"Lombardia"});
    expect(normalizzaSede(s).indirizzo_provincia).toBe("VA");
    expect(s.indirizzo_provincia).toBe(p);
    expect(sedeFiscale({...s,indirizzo_nazione:"CH"})).toEqual({});
    expect(sedeFiscale({...s,indirizzo_cap:"20121"}).errore).toBeTruthy();
  }
});
it("blocca il netto zero non giustificato e conserva split e ritenute", () => {
  const controlla = (totale_da_pagare:number, extra={}) => controlliFatturaSdi({
    tipo:"fattura",metodo_pagamento_codice:"MP12",totale_documento:122,totale_da_pagare,
    riepilogo_iva:[{imponibile:100,aliquota:"22",imposta:22}],...extra
  }).filter(p=>p.severity==="error").map(p=>p.field);
  expect(controlla(0)).toContain("totale_da_pagare");
  expect(controlla(121.99)).toContain("totale_da_pagare");
  expect(controlla(122,{metodo_pagamento_codice:null})).toContain("metodo_pagamento_codice");
  expect(controlla(100,{esigibilita_iva:"S"})).not.toContain("totale_da_pagare");
  expect(controlla(102,{ritenuta_acconto:true,ritenuta_importo:20})).not.toContain("totale_da_pagare");
});
it("confronta il totale con i riepiloghi e verifica anche l’IVA", () => {
  const p = controlliFatturaSdi({tipo:"fattura", metodo_pagamento_codice:"MP05",totale_documento:122,totale_da_pagare:122,
    riepilogo_iva:[{imponibile:100,aliquota:"22",imposta:21}]});
  expect(p.map(v=>v.field)).toEqual(expect.arrayContaining(["totale_documento","riepilogo_iva"]));
});

it("la ricerca della via sostituisce la vecchia sede senza perdere il civico", async () => {
  const { indirizzoFattura } = await import("@/lib/fatturazione/indirizzoFattura");
  const prima = {indirizzo_cap:"00100", indirizzo_provincia:"RM"};
  const via = {via:"Via Roma 12/A", citta:"Varese", provincia:"", cap:"21100"};
  expect(indirizzoFattura(via)).toEqual({indirizzo_via:"Via Roma 12/A", indirizzo_comune:"Varese", indirizzo_cap:"21100", indirizzo_provincia:"VA"});
  expect({...prima,...indirizzoFattura({...via,cap:"",citta:""})}).toMatchObject({indirizzo_cap:"",indirizzo_provincia:""});
});
