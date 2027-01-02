/**
 * Niente di nuovo senza permesso (03/11/2026).
 *
 * L'analisi dei permessi ha trovato pagine e file aperti a chiunque fosse loggato, perché
 * nascevano senza che nessuno decidesse chi doveva vederli. Qui la decisione diventa
 * obbligatoria: una pagina o una tabella nuova senza permesso fa fallire i test.
 * Se è davvero per tutti, va scritto: nell'elenco qui sotto o con un commento in migrazione.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROTTE = readFileSync("src/routes/companyRoutes.tsx", "utf8");
const CARTELLA = "supabase/migrations";
/** Da qui in poi valgono le regole: il pregresso si sistema a gruppi, con il piano permessi. */
const PRIMA_MIGRAZIONE_CONTROLLATA = "20281118090000";

/** Pagine aperte a tutti gli utenti dell'azienda, di proposito. */
const VISTE_SENZA_PREZZI = /senza_prezzi|senza_costi/;
const ROTTE_PER_TUTTI = new Set([
  "/azienda/*", "onboarding/vertical", "upgrade", "preview-demo", "mio-profilo", "notifiche", "crediti",
  "abbonamento", "impostazioni", "silvio-ai", "chat", "attivita",
  // Si protegge da sola, scheda per scheda (src/lib/manodopera/schede.ts).
  "manodopera",
  // Permessi delegati: l'elenco lo decide il server (authorization_organization →
  // manageableUserIds); senza delega non c'è nessuno da gestire e niente da salvare.
  "permessi-team/:userId?",
  // Si proteggono da sole (verificate il 07/12/2026): Gare solo per l'azienda pilota e per chi ha
  // un ruolo gare dal database (useGarePilot → gare_pilot_role, altrimenti torna alla home);
  // Centralino con withCompanyPermission dentro CentralinoRouter, scheda per scheda.
  "gare/*", "centralino",
  // Guide e video: aperta a tutti di proposito, ognuno vede quelle delle pagine che può usare.
  "guide",
  // Il centro attività del proprio assistente, come «silvio-ai»: cosa legge lo decidono i suoi strumenti.
  "silvio-ai/attivita",
  // Solo rimandi: la pagina di arrivo ha il suo permesso.
  "commesse/:id", "commesse/:id/diario", "commesse/:id/modifica", "interventi/:id", "interventi/:id/chiudi",
  "fatturazione", "fatturazione/:id", "acquisti-da-fare", "marketing/sales-os",
  // Ritorni dai login esterni.
  "impostazioni/integrazioni/email-callback", "impostazioni/integrazioni/calendar-callback",
  "impostazioni/integrazioni/gbp-callback", "impostazioni/integrazioni/google-ads-callback",
  "impostazioni/integrazioni/fic-callback",
]);

/**
 * Tabelle controllate sul database il 10/11/2026, con la ragione per cui il test da solo non le
 * riconosce. Una riga nuova qui va scritta solo dopo averle provate con un utente vero.
 */
