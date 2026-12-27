/**
 * «AI Score Silvio», nella scheda del contatto: il punteggio tiene conto delle note.
 *
 * `ai-lead-score` chiedeva la colonna `note_text`, che non è mai esistita (si chiama `content`): il
 * database rispondeva con un errore, il codice guardava solo i dati, e dal 05/05/2026 ogni punteggio
 * è stato calcolato, e pagato, senza le note. Scoperto il 23/12/2026 dai log del database.
 *
 * Qui gira la funzione vera. Il database finto risponde come quello vero: chi chiede una colonna che
 * non c'è riceve un errore, non righe a cui manca quel campo.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { DbFinto, denoFinto } from "../helpers/dbFinto";

const finto = vi.hoisted(() => ({ client: null as unknown, domande: [] as string[] }));

/** Che la riga si debba poter vedere lo prova funzioniColPermessoDiChiChiama.test.ts. */
vi.mock("../../../supabase/functions/_shared/permessoChiamante.ts", () => ({
  clientDelChiamante: () => ({}),
  richiediPermesso: async (): Promise<void> => {},
  righeVisibili: async (_c: unknown, _t: string, ids: string[]) => ids,
}));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({
  requireAuth: async () => ({ userId: "utente", supabaseAdmin: finto.client }),
  requireCompanyAccess: async (): Promise<void> => {},
}));
vi.mock("../../../supabase/functions/_shared/requirePaymentMethod.ts", () => ({ gateAiPayment: async (): Promise<null> => null }));
vi.mock("../../../supabase/functions/_shared/headers.ts", () => ({
  getCorsHeaders: () => ({}),
  errorResponse: (error: string, status: number) => new Response(JSON.stringify({ error }), { status }),
  jsonResponse: (dati: unknown, status: number) => new Response(JSON.stringify(dati), { status }),
}));
vi.mock("../../../supabase/functions/_shared/directAiLedger.ts", () => ({ buildStableAiIdempotencyKey: async () => "chiave" }));
vi.mock("../../../supabase/functions/_shared/aiRouter.ts", () => ({
  aiRouterComplete: async (richiesta: { messages: Array<{ content: string }> }) => {
    finto.domande.push(richiesta.messages[1].content);
    const content = JSON.stringify({ score: 82, tier: "warm", reasoning: "Budget chiaro", next_action: "Chiama entro 24h", intent_signals: [], predicted_value_eur: 0 });
    return { content, modelUsed: "modello", totalTokens: 10, costRealEur: 0.01 };
  },
}));

/** Le colonne vere di una tabella, da types.ts (generato dal database). */
function colonneVere(tabella: string): Set<string> {
  const tipi = readFileSync("src/integrations/supabase/types.ts", "utf8");
  const riga = /Row: \{\n([\s\S]*?)\n {8}\}/.exec(tipi.slice(tipi.indexOf(`\n      ${tabella}: {\n`)))?.[1] ?? "";
  return new Set([...riga.matchAll(/^ {10}(\w+):/gm)].map((m) => m[1]));
}

function comeQuelloVero(db: DbFinto) {
  const client = db.client;
  return {
    ...client,
    from: (tabella: string) => {
      const query = client.from(tabella);
      const select = query.select.bind(query);
      query.select = ((colonne = "*") => {
        const vere = colonneVere(tabella);
        const ignota = colonne.split(",").map((c) => c.trim()).find((c) => c !== "*" && !vere.has(c));
        if (ignota) db.erroriProssimi[`${tabella}:select`] = { code: "42703", message: `column ${tabella}.${ignota} does not exist` };
        return select(colonne);
      }) as typeof query.select;
      return query;
    },
  };
}

describe("il punteggio AI di un contatto", () => {
  let db: DbFinto;

  const nota = (giorno: number, content: string, contact_id = "contatto") =>
    ({ id: `${contact_id}-${giorno}`, company_id: "azienda", contact_id, content, automatica: false, created_at: `2026-12-${String(giorno).padStart(2, "0")}T09:00:00Z` });

  const punteggio = async () => {
    const { deno, gestore } = denoFinto();
    vi.stubGlobal("Deno", deno);
    vi.resetModules();
    const funzione = "../../../supabase/functions/ai-lead-score/index.ts";
    await import(/* @vite-ignore */ funzione);
    const richiesta = new Request("https://finto/ai-lead-score", { method: "POST", body: JSON.stringify({ contact_id: "contatto", company_id: "azienda" }) });
    const { scored } = await (await gestore()(richiesta)).json() as { scored: Array<{ score: number; error?: string }> };
    return scored[0];
  };

  beforeEach(() => {
    finto.domande = [];
    db = new DbFinto({
      marketing_contacts: [{ id: "contatto", company_id: "azienda", first_name: "Anna", last_name: "Prova", created_at: "2026-12-01T09:00:00Z", ai_score: null }],
      marketing_contact_activities: [{ id: "a1", contact_id: "contatto", activity_type: "chiamata", description: "Ha richiamato", created_at: "2026-12-10T09:00:00Z" }],
      marketing_contact_notes: [
        ...[11, 12, 13, 14, 15, 16].map((giorno) => nota(giorno, `Appunto del ${giorno}`)),
        nota(20, "Nota di un altro", "altro-contatto"),
      ],
    });
    finto.client = comeQuelloVero(db);
  });

  it("legge le ultime cinque note della sua scheda, dalla più recente", async () => {
    expect(await punteggio()).toMatchObject({ score: 82 });
    const { note_recenti, attivita_recenti } = JSON.parse(finto.domande[0]);
    expect(note_recenti.map((n: { content: string }) => n.content)).toEqual([16, 15, 14, 13, 12].map((giorno) => `Appunto del ${giorno}`));
    expect(attivita_recenti).toHaveLength(1);
    expect(db.righe("marketing_contacts")[0].ai_score).toBe(82);
  });

  it("una nota lunghissima entra accorciata", async () => {
    db.righe("marketing_contact_notes").push(nota(21, "x".repeat(200_000)));
    await punteggio();
    expect(JSON.parse(finto.domande[0]).note_recenti[0].content).toHaveLength(1500);
  });

  it.each([
    ["le note", "marketing_contact_notes"],
    ["le attività", "marketing_contact_activities"],
  ])("se %s non si leggono si ferma: niente punteggio a metà da pagare", async (cosa, tabella) => {
    db.erroriProssimi[`${tabella}:select`] = "connessione persa";
    const { error } = await punteggio();
    expect(error).toContain(cosa);
    expect(messaggioErrore(new Error(error))).toBe(error);
    expect(finto.domande).toEqual([]);
    expect(db.righe("marketing_contacts")[0].ai_score).toBeNull();
  });
});
