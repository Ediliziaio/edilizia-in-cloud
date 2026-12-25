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
 *   `studio_prese_in_carico` (proposta 20300119103000). Finché quella tabella non c'è, la creazione funziona come
 *   prima: la chiave si ritrova nell'audit dello studio.
 *
 * ORDINE DI PUBBLICAZIONE: questa funzione va online al primo push, e la proposta SQL no. Per questo ogni lettura e
 * scrittura su `studio_prese_in_carico` tollera la tabella assente, e la richiesta di collegamento passa dalla RPC
 * `studio_chiedi_collegamento` (col suo tetto di 20 al giorno): senza la RPC la risposta lo dice e non si crea niente.
 *
 * Revisione del 18/12/2026:
 * - il registro (`accountant_audit_log`) ha le colonne user_id / resource_type / resource_id e company_id obbligatorio:
 *   prima si scriveva in actor_user_id / entity_*, ogni insert falliva in silenzio e la chiave non si ritrovava mai;
 * - lo studio arriva nel corpo (`firm_id`) e il server lo verifica: studio attivo, utente titolare o amministratore
 *   attivo e non bloccato. Senza `firm_id` vale solo se l'utente ha un unico studio che va bene;
 * - un utente che ha già un account non viene agganciato all'azienda da solo, e il suo nome non si tocca.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Admin = any;
type Errore = { message?: string; code?: string } | null | undefined;

export interface Corpo {
  modo?: "crea" | "invito";
  name?: unknown; vat_number?: unknown; fiscal_code?: unknown; admin_email?: unknown;
  chiave?: unknown; company_id?: unknown; firm_id?: unknown; sector?: unknown;
}
export interface Risposta { stato: number; corpo: Record<string, unknown> }
export type EsitoInvito = "senza_email" | "inviato" | "utente_esistente" | "errore" | "utente_altra_azienda";

const PERMESSI_PIENI = { finance: true, documents: true, management_control: true, jobs: true, requests: true, exports: true, write_actions: true };
/** I settori che l'app conosce (enum company_sector, src/lib/companyUtils.ts): l'elenco è copiato qui perché la funzione non importa niente. */
export const SETTORI = ["serramenti", "infissi", "bagni", "tetti", "fotovoltaico", "pittura", "ristrutturazioni", "altro"];
const errore = (stato: number, messaggio: string, extra: Record<string, unknown> = {}): Risposta => ({ stato, corpo: { success: false, error: messaggio, ...extra } });

export const pulisciPartitaIva = (v: unknown) => String(v ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^IT/, "");
const tabellaAssente = (e: Errore) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|could not find the table/i.test(e.message ?? ""));

/** Gli studi attivi in cui l'utente (non bloccato) è titolare o amministratore attivo. */
async function studiAmmessi(admin: Admin, userId: string): Promise<string[]> {
  const { data: profilo } = await admin.from("profiles").select("is_blocked").eq("id", userId).maybeSingle();
  if (profilo?.is_blocked) return [];
  const { data: propri } = await admin.from("accountant_firms").select("id").eq("owner_user_id", userId).eq("status", "active");
  const { data: membri } = await admin.from("accountant_firm_members").select("firm_id")
    .eq("user_id", userId).eq("status", "active").in("role", ["owner", "admin"]);
  const candidati = [...new Set([...(propri ?? []).map((f: { id: string }) => f.id), ...(membri ?? []).map((m: { firm_id: string }) => m.firm_id)])];
  if (!candidati.length) return [];
  const { data: attivi } = await admin.from("accountant_firms").select("id").in("id", candidati).eq("status", "active");
  return (attivi ?? []).map((f: { id: string }) => f.id);
}

/** Lo studio per cui si lavora: quello del corpo, se ammesso; senza, solo se è l'unico. */
async function studioDi(admin: Admin, userId: string, richiesto: unknown): Promise<string | null> {
  const ammessi = await studiAmmessi(admin, userId);
  if (richiesto) return ammessi.includes(String(richiesto)) ? String(richiesto) : null;
  return ammessi.length === 1 ? ammessi[0] : null;
}

