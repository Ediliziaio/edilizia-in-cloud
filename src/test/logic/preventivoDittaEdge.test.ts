/** La funzione pubblica del link della ditta: gettone, limite di tentativi, allegato e scarico dall'ufficio. */
import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { denoFinto } from "../helpers/dbFinto";

const s = vi.hoisted(() => ({
  rpc: vi.fn(), utente: vi.fn(), file: [] as string[], firmati: [] as string[], opzioni: [] as unknown[],
}));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: (_u: string, chiave: string, opzioni: unknown) => {
  s.opzioni.push(opzioni);
  return chiave === "anon" ? { rpc: s.utente } : { rpc: s.rpc, storage: { from: () => ({
    createSignedUploadUrl: async (p: string) => ({ data: { token: "su", path: p }, error: null as null }),
    list: async (_c: string, o: { search: string }) => ({ data: s.file.includes(o.search) ? [{ name: o.search }] : [], error: null as null }),
    createSignedUrl: async (p: string) => { s.firmati.push(p); return { data: { signedUrl: "https://file" }, error: null as null }; },
  }) } };
} }));
vi.mock("../../../supabase/functions/_shared/aziendaDocumento.ts", () => ({ leggiAziendaDocumento: async () => ({ ragione_sociale: "Impresa Srl", logo_url: null as null, telefono: "1", email: null as null, partita_iva: "segreta" }) }));

const G = "a".repeat(64);
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const CARTELLA = `${id(1)}/${id(2)}/${id(3)}`;
const FILE = `${id(9)}.pdf`;
let pagina: Record<string, unknown> | null;
let entro: boolean;
let errore: { code: string; message: string } | null;
let g: (r: Request) => Promise<Response>;
const post = async (corpo: unknown, headers: Record<string, string> = {}) => {
  const r = await g(new Request("https://x/f", { method: "POST", headers, body: JSON.stringify(corpo) }));
  return { stato: r.status, dati: await r.json() };
};
const risposte = () => s.rpc.mock.calls.filter(([n, a]) => n === "preventivo_da_link" && a.p_risposta).map(([, a]) => a.p_risposta);

beforeEach(async () => {
  pagina = { stato: "aperta", azienda: id(1), ordine: id(2), ditta: "Alfa", richiesta: { id: id(3) } };
  entro = true; errore = null; s.file = []; s.firmati = []; s.opzioni = [];
  s.utente.mockReset();
  s.rpc.mockReset().mockImplementation(async (nome: string, a: { p_risposta?: unknown }) => nome === "commercial_booking_rate" ? { data: entro, error: null }
    : a.p_risposta && errore ? { data: null, error: errore } : { data: pagina && a.p_risposta ? { ...pagina, stato: "risposta" } : pagina, error: null });
  const { deno, gestore } = denoFinto({ SUPABASE_URL: "https://x", SUPABASE_SERVICE_ROLE_KEY: "servizio", SUPABASE_ANON_KEY: "anon" });
  vi.stubGlobal("Deno", deno); vi.resetModules();
  const percorso = "../../../supabase/functions/preventivo-ditta/index";
  await import(/* @vite-ignore */ percorso);
  g = gestore();
});
afterEach(() => vi.unstubAllGlobals());

it("cerca il link per impronta e non restituisce gli identificativi interni", async () => {
  const { stato, dati } = await post({ token: G });
  expect(stato).toBe(200);
  expect(s.rpc).toHaveBeenCalledWith("preventivo_da_link", { p_impronta: createHash("sha256").update(G).digest("hex"), p_risposta: null });
  expect(dati).toEqual({ stato: "aperta", ditta: "Alfa", richiesta: { id: id(3) }, impresa: { nome: "Impresa Srl", logo: null, telefono: "1", email: null } });
});

