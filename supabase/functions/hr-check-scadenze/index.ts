// ============================================================================
// hr-check-scadenze — controllo giornaliero delle scadenze: personale e mezzi
// ============================================================================
// Cron (pg_cron, 07:34) con header x-cron-secret (vedi _shared/cronAuth.ts).
//
// Personale — per ogni documento (hr_documenti) in scadenza entro
// `alert_giorni_prima` o già scaduto, avvisa gli admin dell'azienda: notifica in
// campanella (tabella notifications) + email best-effort + evento per le
// automazioni. Chi ha già il documento rinnovato, o non lavora più lì, non si avvisa.
//
// Mezzi (dal 24/09/2026) — assicurazione, bollo, revisione, contratti,
// verifiche e prossimo tagliando dei mezzi aziendali, letti dalla vista
// mezzi_scadenze (che decide cosa è scaduto o in scadenza, rinnovi compresi).
// Avvisa gli admin e chi gestisce i mezzi (permesso «Mezzi e attrezzature»):
// campanella `mezzo_scadenza` + email. Sta qui e non in una funzione
// nuova perché il progetto è vicino al tetto di 500 edge function.
//
// Documenti dell'azienda (dal 02/11/2026) — ISO, SOA, DURC, visura, polizze,
// iscrizioni, letti da azienda_documenti_stato. Avvisa chi l'azienda ha scelto
// sul singolo documento (alert_destinatari) e, se non ha scelto nessuno, gli
// admin: campanella `documento_azienda` + email.
//
// Sicurezza del cantiere (dal 09/11/2026) — DURC delle ditte, evidenze del
// fascicolo, documenti del cantiere e adempimenti da fare, letti da
// sicurezza_scadenze. Finora scadevano in silenzio: li vedeva solo chi apriva
// la pagina. Avvisa gli admin e chi ha il permesso «Sicurezza cantiere»:
// campanella `sicurezza_scadenza` + email.
//
// Anti-doppione — personale e mezzi: al massimo tre avvisi per scadenza (entra
// in scadenza, ultima settimana, scaduta), vedi avvisiScadenza.ts. Documenti
// dell'azienda e sicurezza: non prima di 7 giorni dall'ultimo. Di scaduto si
// avvisa solo il recente (30 giorni): gli arretrati si guardano in elenco.
// Nessun JWT utente (verify_jwt=false): l'auth è il cron-secret. Risposta
// rapida a pg_net (withMetricsRapida): il lavoro finisce sotto waitUntil.
// ============================================================================
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendEmailUnified } from "../_shared/sendEmailUnified.ts";
// Mancava: `cronSecretValido` era usata sotto ma mai importata → ReferenceError
// alla prima richiesta, quindi 500 a OGNI esecuzione. Il cron delle 07:30
// risultava "succeeded" in job_run_details (pg_net accodava bene la chiamata)
// mentre la funzione non è mai arrivata a leggere un documento: gli avvisi di
// scadenza dei documenti del personale non sono mai partiti.
import { type EventoScadenza, eventoScadenzaDocumentoAzienda, eventoScadenzaMezzo, eventoScadenzaSicurezza } from "./eventiScadenze.ts";
import { type AvvisoMandato, giaAvvisato, perPersonaECosa, scadutoDaTroppo } from "./avvisiScadenza.ts";
import { cronSecretValido } from "../_shared/cronAuth.ts";
import { sostituzioniDocumenti } from "../_shared/documentiSostituiti.ts";
import { serveConMetricheRapida } from "../_shared/withMetricsRapida.ts";

type Esito = { companies: number; notified: number; emails: number };
const NESSUNO: Esito = { companies: 0, notified: 0, emails: 0 };

/**
 * Il riepilogo delle scadenze via email, dal mittente comune (23/12/2026: prima
 * andava dritto a Resend e non restava traccia nel registro degli invii).
 * L'azienda sta nei metadati e non in companyId: l'avviso lo manda la
 * piattaforma, non deve consumare le email comprese nel piano del cliente.
 */
async function inviaRiepilogo(
  admin: SupabaseClient, companyId: string, modello: string, to: string, subject: string, html: string,
): Promise<boolean> {
  const r = await sendEmailUnified({
    companyId: null, stream: "transactional", to, subject, html, templateName: modello,
    skipCredits: true, adminClient: admin, metadata: { company_id: companyId },
  });
  if (!r.ok) console.error(`[hr-check-scadenze] email ${modello}:`, r.status);
  return r.ok;
}

const CAT_LABEL: Record<string, string> = {
  contratto: "Contratto", visita_medica: "Visita medica", corso_sicurezza: "Corso sicurezza",
  idoneita: "Idoneità", patente: "Patente", durc: "DURC", documento_identita: "Documento d'identità",
  permesso_soggiorno: "Permesso di soggiorno", unilav: "Unilav", altro: "Documento",
};

const CAT_MEZZO: Record<string, string> = {
  assicurazione: "Assicurazione", bollo: "Bollo", revisione: "Revisione",
  contratto: "Contratto leasing/noleggio", verifica_periodica: "Verifica periodica",
  libretto: "Libretto", altro: "Documento", tagliando: "Tagliando",
  // Attrezzature (05/10/2026): documenti degli attrezzi e la loro prossima
  // manutenzione (la vista mezzi_scadenze la chiama «manutenzione», non «tagliando»).
  garanzia: "Garanzia", taratura: "Taratura", manuale_ce: "Manuale e marcatura CE",
  pimus: "PiMUS", autorizzazione_ministeriale: "Autorizzazione ministeriale",
  manutenzione: "Manutenzione",
};

function fmtDate(d: string | null): string {
  if (!d) return "—";
  const [y, m, g] = d.split("-");
  return `${g}/${m}/${y}`;
}

