/**
 * Il registro unico dei campi (08/12/2026, lotto 5 del piano): la vista deve restare come è stata provata.
 *
 * Provata sul database il 08/12/2026, impersonando utenti veri: amministratore di Vulcano 4 righe (2 campi
 * personalizzati + 2 del modulo), staff senza impostazioni 0 righe, amministratore di un'altra azienda
 * nessuna riga di Vulcano, nessun 42501 in nessun caso.
 *
 * Qui si tiene ferma l'ultima definizione nelle migrazioni: una `CREATE OR REPLACE` successiva che perde
 * `security_invoker`, apre la vista ad `anon` o sposta i valori rimette il difetto in silenzio.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(__dirname, "../../..", "supabase/migrations");
const files = readdirSync(DIR).filter((f) => /^\d{14}_.+\.sql$/.test(f)).sort();

/** L'ultima migrazione che (ri)crea un oggetto, commenti esclusi. */
function ultimaCheDefinisce(regex: RegExp): { file: string; sql: string } | null {
  for (let i = files.length - 1; i >= 0; i--) {
    const sql = readFileSync(join(DIR, files[i]), "utf8").replace(/--[^\n]*/g, "");
    if (regex.test(sql)) return { file: files[i], sql };
  }
  return null;
}

const vista = ultimaCheDefinisce(/create\s+(or\s+replace\s+)?view\s+public\.v_campi_personalizzati_azienda/i);
const funzione = ultimaCheDefinisce(/create\s+(or\s+replace\s+)?function\s+public\.campi_personalizzati_uso\s*\(/i);

describe("vista v_campi_personalizzati_azienda", () => {
  it("esiste in una migrazione", () => {
    expect(vista?.file).toBeTruthy();
  });

  it("legge coi permessi di chi chiede: le regole dei due impianti valgono senza essere riscritte", () => {
    expect(vista!.sql).toMatch(/view\s+public\.v_campi_personalizzati_azienda\s*\n?\s*with\s*\([^)]*security_invoker\s*=\s*(true|on)/i);
  });

  it("i campi dei moduli chiedono le impostazioni delle commesse, non il solo «Commesse: vedi»", () => {
    expect(vista!.sql).toMatch(/has_permission_for_company\(\(select auth\.uid\(\)\),\s*'can_view_settings_orders'/i);
  });

  it("si legge da authenticated e non da anon", () => {
    expect(vista!.sql).toMatch(/grant\s+select\s+on\s+public\.v_campi_personalizzati_azienda\s+to\s+authenticated/i);
    expect(vista!.sql).toMatch(/revoke\s+all\s+on\s+public\.v_campi_personalizzati_azienda\s+from\s+anon/i);
  });

  it("l'oggetto dei moduli non è `rapportino`, che nell'altro impianto vuol dire un'altra cosa", () => {
    expect(vista!.sql).toMatch(/modulo_rapportino/);
    expect(vista!.sql).toMatch(/modulo_verbale/);
    expect(vista!.sql).not.toMatch(/then\s+'rapportino'/);
  });

  it("nessun valore è spostato: il registro non scrive da nessuna parte", () => {
    const scritture = vista!.sql.match(/\b(insert\s+into|update\s+public|delete\s+from)\b/gi) ?? [];
    expect(scritture).toEqual([]);
    expect(vista!.sql).not.toMatch(/entity_custom_field_values\s*\(/i);
  });
});

describe("funzione campi_personalizzati_uso", () => {
  it("è definer e chiusa a public e anon", () => {
    expect(funzione!.sql).toMatch(/security\s+definer/i);
    expect(funzione!.sql).toMatch(/revoke\s+all\s+on\s+function\s+public\.campi_personalizzati_uso\(\)\s+from\s+public,\s*anon/i);
    expect(funzione!.sql).toMatch(/grant\s+execute\s+on\s+function\s+public\.campi_personalizzati_uso\(\)\s+to\s+authenticated/i);
  });

  it("si guarda da sé le aziende: conta solo dove chi chiede ha il permesso", () => {
    expect(funzione!.sql).toMatch(/aziende_con_permesso\('can_view_settings_customization'\)/);
    expect(funzione!.sql).toMatch(/aziende_con_permesso\('can_view_settings_orders'\)/);
  });

  it("legge i valori dove stanno, senza copiarli", () => {
    expect(funzione!.sql).toMatch(/campo_rapportini/);
    expect(funzione!.sql).toMatch(/order_acceptance_reports/);
    expect(funzione!.sql.match(/\b(insert\s+into|update\s+public|delete\s+from)\b/gi) ?? []).toEqual([]);
  });
});
