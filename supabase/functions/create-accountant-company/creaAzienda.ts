/**
 * Lo studio crea un'azienda cliente (percorso 3 del master prompt §9), oppure rifà l'invito al titolare.
 * Nessun import: la logica si prova col database finto (src/test/security/creaAziendaStudio.test.ts).
 *
 * - Un nuovo tentativo con la stessa `chiave` ritrova l'azienda già creata e rifà solo l'invito: mai due aziende.
 * - Una partita IVA già in uso non crea un'azienda doppia. Se l'azienda è già cliente dello studio lo si dice; se no
 *   la creazione diventa una richiesta di collegamento, che decide l'amministratore dell'azienda. Allo studio resta
 *   saputo soltanto che quella partita IVA non si può usare per un'azienda nuova (scritto nell'audit).
 * - Se il collegamento allo studio fallisce, l'azienda appena creata si ritira: niente aziende senza nessuno.
 * - Le fasi (creata, invito consegnato, titolare attivato, delega confermata) si registrano in
 *   `studio_prese_in_carico` (proposta 20291218110000). Finché quella tabella non c'è, la creazione funziona come
 *   prima: la chiave si ritrova nell'audit dello studio.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Admin = any;
type Errore = { message?: string; code?: string } | null | undefined;

export interface Corpo {
  modo?: "crea" | "invito";
  name?: unknown; vat_number?: unknown; fiscal_code?: unknown; admin_email?: unknown;
  chiave?: unknown; company_id?: unknown;
}
export interface Risposta { stato: number; corpo: Record<string, unknown> }
export type EsitoInvito = "senza_email" | "inviato" | "utente_esistente" | "errore" | "utente_altra_azienda";

const PERMESSI_PIENI = { finance: true, documents: true, management_control: true, jobs: true, requests: true, exports: true, write_actions: true };
const errore = (stato: number, messaggio: string, extra: Record<string, unknown> = {}): Risposta => ({ stato, corpo: { success: false, error: messaggio, ...extra } });

export const pulisciPartitaIva = (v: unknown) => String(v ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^IT/, "");
const tabellaAssente = (e: Errore) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|could not find the table/i.test(e.message ?? ""));

async function studioDi(admin: Admin, userId: string): Promise<string | null> {
  const { data: mio } = await admin.from("accountant_firms").select("id").eq("owner_user_id", userId).neq("status", "archived").limit(1).maybeSingle();
  if (mio) return mio.id as string;
  const { data: m } = await admin.from("accountant_firm_members").select("firm_id")
    .eq("user_id", userId).eq("status", "active").in("role", ["owner", "admin"]).limit(1).maybeSingle();
  return (m?.firm_id as string | undefined) ?? null;
}

async function delegaAttiva(admin: Admin, firmId: string, companyId: string) {
  const { data } = await admin.from("accountant_company_access").select("status").eq("firm_id", firmId).eq("company_id", companyId).maybeSingle();
  return data?.status === "active";
}

/** La presa in carico già registrata con questa chiave: dalla tabella nuova, o dall'audit se la tabella non c'è ancora. */
async function giaCreata(admin: Admin, firmId: string, chiave: string): Promise<string | null> {
  const { data, error } = await admin.from("studio_prese_in_carico").select("company_id").eq("firm_id", firmId).eq("chiave", chiave).maybeSingle();
  if (!error) return (data?.company_id as string | undefined) ?? null;
  if (!tabellaAssente(error)) throw new Error(error.message ?? "Lettura della presa in carico fallita");
  const { data: a } = await admin.from("accountant_audit_log").select("company_id")
    .eq("firm_id", firmId).eq("action", "company_created").eq("metadata->>chiave", chiave).limit(1).maybeSingle();
  return (a?.company_id as string | undefined) ?? null;
}