function fmtNum(n: number): string {
  return new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1, useGrouping: "always" }).format(n);
}

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Gli avvisi già mandati per queste scadenze, di sempre. A blocchi e a pagine: la lettura si ferma a mille righe, e
 * un avviso rimasto fuori ripartirebbe. Se la lettura fallisce si lancia: meglio un giorno senza che tutti doppi.
 */
async function avvisiMandati(admin: SupabaseClient, tipi: string[], ids: string[]): Promise<Map<string, AvvisoMandato[]>> {
  const unici = [...new Set(ids)];
  const righe: AvvisoMandato[] = [];
  for (let i = 0; i < unici.length; i += 100) {
    for (let da = 0; ; da += 1000) {
      const { data, error } = await admin.from("notifications")
        .select("user_id, entity_id, title, body, created_at")
        .in("type", tipi).in("entity_id", unici.slice(i, i + 100)).order("id").range(da, da + 999);
      if (error) throw new Error("Avvisi già mandati non letti: " + error.message);
      righe.push(...((data ?? []) as AvvisoMandato[]));
      if ((data ?? []).length < 1000) break;
    }
  }
  return perPersonaECosa(righe);
}

// ── Personale ────────────────────────────────────────────────────────────────

/**
 * Eventi per le AUTOMAZIONI: uno per scadenza, alla prima segnalazione (stesso
 * anti-doppione della campanella). Non lancia mai: un errore qui non deve
 * fermare avvisi ed email.
 */
const EVENTI_AUTOMAZIONE = new Set(["vehicle_deadline_expiring", "company_document_expiring", "safety_deadline_expiring"]);
async function emettiEventiScadenza(admin: SupabaseClient, tutti: EventoScadenza[], cosa: string): Promise<void> {
  const eventi = tutti.filter((e) => EVENTI_AUTOMAZIONE.has(e.trigger_event) && e.company_id && e.entity_id);
  if (!eventi.length) return;
  try {
    const { error } = await admin.from("automation_trigger_events").insert(eventi);
    if (error) console.error(`[hr-check-scadenze] eventi automazioni ${cosa}:`, error.message);
  } catch (e) {
    console.error(`[hr-check-scadenze] eventi automazioni ${cosa}:`, e instanceof Error ? e.message : String(e));
  }
}

