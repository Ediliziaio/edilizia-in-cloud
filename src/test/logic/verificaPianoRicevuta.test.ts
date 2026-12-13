import { it, expect } from "vitest";
import { verificaPianoRicevuta } from "@/lib/fatturazione/verificaPianoRicevuta";
const base = { totale_documento: 122, piano_pagamento: [{importo: 100}], tipo_documento: "TD01" };
it("distinguere importi assenti, non validi, incompleti e piano a zero", () => {
  expect(verificaPianoRicevuta({...base,totale_documento:null})).toEqual({motivo:"totale"});
  for(const importo of ["", null, -1, "1e2", "100.001", "100,00", false])
    expect(verificaPianoRicevuta({...base,piano_pagamento:[{importo}]})).toEqual({motivo:"incompleto"});
  expect(verificaPianoRicevuta({...base,piano_pagamento:[null]})).toEqual({motivo:"incompleto"});
  expect(verificaPianoRicevuta({...base,piano_pagamento:[{importo:"0.00"}]})).toEqual({motivo:"zero",delta:12200});
  expect(verificaPianoRicevuta({...base,piano_pagamento:[]})).toBeNull();
});
it("considera ritenute, garanzie e IVA split una volta sola", () => {
  expect(verificaPianoRicevuta({...base,ritenuta_importo:20,trattenuta_garanzia:2})).toBeNull();
  expect(verificaPianoRicevuta({...base,riepilogo_iva:[{esigibilita:"S",imposta:22},{esigibilita:"I",imposta:15}]})).toBeNull();
  expect(verificaPianoRicevuta({...base,totale_documento:"100.01"})).toEqual({motivo:"differenza",delta:1});
  expect(verificaPianoRicevuta({...base,totale_documento:99.99})).toEqual({motivo:"differenza",delta:-1});
  expect(verificaPianoRicevuta({...base,piano_pagamento:[{importo:"122.0000"}]})).toBeNull();
});
it("non applica controlli di debito alle note e alle integrazioni", () => {
  for(const tipo_documento of ["TD04","TD08","TD17","TD18"])
    expect(verificaPianoRicevuta({...base,tipo_documento})).toBeNull();
});