/** Invita il titolare e lo lega all'azienda. Non strappa mai un utente che appartiene a un'altra azienda. */
export async function invitaTitolare(admin: Admin, companyId: string, email: string, nome: string, origine: string): Promise<{ esito: EsitoInvito; errore?: string }> {
  if (!email) return { esito: "senza_email" };
  const { data: inv, error: invErr } = await admin.auth.admin.inviteUserByEmail(email, {
    // /reset-password e non /cambia-password: chi riceve l'invito non ha ancora una password.
    redirectTo: `${origine}/reset-password`,
    data: { company_id: companyId, full_name: nome },
  });
  let utente: string | null = (inv?.user?.id as string | undefined) ?? null;
  let esito: EsitoInvito = "inviato";
  if (invErr || !utente) {
    const { data: prof } = await admin.from("profiles").select("id, company_id").eq("email", email).limit(1).maybeSingle();
    if (prof?.id && prof.company_id && prof.company_id !== companyId) return { esito: "utente_altra_azienda" };
    if (!prof?.id) return { esito: "errore", errore: String(invErr?.message ?? "Invito non partito").slice(0, 500) };
    utente = prof.id as string;
    esito = "utente_esistente";
  }
  await admin.from("profiles").upsert({ id: utente, company_id: companyId, email, first_name: nome }, { onConflict: "id" });
  const { data: ruolo } = await admin.from("user_roles").select("id").eq("user_id", utente).eq("role", "company_admin").maybeSingle();
  if (!ruolo) await admin.from("user_roles").insert({ user_id: utente, role: "company_admin" });
  return { esito };
}

async function registraInvito(admin: Admin, firmId: string, companyId: string, email: string, r: { esito: EsitoInvito; errore?: string }, nuovoTentativo: boolean) {
  const { data: prima, error } = await admin.from("studio_prese_in_carico").select("tentativi").eq("firm_id", firmId).eq("company_id", companyId).maybeSingle();
  if (error) return; // tabella non ancora applicata: resta l'audit
  await admin.from("studio_prese_in_carico").update({
    email_titolare: email || null, invito_esito: r.esito, invito_errore: r.errore ?? null,
    invito_il: r.esito === "senza_email" ? null : new Date().toISOString(),
    tentativi: Number(prima?.tentativi ?? 1) + (nuovoTentativo ? 1 : 0),
  }).eq("firm_id", firmId).eq("company_id", companyId);
}