async function controllaPersonale(admin: SupabaseClient): Promise<Esito> {
  // Documenti con scadenza entro la finestra di alert (o già scaduti), col nome del dipendente.
  const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date());
  // A pagine: la lettura si ferma a mille righe, e un rinnovo rimasto fuori farebbe ripartire l'avviso del vecchio.
  const docsRaw: unknown[] = [];
  for (let da = 0; ; da += 1000) {
    const { data, error: documentiError } = await admin
      .from("hr_documenti")
      .select("id, company_id, hr_profilo_id, categoria, titolo, data_scadenza, alert_giorni_prima, hr_profili!inner(nome, cognome, user_id, attivo)")
      .eq("hr_profili.attivo",true).eq("archiviato",false).not("data_scadenza", "is", null)
      .order("id").range(da, da + 999);
    if(documentiError)throw new Error("Documenti HR non disponibili: "+documentiError.message);
    docsRaw.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }

  type Doc = {
    id: string; company_id: string; hr_profilo_id: string; categoria: string;
    titolo: string | null; data_scadenza: string; alert_giorni_prima: number;
    hr_profili: { nome: string; cognome: string; user_id: string | null } | { nome: string; cognome: string; user_id: string | null }[];
  };
  const todayMs = new Date(today + "T00:00:00Z").getTime();
  // Tieni solo quelli realmente in scadenza/scaduti (data_scadenza <= oggi + alert).
  // Chi è già rinnovato non si avvisa più (22/12/2026): a una sola persona arrivavano 367 avvisi in un mese, quasi
  // tutti per corsi che avevano già il loro aggiornamento. Stessa regola delle pagine.
  const tutti = docsRaw as Doc[];
  const sostituzioni = sostituzioniDocumenti(tutti);
  const docs = tutti.filter((d) => {
    if (sostituzioni.get(d.id)?.certa) return false;
    if (scadutoDaTroppo(d.data_scadenza, today)) return false;
    const sc = new Date(d.data_scadenza + "T00:00:00Z").getTime();
    return sc <= todayMs + (d.alert_giorni_prima ?? 30) * 864e5;
  });
  if (!docs.length) return NESSUNO;

  // Admin globali (user_roles non ha company_id → si filtra via profiles.company_id).
  const { data: roleRows } = await admin.from("user_roles").select("user_id, role").in("role", ["company_admin", "super_admin"]);
  const adminUserIds = new Set<string>(((roleRows ?? []) as Array<{ user_id: string }>).map((r) => r.user_id));

  const byCompany = new Map<string, Doc[]>();
  for (const d of docs) { (byCompany.get(d.company_id) ?? byCompany.set(d.company_id, []).get(d.company_id)!).push(d); }

  const mandati = await avvisiMandati(admin, ["hr_scadenza", "hr_scadenza_mia"], docs.map((d) => d.id));
  const loSa = (utente: string, d: Doc) => giaAvvisato(mandati.get(`${utente}|${d.id}`) ?? [], {
    scaduto: d.data_scadenza < today, dataScadenza: d.data_scadenza, traguardi: [fmtDate(d.data_scadenza)], oggi: today,
  });

  let notified = 0, companiesProcessed = 0, emailsSent = 0;

  // Anche alla persona (26/11/2026, piano campo completo 1.6): la sua visita medica, il suo corso. Prima
  // lo sapeva solo l'ufficio, e lei lo vedeva solo aprendo la Home. Stesso anti-doppione;
  // di scaduto solo l'ultima settimana. Il testo segue i modelli di lib/campo/lingua/notifiche.ts, così
  // l'operaio lo legge nella sua lingua.
  const notificheMie: Record<string, unknown>[] = [];
  for (const d of docs) {
    const prof = Array.isArray(d.hr_profili) ? d.hr_profili[0] : d.hr_profili;
    const uid = prof?.user_id;
    if (!uid || loSa(uid, d)) continue;
    const sc = new Date(d.data_scadenza + "T00:00:00Z").getTime();
    const scaduto = sc < todayMs;
    if (scaduto && todayMs - sc > 7 * 864e5) continue;
    const cat = CAT_LABEL[d.categoria] ?? "Documento";
    notificheMie.push({
      company_id: d.company_id, user_id: uid, type: "hr_scadenza_mia",
      title: scaduto ? `Documento scaduto: ${cat}` : `Documento in scadenza: ${cat}`,
      body: `${scaduto ? "Scaduto il" : "Scade il"} ${fmtDate(d.data_scadenza)}. Rinnovalo e caricalo dall'app.`,
      entity_type: "hr_documento", entity_id: d.id, action_url: "/campo/documenti",
    });
  }
  if (notificheMie.length) {
    const { error } = await admin.from("notifications").insert(notificheMie);
    if (!error) notified += notificheMie.length;
    else console.error("[hr-check-scadenze] insert notifiche personali:", error.message);
  }

  for (const [companyId, companyDocs] of byCompany) {
    // Admin dell'azienda = profili della company con ruolo admin.
    const { data: profs } = await admin
      .from("profiles").select("id, email, first_name").eq("company_id", companyId);
    const admins = ((profs ?? []) as Array<{ id: string; email: string | null; first_name: string | null }>)
      .filter((p) => adminUserIds.has(p.id));
    if (!admins.length) continue;
    companiesProcessed++;

    const notifRows: Record<string, unknown>[] = [];
    const perAdminNew = new Map<string, Doc[]>(); // admin.id → docs nuovi (per email)
    const newDocIds = new Set<string>(); // docs con un avviso nuovo → evento automazione

    for (const d of companyDocs) {
      const prof = Array.isArray(d.hr_profili) ? d.hr_profili[0] : d.hr_profili;
      const nomeDip = `${prof?.nome ?? ""} ${prof?.cognome ?? ""}`.trim();
      const cat = CAT_LABEL[d.categoria] ?? "Documento";
      const sc = new Date(d.data_scadenza + "T00:00:00Z").getTime();
      const scaduto = sc < todayMs;
      const titolo = scaduto ? `${cat} scaduto — ${nomeDip}` : `${cat} in scadenza — ${nomeDip}`;
      const body = `${d.titolo ? d.titolo + " · " : ""}${scaduto ? "scaduto il" : "scade il"} ${fmtDate(d.data_scadenza)}`;
      for (const a of admins) {
        if (loSa(a.id, d)) continue;
        notifRows.push({
          company_id: companyId, user_id: a.id, type: "hr_scadenza",
          title: titolo, body, entity_type: "hr_documento", entity_id: d.id,
          action_url: "/azienda/personale?tab=profili",
        });
        (perAdminNew.get(a.id) ?? perAdminNew.set(a.id, []).get(a.id)!).push(d);
        newDocIds.add(d.id);
      }
    }

    if (notifRows.length) {
      const { error } = await admin.from("notifications").insert(notifRows);
      if (!error) notified += notifRows.length;
      else console.error("[hr-check-scadenze] insert notifications:", error.message);
    }

    // Evento per le AUTOMAZIONI (trigger "Documento del personale in scadenza"):
    // un evento per documento a ogni avviso nuovo (stesso anti-doppione
    // delle notifiche), così i flussi possono es. mandare email al team per il
    // DURC in scadenza. Payload con chiavi piatte per il filtro categoria e
    // chiavi puntate per le variabili {{documento.X}}/{{dipendente.nome}}.
    if (newDocIds.size > 0) {
      const eventRows = companyDocs
        .filter((d) => newDocIds.has(d.id))
        .map((d) => {
          const prof = Array.isArray(d.hr_profili) ? d.hr_profili[0] : d.hr_profili;
          const nomeDip = `${prof?.nome ?? ""} ${prof?.cognome ?? ""}`.trim();
          const sc = new Date(d.data_scadenza + "T00:00:00Z").getTime();
          const giorni = Math.ceil((sc - todayMs) / 864e5);
          return {
            company_id: companyId,
            trigger_event: "hr_document_expiring",
            entity_id: d.hr_profilo_id,
            entity_type: "employee",
            payload: {
              categoria: d.categoria,
              "documento.categoria": CAT_LABEL[d.categoria] ?? d.categoria,
              "documento.titolo": d.titolo ?? "",
              "documento.scadenza": fmtDate(d.data_scadenza),
              "documento.giorni_rimanenti": giorni,
              "dipendente.nome": nomeDip,
            },
          };
        });
      const { error: evErr } = await admin.from("automation_trigger_events").insert(eventRows);
      if (evErr) console.error("[hr-check-scadenze] insert trigger events:", evErr.message);
    }

    // Email best-effort: un digest per admin con i documenti nuovi di oggi.
    for (const a of admins) {
      const news = perAdminNew.get(a.id);
      if (!a.email || !news?.length) continue;
      const righe = news.map((d) => {
        const prof = Array.isArray(d.hr_profili) ? d.hr_profili[0] : d.hr_profili;
        const nomeDip = `${prof?.nome ?? ""} ${prof?.cognome ?? ""}`.trim();
        const cat = CAT_LABEL[d.categoria] ?? "Documento";
        const sc = new Date(d.data_scadenza + "T00:00:00Z").getTime();
        const stato = sc < todayMs ? "SCADUTO" : "in scadenza";
        return `<tr><td style="padding:6px 10px;border-bottom:1px solid #eee">${nomeDip}</td><td style="padding:6px 10px;border-bottom:1px solid #eee">${cat}${d.titolo ? " · " + d.titolo : ""}</td><td style="padding:6px 10px;border-bottom:1px solid #eee;white-space:nowrap"><b>${stato}</b> ${fmtDate(d.data_scadenza)}</td></tr>`;
      }).join("");
      const html = `<div style="font-family:system-ui,Arial,sans-serif;max-width:560px">
        <h2 style="color:#0EA5E9;margin:0 0 4px">Scadenze personale</h2>
        <p style="color:#444;margin:0 0 12px">Ci sono ${news.length} documento/i del personale da controllare:</p>
        <table style="border-collapse:collapse;width:100%;font-size:14px"><thead><tr style="text-align:left;color:#888;font-size:12px">
          <th style="padding:6px 10px">Dipendente</th><th style="padding:6px 10px">Documento</th><th style="padding:6px 10px">Scadenza</th></tr></thead>
          <tbody>${righe}</tbody></table>
        <p style="margin:16px 0 0"><a href="https://app.ediliziaincloud.com/azienda/personale?tab=profili" style="background:#0EA5E9;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;display:inline-block">Apri il personale</a></p>
      </div>`;
      try {
        if (await inviaRiepilogo(admin, companyId, "scadenze_personale", a.email, `Scadenze personale: ${news.length} da controllare`, html)) emailsSent++;
      } catch (e) { console.error("[hr-check-scadenze] email:", e instanceof Error ? e.message : String(e)); }
    }
  }

  return { companies: companiesProcessed, notified, emails: emailsSent };
}

