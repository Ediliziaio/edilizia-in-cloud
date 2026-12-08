// Chi lavora su un cantiere (08/12/2026).
// A «Chi lavora oggi da Marchetti?» l'ufficio riceveva «i dati della squadra non sono visibili con
// i tuoi permessi»: falso (Giulia vede commesse e operai nell'app), solo che il bot non aveva niente
// per leggere la squadra di una commessa. Stesse fonti dell'app: il piano del giorno
// (programmazione_incarichi_cantiere, come private.programmazione_incarichi_personale), le
// assegnazioni al cantiere dell'app Campo, la squadra della commessa e le fasi.

import type { ToolCtx, ToolResult, ToolDef } from "../shared/types.ts";
import { errResult, okResult } from "../shared/types.ts";
import { requireSiteAccess } from "../shared/siteAccess.ts";
import { cercaCommesseUfficio } from "../shared/cantieriAperti.ts";
import { buildInteractivePayload } from "../../interactive.ts";
import { percorsoCommessa } from "../../doveNellApp.ts";

export const squadraCantiereDef: Omit<ToolDef, "handler"> = {
  name: "squadra_cantiere",
  description:
    "Chi lavora su un cantiere: le persone in programma nel giorno chiesto (oggi se non lo dici) e quelle assegnate alla commessa. " +
    "Usalo SEMPRE per «chi lavora oggi da…», «chi c'è sul cantiere…», «chi è assegnato a…»: non rispondere a memoria e non dire che è fuori dai permessi.",
  parameters: {
    type: "object",
    properties: {
      // Niente order_id per il modello: il controllo prima dello strumento rifiuta il codice passato lì.
      query: { type: "string", description: "Nome del cliente, del cantiere o codice della commessa (es. ORD-2026-037)" },
      giorno: { type: "string", description: "Data AAAA-MM-GG; se manca, oggi" },
    },
    additionalProperties: false,
  },
  requires_grants: ["cantieri.squadra"],
};

type Riga = Record<string, unknown>;
const oggi = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
const nomeDi = (r: Riga | undefined) => [r?.first_name ?? r?.nome, r?.last_name ?? r?.cognome].filter(Boolean).join(" ").trim();
const dataIt = (d: string) => d.split("-").reverse().join("/");
const CHIUSA = new Set(["annullato", "cancelled", "canceled", "completato", "completed", "concluso", "chiuso", "archiviato", "archived"]);

/** Ufficio: serve vedere le commesse e le persone, come nell'app. L'amministratore vede tutto. */
async function puoVedereSquadre(ctx: ToolCtx): Promise<boolean> {
  if (ctx.kind === "admin") return true;
  if (ctx.kind !== "ufficio" || !ctx.user_id) return false;
  const { data, error } = await ctx.supabase.from("staff_permissions")
    .select("can_view_orders, can_view_operai, can_view_employees, can_view_persone")
    .eq("company_id", ctx.company_id).eq("user_id", ctx.user_id).maybeSingle();
  if (error || !data) return false;
  return data.can_view_orders === true && (data.can_view_operai === true || data.can_view_employees === true || data.can_view_persone === true);
}

// Come cerca l'ufficio il resto del bot: cliente, descrizione, indirizzo, codice, anagrafica
// (prova dal vivo: «Marchetti» con la sola ricerca per nome della commessa non si trovava).
async function trovaCommessa(ctx: ToolCtx, query: string): Promise<{ id?: string; risposta?: ToolResult }> {
  const q = query.trim();
  let trovate: Array<{ id: string; titolo: string }> = [];
  try {
    trovate = (await cercaCommesseUfficio(ctx, q)).map((o) => ({
      id: o.id,
      titolo: [o.client_name, o.order_code].filter(Boolean).join(" · ") || o.description || "Cantiere",
    }));
  } catch { /* si prova con la ricerca per somiglianza */ }
  if (!trovate.length) {
    const { data } = await ctx.supabase.rpc("search_cantieri_by_trigram", { p_company_id: ctx.company_id, p_query: q, p_limit: 5 });
    trovate = ((data ?? []) as Array<{ id: string; name: string }>).map((m) => ({ id: m.id, titolo: m.name }));
  }
  if (!trovate.length) return { risposta: errResult("not_found", `Non trovo cantieri aperti con «${q}».`) };
  if (trovate.length > 1) {
    return { risposta: okResult({ __interactive: buildInteractivePayload(
      `Ho trovato ${trovate.length} cantieri. Quale?`,
      trovate.slice(0, 10).map((m) => ({ id: `cantiere:${m.id}`, title: m.titolo.slice(0, 24) })),
      "Scegli il cantiere",
    ) }, "") };
  }
  return { id: trovate[0].id };
}