const TABELLE_VERIFICATE: Record<string, string> = {
  menu_preferiti: "ognuno legge e scrive solo i propri (user_id = auth.uid()), mai un utente bloccato: provato in menuPreferitiSql.test.ts",
  giornale_eventi: "lettura: staff dell'azienda, mai clienti esterni né utenti bloccati; scrittura: puo_modificare_giornale",
  giornale_invii_dl: "nessun GRANT ad authenticated: la scrivono e leggono solo le funzioni del server",
  voci_materiale_scelte: "nessun GRANT ad authenticated: la usa solo il server",
  order_item_misure_storico: "lettura: user_can_access_company + materiali_puo('can_view_orders')",
  cg_rimanenze_lavori: "lettura: staff d'ufficio dell'azienda, mai clienti esterni né squadre di campo",
  giornale_da_aggiornare: "nessun GRANT ad authenticated: coda interna del giornale",
  ddt_discordanze_decisioni: "nessun GRANT ad authenticated né ad anon (provato sul database 08/12/2026): la leggono e scrivono solo discordanza_decidi e ddt_discordanze, che controllano costi o acquisti",
  login_lock_resets: "nessun GRANT ad authenticated: la scrive solo la funzione di sblocco",
  contabilita_esercizi: "lettura: contabilita_puo_leggere(company_id)",
  // 07/12/2026: regola restrittiva permessi_finanza con aziende_area(permessi di finanza) più il
  // blocco degli utenti bloccati; provata con utenti veri: cliente esterno 0 righe.
  cg_tfr_movimenti: "lettura: aziende_area(controllo di gestione, costi, tesoreria…), mai clienti esterni",
  // 07/12/2026, provate con un cliente esterno (0 righe o rifiuto) e con il titolare di un'altra
  // azienda (nessuna riga estranea). Senza GRANT di lettura ad authenticated: le usa solo il server.
  tesoreria_iban_verificati: "nessun GRANT di lettura ad authenticated: la usa solo il server",
  bollette_viste: "nessun GRANT di lettura ad authenticated: la usa solo il server",
  ai_crediti_illimitati: "nessun GRANT di lettura ad authenticated: la usa solo il server",
  tesoreria_controparti_apprese: "nessun GRANT di lettura ad authenticated: la usa solo il server",
  listino_fornitore_equivalenze: "nessun GRANT di lettura ad authenticated: la usa solo il server",
  fornitori_conti_generali: "nessun GRANT di lettura ad authenticated: la usa solo il server",
  ops_completezza_storico: "nessun GRANT di lettura ad authenticated: la usa solo il server",
  sms_checkout_receipts: "nessun GRANT di lettura ad authenticated: ricevute dei pagamenti, solo server",
  materiali_proposti: "nessun GRANT di lettura ad authenticated (il browser è rifiutato); regole commercial_ancestor_access",
  pos_ocr_letture: "nessun GRANT di lettura ad authenticated (il browser è rifiutato); regole commercial_ancestor_access",
  pos_letture_documenti: "nessun GRANT di lettura ad authenticated (il browser è rifiutato); regole commercial_ancestor_access",
  esportazioni_azienda: "nessun GRANT ad authenticated né ad anon (provato sul database 22/12/2026): ci passano solo le funzioni esporta_tutto_*, riservate a chi amministra l'azienda",
  // Leggibili dallo staff della propria azienda, mai dai clienti esterni (07/12/2026).
  ai_debiti: "lettura: staff della propria azienda (non clienti esterni) o super admin: il debito AI dell'azienda",
  lavori_ai_esiti: "lettura: staff della propria azienda (non clienti esterni) o super admin: esiti dei lavori AI",
  email_ai_coda_blocchi: "lettura: user_can_access_company: blocchi tecnici della coda email AI, senza contenuti",
  ritenute_garanzia_avvisi: "lettura: propria azienda; solo id della ritenuta e data dell'avviso, nessun importo",
  // 22/12/2026, provate sul database con un utente vero e da anon: 42501 a entrambi.
  ordine_margine_storico: "nessun GRANT ad authenticated né ad anon: storico interno del margine, lo scrive e legge solo il trigger private.automazioni_margine_evento",
  ddt_whatsapp_invii: "lettura: user_can_access_company + campo_e_ufficio, o il lavoro DDT collegato",
};

/**
 * Viste che girano col proprietario di proposito, perché filtrano dentro: verificate il
 * 10/11/2026 con un cliente esterno (0 righe) e un amministratore (solo la sua azienda).
 */