// ── Mezzi ────────────────────────────────────────────────────────────────────

type ScadenzaMezzo = {
  company_id: string; mezzo_id: string; mezzo_nome: string; targa: string | null;
  origine: string; riferimento_id: string; categoria: string; titolo: string | null;
  data_scadenza: string | null; contatore_scadenza: number | null; contatore_attuale: number | null;
  contatore_unita: string; stato: "scaduto" | "in_scadenza";
};

/** «a 59.000 km»: sta nel testo dell'avviso, e dal testo si riconosce la scadenza già detta. */
function traguardoContatore(s: ScadenzaMezzo): string | null {
  return s.contatore_scadenza != null ? `a ${fmtNum(Number(s.contatore_scadenza))} ${s.contatore_unita}` : null;
}
function traguardiMezzo(s: ScadenzaMezzo): string[] {
  return [s.data_scadenza ? fmtDate(s.data_scadenza) : null, traguardoContatore(s)].filter((t): t is string => t != null);
}

/** "scade il 04/10/2026", "scadenza passata il 21/09/2026", "a 59.000 km (ora 58.500)". */
function quandoMezzo(s: ScadenzaMezzo): string {
  const parti: string[] = [];
  if (s.data_scadenza) {
    parti.push(`${s.stato === "scaduto" ? "scadenza passata il" : "scade il"} ${fmtDate(s.data_scadenza)}`);
  }
  const contatore = traguardoContatore(s);
  if (contatore) {
    const ora = s.contatore_attuale != null ? ` (ora ${fmtNum(Number(s.contatore_attuale))})` : "";
    parti.push(`${contatore}${ora}`);
  }
  return parti.join(" o ");
}

function nomeMezzo(s: ScadenzaMezzo): string {
  return s.targa ? `${s.mezzo_nome} (${s.targa})` : s.mezzo_nome;
}

