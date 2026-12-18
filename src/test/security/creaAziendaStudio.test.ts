/**
 * Lo studio crea un'azienda (supabase/functions/create-accountant-company/creaAzienda.ts) sul database finto:
 * mai due aziende per lo stesso tentativo, nessun doppione di partita IVA, nessuna azienda orfana, invito tracciato.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DbFinto, type Riga } from "@/test/helpers/dbFinto";

/** Le colonne vere del registro, lette dai tipi generati dal database: un nome inventato fa fallire l'insert, come in Postgres. */
function colonneDi(tabella: string) {
  const tipi = String(readFileSync("src/integrations/supabase/types.ts", "utf8"));
  const blocco: string = tipi.slice(tipi.indexOf(`      ${tabella}: {`)).split("Insert: {")[1].split("}")[0];
  const righe: string[] = blocco.split("\n").map((l: string) => l.trim()).filter((l: string) => /^[a-z_]+\??:/.test(l));
  return { tutte: righe.map((l: string) => l.split(/\??:/)[0]), obbligatorie: righe.filter((l: string) => /^[a-z_]+:/.test(l)).map((l: string) => l.split(":")[0]) };
}
const REGISTRO = colonneDi("accountant_audit_log");

type Risposta = { stato: number; corpo: Record<string, unknown> };
type Modulo = { gestisci: (admin: unknown, userId: string, corpo: Record<string, unknown>, origine: string, utente?: unknown) => Promise<Risposta> };
const PERCORSO = "../../../supabase/functions/create-accountant-company/creaAzienda.ts";
let gestisci: Modulo["gestisci"];

const TITOLARE = "u-titolare", COLLEGA = "u-collega", STUDIO = "studio-1", ALTRO = "studio-2";
let db: DbFinto;
let invita: ReturnType<typeof vi.fn>;
let rpcUtente: ReturnType<typeof vi.fn>;
const admin = () => ({ ...db.client, auth: { admin: { inviteUserByEmail: invita } } });
const crea = (corpo: Record<string, unknown>, utente = TITOLARE) =>
  gestisci(admin(), utente, { name: "Rossi Costruzioni", firm_id: STUDIO, sector: "bagni", ...corpo }, "https://app.test", { rpc: rpcUtente });
const aziende = () => db.righe("companies");

beforeEach(async () => {
  ({ gestisci } = (await import(/* @vite-ignore */ PERCORSO)) as Modulo);
  db = new DbFinto({
    accountant_firms: [{ id: STUDIO, owner_user_id: TITOLARE, status: "active" }, { id: ALTRO, owner_user_id: "u-altro", status: "active" },
      { id: "studio-sospeso", owner_user_id: TITOLARE, status: "suspended" }],
    accountant_firm_members: [{ firm_id: STUDIO, user_id: COLLEGA, role: "collaborator", status: "active" }],
    subscription_plans: [{ id: "piano", trial_days: 30, is_active: true, is_full_plan: true, produttore_id: null, position: 1 }],
    companies: [{ id: "esistente", name: "Bianchi", vat_number: "IT 01234567890", deleted_at: null }],
    accountant_company_access: [], studio_prese_in_carico: [], studio_richieste_collegamento: [], accountant_audit_log: [],
    profiles: [{ id: "u-altra", email: "altra@esempio.it", company_id: "esistente" }], user_roles: [],
  });
  invita = vi.fn(async (email: string) => ({ data: { user: { id: `auth-${email}` } }, error: null }));
  rpcUtente = vi.fn(async (_nome: string, args: Record<string, unknown>) => {
    db.righe("studio_richieste_collegamento").push({ firm_id: args.p_studio, partita_iva: args.p_partita_iva });
    return { data: "Richiesta registrata.", error: null };
  });
  db.rifiuta = (tabella, riga) => {
    if (tabella !== "accountant_audit_log") return null;
    const ignota = Object.keys(riga).find((c) => !REGISTRO.tutte.includes(c));
    if (ignota) return { message: `column "${ignota}" of relation "accountant_audit_log" does not exist`, code: "42703" };
    const mancante = REGISTRO.obbligatorie.find((c: string) => riga[c] === null || riga[c] === undefined);
    return mancante ? { message: `null value in column "${mancante}" violates not-null constraint`, code: "23502" } : null;
  };
});