const VISTE_CHE_FILTRANO_DENTRO: Record<string, string> = {
  v_appalto_rapportini_da_rendicontare: "puo_vedere_commessa + has_permission_for_company('can_view_order_amounts')",
  // 20290624100200: sostituisce quella sopra (che viene eliminata lì) ed
  // estende la rete di sicurezza a voci, mezzi e materiali. Stessi controlli
  // nel WHERE: la funzione che legge le presenze è SECURITY DEFINER, quindi il
  // filtro per chi guarda sta nella vista e non si può dimenticare.
  v_rapportini_da_rendicontare: "puo_vedere_commessa + has_permission_for_company('can_view_order_amounts')",
  // 20290314000002: security_barrier e diritti economici dentro (private.office_*_rights);
  // provate il 12/11/2026 con un cliente esterno: 0 righe in tutte.
  campo_rapportini_visibili: "private.office_order_rights(order_id)",
  orders_visibili: "private.office_order_rights(id)",
  employees_visibili: "private.office_company_rights(company_id)",
  order_installments_visibili: "private.office_order_rights(order_id)",
  order_employees_visibili: "private.office_order_rights(order_id)",
  // 20290316090000: vista del proprietario di proposito (supera i GRANT per colonna dei saldi),
  // filtra dentro. Provata il 07/12/2026: cliente esterno 0 conti, staff senza tesoreria né saldi
  // 0 conti, ogni amministratore solo i conti della sua azienda; i saldi nulli a chi non può vederli.
  bank_accounts_operativi: "has_permission_for_company(can_view_tesoreria | can_view_bank_balances) o commercialista; saldi via puo_vedere_saldi_bancari",
  // 20290316090000, gemella della precedente per i movimenti: provata il 07/12/2026, cliente
  // esterno 0 righe, titolare di un'altra azienda solo i movimenti della sua.
  bank_transactions_operativi: "stessi controlli di bank_accounts_operativi (tesoreria o saldi, o commercialista)",
  // La pagina pubblica di prenotazione (CLAUDE.md, «Viste: security_invoker non si mette per
  // sicurezza»): le legge anon, che non ha SELECT su marketing_calendars; filtrano dentro i soli
  // calendari con booking_slug attivo e mostrano orari occupati senza titoli.
  public_booking_calendars: "solo calendari con prenotazione pubblica attiva; letta da anon di proposito",
  public_calendar_busy_slots: "solo orari occupati dei titolari con prenotazione pubblica, senza titoli; letta da anon di proposito",
  // 20300131010300 (permessi per azione): come order_items_senza_prezzi, del proprietario di
  // proposito. Con security_invoker la regola sui prezzi toglierebbe la riga intera invece di
  // oscurare il prezzo. Le righe le filtra private.authorization_order_item_native_read, copia
  // delle regole native di order_items; prova nella catena order-money: riga di un'altra
  // azienda assente, utente senza azienda 0 righe.
  authorization_order_items: "private.authorization_order_item_native_read(id) + contesto commesse; prezzi e costi oscurati per colonna",
};

function rotteSenzaPermesso(sorgente: string): string[] {
  const trovate: string[] = [];
  for (const m of sorgente.matchAll(/<Route\b([\s\S]*?)(\/>|>\s*\n)/g)) {
    const corpo = m[1];
    const percorso = corpo.match(/path="([^"]+)"/)?.[1];
    if (!percorso || !corpo.includes("element=")) continue;
    if (/Navigate|withCompanyPermission|RequireCompanyPermission|ProtectedRoute/.test(corpo)) continue;
    trovate.push(percorso);
  }
  return trovate;
}

/** Toglie i commenti `-- …` (fino a fine riga), lasciando il resto com'è. */
const senzaCommenti = (sql: string) => sql.replace(/--[^\n]*/g, "");

function migrazioniNuove(): { nome: string; testo: string; codice: string }[] {
  return readdirSync(CARTELLA)
    .filter((f) => f.endsWith(".sql") && f.slice(0, 14) >= PRIMA_MIGRAZIONE_CONTROLLATA)
    .map((nome) => {
      const testo = readFileSync(join(CARTELLA, nome), "utf8");
      // `testo` com'è (le tabelle dichiarano chi le vede in un commento «permesso tabella:»);
      // `codice` senza commenti, per le viste: «un CREATE OR REPLACE VIEW lo azzera» non è una vista.
      return { nome, testo, codice: senzaCommenti(testo) };
    });
}

