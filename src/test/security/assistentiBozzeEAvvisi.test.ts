import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 28/12/2026: gli assistenti chiamavano una funzione mai creata e scrivevano gli avvisi in colonne inesistenti,
// e il webhook di Stripe passava un parametro dal nome sbagliato. Nessuno dei tre dava errore.
const leggi = (f: string) => readFileSync(`supabase/functions/${f}/index.ts`, "utf8");
const ASSISTENTI = ["sofia-onboarding", "marco-sales-postdemo", "giorgio-support-triage", "beatrice-cfo-daily", "elena-cs-health-daily", "tommaso-insight-daily"];
const migrazioni = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
const ultima = (nome: string) => {
  const file = migrazioni.filter((f) => readFileSync(`supabase/migrations/${f}`, "utf8").toLowerCase().includes(`create or replace function public.${nome}(`)).pop();
  return file ? readFileSync(`supabase/migrations/${file}`, "utf8") : "";
};

describe("assistenti: bozze e avvisi arrivano davvero", () => {
  it.each(ASSISTENTI)("%s non scrive in colonne inesistenti di notifications", (f) => {
    expect(leggi(f)).not.toContain("recipient_role");
    expect(leggi(f)).not.toMatch(/from\("notifications"\)\s*\.insert/);
  });
  it.each(ASSISTENTI.slice(0, 3))("%s salva la bozza e si accorge se non riesce", (f) => {
    expect(leggi(f)).toContain("await mettiInBozza(");
    expect(leggi(f)).not.toContain('rpc("silvio_admin_enqueue_action"');
  });
  it("la bozza nasce in attesa e la può creare solo il server", () => {
    const sql = ultima("silvio_admin_enqueue_action");
    expect(sql).toMatch(/'awaiting_approval', true, 'workflow'/);
    expect(sql).toMatch(/revoke all on function public\.silvio_admin_enqueue_action\(text, uuid, jsonb\) from public, anon, authenticated/);
  });
  it("Stripe usa i nomi veri dei parametri e legge l'errore", () => {
    const testo = leggi("stripe-webhook");
    const chiamate = testo.match(/rpc\("enqueue_customer_workflow", \{[\s\S]*?\}\)/g) ?? [];
    expect(chiamate).toHaveLength(1);
    expect(chiamate[0]).toContain("p_trigger_payload");
    expect(chiamate[0]).not.toContain("p_payload");
    expect(testo).toMatch(/const \{ data: runId, error \} = await supabase\.rpc\("enqueue_customer_workflow"/);
  });
});
