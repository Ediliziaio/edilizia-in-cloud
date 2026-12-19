// Il bot di WhatsApp e i campi che l'azienda chiede sul rapportino.
//
// Un vocale non si butta via per un campo vuoto: quello che l'operaio non dice
// resta fuori e lo completa l'ufficio. Ma quello che dice deve finire nel campo
// giusto, e una tendina non accetta parole che non sono fra le sue voci.

import { describe, expect, it } from "vitest";
import { valoriDaRisposte } from "../../../supabase/functions/whatsapp-ai-processor/tools/shared/moduloDelCantiere";
import { componiValori, type CampoModulo } from "../../../supabase/functions/_shared/moduliCantiere";

const campo = (p: Partial<CampoModulo> & { chiave: string; tipo: CampoModulo["tipo"] }): CampoModulo => ({
  etichetta: p.chiave, obbligatorio: false, chi: "tutti", ditte: "tutti",
  quando: "sempre", livello: "rapportino", stampa: "interno", ...p,
});

const CAMPI: CampoModulo[] = [
  campo({ chiave: "mq", tipo: "number", etichetta: "Metri quadri", unita: "m²", obbligatorio: true }),
  campo({ chiave: "pulito", tipo: "boolean", etichetta: "Area pulita", obbligatorio: true }),
  campo({ chiave: "problemi", tipo: "select", etichetta: "Problemi", opzioni: ["Nessuno", "Ritardo materiali", "Meteo"] }),
  campo({ chiave: "dpi", tipo: "multiselect", etichetta: "DPI", opzioni: ["Casco", "Guanti", "Imbracatura"] }),
  campo({ chiave: "nota", tipo: "text", etichetta: "Nota" }),
];

describe("I campi del modulo detti a voce", () => {
  it("porta nel rapportino il numero, il sì e la voce di tendina", () => {
    const valori = valoriDaRisposte(CAMPI, [
      { chiave: "mq", valore: "120" },
      { chiave: "pulito", valore: "sì" },
      { chiave: "problemi", valore: "ritardo materiali" },
      { chiave: "dpi", valore: "casco, guanti" },
    ]);
    const salvati = componiValori(CAMPI, valori);
    expect(salvati.find(v => v.chiave === "mq")?.valore).toBe(120);
    expect(salvati.find(v => v.chiave === "pulito")?.valore).toBe(true);
    expect(salvati.find(v => v.chiave === "problemi")?.valore).toBe("Ritardo materiali");
    expect(salvati.find(v => v.chiave === "dpi")?.valore).toEqual(["Casco", "Guanti"]);
  });

  it("il no è una risposta, non un campo vuoto", () => {
    const salvati = componiValori(CAMPI, valoriDaRisposte(CAMPI, [{ chiave: "pulito", valore: "no" }]));
    expect(salvati.find(v => v.chiave === "pulito")?.valore).toBe(false);
  });

  it("una risposta che non è fra le voci della tendina si lascia fuori invece di indovinarla", () => {
    const valori = valoriDaRisposte(CAMPI, [{ chiave: "problemi", valore: "ha piovuto un po'" }]);
    expect(valori.problemi).toBeUndefined();
    expect(componiValori(CAMPI, valori)).toHaveLength(0);
  });

  it("una chiave che il modulo non ha non entra nel rapportino", () => {
    expect(valoriDaRisposte(CAMPI, [{ chiave: "inventata", valore: "x" }])).toEqual({});
  });

  it("senza risposte il rapportino parte lo stesso, con i campi vuoti", () => {
    expect(componiValori(CAMPI, valoriDaRisposte(CAMPI, undefined))).toHaveLength(0);
    expect(componiValori(CAMPI, valoriDaRisposte(CAMPI, []))).toHaveLength(0);
  });

  it("l'unità del campo resta attaccata al valore, per l'ufficio e per il PDF", () => {
    const salvati = componiValori(CAMPI, valoriDaRisposte(CAMPI, [{ chiave: "mq", valore: "80,5" }]));
    expect(salvati[0]).toMatchObject({ chiave: "mq", valore: 80.5, unita: "m²", etichetta: "Metri quadri" });
  });
});
