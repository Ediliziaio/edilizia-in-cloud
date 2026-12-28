import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Difetto 75: la funzione chiedeva i nomi con un collegamento che non c'è, e l'errore diventava «elenco vuoto».
const sorgente = ts.transpileModule(
  readFileSync("supabase/functions/get-security-report/index.ts", "utf8").replace(/^import .*$/gm, ""),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
).outputText;

type Riga = Record<string, unknown>;
const tabelle: Record<string, Riga[]> = {
  profiles: [
    { id: "capo", company_id: "a", first_name: "Anna", last_name: "Capo", email: "capo@esempio.it" },
    { id: "estraneo", company_id: "b", first_name: "Altro", last_name: "Utente", email: "altro@esempio.it" },
    { id: "ospite", company_id: "b", first_name: "Olga", last_name: "Ospite", email: "olga@esempio.it" },
  ],
  multi_company_access: [{ user_id: "ospite", company_id: "a" }],
  user_sessions: [
    { id: "s1", company_id: "a", user_id: "capo" },
    { id: "s2", company_id: "a", user_id: "ospite" },
    { id: "s3", company_id: "a", user_id: "estraneo" },
    { id: "s4", company_id: "b", user_id: "estraneo" },
  ],
  user_audit_log: [{ id: "l1", company_id: "a", actor_id: "capo", target_user_id: "ospite" }],
};

async function chiedi(section: string, guasta?: string) {
  let gestore!: (r: Request) => Promise<Response>;
  const db = {
    from(tabella: string) {
      const filtri: ((r: Riga) => boolean)[] = [];
      let colonne = "";
      const risposta = () => {
        // Come PostgREST: un collegamento verso profiles che non esiste fa fallire tutta la lettura.
        if (tabella === guasta || /:(user_id|actor_id|target_user_id)\(/.test(colonne)) return { data: null as Riga[] | null, error: { message: "guasto" } };
        return { data: (tabelle[tabella] ?? []).filter((r) => filtri.every((f) => f(r))), error: null as null | { message: string } };
      };
      const q = {
        select: (c: string) => { colonne = c; return q; },
        eq: (c: string, v: unknown) => { filtri.push((r) => r[c] === v); return q; },
        in: (c: string, v: unknown[]) => { filtri.push((r) => v.includes(r[c])); return q; },
        order: () => q,
        limit: () => q,
        single: async () => ({ data: risposta().data?.[0] ?? null, error: null as null }),
        then: (ok: (v: unknown) => unknown) => Promise.resolve(risposta()).then(ok),
      };
      return q;
    },
  };
  vm.runInNewContext(sorgente, {
    Deno: { serve: (fn: typeof gestore) => { gestore = fn; } },
    conMetriche: (_n: string, fn: unknown) => fn,
    getCorsHeaders: () => ({}),
    requireAuth: async () => ({ userId: "capo", supabaseAdmin: db }),
    requireRole: async () => {},
    Response,
    console: { error() {} },
  });
  const r = await gestore(new Request("https://example.invalid/x", { method: "POST", body: JSON.stringify({ section }) }));
  return { stato: r.status, corpo: await r.json() };
}

describe("get-security-report", () => {
  it("le sessioni dell'azienda arrivano col nome, e solo di chi ne fa parte", async () => {
    const { stato, corpo } = await chiedi("sessions");
    expect(stato).toBe(200);
    expect(corpo.sessions.map((s: Riga & { profiles: Riga | null }) => [s.id, s.profiles?.first_name ?? null]))
      .toEqual([["s1", "Anna"], ["s2", "Olga"], ["s3", null]]);
  });

  it("le azioni sugli utenti dicono chi e su chi", async () => {
    const { corpo } = await chiedi("audit_log");
    expect(corpo.audit_log[0].actor.first_name).toBe("Anna");
    expect(corpo.audit_log[0].target.first_name).toBe("Olga");
  });

  it.each([
    ["sessions", "user_sessions"], ["sessions", "profiles"], ["audit_log", "user_audit_log"],
  ])("se la lettura fallisce (%s, %s) risponde errore, non un elenco vuoto", async (sezione, tabella) => {
    const { stato, corpo } = await chiedi(sezione, tabella);
    // Con «profiles» guasta si ferma già alla lettura dell'azienda di chi chiede.
    expect(stato).toBeGreaterThanOrEqual(400);
    expect(corpo.sessions).toBeUndefined();
    expect(corpo.audit_log).toBeUndefined();
  });
});
