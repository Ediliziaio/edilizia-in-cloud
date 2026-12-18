/**
 * Lo studio crea un'azienda (supabase/functions/create-accountant-company/creaAzienda.ts) sul database finto:
 * mai due aziende per lo stesso tentativo, nessun doppione di partita IVA, nessuna azienda orfana, invito tracciato.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DbFinto, type Riga } from "@/test/helpers/dbFinto";

type Risposta = { stato: number; corpo: Record<string, unknown> };
type Modulo = { gestisci: (admin: unknown, userId: string, corpo: Record<string, unknown>, origine: string) => Promise<Risposta> };
const PERCORSO = "../../../supabase/functions/create-accountant-company/creaAzienda.ts";
let gestisci: Modulo["gestisci"];

const TITOLARE = "u-titolare", COLLEGA = "u-collega", STUDIO = "studio-1", ALTRO = "studio-2";
let db: DbFinto;
let invita: ReturnType<typeof vi.fn>;
const admin = () => ({ ...db.client, auth: { admin: { inviteUserByEmail: invita } } });
const crea = (corpo: Record<string, unknown>, utente = TITOLARE) => gestisci(admin(), utente, { name: "Rossi Costruzioni", ...corpo }, "https://app.test");
const aziende = () => db.righe("companies");

beforeEach(async () => {
  ({ gestisci } = (await import(/* @vite-ignore */ PERCORSO)) as Modulo);
  db = new DbFinto({
    accountant_firms: [{ id: STUDIO, owner_user_id: TITOLARE, status: "active" }, { id: ALTRO, owner_user_id: "u-altro", status: "active" }],
    accountant_firm_members: [{ firm_id: STUDIO, user_id: COLLEGA, role: "collaborator", status: "active" }],
    subscription_plans: [{ id: "piano", trial_days: 30, is_active: true, is_full_plan: true, produttore_id: null, position: 1 }],
    companies: [{ id: "esistente", name: "Bianchi", vat_number: "IT 01234567890", deleted_at: null }],
    accountant_company_access: [], studio_prese_in_carico: [], studio_richieste_collegamento: [], accountant_audit_log: [],
    profiles: [{ id: "u-altra", email: "altra@esempio.it", company_id: "esistente" }], user_roles: [],
  });
  invita = vi.fn(async (email: string) => ({ data: { user: { id: `auth-${email}` } }, error: null }));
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
    expect(db.righe("accountant_audit_log")).toMatchObject([{ action: "company_created", metadata: { chiave: "tentativo-0002" } }]);
  });
});

describe("partita IVA già in uso", () => {
  it("non crea un doppione: diventa una richiesta di collegamento, con una risposta che non dice di chi è", async () => {
    const r = await crea({ vat_number: "01234 567 890" });
    expect(r).toMatchObject({ stato: 409, corpo: { codice: "partita_iva_in_uso" } });
    expect(JSON.stringify(r.corpo)).not.toContain("Bianchi");
    expect(JSON.stringify(r.corpo)).not.toContain("esistente");
    expect(aziende()).toHaveLength(1);
    expect(db.righe("studio_richieste_collegamento")).toMatchObject([{ firm_id: STUDIO, partita_iva: "01234567890" }]);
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
    expect((await gestisci(admin(), TITOLARE, { modo: "invito", company_id: id, admin_email: "nuovo@rossi.it" }, "https://app.test")).corpo).toMatchObject({ invito: "inviato" });
    expect(db.righe("studio_prese_in_carico")[0]).toMatchObject({ email_titolare: "nuovo@rossi.it", tentativi: 2 });
    expect(await gestisci(admin(), "u-altro", { modo: "invito", company_id: id, admin_email: "x@y.it" }, "https://app.test")).toMatchObject({ stato: 403 });
    expect(await crea({}, COLLEGA)).toMatchObject({ stato: 403 });
  });
});