// Le tabelle hanno regole specifiche. Riconoscerle solo se la
// migrazione definisce esattamente il perimetro di lettura previsto.
function verificaRegolaEsplicita(nome: string, testo: string): boolean {
  if (nome === "portal_course_spunte") {
    // Il corso può essere aziendale, ma la spunta è personale anche fra colleghi.
    const sql = senzaCommenti(testo).toLowerCase().replace(/\s+/g, " ");
    const tabella = "public.portal_course_spunte";
    const proprie = "user_id = (select auth.uid()) and public.user_can_access_company(company_id)";
    const attivo = "not (select public.utente_bloccato())";
    expect(sql).toContain("alter table " + tabella + " enable row level security;");
    expect(sql).toContain("revoke all on " + tabella + " from public, anon;");
    expect(sql.match(/create policy [^;]+;/g)).toEqual([
      `create policy spunte_corsi_mie on ${tabella} for all to authenticated using (${proprie}) with check (${proprie});`,
      `create policy blocco_utente_bloccato on ${tabella} as restrictive for all to authenticated using (${attivo}) with check (${attivo});`,
    ]);
    expect(sql.match(/grant [^;]+;/g)).toEqual([
      `grant select, insert, update, delete on ${tabella} to authenticated;`,
      `grant all on ${tabella} to service_role;`,
    ]);
    return true;
  }
  if (nome === "centralino_prese") {
    const sql = senzaCommenti(testo).toLowerCase().replace(/\s+/g, " ");
    const tabella = "public.centralino_prese";
    expect(sql).toContain("alter table " + tabella + " enable row level security;");
    expect(sql).toContain("revoke all on " + tabella + " from public,anon,authenticated;");
    expect((sql.match(/grant [^;]+;/g) ?? []).filter((g: string) => g.includes(tabella))).toEqual([
      "grant select,insert,delete on " + tabella + " to authenticated;",
    ]);
    expect((sql.match(/create policy [^;]+;/g) ?? []).filter((p: string) => p.includes(tabella))).toEqual([
      "create policy prenota_contatto on " + tabella + " for all to authenticated " +
      "using (operatore=auth.uid()) with check (operatore=auth.uid() and scadenza<=now()+interval '15 minutes' " +
      "and not public.utente_bloccato() and not public.utente_sola_lettura(company_id) and exists(select 1 from public.marketing_contacts m " +
      "where m.id=centralino_prese.contact_id and m.company_id=centralino_prese.company_id));",
    ]);
    return true;
  }
  const policies = new Map<string, string[]>([
    ["admin_client_owner_audit", []],
    ["admin_client_owners", [
      "create policy admin_client_owners_read on public.admin_client_owners for select to authenticated using (public.has_role(auth.uid(),'super_admin'::public.app_role));",
    ]],
    ["task_transitions", [
      "create policy read_task_transitions on public.task_transitions for select to authenticated using( company_id=public.get_effective_company_id() and public.utente_bloccato() is false and public.utente_e_cliente_esterno() is false and exists(select 1 from public.tasks t where t.id=task_id and t.company_id=task_transitions.company_id));",
    ]],
  ]);
  const pair = [
    ["wa_care_block", "wa_care_inbox"],
    ["wa_care_events", "wa_care_answers"],
  ].find(group => group.includes(nome));
  if (pair) {
    const source = senzaCommenti(testo).toLowerCase().replace(/\s+/g, " ");
    const tables = pair.map(t => "public." + t).join(",");
    expect(source).toContain("alter table public." + nome + " enable row level security;");
    expect(source).toContain("revoke all on " + tables + " from public,anon,authenticated;");
    expect((source.match(/create policy [^;]+;/g) ?? []).filter((p: string) => p.includes("public." + nome))).toEqual([]);
    const grants = (source.match(/grant [^;]+;/g) ?? []).filter((g: string) => g.includes("public." + nome));
    expect(grants).toEqual(pair[0] === "wa_care_block"
      ? ["grant select,insert,update,delete on " + tables + " to service_role;"]
      : []);
    return true;
  }
  const expected = policies.get(nome);
  if (!expected) return false;
  const sql = senzaCommenti(testo).replace(/\s+/g, " ").toLowerCase();
  const table = "public." + nome;
  expect(sql).toContain("alter table " + table + " enable row level security;");
  expect(sql.replace(/,\s*/g, ",")).toContain("revoke all on " + table + " from public,anon,authenticated;");
  const onTable = (statement: string) => statement.includes(" on " + table + " ");
  expect((sql.match(/create policy [^;]+;/g) ?? []).filter(onTable)).toEqual(expected);
  expect((sql.match(/grant [^;]+;/g) ?? []).filter(onTable)).toEqual(
    expected.length ? ["grant select on " + table + " to authenticated;"] : [],
  );
  return true;
}