async function controllaMezzi(admin: SupabaseClient): Promise<Esito> {
  const { data, error } = await admin
    .from("mezzi_scadenze")
    .select("company_id, mezzo_id, mezzo_nome, targa, origine, riferimento_id, categoria, titolo, data_scadenza, contatore_scadenza, contatore_attuale, contatore_unita, stato")
    .in("stato", ["scaduto", "in_scadenza"]);
  if (error) {
    console.error("[hr-check-scadenze] mezzi_scadenze:", error.message);
    return NESSUNO;
  }
  const oggi = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date());
  const scadenze = ((data ?? []) as ScadenzaMezzo[]).filter((s) => !scadutoDaTroppo(s.data_scadenza, oggi));
  if (!scadenze.length) return NESSUNO;

  const companyIds = [...new Set(scadenze.map((s) => s.company_id))];

  // Destinatari: admin dell'azienda (ruolo + profiles.company_id) e chi può
  // gestire i mezzi in quell'azienda (staff_permissions.can_edit_mezzi).
  const { data: roleRows } = await admin.from("user_roles").select("user_id").in("role", ["company_admin", "super_admin"]);
  const adminUserIds = new Set<string>(((roleRows ?? []) as Array<{ user_id: string }>).map((r) => r.user_id));
  const { data: profs } = await admin.from("profiles").select("id, email, company_id").in("company_id", companyIds);
  const { data: staffRows } = await admin
    .from("staff_permissions").select("user_id, company_id")
    .in("company_id", companyIds).eq("can_edit_mezzi", true);

  const profili = (profs ?? []) as Array<{ id: string; email: string | null; company_id: string }>;
  const emailDi = new Map<string, string | null>(profili.map((p) => [p.id, p.email]));
  const staffIds = ((staffRows ?? []) as Array<{ user_id: string }>).map((r) => r.user_id).filter((id) => !emailDi.has(id));
  if (staffIds.length) {
    // Staff con accesso a più aziende: il profilo può stare su un'altra azienda.
    const { data: altri } = await admin.from("profiles").select("id, email").in("id", staffIds);
    for (const p of (altri ?? []) as Array<{ id: string; email: string | null }>) emailDi.set(p.id, p.email);
  }
  const destinatari = new Map<string, Set<string>>();
  for (const cid of companyIds) destinatari.set(cid, new Set());
  for (const p of profili) if (adminUserIds.has(p.id)) destinatari.get(p.company_id)?.add(p.id);
  for (const r of (staffRows ?? []) as Array<{ user_id: string; company_id: string }>) destinatari.get(r.company_id)?.add(r.user_id);

  const mandati = await avvisiMandati(admin, ["mezzo_scadenza"], scadenze.map((s) => s.riferimento_id));
  const loSa = (utente: string, s: ScadenzaMezzo) => giaAvvisato(mandati.get(`${utente}|${s.riferimento_id}`) ?? [], {
    scaduto: s.stato === "scaduto", dataScadenza: s.data_scadenza, traguardi: traguardiMezzo(s), oggi,
  });

  let notified = 0, companies = 0, emails = 0;

  for (const cid of companyIds) {
    const utenti = [...(destinatari.get(cid) ?? [])];
    if (!utenti.length) continue;
    companies++;
    const sue = scadenze.filter((s) => s.company_id === cid);
    const righe: Record<string, unknown>[] = [];
    const nuovePerUtente = new Map<string, ScadenzaMezzo[]>();
    const nuove = new Map<string, ScadenzaMezzo>(); // avviso nuovo → evento automazione

    for (const s of sue) {
      const cosa = CAT_MEZZO[s.categoria] ?? "Documento";
      const title = `${s.stato === "scaduto" ? "Scadenza passata" : "In scadenza"}: ${cosa.toLowerCase()} · ${nomeMezzo(s)}`;
      const body = `${s.titolo ? s.titolo + " · " : ""}${quandoMezzo(s)}`;
      for (const u of utenti) {
        if (loSa(u, s)) continue;
        righe.push({
          company_id: cid, user_id: u, type: "mezzo_scadenza", title, body,
          entity_type: "mezzo", entity_id: s.riferimento_id, action_url: `/azienda/mezzi/${s.mezzo_id}`,
        });
        nuove.set(s.riferimento_id, s);
        (nuovePerUtente.get(u) ?? nuovePerUtente.set(u, []).get(u)!).push(s);
      }
    }

    if (righe.length) {
      const { error: insErr } = await admin.from("notifications").insert(righe);
      if (!insErr) notified += righe.length;
      else console.error("[hr-check-scadenze] notifiche mezzi:", insErr.message);
    }
    await emettiEventiScadenza(admin, [...nuove.values()].map((s) => eventoScadenzaMezzo(s, CAT_MEZZO[s.categoria] ?? "Documento")), "mezzi");

    for (const [u, nuove] of nuovePerUtente) {
      const email = emailDi.get(u);
      if (!email || !nuove.length) continue;
      const tabella = nuove.map((s) => {
        const colore = s.stato === "scaduto" ? "#b91c1c" : "#b45309";
        return `<tr><td style="padding:6px 10px;border-bottom:1px solid #eee">${escHtml(nomeMezzo(s))}</td><td style="padding:6px 10px;border-bottom:1px solid #eee">${escHtml(CAT_MEZZO[s.categoria] ?? "Documento")}${s.titolo ? " · " + escHtml(s.titolo) : ""}</td><td style="padding:6px 10px;border-bottom:1px solid #eee;color:${colore}">${escHtml(quandoMezzo(s))}</td></tr>`;
      }).join("");
      const html = `<div style="font-family:system-ui,Arial,sans-serif;max-width:560px">
        <h2 style="color:#ea580c;margin:0 0 4px">Scadenze dei mezzi</h2>
        <p style="color:#444;margin:0 0 12px">${nuove.length === 1 ? "C'è una scadenza da controllare" : `Ci sono ${nuove.length} scadenze da controllare`}:</p>
        <table style="border-collapse:collapse;width:100%;font-size:14px"><thead><tr style="text-align:left;color:#888;font-size:12px">
          <th style="padding:6px 10px">Mezzo</th><th style="padding:6px 10px">Cosa</th><th style="padding:6px 10px">Quando</th></tr></thead>
          <tbody>${tabella}</tbody></table>
        <p style="margin:16px 0 0"><a href="https://app.ediliziaincloud.com/azienda/mezzi" style="background:#ea580c;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;display:inline-block">Apri i mezzi</a></p>
      </div>`;
      try {
        if (await inviaRiepilogo(admin, cid, "scadenze_mezzi", email, `Scadenze mezzi: ${nuove.length} da controllare`, html)) emails++;
      } catch (e) { console.error("[hr-check-scadenze] email mezzi:", e instanceof Error ? e.message : String(e)); }
    }
  }

  return { companies, notified, emails };
}

// ── Documenti dell'azienda ───────────────────────────────────────────────────

type ScadenzaDitta = {
  id: string; company_id: string; titolo: string; categoria: string;
  ente: string | null; numero: string | null; data_scadenza: string;
  giorni_mancanti: number | null; stato: "scaduto" | "in_scadenza";
  alert_destinatari: string[] | null;
};

const CAT_DITTA: Record<string, string> = {
  certificazioni: "Certificazioni",
  appalti_pubblici: "Appalti pubblici",
  assicurazioni: "Assicurazioni",
  ambiente_rifiuti: "Ambiente e rifiuti",
  sedi_utenze: "Sedi e utenze",
  sicurezza: "Sicurezza",
  altro: "Altro",
};

/** «scaduto il 15/10/2026», «scade fra 26 giorni, il 28/11/2026». */
function quandoDitta(s: ScadenzaDitta): string {
  if (s.stato === "scaduto") return `scaduto il ${fmtDate(s.data_scadenza)}`;
  const g = s.giorni_mancanti ?? 0;
  if (g <= 0) return `scade oggi, ${fmtDate(s.data_scadenza)}`;
  return `scade ${g === 1 ? "domani" : `fra ${g} giorni`}, il ${fmtDate(s.data_scadenza)}`;
}