it("gettone malfatto, sconosciuto o troppi tentativi", async () => {
  expect((await post({ token: "corto" })).stato).toBe(400);
  expect(s.rpc).not.toHaveBeenCalled();
  pagina = null;
  expect((await post({ token: G })).stato).toBe(404);
  entro = false; s.rpc.mockClear();
  expect((await post({ token: G })).stato).toBe(429);
  expect(s.rpc.mock.calls.every(([n]) => n === "commercial_booking_rate")).toBe(true);
});

it("allegato: solo PDF e foto, nella cartella di quella richiesta, e solo se è arrivato davvero", async () => {
  expect((await post({ token: G, azione: "allegato", tipo: "text/html", peso: 5 })).stato).toBe(400);
  expect((await post({ token: G, azione: "allegato", tipo: "application/pdf", peso: 16 * 1024 * 1024 })).stato).toBe(400);
  const permesso = await post({ token: G, azione: "allegato", tipo: "application/pdf", peso: 5 });
  expect(permesso.dati.percorso).toMatch(new RegExp(`^${CARTELLA}/[0-9a-f-]{36}\\.pdf$`));
  const invia = (percorso: string) => post({ token: G, azione: "rispondi", risposta: { prezzi: { v: 1 }, allegato: { percorso, nome: "a/b.pdf" } } });
  s.file = [FILE];
  for (const p of [`${id(1)}/${id(2)}/${id(4)}/${FILE}`, `${CARTELLA}/../${FILE}`, `${CARTELLA}/${id(8)}.pdf`]) expect((await invia(p)).stato).toBe(400);
  expect(risposte()).toEqual([]);
  expect((await invia(`${CARTELLA}/${FILE}`)).stato).toBe(200);
  expect(risposte()).toEqual([expect.objectContaining({ prezzi: { v: 1 }, allegato: { percorso: `${CARTELLA}/${FILE}`, nome: "a_b.pdf" } })]);
});

it("gli errori scritti per la ditta passano, i guasti no; una richiesta chiusa non accetta altro", async () => {
  errore = { code: "PT409", message: "Richiesta scaduta." };
  expect(await post({ token: G, azione: "rispondi", risposta: { rifiuto: true } })).toEqual({ stato: 409, dati: { error: "Richiesta scaduta." } });
  const muto = vi.spyOn(console, "error").mockImplementation(() => undefined);
  errore = { code: "42P01", message: "relation private.segreta" };
  const guasto = await post({ token: G, azione: "rispondi", risposta: { rifiuto: true } });
  expect(guasto.stato).toBe(500); expect(guasto.dati.error).not.toContain("segreta");
  muto.mockRestore();
  pagina = { ...pagina, stato: "risposta" };
  for (const azione of ["allegato", "rispondi"]) expect((await post({ token: G, azione, tipo: "application/pdf", peso: 5 })).stato).toBe(409);
});

it("lo scarico pretende l’accesso dell’ufficio e resta nella cartella della richiesta", async () => {
  const corpo = { azione: "scarica", azienda: id(1), commessa: id(2), richiesta: id(3) };
  expect((await post(corpo)).stato).toBe(401);
  s.utente.mockResolvedValue({ data: null, error: { message: "no" } });
  expect((await post(corpo, { Authorization: "Bearer u" })).stato).toBe(403);
  const con = (percorso: string) => s.utente.mockResolvedValue({ data: { richieste: [{ id: id(3), risposta: { allegato: { percorso, nome: "o.pdf" } } }] }, error: null });
  for (const p of [`${id(7)}/${id(2)}/${id(3)}/${FILE}`, `${CARTELLA}/../../x.pdf`]) { con(p); expect((await post(corpo, { Authorization: "Bearer u" })).stato).toBe(404); }
  expect(s.firmati).toEqual([]);
  con(`${CARTELLA}/${FILE}`);
  expect(await post(corpo, { Authorization: "Bearer u" })).toEqual({ stato: 200, dati: { url: "https://file" } });
  expect(s.opzioni).toContainEqual(expect.objectContaining({ global: { headers: { Authorization: "Bearer u" } } }));
});