describe("le novità nascono con un permesso", () => {
  it("ogni pagina dell'azienda ha un permesso o è scritta tra quelle per tutti", () => {
    const scoperte = rotteSenzaPermesso(ROTTE).filter((r) => !ROTTE_PER_TUTTI.has(r));
    expect(scoperte).toEqual([]);
  });

  it("riconosce una pagina nuova senza permesso", () => {
    expect(rotteSenzaPermesso(`<Route path="nuova" element={<Pagina />} />\n`)).toEqual(["nuova"]);
    expect(rotteSenzaPermesso(`<Route path="ok" element={withCompanyPermission("canViewOrders", <Pagina />)} />\n`)).toEqual([]);
  });

  it("nessun archivio di file aperto a chiunque sia loggato", () => {
    for (const { nome, testo } of migrazioniNuove()) {
      for (const m of testo.matchAll(/create policy[\s\S]*?on storage\.objects[\s\S]*?;/gi)) {
        expect(m[0], `${nome}: regola sui file senza controllo dell'azienda`).not.toMatch(/auth\.uid\(\)\s+is\s+not\s+null\s*\)?\s*\)?\s*;/i);
      }
    }
  });

  it("ogni tabella aziendale nuova dichiara chi la vede", () => {
    for (const { nome, testo } of migrazioniNuove()) {
      for (const m of testo.matchAll(/create table (?:if not exists )?(?:public\.)?(\w+)\s*\(([\s\S]*?)\n\);/gi)) {
        if (!/\bcompany_id\b/.test(m[2])) continue;
        if (["email_saved_segments","email_studio_items"].includes(m[1])) {
          const tabella = "public." + m[1];
          const filtro = "owner_id = (select auth.uid()) and company_id = (select public.get_user_company_id(auth.uid()))";
          expect(testo).toContain("alter table " + tabella + " enable row level security;");
          const policies = testo.split(";").filter(s=>s.includes("create policy") && s.includes(" on "+tabella+" "));
          expect(policies.map(s=>s.trim().replace(/\s+/g," "))).toEqual([m[1] === "email_saved_segments"
            ? "create policy own_segments on public.email_saved_segments for all to authenticated using ("+filtro+") with check ("+filtro+")"
            : "create policy personal_studio on public.email_studio_items for all to authenticated using ("+filtro+
              " and (campaign_id is null or exists(select from public.email_campaigns c where c.id=email_studio_items.campaign_id and c.company_id=email_studio_items.company_id)))"]);
          continue;
        }
        // Per le tabelle interne verifichiamo la revoca effettiva nella migrazione,
        // anziché cercare un permesso applicativo su un oggetto senza accesso diretto.
        const tabellaInterna = "public." + m[1].toLowerCase();
        if (["wa_care_block","wa_care_inbox","distyra_renewals","distyra_arricchimenti","company_openwa_team","company_openwa_marks",
             "planimetria_clip_cinema","centralino_tratte","guide_domande","magazzino_conte","magazzino_conte_righe",
             "wa_personale_accessi","wa_personale_avvisi","paghe_prospetti","free_signup_audit",
             "ordine_margine_storico","pedaggi_movimenti","pedaggi_apparati","gps_connessioni","gps_soste",
             "google_drive_connessioni","google_drive_elementi","unita_affitti",
             // 23/12/2026: quanto paghiamo noi ogni render; la somma solo la pagina Consumi del super admin.
             "render_costi",
             // 23/12/2026, area dello studio (commercialista e agenzia): ci passano solo le funzioni studio_*.
             "studio_clienti","studio_attivita","studio_chiusure","studio_revisione_controlli",
             "studio_cliente_controlli_esclusi","studio_report","studio_richieste_collegamento",
             "studio_prese_in_carico"].includes(m[1])) {
          const istruzioni = testo.toLowerCase().replace(/--[^\n]*/g,"").split(";")
            .map(sql=>sql.trim().replace(/\s+/g," ").replace(/\s*,\s*/g,","));
          const revoca = istruzioni.some(sql=>{
            const elenco = sql.match(/^revoke all on (?:table )?([\w.,]+) from public,anon,authenticated$/);
            return elenco?.[1].split(",").includes(tabellaInterna);
          });
          expect(revoca).toBe(true);
          expect(istruzioni.some(sql=>sql.startsWith("create policy ") && sql.includes(" on "+tabellaInterna+" "))).toBe(false);
          expect(istruzioni).toContain("alter table "+tabellaInterna+" enable row level security");
          for (const sql of istruzioni) {
            // Una funzione può chiamarsi come la tabella (unita_affitti_leggi): dare la funzione non apre la tabella.
            if (!sql.startsWith("grant ") || sql.startsWith("grant execute on function ") || !sql.includes(tabellaInterna)) continue;
            if (m[1] === "magazzino_conte" || m[1] === "magazzino_conte_righe") {
              expect(sql).toBe("grant all on public.magazzino_conte,public.magazzino_conte_righe to service_role");
              continue;
            }
            expect(sql).toMatch(/^grant (select|insert|update|delete)(,(select|insert|update|delete))* on (table )?[\w.,]+ to service_role$/);
          }
          continue;
        }
        // Revisioni e riferimenti Drive ereditano la visibilità del record di origine.
        const memoria = nome === "20291215160000_ai_memory_revisions.sql" && m[1] === "ai_memory_revisions";
        if (memoria || (nome === "20291215191000_drive_commesse_codici_pagina.sql" && m[1] === "drive_order_vectors")) {
          const tabella = "public." + m[1];
          const sql = senzaCommenti(testo).toLowerCase().split(";").map(s => s.trim().replace(/\s+/g," ").replace(/, /g,","));
          expect(sql).toContain("alter table " + tabella + " enable row level security");
          expect(sql).toContain("revoke all on " + tabella + " from public,anon,authenticated");
          expect(sql.filter(s => s.startsWith("grant ") && s.includes(tabella))).toEqual([
            "grant select on " + tabella + " to authenticated",
            ...(memoria ? [] : ["grant select,insert,update,delete on public.drive_order_vectors to service_role"]),
          ]);
          expect(sql.filter(s => s.startsWith("create policy ") && s.includes(" on " + tabella + " "))).toEqual([memoria
            ? "create policy read_visible_revisions on public.ai_memory_revisions for select to authenticated using ( (user_id is null or user_id = (select auth.uid())) and exists (select 1 from public.ai_persona_memory m where m.id = ai_memory_revisions.memory_id and m.company_id = ai_memory_revisions.company_id and m.user_id is not distinct from ai_memory_revisions.user_id) )"
            : "create policy drive_vectors_visible on public.drive_order_vectors for select to authenticated using ( exists (select 1 from public.orders_visibili v where v.id=drive_order_vectors.order_id and v.company_id=drive_order_vectors.company_id and v.deleted_at is null) )"]);
          continue;
        }
        // Solo lettura SuperAdmin. L'audit è riservato alle funzioni del database.
        const transizioni = nome === "20291213180000_attivita_coordinamento.sql" && m[1] === "task_transitions";
        if (transizioni || (nome === "20290901620000_superadmin_client_owner.sql" &&
            ["admin_client_owners", "admin_client_owner_audit"].includes(m[1]))) {
          const sql = testo.toLowerCase().replace(/\s+/g, " ").replace(/, /g, ",");
          const tabella = "public." + m[1];
          expect(sql).toContain("alter table " + tabella + " enable row level security;");
          expect(sql).toContain("revoke all on " + tabella + " from public,anon,authenticated;");
          const policies = sql.split(";").filter(s=>s.includes("create policy") && s.includes(" on "+tabella+" "));
          const grants = sql.split(";").filter(s=>s.includes("grant ") && s.includes(" on "+tabella+" "));
          const audit = m[1] === "admin_client_owner_audit";
          expect(grants.map(s=>s.trim())).toEqual(audit ? [] : ["grant select on " + tabella + " to authenticated"]);
          expect(policies.map(s=>s.trim())).toEqual(audit ? [] : transizioni ? [
            "create policy read_task_transitions on public.task_transitions for select to authenticated using( " +
            "company_id=public.get_effective_company_id() and public.utente_bloccato() is false and public.utente_e_cliente_esterno() is false and " +
            "exists(select 1 from public.tasks t where t.id=task_id and t.company_id=task_transitions.company_id))"
          ] : [
            "create policy admin_client_owners_read on public.admin_client_owners for select to authenticated using (public.has_role(auth.uid(),'super_admin'::public.app_role))"
          ]);
          continue;
        }
        const dichiarata = new RegExp(`permesso\\s+${m[1]}:`, "i").test(testo);
        // `puo_vedere_commessa` / `puo_modificare_commessa` sono il cancello
        // delle tabelle agganciate a una commessa: `sal_certificati` (20/11)
        // ci costruisce sopra insert, update e delete, e risultava «non dice
        // chi può vederla» solo perché il cancello non era in questo elenco.
        // 07/12/2026: anche gli altri cancelli di permesso usati dalle migrazioni da aprile in poi
        // (aree di finanza, contabilità, scadenze, costi, persone, documenti fiscali, importazioni,
        // ruolo nelle gare, accesso commerciale). Provati sul database con un cliente esterno
        // (0 righe) e con il titolare di un'altra azienda (nessuna riga estranea).
        // 23/12/2026: `puo_vedere_documenti_fornitore` (chi ha aperto le fatture ricevute), provato allo stesso modo.
        const controllata = /has_permission|puo_vedere_finanza|puo_vedere_commessa|puo_modificare_commessa|e_amministratore_di|aziende_con_permesso|aziende_area|contabilita_puo_leggere|puo_vedere_scadenze|puo_vedere_costi|puo_vedere_persone|puo_gestire_documento_fiscale|puo_gestire_importazione|commercial_ancestor_access|fv_bollette_accesso|puo_vedere_documenti_fornitore|\brole_for\(/.test(testo);
        const verificata = m[1] in TABELLE_VERIFICATE || verificaRegolaEsplicita(m[1], testo);
        expect(dichiarata || controllata || verificata, `${nome}: la tabella ${m[1]} non dice chi può vederla`).toBe(true);
      }
    }
  });

  it("nessuna vista nuova salta le regole di chi la legge", () => {
    const migrazioni = migrazioniNuove().sort((a, b) => a.nome.localeCompare(b.nome));
    // `alter view … set (security_invoker = on)` la rimette dopo un CREATE OR REPLACE, che la toglie:
    // vale nello stesso file o in uno successivo, perché conta come la vista è alla fine.
    const rimessaFinoA = (vista: string, da: number) =>
      migrazioni.slice(da).some(({ codice: testo }) =>
        new RegExp(
          `alter\\s+view\\s+(if\\s+exists\\s+)?(public\\.)?${vista}\\s+set\\s*\\([^)]*security_invoker\\s*=\\s*(on|true)`, "i",
        ).test(testo));
    migrazioni.forEach(({ nome, codice }, i) => {
      // Viste «senza prezzi» (blocco costi, 08/11/2026): devono leggere ciò che la regola nega alle
      // GET dirette, quindi girano col proprietario e filtrano l'azienda dentro, con security_barrier.
      if (VISTE_SENZA_PREZZI.test(nome)) return;
      // `create or replace view public.%I with(security_barrier=true)` dentro un format(): il nome è
      // un segnaposto e la vista filtra dentro come le «senza prezzi». Non è una vista da riconoscere qui.
      // Solo le viste di public: quelle di `private` il browser non le può leggere.
      for (const m of codice.matchAll(/create (?:or replace )?view\s+(?!public\.%)(?!(?!public\.)\w+\.)(?:public\.)?(\w+)([\s\S]*?)\bas\b/gi)) {
        const filtraDentro = m[1] in VISTE_CHE_FILTRANO_DENTRO;
        expect(/security_invoker/i.test(m[2]) || rimessaFinoA(m[1], i) || filtraDentro, `${nome}: la vista ${m[1]} deve avere security_invoker`).toBe(true);
      }
    });
  });

  it("riconosce una vista riscritta che perde security_invoker", () => {
    const testo = "create or replace view public.v_prova as select 1;";
    expect(/create (?:or replace )?view\s+(?:public\.)?(\w+)([\s\S]*?)\bas\b/i.exec(testo)?.[2]).not.toMatch(/security_invoker/i);
  });
});