async function controllaDocumentiAzienda(admin: SupabaseClient): Promise<Esito> {
  const { data, error } = await admin
    .from("azienda_documenti_stato")
    .select("id, company_id, titolo, categoria, ente, numero, data_scadenza, giorni_mancanti, stato, alert_destinatari")
    .in("stato", ["scaduto", "in_scadenza"]);
  if (error) {
    console.error("[hr-check-scadenze] azienda_documenti_stato:", error.message);
    return NESSUNO;
  }

  // Lo scaduto di mesi fa non fa suonare niente: lo si vede rosso in elenco.
  // Senza questo, il primo giro manderebbe una valanga di avvisi su carte vecchie.
  const scadenze = ((data ?? []) as ScadenzaDitta[])
    .filter((s) => s.stato === "in_scadenza" || (s.giorni_mancanti ?? 0) >= -30);
  if (!scadenze.length) return NESSUNO;

  const companyIds = [...new Set(scadenze.map((s) => s.company_id))];

  // Destinatari: chi l'azienda ha scelto sul documento; se non ha scelto
  // nessuno, gli admin dell'azienda.
  const { data: roleRows } = await admin.from("user_roles").select("user_id").in("role", ["company_admin", "super_admin"]);
  const adminUserIds = new Set<string>(((roleRows ?? []) as Array<{ user_id: string }>).map((r) => r.user_id));
  const { data: profs } = await admin.from("profiles").select("id, email, company_id").in("company_id", companyIds);
  const profili = (profs ?? []) as Array<{ id: string; email: string | null; company_id: string }>;
  const emailDi = new Map<string, string | null>(profili.map((p) => [p.id, p.email]));
  const adminDi = new Map<string, string[]>();
  for (const cid of companyIds) adminDi.set(cid, []);
  for (const p of profili) if (adminUserIds.has(p.id)) adminDi.get(p.company_id)?.push(p.id);

  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const { data: recenti } = await admin
    .from("notifications").select("user_id, entity_id")
    .eq("type", "documento_azienda").gte("created_at", since)
    .in("entity_id", scadenze.map((s) => s.id));
  const giaInviate = new Set(((recenti ?? []) as Array<{ user_id: string; entity_id: string }>).map((n) => `${n.user_id}|${n.entity_id}`));

  let notified = 0, companies = 0, emails = 0;

  for (const cid of companyIds) {
    const sue = scadenze.filter((s) => s.company_id === cid);
    const righe: Record<string, unknown>[] = [];
    const nuovePerUtente = new Map<string, ScadenzaDitta[]>();
    const nuove = new Map<string, ScadenzaDitta>(); // prima segnalazione → evento automazione

    for (const s of sue) {
      const scelti = (s.alert_destinatari ?? []).filter((u) => emailDi.has(u));
      const utenti = scelti.length ? scelti : (adminDi.get(cid) ?? []);
      if (!utenti.length) continue;
      const cosa = CAT_DITTA[s.categoria] ?? "Documento";
      const title = `${s.stato === "scaduto" ? "Scaduto" : "In scadenza"}: ${s.titolo}`;
      const body = `${cosa}${s.ente ? " · " + s.ente : ""}${s.numero ? " · " + s.numero : ""} — ${quandoDitta(s)}`;
      for (const u of utenti) {
        if (giaInviate.has(`${u}|${s.id}`)) continue;
        righe.push({
          company_id: cid, user_id: u, type: "documento_azienda", title, body,
          entity_type: "azienda_documento", entity_id: s.id,
          action_url: "/azienda/impostazioni/documenti-azienda",
        });
        nuove.set(s.id, s);
        (nuovePerUtente.get(u) ?? nuovePerUtente.set(u, []).get(u)!).push(s);
      }
    }

    if (!righe.length) continue;
    companies++;
    const { error: insErr } = await admin.from("notifications").insert(righe);
    if (!insErr) notified += righe.length;
    else console.error("[hr-check-scadenze] notifiche documenti azienda:", insErr.message);
    await emettiEventiScadenza(admin, [...nuove.values()].map((s) => eventoScadenzaDocumentoAzienda(s, CAT_DITTA[s.categoria] ?? "Documento")), "documenti azienda");

    for (const [u, nuove] of nuovePerUtente) {
      const email = emailDi.get(u);
      if (!email || !nuove.length) continue;
      const tabella = nuove.map((s) => {
        const colore = s.stato === "scaduto" ? "#b91c1c" : "#b45309";
        return `<tr><td style="padding:6px 10px;border-bottom:1px solid #eee">${escHtml(s.titolo)}</td><td style="padding:6px 10px;border-bottom:1px solid #eee">${escHtml(CAT_DITTA[s.categoria] ?? "Documento")}</td><td style="padding:6px 10px;border-bottom:1px solid #eee;color:${colore}">${escHtml(quandoDitta(s))}</td></tr>`;
      }).join("");
      const html = `<div style="font-family:system-ui,Arial,sans-serif;max-width:560px">
        <h2 style="color:#0EA5E9;margin:0 0 4px">Le carte della ditta</h2>
        <p style="color:#444;margin:0 0 12px">${nuove.length === 1 ? "C'è un documento da rinnovare" : `Ci sono ${nuove.length} documenti da rinnovare`}:</p>
        <table style="border-collapse:collapse;width:100%;font-size:14px"><thead><tr style="text-align:left;color:#888;font-size:12px">
          <th style="padding:6px 10px">Documento</th><th style="padding:6px 10px">Dove sta</th><th style="padding:6px 10px">Quando</th></tr></thead>
          <tbody>${tabella}</tbody></table>
        <p style="margin:16px 0 0"><a href="https://app.ediliziaincloud.com/azienda/impostazioni/documenti-azienda" style="background:#0EA5E9;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;display:inline-block">Apri documenti e scadenze</a></p>
      </div>`;
      try {
        if (await inviaRiepilogo(admin, cid, "scadenze_documenti_azienda", email, `Carte della ditta: ${nuove.length} da rinnovare`, html)) emails++;
      } catch (e) { console.error("[hr-check-scadenze] email documenti azienda:", e instanceof Error ? e.message : String(e)); }
    }
  }

  return { companies, notified, emails };
}

// ── Sicurezza del cantiere ───────────────────────────────────────────────────

type ScadenzaSicurezza = {
  company_id: string; order_id: string | null; order_code: string | null; client_name: string | null;
  origine: "documento" | "fascicolo" | "adempimento" | "durc_ditta";
  riferimento_id: string; tipo: string | null; titolo: string | null;
  subappaltatore_id: string | null; subappaltatore: string | null;
  data_scadenza: string; giorni_mancanti: number | null; stato: "scaduto" | "in_scadenza";
};