export async function squadraCantiere(ctx: ToolCtx, args: { query?: string; order_id?: string; giorno?: string }): Promise<ToolResult> {
  if (!(await puoVedereSquadre(ctx))) {
    return errResult("forbidden", "Nell'app non hai il permesso di vedere commesse e operai, quindi non posso dirti chi lavora sul cantiere.");
  }
  const giorno = /^\d{4}-\d{2}-\d{2}$/.test(args.giorno ?? "") ? args.giorno! : oggi();
  // Il modello a volte passa il codice («ORD-2026-037») come order_id (prova dal vivo): si cerca come codice.
  const idValido = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(args.order_id ?? "");
  let orderId = idValido ? args.order_id : undefined;
  const cerca = (args.query ?? "").trim() || (!idValido ? (args.order_id ?? "").trim() : "");
  if (!orderId && cerca.length >= 2) {
    const r = await trovaCommessa(ctx, cerca);
    if (r.risposta) return r.risposta;
    orderId = r.id;
  }
  if (!orderId) return errResult("no_id", "Dimmi il nome del cantiere o il codice della commessa.");
  try { await requireSiteAccess(ctx, orderId); } catch (e) {
    return /non assegnato/i.test(String((e as Error)?.message))
      ? errResult("forbidden", "Questo cantiere non rientra tra quelli che puoi vedere.")
      : errResult("not_found", "Cantiere non trovato.");
  }

  const { data: o } = await ctx.supabase.from("orders")
    .select("id, order_code, description, client_name, status")
    .eq("company_id", ctx.company_id).eq("id", orderId).maybeSingle();
  if (!o) return errResult("not_found", "Cantiere non trovato.");
  const chiusa = CHIUSA.has(String(o.status ?? "").toLowerCase());

  const [incarichi, campo, squadra, fasi] = await Promise.all([
    ctx.supabase.from("programmazione_incarichi_cantiere").select("hr_profilo_id, squadra_id, ruolo, dal, al, fino_chiusura")
      .eq("company_id", ctx.company_id).eq("order_id", orderId).eq("attivo", true),
    ctx.supabase.from("order_campo_assignments").select("user_id, data_inizio, data_fine_prevista, is_capocantiere")
      .eq("company_id", ctx.company_id).eq("order_id", orderId),
    ctx.supabase.from("order_employees").select("employee_id").eq("order_id", orderId),
    ctx.supabase.from("order_phase_assignments").select("employee_id, external_team_id")
      .eq("company_id", ctx.company_id).eq("order_id", orderId),
  ]);
  if (incarichi.error || campo.error || squadra.error || fasi.error) return errResult("read_failed", "Non riesco a leggere la squadra del cantiere in questo momento.");

  // Piano del giorno: persone singole e squadre interne (responsabile + componenti).
  const delGiorno = ((incarichi.data ?? []) as Riga[]).filter((i) =>
    (!i.dal || String(i.dal) <= giorno) && (!i.al || String(i.al) >= giorno) && !(i.fino_chiusura && chiusa));
  const squadreIds = [...new Set(delGiorno.map((i) => i.squadra_id).filter(Boolean) as string[])];
  const [teams, componenti] = squadreIds.length
    ? await Promise.all([
      ctx.supabase.from("external_teams").select("id, name, responsabile_hr_profilo_id")
        .eq("company_id", ctx.company_id).in("id", squadreIds).eq("is_active", true).eq("kind", "interna"),
      ctx.supabase.from("squadre_componenti").select("squadra_id, hr_profilo_id").eq("company_id", ctx.company_id).in("squadra_id", squadreIds),
    ])
    : [{ data: [] as Riga[] }, { data: [] as Riga[] }];
  const hrIds = new Set<string>();
  const squadraDi = new Map<string, string>();
  for (const i of delGiorno) if (i.hr_profilo_id) hrIds.add(String(i.hr_profilo_id));
  for (const t of (teams.data ?? []) as Riga[]) {
    if (t.responsabile_hr_profilo_id) { hrIds.add(String(t.responsabile_hr_profilo_id)); squadraDi.set(String(t.responsabile_hr_profilo_id), `${t.name} (responsabile)`); }
  }
  const nomiSquadre = new Map(((teams.data ?? []) as Riga[]).map((t) => [String(t.id), String(t.name)]));
  for (const c of (componenti.data ?? []) as Riga[]) {
    if (!nomiSquadre.has(String(c.squadra_id))) continue;
    hrIds.add(String(c.hr_profilo_id));
    if (!squadraDi.has(String(c.hr_profilo_id))) squadraDi.set(String(c.hr_profilo_id), nomiSquadre.get(String(c.squadra_id))!);
  }
  const { data: hr } = hrIds.size
    ? await ctx.supabase.from("hr_profili").select("id, nome, cognome, attivo").eq("company_id", ctx.company_id).in("id", [...hrIds])
    : { data: [] as Riga[] };
  const inProgramma = ((hr ?? []) as Riga[]).filter((h) => h.attivo !== false)
    .map((h) => nomeDi(h) + (squadraDi.has(String(h.id)) ? ` — ${squadraDi.get(String(h.id))}` : "")).filter(Boolean).sort();

  // Assegnati alla commessa (app Campo nel periodo, squadra della commessa, fasi).
  const campoOggi = ((campo.data ?? []) as Riga[]).filter((a) =>
    (!a.data_inizio || String(a.data_inizio) <= giorno) && (!a.data_fine_prevista || String(a.data_fine_prevista) >= giorno));
  const userIds = [...new Set(campoOggi.map((a) => String(a.user_id)))];
  const capi = new Set(campoOggi.filter((a) => a.is_capocantiere).map((a) => String(a.user_id)));
  const empIds = [...new Set([...(squadra.data ?? []), ...(fasi.data ?? [])].map((r: Riga) => r.employee_id).filter(Boolean).map(String))];
  const teamIds = [...new Set(((fasi.data ?? []) as Riga[]).map((r) => r.external_team_id).filter(Boolean).map(String))];
  const [profili, dipendenti, ditte] = await Promise.all([
    userIds.length ? ctx.supabase.from("profiles").select("id, first_name, last_name").in("id", userIds) : Promise.resolve({ data: [] as Riga[] }),
    empIds.length ? ctx.supabase.from("employees").select("id, first_name, last_name, is_active").eq("company_id", ctx.company_id).in("id", empIds) : Promise.resolve({ data: [] as Riga[] }),
    teamIds.length ? ctx.supabase.from("external_teams").select("id, name").eq("company_id", ctx.company_id).in("id", teamIds) : Promise.resolve({ data: [] as Riga[] }),
  ]);
  const assegnati = new Set<string>();
  for (const p of (profili.data ?? []) as Riga[]) { const n = nomeDi(p); if (n) assegnati.add(n + (capi.has(String(p.id)) ? " (capocantiere)" : "")); }
  for (const e of (dipendenti.data ?? []) as Riga[]) { const n = nomeDi(e); if (n && e.is_active !== false) assegnati.add(n); }
  for (const t of (ditte.data ?? []) as Riga[]) if (t.name) assegnati.add(`${t.name} (squadra esterna)`);
  const giaInProgramma = new Set(inProgramma.map((n) => n.split(" — ")[0]));
  const altri = [...assegnati].filter((n) => !giaInProgramma.has(n.replace(/ \(.*\)$/, ""))).sort();

  const nome = o.client_name ? `${o.client_name} · ${o.order_code}` : (o.order_code || o.description || "Cantiere");
  const quando = giorno === oggi() ? "oggi" : `il ${dataIt(giorno)}`;
  const righe: string[] = [`👷 *${nome}*`];
  if (!inProgramma.length && !altri.length) {
    righe.push(`Non risulta nessuno assegnato a questo cantiere ${quando}: né nel piano dei lavori né nella squadra della commessa.`);
  } else {
    righe.push(inProgramma.length ? `In programma ${quando}:\n${inProgramma.map((n) => `• ${n}`).join("\n")}` : `Nel piano dei lavori ${quando} non c'è nessuno.`);
    if (altri.length) righe.push(`Assegnati alla commessa:\n${altri.map((n) => `• ${n}`).join("\n")}`);
  }
  return okResult(
    { commessa: o.order_code, giorno, in_programma: inProgramma, assegnati_alla_commessa: altri, dove_nell_app: o.order_code ? percorsoCommessa(String(o.order_code)) : undefined },
    righe.join("\n\n"),
  );
}
