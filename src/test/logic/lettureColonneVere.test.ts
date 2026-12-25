/**
 * Le letture che nominavano colonne inesistenti (censimento del 23/12/2026): PostgREST risponde errore, il codice non lo
 * guardava e il risultato sembrava vuoto. Qui ogni select, filtro e scrittura dei file corretti si confronta con types.ts.
 */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { colonneDelSelect, colonneDi } from "../helpers/clienteSevero";

/** file → tabelle da controllare lì dentro. */
const CORRETTI: Record<string, string[]> = {
  "supabase/functions/support-ai-chat/index.ts": ["profiles"],
  "supabase/functions/meta-ads-approval-decide/index.ts": ["profiles", "user_roles", "meta_campaigns"],
  "supabase/functions/task-riepilogo-email/index.ts": ["email_delivery_log"],
  "supabase/functions/sr-genera-pdf/index.ts": ["profiles"],
  "supabase/functions/send-error-ticket/index.ts": ["profiles", "companies"],
  "supabase/functions/gdpr-compliance/index.ts": ["profiles", "orders", "companies", "customers"],
  "supabase/functions/automation-bulk-scheduler-runner/index.ts": ["appointments"],
  "supabase/functions/_shared/appuntamentiProssimi.ts": ["appointments"],
  "supabase/functions/ai-contratto-review/index.ts": ["computo_uploads", "computo_voci_estratte", "orders", "order_items"],
  "supabase/functions/create-checkout-session/index.ts": ["promo_codes"],
  "supabase/functions/entity-embed-batch/index.ts": ["profiles", "orders", "invoices"],
  "supabase/functions/email-triage-ai/index.ts": ["companies"],
  "supabase/functions/send-email-campaign/index.ts": ["email_outbox", "email_logs"],
  "src/components/fatture/AbbinaFattureCommesseDialog.tsx": ["invoices", "orders", "order_installments", "profiles"],
  "src/components/marketing/ContactInvoicesPanel.tsx": ["invoices"],
  "src/pages/azienda/serramenti/SerramentiWizard.tsx": ["marketing_opportunities"],
};

function colonneIgnote(file: string, tabelle: string[]): string[] {
  const testo = readFileSync(file, "utf8");
  const ignote: string[] = [];
  for (const tabella of tabelle) {
    const vere = colonneDi(tabella);
    for (const pezzo of testo.split(new RegExp(`\\.from\\(\\s*["']${tabella}["'](?:\\s+as\\s+\\w+)?\\s*\\)`)).slice(1)) {
      const istruzione = pezzo.split(/;|\.from\(/)[0];
      const nomi = [...istruzione.matchAll(/\.select\(\s*["'`]([^"'`]*)["'`]/g)].flatMap((m) => colonneDelSelect(m[1]))
        .concat([...istruzione.matchAll(/\.(?:eq|neq|gte?|lte?|in|is|i?like|order)\(\s*["']([\w]+)["']/g)].map((m) => m[1]))
        .concat([...istruzione.matchAll(/\.update\(\{\s*(\w+):/g)].map((m) => m[1]));
      if (!vere) ignote.push(`${tabella} (non esiste)`);
      else ignote.push(...nomi.filter((n) => !vere.has(n)).map((n) => `${tabella}.${n}`));
    }
  }
  return ignote;
}

it.each(Object.entries(CORRETTI))("%s nomina solo colonne che esistono", (file, tabelle) => {
  expect(colonneIgnote(file, tabelle)).toEqual([]);
});