const CAT_SICUREZZA: Record<string, string> = {
  psc: "PSC", pss: "PSS", pos: "POS", pos_impresa: "POS dell'impresa",
  notifica_preliminare: "Notifica preliminare", fascicolo_opera: "Fascicolo dell'opera",
  pimus: "PiMUS", verbale_coordinamento: "Verbale di coordinamento",
  nomina_coordinatori: "Nomina dei coordinatori", nomina: "Nomina",
  pos_ditte: "POS delle ditte",
  durc: "DURC", idoneita_tecnica: "Idoneità tecnico-professionale",
  idoneita_mansione: "Idoneità alla mansione", dvr: "DVR",
  patente_crediti: "Patente a crediti", piano_emergenza: "Piano di emergenza",
  schede_sicurezza: "Schede di sicurezza", sds: "Scheda di sicurezza",
  valutazione_rumore: "Valutazione del rumore", libretti_macchine: "Libretti delle macchine",
  verifiche_attrezzature: "Verifica di attrezzature", attrezzatura: "Attrezzatura",
  formazione: "Formazione", consegna_dpi: "Consegna DPI", dpi: "DPI",
  visura: "Visura", qualificazione: "Qualificazione", verbale: "Verbale",
  autorizzazione: "Autorizzazione", corso_formazione: "Corso di formazione",
  visita_medica: "Visita medica", manutenzione_dpi: "Manutenzione DPI",
  rinnovo_certificato: "Rinnovo di certificato",
  cila_scia: "Titolo edilizio", cartello_cantiere: "Cartello di cantiere",
  suolo_pubblico: "Occupazione di suolo pubblico", altro: "Documento",
};

/** «DURC di Edil Rossi», «PiMUS», «Corso di formazione». */
function cosaSicurezza(s: ScadenzaSicurezza): string {
  const base = s.titolo || CAT_SICUREZZA[s.tipo ?? ""] || "Documento";
  return s.subappaltatore ? `${base} · ${s.subappaltatore}` : base;
}

/** «cantiere ORD-12 · Rossi», oppure «di tutta l'azienda» quando non ha commessa. */
function doveSicurezza(s: ScadenzaSicurezza): string {
  if (!s.order_id) return "non legato a un cantiere";
  const parti = [s.order_code, s.client_name].filter(Boolean);
  return parti.length ? `cantiere ${parti.join(" · ")}` : "cantiere";
}

function quandoSicurezza(s: ScadenzaSicurezza): string {
  if (s.stato === "scaduto") return `scaduto il ${fmtDate(s.data_scadenza)}`;
  const g = s.giorni_mancanti ?? 0;
  if (g <= 0) return `scade oggi, ${fmtDate(s.data_scadenza)}`;
  return `scade ${g === 1 ? "domani" : `fra ${g} giorni`}, il ${fmtDate(s.data_scadenza)}`;
}

