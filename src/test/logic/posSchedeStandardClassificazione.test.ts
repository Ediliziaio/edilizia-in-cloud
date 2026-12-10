import { describe, expect, it } from "vitest";
import { suggerisciSchedePos } from "../../../supabase/functions/_shared/posSchedeStandard";

const schede = (testo: string) => suggerisciSchedePos(testo).map(s => s.id);

describe("POS: descrizione operativa distinta da prestazioni e sole risorse", () => {
  it.each([
    "Direzione lavori impianto elettrico",
    "Servizio di progettazione impianto elettrico",
    "Pratica edilizia per demolizione di muratura",
    "Prestazioni professionali per copertura e fotovoltaico",
    "Onorari per progettazione impianto idraulico",
    "Spese tecniche per la demolizione",
    "Redazione del PSC per scavi e sottoservizi",
    "Coordinamento della sicurezza per posa serramenti",
    "Noleggio ponteggio senza montaggio e smontaggio",
    "Nolo autogru senza operatore",
    "Noleggio di ponteggio con montaggio escluso",
    "Fornitura di infissi in PVC",
    "Acquisto quadro elettrico",
    "Trasporto tubazioni",
    "Sola fornitura di ponteggio",
  ])("non propone lavorazioni dal solo riferimento %s", testo => {
    expect(schede(testo)).toEqual([]);
  });

  it.each([
    ["Fornitura e posa di serramenti in PVC", "serramenti"],
    ["Fornitura in opera di infissi", "serramenti"],
    ["Noleggio di ponteggi compreso il montaggio", "ponteggi"],
    ["Nolo a caldo autogru con operatore", "sollevamento"],
    ["Trasporto e posa tubazioni", "termoidraulica"],
    ["Demolizione di muratura esistente", "demolizioni"],
    ["Realizzazione impianto elettrico con direzione lavori compresa", "elettrico"],
  ])("mantiene una proposta operativa per %s", (testo, attesa) => {
    expect(schede(testo)).toContain(attesa);
  });

  it("per sola consegna e scarico propone logistica senza posa del materiale", () => {
    expect(schede("Sola fornitura di infissi con consegna in cantiere e scarico")).toEqual(["allestimento"]);
  });
});
