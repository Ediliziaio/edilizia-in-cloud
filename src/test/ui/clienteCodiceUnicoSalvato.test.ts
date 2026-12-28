import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leggi = (f: string) => readFileSync(f, "utf8");

describe("una correzione non cancella gli altri dati", () => {
  it("scheda cliente: correggere un codice aggiorna nel profilo solo quella colonna", () => {
    const s = leggi("src/components/clients/CustomerProfileCard.tsx");
    const salva = s.slice(s.indexOf("const salvaCodiceFiscale"), s.indexOf("const salvaCodiceFiscale") + 1800);
    expect(salva).not.toContain("aggiornaProfilo: true");
    expect(salva).toMatch(/campo === "codiceFiscale" \? \{ fiscal_code: pulito \} : \{ vat_number: pulito \}/);
  });
  it("contatti: la sede si legge nell'elenco, arriva alla finestra e non si manda se non è stata letta", () => {
    const s = leggi("src/pages/azienda/marketing/MarketingContacts.tsx");
    expect(s).toContain("assigned_to, sede_id, company_id");
    expect(s).toContain("sede_id: editingContact.sede_id ?? null");
    expect(s).toContain('if (!("sede_id" in editingContact)) delete');
    expect(s).toContain("valori_extra: valoriExtra ?? {}");
  });
  it("automazioni: un invio incerto resta nel registro e chi è in pausa si può riprendere", () => {
    const motore = leggi("supabase/functions/process-automation/index.ts");
    expect(motore).toContain("esito_incerto: true");
    const cronologia = leggi("src/components/flow-builder/tabs/WorkflowCronologia.tsx");
    expect(cronologia).toMatch(/update\(\{ status: "active" \}\)\s*\.in\("id", ids\)\s*\.eq\("status", "paused"\)/);
  });
});