export async function gestisci(admin: Admin, userId: string, corpo: Corpo, origine: string): Promise<Risposta> {
  const email = corpo.admin_email ? String(corpo.admin_email).trim().toLowerCase() : "";
  if (email && !/^\S+@\S+\.\S+$/.test(email)) return errore(400, "Email del titolare non valida");
  const firmId = await studioDi(admin, userId);
  if (!firmId) return errore(403, "Nessuno studio attivo per questo utente (serve ruolo titolare o amministratore).");

  // ─── Rifare l'invito a un'azienda già creata dallo studio ───
  if (corpo.modo === "invito") {
    const companyId = String(corpo.company_id ?? "");
    if (!email) return errore(400, "Scrivi l'email del titolare");
    if (!companyId || !(await delegaAttiva(admin, firmId, companyId))) return errore(403, "Questa azienda non ha una delega attiva con lo studio.");
    const { data: presa, error } = await admin.from("studio_prese_in_carico").select("company_id").eq("firm_id", firmId).eq("company_id", companyId).maybeSingle();
    if (!error && !presa) return errore(403, "L'invito al titolare lo rifà solo lo studio che ha creato l'azienda.");
    const { data: az } = await admin.from("companies").select("name").eq("id", companyId).maybeSingle();
    const r = await invitaTitolare(admin, companyId, email, String(az?.name ?? ""), origine);
    await registraInvito(admin, firmId, companyId, email, r, true);
    return { stato: 200, corpo: { success: true, company_id: companyId, invito: r.esito, invited: r.esito === "inviato" } };
  }

  const nome = String(corpo.name ?? "").trim();
  if (!nome) return errore(400, "Il nome dell'azienda è obbligatorio");
  if (nome.length > 120) return errore(400, "Nome troppo lungo (al massimo 120 caratteri)");
  const chiave = corpo.chiave ? String(corpo.chiave) : "";
  if (chiave && !/^[A-Za-z0-9-]{8,80}$/.test(chiave)) return errore(400, "Chiave del tentativo non valida");
  const piva = pulisciPartitaIva(corpo.vat_number);
  if (piva && !/^\d{11}$/.test(piva)) return errore(400, "La partita IVA italiana ha 11 cifre");
  const cf = corpo.fiscal_code ? String(corpo.fiscal_code).trim() : null;

  // ─── Stesso tentativo: l'azienda c'è già ───
  if (chiave) {
    const esistente = await giaCreata(admin, firmId, chiave);
    if (esistente) {
      if (!(await delegaAttiva(admin, firmId, esistente))) return errore(409, "Questa azienda non ha più una delega attiva con lo studio.", { codice: "delega_non_attiva" });
      const { data: presa } = await admin.from("studio_prese_in_carico").select("invito_esito").eq("firm_id", firmId).eq("company_id", esistente).maybeSingle();
      let esito = (presa?.invito_esito as EsitoInvito | undefined) ?? "senza_email";
      if (email && esito !== "inviato" && esito !== "utente_esistente") {
        const r = await invitaTitolare(admin, esistente, email, nome, origine);
        await registraInvito(admin, firmId, esistente, email, r, true);
        esito = r.esito;
      }
      return { stato: 200, corpo: { success: true, company_id: esistente, ripresa: true, invito: esito, invited: esito === "inviato" } };
    }
  }

  // ─── Partita IVA già in uso: niente azienda doppia ───
  if (piva) {
    const { data: simili } = await admin.from("companies").select("id, vat_number, deleted_at").ilike("vat_number", `%${piva}%`).limit(20);
    const uguali = ((simili ?? []) as { id: string; vat_number: string; deleted_at?: string | null }[])
      .filter((c) => !c.deleted_at && pulisciPartitaIva(c.vat_number) === piva);
    if (uguali.length) {
      for (const c of uguali) {
        if (await delegaAttiva(admin, firmId, c.id)) return errore(409, "Questa impresa è già tra i tuoi clienti.", { codice: "gia_cliente", company_id: c.id });
      }
      const { error: rErr } = await admin.from("studio_richieste_collegamento").insert({
        firm_id: firmId, partita_iva: piva, chiesta_da: userId, messaggio: `Lo studio voleva creare «${nome}» con questa partita IVA.`,
      });
      const richiesta = !rErr || rErr.code === "23505";
      await admin.from("accountant_audit_log").insert({
        firm_id: firmId, company_id: null, actor_user_id: userId, action: "company_create_vat_in_use", entity_type: "company",
        metadata: { via: "accountant_portal", richiesta_collegamento: richiesta },
      });
      return errore(409, richiesta
        ? "Con questa partita IVA non si può creare un'azienda nuova. Se l'impresa usa già Edilizia in Cloud, le abbiamo mandato la richiesta di collegamento: decide il suo amministratore."
        : "Con questa partita IVA non si può creare un'azienda nuova.", { codice: "partita_iva_in_uso" });
    }
  }

  // ─── Azienda nuova ───
  const { data: piano } = await admin.from("subscription_plans").select("id, trial_days")
    .eq("is_active", true).eq("is_full_plan", true).is("produttore_id", null).order("position", { ascending: true }).limit(1).maybeSingle();
  const prova = Number(piano?.trial_days ?? 31);
  const { data: az, error: cErr } = await admin.from("companies").insert({
    name: nome, email: email || null, vat_number: piva || null, fiscal_code: cf, sector: "serramenti", status: "trial",
    trial_ends_at: new Date(Date.now() + prova * 86_400_000).toISOString(), subscription_plan_id: piano?.id ?? null, payment_method: "none",
  }).select("id").single();
  if (cErr || !az) return errore(500, `Azienda non creata: ${cErr?.message ?? "errore sconosciuto"}`);
  const companyId = az.id as string;

  const ora = new Date().toISOString();
  const { error: aErr } = await admin.from("accountant_company_access").insert({
    firm_id: firmId, company_id: companyId, status: "active", access_mode: "operational", permissions: PERMESSI_PIENI,
    granted_by: userId, accepted_at: ora, accepted_by: userId,
  });
  if (aErr) {
    // Un'azienda senza studio e senza titolare non la troverebbe più nessuno: si ritira, e il tentativo si può rifare.
    await admin.from("companies").delete().eq("id", companyId);
    return errore(500, "Non è stato possibile collegare l'azienda allo studio, quindi non è stata creata. Riprova.", { codice: "collegamento_fallito" });
  }

  const { error: pErr } = await admin.from("studio_prese_in_carico").insert({
    firm_id: firmId, company_id: companyId, chiave: chiave || crypto.randomUUID(), creata_da: userId, email_titolare: email || null,
  });
  if (pErr && !tabellaAssente(pErr)) console.error("create-accountant-company: presa in carico non registrata", pErr.message);

  const r = await invitaTitolare(admin, companyId, email, nome, origine);
  await registraInvito(admin, firmId, companyId, email, r, false);

  await admin.from("accountant_audit_log").insert({
    firm_id: firmId, company_id: companyId, actor_user_id: userId, action: "company_created", entity_type: "company", entity_id: companyId,
    metadata: { name: nome, via: "accountant_portal", invited: r.esito === "inviato", invito: r.esito, chiave: chiave || null },
  });
  return { stato: 200, corpo: { success: true, company_id: companyId, invito: r.esito, invited: r.esito === "inviato" } };
}