describe("lo stesso tentativo non crea due aziende", () => {
  it("ripetere con la stessa chiave ritrova l'azienda; l'invito fallito si rifà, quello riuscito no", async () => {
    invita.mockResolvedValueOnce({ data: null, error: { message: "smtp giù" } });
    const prima = await crea({ chiave: "tentativo-0001", admin_email: "titolare@rossi.it" });
    expect(prima).toMatchObject({ stato: 200, corpo: { success: true, invito: "errore" } });
    const seconda = await crea({ chiave: "tentativo-0001", admin_email: "titolare@rossi.it" });
    expect(seconda.corpo).toMatchObject({ success: true, ripresa: true, invito: "inviato", company_id: prima.corpo.company_id });
    const terza = await crea({ chiave: "tentativo-0001", admin_email: "titolare@rossi.it" });
    expect(terza.corpo).toMatchObject({ ripresa: true, invito: "inviato" });
    expect(invita).toHaveBeenCalledTimes(2);
    expect(aziende()).toHaveLength(2);
    expect(db.righe("studio_prese_in_carico")).toMatchObject([{ firm_id: STUDIO, chiave: "tentativo-0001", invito_esito: "inviato", tentativi: 2 }]);
    expect(db.righe("accountant_company_access")).toMatchObject([{ firm_id: STUDIO, status: "active", access_mode: "operational" }]);
  });

  it("senza la tabella nuova (proposta non applicata) crea come prima e ritrova la chiave dall'audit", async () => {
    const assente = { message: 'relation "public.studio_prese_in_carico" does not exist', code: "42P01" };
    db.erroriProssimi["studio_prese_in_carico:insert"] = assente;
    db.erroriProssimi["studio_prese_in_carico:select"] = assente;
    const r = await crea({ chiave: "tentativo-0002" });
    expect(r.corpo).toMatchObject({ success: true, invito: "senza_email" });
    expect(db.righe("accountant_audit_log")).toMatchObject([{ action: "company_created", user_id: TITOLARE, resource_type: "company", metadata: { chiave: "tentativo-0002" } }]);
    // Senza tabella il secondo clic ritrova l'azienda dal registro: mai due aziende.
    db.erroriProssimi["studio_prese_in_carico:select"] = assente;
    expect((await crea({ chiave: "tentativo-0002" })).corpo).toMatchObject({ ripresa: true, company_id: r.corpo.company_id });
    expect(aziende()).toHaveLength(2);
  });

  it("il settore lo sceglie lo studio; uno sconosciuto si ferma", async () => {
    const r = await crea({});
    expect(aziende().find((a) => a.id === r.corpo.company_id)).toMatchObject({ sector: "bagni" });
    expect(await crea({ sector: "astronavi" })).toMatchObject({ stato: 400 });
  });
});

describe("partita IVA già in uso", () => {
  it("non crea un doppione: diventa una richiesta di collegamento, con una risposta che non dice di chi è", async () => {
    const r = await crea({ vat_number: "01234 567 890" });
    expect(r).toMatchObject({ stato: 409, corpo: { codice: "partita_iva_in_uso" } });
    expect(JSON.stringify(r.corpo)).not.toContain("Bianchi");
    expect(JSON.stringify(r.corpo)).not.toContain("esistente");
    expect(aziende()).toHaveLength(1);
    expect(rpcUtente).toHaveBeenCalledWith("studio_chiedi_collegamento", expect.objectContaining({ p_studio: STUDIO, p_partita_iva: "01234567890" }));
    expect(db.righe("studio_richieste_collegamento")).toMatchObject([{ firm_id: STUDIO, partita_iva: "01234567890" }]);
    expect(String(r.corpo.error)).not.toMatch(/usa già|Edilizia in Cloud/);
  });

  it("il tetto di 20 richieste al giorno vale anche da qui; senza la RPC non si crea niente", async () => {
    rpcUtente.mockResolvedValueOnce({ data: null, error: { code: "54000", message: "Oggi lo studio ha già mandato 20 richieste: riprova domani." } });
    expect(await crea({ vat_number: "01234567890" })).toMatchObject({ stato: 429, corpo: { codice: "troppe_richieste" } });
    rpcUtente.mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "assente" } });
    expect(await crea({ vat_number: "01234567890" })).toMatchObject({ stato: 409, corpo: { codice: "partita_iva_in_uso" } });
    expect(aziende()).toHaveLength(1);
  });

  it("se l'impresa è già cliente dello studio lo dice e basta", async () => {
    db.righe("accountant_company_access").push({ firm_id: STUDIO, company_id: "esistente", status: "active" });
    expect((await crea({ vat_number: "01234567890" })).corpo).toMatchObject({ codice: "gia_cliente", company_id: "esistente" });
    expect(db.righe("studio_richieste_collegamento")).toEqual([]);
  });

  it("una partita IVA malformata si ferma prima", async () => {
    expect(await crea({ vat_number: "123" })).toMatchObject({ stato: 400 });
  });
});

