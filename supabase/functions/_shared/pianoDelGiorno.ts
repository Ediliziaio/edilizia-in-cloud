// Chi lavora dove oggi (spostato da bot-routine-dispatch il 25/12/2026): lo usano le cose del
// mattino, il rapportino della sera e il promemoria di whatsapp-operational-reminders.

import { commessaAperta } from "../whatsapp-ai-processor/tools/shared/cantieriAperti.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DB = any;

export function giorniPrimaDi(giorno: string, n: number): string {
  const d = new Date(`${giorno}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

export interface OrdineInfo { titolo: string; indirizzo: string | null; descrizione: string | null; }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Dipendente = any;
export interface PianoDelGiorno {
  /** dipendente → cantiere → fasi di oggi */
  lavoro: Map<string, Map<string, Set<string>>>;
  empById: Map<string, Dipendente>;
  empByUser: Map<string, Dipendente>;
  infoOrdine: Map<string, OrdineInfo>;
  chiSuOrdine: Map<string, Set<string>>;
}

/** Chi lavora dove oggi, e su quali fasi: la stessa pianificazione per il mattino e per la sera. */
export async function pianoDelGiorno(supabase: DB, r: { company_id: string }, oggi: string): Promise<PianoDelGiorno> {
  // Fasi di oggi, con la squadra della fase.
  const { data: fasiOggi } = await supabase.from("order_work_phases")
    .select("id, name, order_id, position, start_date, end_date, status")
    .eq("company_id", r.company_id).lte("start_date", oggi)
    .or(`end_date.is.null,end_date.gte.${oggi}`).neq("status", "completata").limit(500);
  const fasi = ((fasiOggi ?? []) as Array<{ id: string; name: string; order_id: string; position: number | null }>);
  const faseById = new Map(fasi.map((f) => [f.id, f]));
  // A lotti di 100: con centinaia di fasi l'indirizzo della lettura diventa troppo lungo.
  const squadraFasi: Array<{ employee_id: string; order_id: string; phase_id: string }> = [];
  for (let i = 0; i < fasi.length; i += 100) {
    const { data } = await supabase.from("order_employees").select("employee_id, order_id, phase_id")
      .in("phase_id", fasi.slice(i, i + 100).map((f) => f.id));
    squadraFasi.push(...((data ?? []) as typeof squadraFasi));
  }
  // Assegnazioni dirette con le date di oggi.
  const { data: dirette } = await supabase.from("order_campo_assignments")
    .select("user_id, order_id, data_inizio, data_fine_prevista")
    .eq("company_id", r.company_id)
    .or(`data_inizio.is.null,data_inizio.lte.${oggi}`)
    .or(`data_fine_prevista.is.null,data_fine_prevista.gte.${oggi}`);

  const { data: dipendenti } = await supabase.from("employees")
    .select("id, user_id, first_name, last_name, phone, phone_whatsapp, is_active")
    .eq("company_id", r.company_id).eq("is_active", true);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const emp = ((dipendenti ?? []) as any[]);
  const empById = new Map(emp.map((x) => [x.id, x]));
  const empByUser = new Map(emp.filter((x) => x.user_id).map((x) => [x.user_id, x]));

  // Per ogni dipendente: cantiere → fasi di oggi.
  const lavoro = new Map<string, Map<string, Set<string>>>();
  const segna = (empId: string, orderId: string, fase?: string) => {
    if (!lavoro.has(empId)) lavoro.set(empId, new Map());
    const perOrdine = lavoro.get(empId)!;
    if (!perOrdine.has(orderId)) perOrdine.set(orderId, new Set());
    if (fase) perOrdine.get(orderId)!.add(fase);
  };
  for (const s of squadraFasi) {
    const f = faseById.get(s.phase_id);
    if (f && empById.has(s.employee_id)) segna(s.employee_id, f.order_id, f.name);
  }
  for (const a of (dirette ?? []) as Array<{ user_id: string | null; order_id: string | null }>) {
    const x = a.user_id ? empByUser.get(a.user_id) : null;
    if (x && a.order_id) segna(x.id, a.order_id);
  }
  // Squadre interne mandate sulla commessa con le date di oggi: i componenti
  // (e il caposquadra) lavorano lì, sulla fase della squadra o su quelle del giorno.
  const { data: squadreOggi } = await supabase.from("squadre_commesse")
    .select("squadra_id, order_id, phase_id, dal, al")
    .eq("company_id", r.company_id)
    .or(`dal.is.null,dal.lte.${oggi}`).or(`al.is.null,al.gte.${oggi}`);
  const squadre = (squadreOggi ?? []) as Array<{ squadra_id: string; order_id: string; phase_id: string | null }>;
  if (squadre.length > 0) {
    const ids = [...new Set(squadre.map((q) => q.squadra_id))];
    const [{ data: componenti }, { data: team }] = await Promise.all([
      supabase.from("squadre_componenti").select("squadra_id, hr_profilo_id").in("squadra_id", ids),
      supabase.from("external_teams").select("id, responsabile_hr_profilo_id, is_active, kind").in("id", ids),
    ]);
    const profiliPerSquadra = new Map<string, Set<string>>();
    for (const c of (componenti ?? []) as Array<{ squadra_id: string; hr_profilo_id: string }>) {
      if (!profiliPerSquadra.has(c.squadra_id)) profiliPerSquadra.set(c.squadra_id, new Set());
      profiliPerSquadra.get(c.squadra_id)!.add(c.hr_profilo_id);
    }
    for (const t of (team ?? []) as Array<{ id: string; responsabile_hr_profilo_id: string | null; is_active: boolean; kind: string | null }>) {
      if (!t.is_active || t.kind !== "interna") { profiliPerSquadra.delete(t.id); continue; }
      if (t.responsabile_hr_profilo_id) {
        if (!profiliPerSquadra.has(t.id)) profiliPerSquadra.set(t.id, new Set());
        profiliPerSquadra.get(t.id)!.add(t.responsabile_hr_profilo_id);
      }
    }
    const tuttiProfili = [...new Set([...profiliPerSquadra.values()].flatMap((x) => [...x]))];
    const { data: profili } = tuttiProfili.length
      ? await supabase.from("hr_profili").select("id, employee_id").eq("company_id", r.company_id).in("id", tuttiProfili)
      : { data: [] };
    const empPerProfilo = new Map(((profili ?? []) as Array<{ id: string; employee_id: string | null }>).map((p) => [p.id, p.employee_id]));
    for (const q of squadre) {
      const nomeFase = q.phase_id ? faseById.get(q.phase_id)?.name : undefined;
      const fasiDelGiorno = nomeFase ? [nomeFase] : fasi.filter((f) => f.order_id === q.order_id).map((f) => f.name);
      for (const prof of profiliPerSquadra.get(q.squadra_id) ?? []) {
        const empId = empPerProfilo.get(prof);
        if (!empId || !empById.has(empId)) continue;
        if (fasiDelGiorno.length === 0) segna(empId, q.order_id);
        for (const nome of fasiDelGiorno) segna(empId, q.order_id, nome);
      }
    }
  }

  const infoOrdine = await cantieriDelGiorno(supabase, r.company_id, [...new Set([...lavoro.values()].flatMap((m) => [...m.keys()]))], oggi);
  // Chi c'è su ogni cantiere oggi (per «con chi»).
  const chiSuOrdine = new Map<string, Set<string>>();
  for (const [empId, perOrdine] of lavoro) for (const oid of perOrdine.keys()) {
    if (!chiSuOrdine.has(oid)) chiSuOrdine.set(oid, new Set());
    chiSuOrdine.get(oid)!.add(empId);
  }
  return { lavoro, empById, empByUser, infoOrdine, chiSuOrdine };
}

/** Di questi cantieri, quelli su cui oggi si può lavorare, col titolo e l'indirizzo. */
export async function cantieriDelGiorno(supabase: DB, companyId: string, ordiniIds: string[], oggi: string): Promise<Map<string, OrdineInfo>> {
  // I cantieri: aperti, non cancellati.
  if (ordiniIds.length === 0) return new Map();
  const { data: ordini } = await supabase.from("orders")
    .select("id, order_code, description, work_description, tipo_lavoro, indirizzo_lavori, work_address, client_address, client_name, status, deleted_at, work_start_date, work_end_date")
    .eq("company_id", companyId).in("id", ordiniIds);
  const infoOrdine = new Map<string, OrdineInfo>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const o of (ordini ?? []) as any[]) {
    // Gli stessi cantieri aperti del bot. Le commesse restano spesso «confermato»
    // per sempre: quelle con la fine lavori passata da più di due settimane no.
    if (o.deleted_at || !commessaAperta(o.status)) continue;
    if (o.work_start_date && o.work_start_date > oggi) continue;
    if (o.work_end_date && o.work_end_date < giorniPrimaDi(oggi, 14)) continue;
    const titolo = [o.order_code, o.description || o.client_name || o.tipo_lavoro].filter(Boolean).join(" — ") || "cantiere";
    infoOrdine.set(o.id, { titolo, indirizzo: o.indirizzo_lavori || o.work_address || o.client_address || null, descrizione: null });
  }
  return infoOrdine;
}

/**
 * Chi è nella squadra di una commessa SENZA una fase, quindi senza un giorno preciso: dipendente →
 * cantieri aperti. È il modo più usato dalle aziende piccole (Vulcano: 29 assegnazioni su 33, 25/12/2026).
 * Dice dove può essere, non dove è oggi: chi la usa non deve pretendere un rapportino per ogni cantiere.
 */
export async function squadreSenzaGiorno(supabase: DB, companyId: string, dipendenti: string[], oggi: string): Promise<{ cantieri: Map<string, string[]>; infoOrdine: Map<string, OrdineInfo> }> {
  const righe: Array<{ employee_id: string; order_id: string }> = [];
  for (let i = 0; i < dipendenti.length; i += 100) {
    const { data } = await supabase.from("order_employees").select("employee_id, order_id")
      .in("employee_id", dipendenti.slice(i, i + 100)).is("phase_id", null);
    righe.push(...((data ?? []) as typeof righe));
  }
  const infoOrdine = new Map<string, OrdineInfo>();
  const ordini = [...new Set(righe.map((x) => x.order_id))];
  for (let i = 0; i < ordini.length; i += 100) {
    for (const [id, info] of await cantieriDelGiorno(supabase, companyId, ordini.slice(i, i + 100), oggi)) infoOrdine.set(id, info);
  }
  const cantieri = new Map<string, string[]>();
  for (const x of righe) {
    if (!infoOrdine.has(x.order_id)) continue;
    const suoi = cantieri.get(x.employee_id) ?? [];
    if (!suoi.includes(x.order_id)) cantieri.set(x.employee_id, [...suoi, x.order_id]);
  }
  return { cantieri, infoOrdine };
}