async function controllaSicurezza(admin: SupabaseClient): Promise<Esito> {
  const { data, error } = await admin
    .from("sicurezza_scadenze")
    .select("company_id, order_id, order_code, client_name, origine, riferimento_id, tipo, titolo, subappaltatore_id, subappaltatore, data_scadenza, giorni_mancanti, stato")
    .in("stato", ["scaduto", "in_scadenza"]);
  if (error) {
    console.error("[hr-check-scadenze] sicurezza_scadenze:", error.message);
    return NESSUNO;
  }

  // Come per le carte della ditta: lo scaduto di mesi fa non fa suonare niente,
  // si vede rosso in elenco. Senza questo il primo giro manderebbe una valanga
  // di avvisi su cantieri chiusi da un pezzo.
  const scadenze = ((data ?? []) as ScadenzaSicurezza[])
    .filter((s) => s.stato === "in_scadenza" || (s.giorni_mancanti ?? 0) >= -30);
  if (!scadenze.length) return NESSUNO;

  const companyIds = [...new Set(scadenze.map((s) => s.company_id))];

  // Destinatari: admin dell'azienda e chi ha il permesso «Sicurezza cantiere».
  const { data: roleRows } = await admin.from("user_roles").select("user_id").in("role", ["company_admin", "super_admin"]);
  const adminUserIds = new Set<string>(((roleRows ?? []) as Array<{ user_id: string }>).map((r) => r.user_id));
  const { data: profs } = await admin.from("profiles").select("id, email, company_id").in("company_id", companyIds);
  const { data: staffRows } = await admin
    .from("staff_permissions").select("user_id, company_id")
    .in("company_id", companyIds).eq("can_view_sicurezza_cantiere", true);

  const profili = (profs ?? []) as Array<{ id: string; email: string | null; company_id: string }>;
  const emailDi = new Map<string, string | null>(profili.map((p) => [p.id, p.email]));
  const staffIds = ((staffRows ?? []) as Array<{ user_id: string }>).map((r) => r.user_id).filter((id) => !emailDi.has(id));
  if (staffIds.length) {
    // Chi lavora su più aziende ha il profilo su un'altra company.
    const { data: altri } = await admin.from("profiles").select("id, email").in("id", staffIds);
    for (const p of (altri ?? []) as Array<{ id: string; email: string | null }>) emailDi.set(p.id, p.email);
  }
  const destinatari = new Map<string, Set<string>>();
  for (const cid of companyIds) destinatari.set(cid, new Set());
  for (const p of profili) if (adminUserIds.has(p.id)) destinatari.get(p.company_id)?.add(p.id);
  for (const r of (staffRows ?? []) as Array<{ user_id: string; company_id: string }>) destinatari.get(r.company_id)?.add(r.user_id);

  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const { data: recenti } = await admin
    .from("notifications").select("user_id, entity_id")
    .eq("type", "sicurezza_scadenza").gte("created_at", since)
    .in("entity_id", scadenze.map((s) => s.riferimento_id));
  const giaInviate = new Set(((recenti ?? []) as Array<{ user_id: string; entity_id: string }>).map((n) => `${n.user_id}|${n.entity_id}`));

  let notified = 0, companies = 0, emails = 0;

  for (const cid of companyIds) {
    const utenti = [...(destinatari.get(cid) ?? [])];
    if (!utenti.length) continue;
    const sue = scadenze.filter((s) => s.company_id === cid);
    const righe: Record<string, unknown>[] = [];
    const nuovePerUtente = new Map<string, ScadenzaSicurezza[]>();
    const nuove = new Map<string, ScadenzaSicurezza>(); // prima segnalazione → evento automazione

    for (const s of sue) {
      const title = `${s.stato === "scaduto" ? "Scaduto" : "In scadenza"}: ${cosaSicurezza(s)}`;
      const body = `${doveSicurezza(s)} — ${quandoSicurezza(s)}`;
      // Dal cantiere si arriva alla sua Sicurezza; senza cantiere, allo scadenzario.
      const url = s.order_id
        ? `/azienda/ordini/${s.order_id}?tab=cantiere&vista_cantiere=sicurezza`
        : "/azienda/sicurezza-cantiere?tab=scadenze";
      for (const u of utenti) {
        if (giaInviate.has(`${u}|${s.riferimento_id}`)) continue;
        righe.push({
          company_id: cid, user_id: u, type: "sicurezza_scadenza", title, body,
          entity_type: "sicurezza_scadenza", entity_id: s.riferimento_id, action_url: url,
        });
        nuove.set(s.riferimento_id, s);
        (nuovePerUtente.get(u) ?? nuovePerUtente.set(u, []).get(u)!).push(s);
      }
    }

    if (!righe.length) continue;
    companies++;
    const { error: insErr } = await admin.from("notifications").insert(righe);
    if (!insErr) notified += righe.length;
    else console.error("[hr-check-scadenze] notifiche sicurezza:", insErr.message);
    await emettiEventiScadenza(admin, [...nuove.values()].map((s) => eventoScadenzaSicurezza(s, cosaSicurezza(s))), "sicurezza");

    for (const [u, nuove] of nuovePerUtente) {
      const email = emailDi.get(u);
      if (!email || !nuove.length) continue;
      const tabella = nuove.map((s) => {
        const colore = s.stato === "scaduto" ? "#b91c1c" : "#b45309";
        return `<tr><td style="padding:6px 10px;border-bottom:1px solid #eee">${escHtml(cosaSicurezza(s))}</td><td style="padding:6px 10px;border-bottom:1px solid #eee">${escHtml(doveSicurezza(s))}</td><td style="padding:6px 10px;border-bottom:1px solid #eee;color:${colore}">${escHtml(quandoSicurezza(s))}</td></tr>`;
      }).join("");
      const html = `<div style="font-family:system-ui,Arial,sans-serif;max-width:560px">
        <h2 style="color:#b45309;margin:0 0 4px">Sicurezza dei cantieri</h2>
        <p style="color:#444;margin:0 0 12px">${nuove.length === 1 ? "C'è una scadenza da sistemare" : `Ci sono ${nuove.length} scadenze da sistemare`}:</p>
        <table style="border-collapse:collapse;width:100%;font-size:14px"><thead><tr style="text-align:left;color:#888;font-size:12px">
          <th style="padding:6px 10px">Cosa</th><th style="padding:6px 10px">Dove</th><th style="padding:6px 10px">Quando</th></tr></thead>
          <tbody>${tabella}</tbody></table>
        <p style="margin:16px 0 0"><a href="https://app.ediliziaincloud.com/azienda/sicurezza-cantiere?tab=scadenze" style="background:#b45309;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;display:inline-block">Apri la sicurezza</a></p>
      </div>`;
      try {
        if (await inviaRiepilogo(admin, cid, "scadenze_sicurezza", email, `Sicurezza cantieri: ${nuove.length} da sistemare`, html)) emails++;
      } catch (e) { console.error("[hr-check-scadenze] email sicurezza:", e instanceof Error ? e.message : String(e)); }
    }
  }

  return { companies, notified, emails };
}

serveConMetricheRapida("hr-check-scadenze", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  if (!cronSecretValido(req)) {
    return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { "Content-Type": "application/json" } });
  }
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  // Un guasto sui mezzi non deve fermare gli avvisi del personale, e viceversa.
  const [personale, mezzi, ditta, sicurezza] = await Promise.all([
    controllaPersonale(admin).catch((e) => {
      console.error("[hr-check-scadenze] personale:", e instanceof Error ? e.message : String(e));
      return NESSUNO;
    }),
    controllaMezzi(admin).catch((e) => {
      console.error("[hr-check-scadenze] mezzi:", e instanceof Error ? e.message : String(e));
      return NESSUNO;
    }),
    controllaDocumentiAzienda(admin).catch((e) => {
      console.error("[hr-check-scadenze] documenti azienda:", e instanceof Error ? e.message : String(e));
      return NESSUNO;
    }),
    controllaSicurezza(admin).catch((e) => {
      console.error("[hr-check-scadenze] sicurezza:", e instanceof Error ? e.message : String(e));
      return NESSUNO;
    }),
  ]);

  console.log(`[hr-check-scadenze] personale companies=${personale.companies} notified=${personale.notified} emails=${personale.emails} · mezzi companies=${mezzi.companies} notified=${mezzi.notified} emails=${mezzi.emails} · ditta companies=${ditta.companies} notified=${ditta.notified} emails=${ditta.emails} · sicurezza companies=${sicurezza.companies} notified=${sicurezza.notified} emails=${sicurezza.emails}`);
  // Le chiavi di prima restano quelle del personale: chi legge la risposta non cambia.
  return new Response(
    JSON.stringify({ ok: true, companies: personale.companies, notified: personale.notified, emails: personale.emails, mezzi, ditta, sicurezza }),
    { headers: { "Content-Type": "application/json" } },
  );
});