describe("errori a metà e invito", () => {
  it("se il collegamento allo studio fallisce l'azienda si ritira", async () => {
    db.erroriProssimi["accountant_company_access:insert"] = "violazione";
    expect(await crea({ chiave: "tentativo-0003" })).toMatchObject({ stato: 500, corpo: { codice: "collegamento_fallito" } });
    expect(aziende().map((a: Riga) => a.id)).toEqual(["esistente"]);
    expect(db.righe("studio_prese_in_carico")).toEqual([]);
  });

  it("chi ha già un account senza azienda non viene agganciato, e il suo nome non si tocca", async () => {
    db.righe("profiles").push({ id: "u-libero", email: "libero@esempio.it", company_id: null, first_name: "Mario" });
    invita.mockResolvedValueOnce({ data: null, error: { message: "already registered" } });
    expect((await crea({ admin_email: "libero@esempio.it" })).corpo).toMatchObject({ success: true, invito: "utente_esistente" });
    expect(db.righe("profiles").find((p) => p.id === "u-libero")).toMatchObject({ company_id: null, first_name: "Mario" });
    expect(db.righe("user_roles")).toEqual([]);
  });

  it("il profilo creato dal trigger per l'invitato tiene il suo nome", async () => {
    db.righe("profiles").push({ id: "auth-nuovo@rossi.it", email: "nuovo@rossi.it", company_id: null, first_name: "Luca" });
    const r = await crea({ admin_email: "nuovo@rossi.it" });
    expect(db.righe("profiles").find((p) => p.id === "auth-nuovo@rossi.it")).toMatchObject({ company_id: r.corpo.company_id, first_name: "Luca" });
  });

  it("lo studio arriva nel corpo ed è verificato: sospeso, altrui o utente bloccato non passano", async () => {
    expect(await crea({ firm_id: "studio-sospeso" })).toMatchObject({ stato: 403 });
    expect(await crea({ firm_id: ALTRO })).toMatchObject({ stato: 403 });
    db.righe("profiles").push({ id: TITOLARE, is_blocked: true });
    expect(await crea({})).toMatchObject({ stato: 403 });
    expect(aziende()).toHaveLength(1);
  });

  it("senza firm_id (pagina vecchia) vale solo l'unico studio attivo", async () => {
    const { corpo } = await gestisci(admin(), TITOLARE, { name: "Vecchia pagina" }, "https://app.test", { rpc: rpcUtente });
    expect(db.righe("accountant_company_access")).toMatchObject([{ firm_id: STUDIO, company_id: corpo.company_id }]);
  });

  it("un'email di un'altra azienda non viene strappata", async () => {
    invita.mockResolvedValueOnce({ data: null, error: { message: "already registered" } });
    const r = await crea({ admin_email: "altra@esempio.it" });
    expect(r.corpo).toMatchObject({ success: true, invito: "utente_altra_azienda" });
    expect(db.righe("profiles").find((p) => p.id === "u-altra")?.company_id).toBe("esistente");
    expect(db.righe("user_roles")).toEqual([]);
  });

  it("rifare l'invito: solo lo studio che l'ha creata, con delega attiva", async () => {
    const { corpo } = await crea({ chiave: "tentativo-0004" });
    const id = String(corpo.company_id);
    expect((await gestisci(admin(), TITOLARE, { modo: "invito", company_id: id, admin_email: "nuovo@rossi.it", firm_id: STUDIO }, "https://app.test")).corpo).toMatchObject({ invito: "inviato" });
    expect(db.righe("studio_prese_in_carico")[0]).toMatchObject({ email_titolare: "nuovo@rossi.it", tentativi: 2 });
    expect(await gestisci(admin(), "u-altro", { modo: "invito", company_id: id, admin_email: "x@y.it", firm_id: STUDIO }, "https://app.test")).toMatchObject({ stato: 403 });
    expect(await crea({}, COLLEGA)).toMatchObject({ stato: 403 });
  });
});