/** Una riga del registro con le colonne vere; un errore si scrive nel log invece di sparire. */
async function registra(admin: Admin, riga: { firm_id: string; company_id: string; user_id: string; action: string; resource_type: string; resource_id?: string | null; metadata: Record<string, unknown> }) {
  const { error } = await admin.from("accountant_audit_log").insert(riga);
  if (error) console.error(`create-accountant-company: registro non scritto (${riga.action})`, error.message);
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

/**
 * Si può invitare un titolare su un'azienda che esiste già? Solo lo studio che l'ha creata, finché il titolare non c'è:
 * l'invitato diventa amministratore, quindi con un titolare presente (o una delega già confermata) lo studio si
 * farebbe entrare da solo in casa del cliente. Una lettura che va in errore vale come un no.
 */
export async function motivoInvitoNegato(admin: Admin, firmId: string, companyId: string): Promise<string | null> {
  const incerto = "Non riesco a verificare se l'azienda ha già un titolare: l'invito non è partito. Riprova più tardi.";
  const { data: presa, error } = await admin.from("studio_prese_in_carico").select("company_id, delega_confermata_il")
    .eq("firm_id", firmId).eq("company_id", companyId).maybeSingle();
  if (error) return incerto;
  if (!presa) return "L'invito al titolare lo rifà solo lo studio che ha creato l'azienda.";
  if (presa.delega_confermata_il) return "Il titolare ha già confermato la delega: gli altri accessi li dà lui.";
  const presente = "L'azienda ha già un amministratore: gli altri accessi li dà lui. Se non trova l'invito, può usare «Password dimenticata».";
  const { data: multi, error: mErr } = await admin.from("multi_company_access").select("user_id")
    .eq("company_id", companyId).eq("access_role", "company_admin").eq("status", "active").limit(1);
  if (mErr) return incerto;
  if (multi?.length) return presente;
  const { data: persone, error: pErr } = await admin.from("profiles").select("id").eq("company_id", companyId).limit(200);
  if (pErr) return incerto;
  const ids = ((persone ?? []) as { id: string }[]).map((p) => p.id);
  if (!ids.length) return null;
  // Un'azienda con così tante persone è avviata: l'elenco potrebbe essere tagliato, e non si decide su un elenco a metà.
  if (ids.length >= 200) return presente;
  const { data: ruoli, error: rErr } = await admin.from("user_roles").select("user_id").in("user_id", ids).eq("role", "company_admin").limit(1);
  if (rErr) return incerto;
  return ruoli?.length ? presente : null;
}

/** Oltre questo tempo l'account restituito da Auth non è nato con l'invito appena mandato. */
const ACCOUNT_NUOVO_MS = 5 * 60_000;
const GIA_ACCOUNT = "Ha già un account: non è stato collegato all'azienda senza il suo consenso.";

/**
 * Invita il titolare e lega all'azienda solo l'utente appena invitato. Chi ha già un account (di un'altra azienda o di
 * nessuna) non viene agganciato senza il suo consenso: l'esito lo dice e lo studio sceglie un'altra strada.
 */
export async function invitaTitolare(admin: Admin, companyId: string, email: string, nome: string, origine: string): Promise<{ esito: EsitoInvito; errore?: string }> {
  if (!email) return { esito: "senza_email" };
  // Prima si guarda chi c'è: per un account non ancora confermato Auth rimanda l'invito SENZA errore, e il codice
  // sotto sposterebbe qui l'invitato di un'altra azienda. Il confronto esatto è nel codice: `ilike` ha i suoi jolly.
  const { data: simili, error: sErr } = await admin.from("profiles").select("id, email, company_id")
    .ilike("email", email.replace(/[\\%_]/g, "\\$&")).limit(50);
  if (sErr) return { esito: "errore", errore: `Invito non partito: ${sErr.message}`.slice(0, 500) };
  const conosciuti = ((simili ?? []) as { email?: string | null; company_id?: string | null }[])
    .filter((p) => String(p.email ?? "").trim().toLowerCase() === email.trim().toLowerCase());
  if (conosciuti.some((p) => p.company_id && p.company_id !== companyId)) return { esito: "utente_altra_azienda" };
  if (conosciuti.length) return { esito: "utente_esistente", ...(conosciuti.some((p) => p.company_id) ? {} : { errore: GIA_ACCOUNT }) };

  const { data: inv, error: invErr } = await admin.auth.admin.inviteUserByEmail(email, {
    // /reset-password e non /cambia-password: chi riceve l'invito non ha ancora una password.
    redirectTo: `${origine}/reset-password`,
    data: { company_id: companyId, full_name: nome },
  });
  const utente: string | null = (inv?.user?.id as string | undefined) ?? null;
  if (invErr || !utente) {
    // Account senza profilo, o con un'altra email nel profilo: Auth lo conosce, noi no.
    if (/already.*registered|email_exists/i.test(`${invErr?.message ?? ""} ${invErr?.code ?? ""}`)) return { esito: "utente_esistente", errore: GIA_ACCOUNT };
    return { esito: "errore", errore: String(invErr?.message ?? "Invito non partito").slice(0, 500) };
  }
  // L'utente appena invitato: il profilo può averlo già creato il trigger di auth, e allora il nome resta il suo.
  const { data: prof, error: lErr } = await admin.from("profiles").select("id, company_id").eq("id", utente).maybeSingle();
  if (lErr) return { esito: "errore", errore: `Invito partito, profilo non letto: ${lErr.message}`.slice(0, 500) };
  if (prof?.company_id && prof.company_id !== companyId) return { esito: "utente_altra_azienda" };
  const nato = Date.parse(String(inv?.user?.created_at ?? ""));
  if (Number.isFinite(nato) && Date.now() - nato > ACCOUNT_NUOVO_MS) return { esito: "utente_esistente", errore: GIA_ACCOUNT };
  const { error: pErr } = prof
    ? await admin.from("profiles").update({ company_id: companyId }).eq("id", utente)
    : await admin.from("profiles").insert({ id: utente, company_id: companyId, email, first_name: nome });
  if (pErr) return { esito: "errore", errore: `Invito partito, profilo non collegato: ${pErr.message}`.slice(0, 500) };
  const { data: ruolo } = await admin.from("user_roles").select("id").eq("user_id", utente).eq("role", "company_admin").maybeSingle();
  if (!ruolo) await admin.from("user_roles").insert({ user_id: utente, role: "company_admin" });
  return { esito: "inviato" };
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

/**
 * `utente` è il client col token di chi chiama: la richiesta di collegamento passa dalla sua RPC, che applica gli
 * stessi controlli e lo stesso tetto giornaliero della pagina «Clienti in arrivo».
 */
export async function gestisci(admin: Admin, userId: string, corpo: Corpo, origine: string, utente: Admin = admin): Promise<Risposta> {
  const email = corpo.admin_email ? String(corpo.admin_email).trim().toLowerCase() : "";
  if (email && !/^\S+@\S+\.\S+$/.test(email)) return errore(400, "Email del titolare non valida");
  const firmId = await studioDi(admin, userId, corpo.firm_id);
  if (!firmId) return errore(403, "Nessuno studio attivo per questo utente (serve ruolo titolare o amministratore in uno studio attivo).");

  // ─── Rifare l'invito a un'azienda già creata dallo studio ───
  if (corpo.modo === "invito") {
    const companyId = String(corpo.company_id ?? "");
    if (!email) return errore(400, "Scrivi l'email del titolare");
    if (!companyId || !(await delegaAttiva(admin, firmId, companyId))) return errore(403, "Questa azienda non ha una delega attiva con lo studio.");
    const negato = await motivoInvitoNegato(admin, firmId, companyId);
    if (negato) return errore(403, negato, { codice: "invito_non_ammesso" });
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
  // Il settore lo sceglie lo studio; prima nasceva sempre «serramenti».
  const settore = corpo.sector === undefined || corpo.sector === null || corpo.sector === "" ? "serramenti" : String(corpo.sector);
  if (!SETTORI.includes(settore)) return errore(400, "Settore non valido");

  // ─── Stesso tentativo: l'azienda c'è già ───
  if (chiave) {
    const esistente = await giaCreata(admin, firmId, chiave);
    if (esistente) {
      if (!(await delegaAttiva(admin, firmId, esistente))) return errore(409, "Questa azienda non ha più una delega attiva con lo studio.", { codice: "delega_non_attiva" });
      const { data: presa } = await admin.from("studio_prese_in_carico").select("invito_esito").eq("firm_id", firmId).eq("company_id", esistente).maybeSingle();
      let esito = (presa?.invito_esito as EsitoInvito | undefined) ?? "senza_email";
      if (email && esito !== "inviato" && esito !== "utente_esistente" && !(await motivoInvitoNegato(admin, firmId, esistente))) {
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
      // Dalla RPC: stessi controlli, stesso tetto di 20 al giorno, stessa risposta della pagina. Niente riga nel registro:
      // il registro vuole un'azienda dello studio, e la richiesta stessa è la traccia.
      const { error: rErr } = await utente.rpc("studio_chiedi_collegamento", {
        p_studio: firmId, p_partita_iva: piva, p_messaggio: `Lo studio voleva creare «${nome}» con questa partita IVA.`,
      });
      if (rErr?.code === "54000") return errore(429, String(rErr.message), { codice: "troppe_richieste" });
      const richiesta = !rErr;
      if (rErr && rErr.code !== "PGRST202" && rErr.code !== "42883") console.error("create-accountant-company: richiesta di collegamento non registrata", rErr.message);
      return errore(409, richiesta
        ? "Con questa partita IVA non si può creare un'azienda nuova. Abbiamo registrato una richiesta di collegamento: la trovi in «Clienti in arrivo»."
        : "Con questa partita IVA non si può creare un'azienda nuova. Puoi chiedere il collegamento da «Clienti in arrivo».", { codice: "partita_iva_in_uso" });
    }
  }

  // ─── Azienda nuova ───
  const { data: piano } = await admin.from("subscription_plans").select("id, trial_days")
    .eq("is_active", true).eq("is_full_plan", true).is("produttore_id", null).order("position", { ascending: true }).limit(1).maybeSingle();
  const prova = Number(piano?.trial_days ?? 31);
  const { data: az, error: cErr } = await admin.from("companies").insert({
    name: nome, email: email || null, vat_number: piva || null, fiscal_code: cf, sector: settore, status: "trial",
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

  await registra(admin, {
    firm_id: firmId, company_id: companyId, user_id: userId, action: "company_created", resource_type: "company", resource_id: companyId,
    metadata: { name: nome, via: "accountant_portal", invited: r.esito === "inviato", invito: r.esito, chiave: chiave || null, settore: settore },
  });
  return { stato: 200, corpo: { success: true, company_id: companyId, invito: r.esito, invited: r.esito === "inviato" } };
}
