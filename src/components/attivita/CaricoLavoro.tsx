import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePermissions } from "@/hooks/usePermissions";
import { useUfficiAttivi } from "@/hooks/useUffici";
import { capacityPlan, planningDraft, sostituti } from "@/lib/attivita/capacity";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { costiOrari, disponibilita, competenzeSquadra } from "@/lib/attivita/datiSquadra";
import { giornoRoma, type lavoroSquadra } from "@/lib/attivita/squadra";
import { indicators, windows } from "@/lib/attivita/taskControl";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { shiftWorkDay } from "@/lib/campo/workDay";
import { isTaskBlockedStatus, isTaskDoneStatus, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { cn } from "@/lib/utils";
import { Iniziali } from "./CelleAttivita";
import { FinestraLavoro } from "./FinestraLavoro";
import { segmento, tendina } from "./taskViewStyles";

type Per = "person" | "office" | "order";
const SENZA = "-";
const campo = tendina + " h-8 rounded-md border bg-background px-2 text-xs";

/** Ore da fare e ore libere, con la barra che diventa rossa oltre il limite. */
function Ore({ ore, libere, numero }: { ore: number; libere: number | null; numero: (n: number) => string }) {
  const troppe = libere != null && ore > libere;
  return <span className="ms-auto block w-24">
    <span className={cn(troppe ? "font-semibold text-destructive" : !ore && "text-muted-foreground/60")}>{numero(ore)}{libere != null && <span className="font-normal text-muted-foreground"> / {numero(libere)}</span>} h</span>
    {libere != null && <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-muted">
      <span className={cn("block h-full rounded-full", troppe ? "bg-destructive" : "bg-primary")} style={{ width: (libere ? Math.min(100, (ore / libere) * 100) : ore ? 100 : 0) + "%" }} /></span>}
  </span>;
}

/** Quanto lavoro ha davanti ognuno e com'è andata: le ore libere arrivano dal personale o si provano a mano. */
export function CaricoLavoro({ companyId, userId, today, until, rows, statuses, groups, persona, project, ore, setOre, gestione, substitute, chiudi }: {
  companyId: string; userId: string; today: string; until: string; rows: DashboardTask[]; statuses: TaskStatusDefinition[];
  groups: ReturnType<typeof lavoroSquadra>; persona: (r: DashboardTask) => string; project: (r: DashboardTask) => string;
  ore: Record<string, string>; setOre: (ore: Record<string, string>) => void; gestione: boolean;
  substitute?: (row: DashboardTask, owner: string) => void; chiudi: () => void;
}) {
  const t = useT(), p = usePermissions(), uffici = useUfficiAttivi(companyId);
  const [vista, setVista] = useState<"carico" | "risultati">("carico");
  const [per, setPer] = useState<Per>("person");
  const [giorni, setGiorni] = useState<30 | 60 | 90>(30);
  const [periodo, setPeriodo] = useState<1 | 7>(7);
  const [tariffa, setTariffa] = useState("");
  const [storico, setStorico] = useState(false);
  const scope = companyId + ":" + userId, chiaveObiettivi = "task-goals:" + scope;
  const [obiettivi, setObiettivi] = useState<Record<string, number>>(() => {
    try { return JSON.parse(localStorage.getItem(chiaveObiettivi) || "{}") || {}; } catch { return {}; }
  });
  const conCosti = gestione && !p.isLoading && !!(p.isAdmin && p.canViewEmployees && p.canViewCosts && p.canViewFinancialReports);
  const hr = useQuery({
    queryKey: ["task-availability", scope, today, giorni, p.canViewEmployees], enabled: gestione && !!p.canViewEmployees,
    retry: false, gcTime: 0, queryFn: () => disponibilita(companyId, today, giorni),
  });
  const costi = useQuery({
    queryKey: ["task-costs", scope, today, conCosti, storico, rows.map(r => [r.id, r.assigned_to, r.completed_at, r.actual_hours])],
    enabled: conCosti && storico, retry: false, gcTime: 0, queryFn: () => costiOrari(companyId, today, rows),
  });
  const numero = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 2 });

  // Una riga per persona, ufficio o commessa.
  const chiave = (r: DashboardTask) => (per === "person" ? r.assigned_to : per === "office" ? r.ufficio_id : r.order_id || (project(r) === t("Senza commessa") ? "" : project(r))) || SENZA;
  const nomi = new Map<string, string>(), spese = new Map<string, { somma: number; mancano: number }>();
  for (const r of rows) {
    const id = chiave(r);
    if (!nomi.has(id)) nomi.set(id, per === "person" ? persona(r) : per === "office"
      ? id === SENZA ? t("Senza ufficio") : uffici.data.find(u => u.id === id)?.nome ?? t("Ufficio") : project(r));
    const giorno = conCosti && storico && r.completed_at ? giornoRoma(new Date(r.completed_at)) : "";
    if (!giorno || giorno < shiftWorkDay(today, 1 - periodo) || giorno > today) continue;
    const spesa = spese.get(id) ?? { somma: 0, mancano: 0 }, orario = costi.data?.get(r.id);
    if (orario === undefined || r.actual_hours == null) spesa.mancano++;
    else spesa.somma += orario * r.actual_hours;
    spese.set(id, spesa);
  }
  const voci = indicators(rows, statuses, today, periodo, chiave, giorni).map(([id, g]) => {
    const settimane = per === "person" ? hr.data?.get(id)?.weeks ?? null : null, spesa = spese.get(id);
    return { id, g, settimane, nome: nomi.get(id)!, obiettivo: [per, periodo, id].join(":"), costo: spesa && !spesa.mancano ? spesa.somma : null };
  });
  const fasce = windows(giorni).map((fine, i, tutte) => (i ? tutte[i - 1] + 1 : 1) + "–" + fine);

  // Le ore scritte a mano valgono più di quelle del personale: servono a provare «e se avesse tre giorni liberi?».
  const libere = (id: string) => ore[id]?.trim() ? +ore[id] : hr.data?.get(id)?.weeks?.[0] ?? null;
  const piano = capacityPlan(groups, Object.fromEntries(groups.map(g => [g.id, String(libere(g.id) ?? "")])), until);
  const sigla = new Map(piano.people.map(x => [x.group.id, x.alias]));
  const nomeGruppo = ({ group }: (typeof piano.people)[number]) => persona(group.open[0] ?? group.completed[0]);
  const [competenza, scegliCompetenza] = useState("");
  const abilita = gestione && !p.isLoading && !!p.canViewEmployees && !!substitute && per === "person";
  const skills = useQuery({
    queryKey: ["attivita-competenze",scope,today,abilita], enabled: abilita && vista === "carico" && rows.some(r=>r.assigned_to && hr.data?.get(r.assigned_to)?.absent),
    retry: false, gcTime: 0, queryFn: () => competenzeSquadra(companyId,today),
  });
  const elencoSkills = [...new Set(Array.from(skills.data?.values() ?? []).flatMap(v => [...v]))].sort();
  const sedi = new Map(groups.map(g => [g.id,new Set(g.open.flatMap(r => r.order_id ? [r.order_id] : []))]));
  const assenti = rows.filter(r => !r.completed_at && !isTaskDoneStatus(r.status,statuses) &&
    !isTaskBlockedStatus(r.status,statuses) && !r.ufficio_id && r.assigned_to && hr.data?.get(r.assigned_to)?.absent &&
    r.due_date && r.due_date.slice(0,10) <= until && (!r.planned_start || r.planned_start <= today));
  const sostituzioni = !abilita || !hr.isSuccess || vista !== "carico" ? [] : sostituti(assenti, voci.flatMap(v => {
    const dati = hr.data.get(v.id);
    if (!dati || dati.absent || v.g.incomplete || v.g.late.length || v.id === SENZA) return [];
    return [{id:v.id, nome:v.nome, residue:(libere(v.id) ?? 0)-v.g.load[0],
      competenze:skills.data?.get(v.id) ?? new Set<string>(), cantieri:sedi.get(v.id) ?? new Set<string>()}];
  }),competenza);
  const simulate = Object.values(ore).some(x => x.trim());
  // Una simulazione aggregata non deve promettere le ore già destinate alle sostituzioni.
  const spostamenti = sostituzioni.length || competenza ? [] : piano.proposals.filter(x => !hr.data?.get(x.target.group.id)?.absent);

  const carico = voci.filter(v => v.g.incomplete || v.g.load.some(Boolean) || (per === "person" && !!v.settimane)).sort((a, b) => b.g.load[0] - a.g.load[0] || b.g.incomplete - a.g.incomplete);
  const risultati = voci.filter(v => v.g.planned || v.g.finished || v.g.late.length);
  const titoloGruppo = per === "person" ? t("Persona") : per === "office" ? t("Ufficio") : t("Commessa");
  const conTariffa = !!tariffa && +tariffa > 0;
  const salvaObiettivo = (id: string, valore: string) => {
    const nuovi = { ...obiettivi, [id]: Math.max(0, Math.floor(+valore)) };
    setObiettivi(nuovi);
    try { localStorage.setItem(chiaveObiettivi, JSON.stringify(nuovi)); } catch { /* resta per questa visita */ }
  };
  const scarica = () => {
    const testata = [titoloGruppo, t("Previste"), t("Previste e chiuse"), t("Completate"), t("Obiettivo"), t("Scadute"), t("Ore stimate"), t("Ore effettive"), t("Dati ore incompleti"),
      t("Costo simulato"), ...(conCosti && storico ? [t("Costo dallo storico")] : []), ...fasce.flatMap(f => [t("Carico giorni {giorni}", { giorni: f }), t("Ore libere giorni {giorni}", { giorni: f })]), t("Senza data o stima")];
    const righe = voci.map(({ g, nome, obiettivo, settimane, costo }) => [nome, g.planned, g.onPlan, g.finished, obiettivi[obiettivo] || "—", g.late.length, numero(g.estimate), numero(g.actual), g.unknown,
      conTariffa ? numero(+tariffa * g.actual) : "—", ...(conCosti && storico ? [costo == null ? "—" : numero(costo)] : []), ...g.load.flatMap((h, i) => [numero(h), settimane ? numero(settimane[i]) : "—"]), g.incomplete]);
    const csv = [testata, ...righe].map(riga => riga.map(v => '"' + String(v).replace(/^[\s]*[=+@-]/, "'$&").replaceAll('"', '""') + '"').join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "attivita-" + today + "-" + periodo + "gg-" + per + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const riepilogo = () => {
    const conta = (lista: "completed" | "due" | "overdue" | "waiting") => groups.reduce((n, g) => n + g[lista].length, 0);
    const daVedere = new Set(groups.flatMap(g => [...g.overdue, ...g.waiting]).map(project)).size;
    const draft = planningDraft(piano, `${today} · ${conta("completed")} completate, ${conta("due")} in scadenza, ${conta("overdue")} scadute e ${conta("waiting")} in attesa. `
      + `${daVedere} progetti o gruppi da controllare. A 7 giorni: ${piano.people.reduce((n, x) => n + x.missing, 0)} attività senza stima e ${piano.people.filter(x => x.balance != null && x.balance < 0).length} sovraccarichi.`);
    chiudi();
    window.dispatchEvent(new CustomEvent("silvio:open-chat", { detail: { draft } }));
  };

  const th = "px-3 py-2 font-medium max-lg:px-2", td = "px-3 py-2 max-lg:px-2";
  const intestazione = (v: (typeof voci)[number]) => <th scope="row" className={cn(td, "text-start font-medium")}><span className="flex min-w-0 items-center gap-2">
    {per === "person" && v.id !== SENZA && <span aria-hidden><Iniziali nome={v.nome} /></span>}<span className="max-w-60 truncate max-lg:max-w-40" title={v.nome}>{v.nome}</span>
    {vista === "carico" && per === "person" && v.id !== SENZA && <span className="text-xs font-normal text-muted-foreground" title={t("Sigla usata nel riepilogo per Silvio, al posto del nome")}>{sigla.get(v.id)}</span>}</span></th>;
  return <FinestraLavoro titolo={t("Carico di lavoro")} chiudi={chiudi} comandi={<>
    {gestione && <div role="group" aria-label={t("Vista")} className="flex shrink-0 rounded-lg border p-0.5">
      <button type="button" aria-pressed={vista === "carico"} onClick={() => setVista("carico")} className={segmento}>{t("Da fare")}</button>
      <button type="button" aria-pressed={vista === "risultati"} onClick={() => setVista("risultati")} className={segmento}>{t("Risultati")}</button>
    </div>}
    <select aria-label={t("Raggruppa per")} value={per} onChange={e => setPer(e.target.value as Per)} className={campo}>
      <option value="person">{t("Per persona")}</option><option value="office">{t("Per ufficio")}</option><option value="order">{t("Per commessa")}</option>
    </select>
    {vista === "carico" ? <select aria-label={t("Prossimi giorni")} value={giorni} onChange={e => setGiorni(Number(e.target.value) as 30 | 60 | 90)} className={campo}>
      {[30, 60, 90].map(n => <option key={n} value={n}>{t("Prossimi {n} giorni", { n })}</option>)}
    </select> : <select aria-label={t("Periodo")} value={periodo} onChange={e => setPeriodo(Number(e.target.value) as 1 | 7)} className={campo}>
      <option value={1}>{t("Oggi")}</option><option value={7}>{t("Ultimi 7 giorni")}</option>
    </select>}
    {vista === "risultati" && <Input type="number" min={0} aria-label={t("Costo simulato per ora")} placeholder={t("Prova un costo €/h")} value={tariffa} onChange={e => setTariffa(e.target.value)} className="h-8 w-40 text-xs md:text-xs" />}
    {vista === "risultati" && conCosti && <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" className="size-4" checked={storico} onChange={e => setStorico(e.target.checked)} />{t("Costo dallo storico")}</label>}
    <div className="ms-auto flex items-center gap-2">
      {vista === "carico" && <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={riepilogo}><Sparkles aria-hidden className="size-4" />{t("Riepilogo con Silvio")}</Button>}
      {gestione && <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={scarica}><Download aria-hidden className="size-4" />{t("Scarica CSV")}</Button>}
    </div>
  </>} piede={<p className="text-xs text-muted-foreground">{vista === "carico"
    ? t("Ore ancora da fare per data di scadenza: gli arretrati contano nei primi 7 giorni. In rosso chi supera le ore libere.")
    : t("Ore e costi delle attività chiuse nel periodo. Gli obiettivi restano su questo dispositivo.")}</p>}>
    {hr.isError && <p role="alert" className="flex items-center gap-2 border-b px-4 py-2 text-xs text-muted-foreground">{t("Ore libere del personale non disponibili")}
      <button type="button" className="font-medium text-primary hover:underline" onClick={() => void hr.refetch()}>{t("Riprova")}</button></p>}
    {storico && costi.isError && <p role="alert" className="border-b px-4 py-2 text-xs text-muted-foreground">{t("Storico costi non disponibile")}</p>}
    {vista === "carico" && per === "person" && <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2 text-xs">
      {abilita && elencoSkills.length > 0 && <label>{t("Competenza per le sostituzioni")} <select className={campo} value={competenza} onChange={e=>scegliCompetenza(e.target.value)}>
        <option value="">{t("Tutte")}</option>{elencoSkills.map(x=><option key={x} value={x}>{x}</option>)}
      </select></label>}
      {abilita && skills.isError && <span role="alert">{t("Competenze non disponibili. Verificale prima di assegnare.")}</span>}
      {simulate && <button type="button" className="font-medium text-primary" onClick={()=>setOre({})}>{t("Simulazione attiva · Ripristina ore")}</button>}
      {piano.people.some(x=>x.senzaData) && <span>{t("Chi ha attività senza data è escluso dalle proposte di disponibilità.")}</span>}
      {abilita && assenti.length > sostituzioni.length && <span role="status">{t("Incarichi senza sostituto")}: {assenti.length-sostituzioni.length}</span>}
    </div>}
    <div className="overflow-x-auto">
      {vista === "carico" ? <table className="w-full whitespace-nowrap text-end text-sm tabular-nums">
        <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground max-lg:whitespace-normal"><tr>
          <th scope="col" className={cn(th, "text-start")}>{titoloGruppo}</th>
          {per === "person" && <th scope="col" className={th}>{t("Ore libere 7 giorni")}</th>}
          {fasce.map(f => <th key={f} scope="col" className={th}>{t("Giorni {giorni}", { giorni: f })}</th>)}
          <th scope="col" className={th}>{t("Senza data o stima")}</th>
        </tr></thead>
        <tbody className="divide-y">
          {carico.map(v => <tr key={v.id}>
            {intestazione(v)}
            {per === "person" && <td className={td}>{v.id === SENZA ? "—" : <Input type="number" min={0} inputMode="decimal" aria-label={t("Ore disponibili") + " · " + v.nome} placeholder={v.settimane ? numero(v.settimane[0]) : "—"}
              value={ore[v.id] ?? ""} onChange={e => setOre({ ...ore, [v.id]: e.target.value })} className="ms-auto h-8 w-20 text-end text-sm md:text-sm" />}</td>}
            {v.g.load.map((h, i) => <td key={i} className={td}><Ore ore={h} libere={per !== "person" || v.id === SENZA ? null : i ? v.settimane?.[i] ?? null : libere(v.id)} numero={numero} /></td>)}
            <td className={cn(td, !v.g.incomplete && "text-muted-foreground/60")}>{v.g.incomplete}</td>
          </tr>)}
          {!carico.length && <tr><td colSpan={fasce.length + 3} className="px-3 py-10 text-center text-muted-foreground">{t("Nessuna attività aperta")}</td></tr>}
        </tbody>
      </table> : <table className="w-full whitespace-nowrap text-end text-sm tabular-nums">
        <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground max-lg:whitespace-normal"><tr>
          <th scope="col" className={cn(th, "text-start")}>{titoloGruppo}</th>
          <th scope="col" className={th}>{t("Previste e chiuse")}</th>
          <th scope="col" className={th}>{t("Completate / obiettivo")}</th>
          <th scope="col" className={th}>{t("Scadute")}</th>
          <th scope="col" className={th}>{t("Ore effettive / stimate")}</th>
          {conTariffa && <th scope="col" className={th}>{t("Costo simulato")}</th>}
          {conCosti && storico && <th scope="col" className={th}>{t("Costo dallo storico")}</th>}
        </tr></thead>
        <tbody className="divide-y">
          {risultati.map(v => { const meta = obiettivi[v.obiettivo] || 0; return <tr key={v.id}>
            {intestazione(v)}
            <td className={cn(td, !v.g.planned && "text-muted-foreground/60")}>{t("{fatte} di {totale}", { fatte: v.g.onPlan, totale: v.g.planned })}</td>
            <td className={td}><span className="inline-flex items-center gap-1.5"><span className={cn(!!meta && v.g.finished >= meta && "font-medium text-emerald-700 dark:text-emerald-400")}>{v.g.finished}</span><span className="text-muted-foreground">/</span>
              <Input type="number" min={1} aria-label={t("Obiettivo") + " · " + v.nome} placeholder="—" value={meta || ""} onChange={e => salvaObiettivo(v.obiettivo, e.target.value)} className="h-8 w-16 text-end text-sm md:text-sm" /></span></td>
            <td className={cn(td, v.g.late.length ? "font-semibold text-destructive" : "text-muted-foreground/60")}>{v.g.late.length}</td>
            <td className={td}>{numero(v.g.actual)} / {numero(v.g.estimate)} h{v.g.unknown > 0 && <span className="ms-1.5 text-xs text-muted-foreground">{t("{n} senza dati", { n: v.g.unknown })}</span>}</td>
            {conTariffa && <td className={td}>{numero(+tariffa * v.g.actual)} €</td>}
            {conCosti && storico && <td className={td}>{v.costo == null ? "—" : numero(v.costo) + " €"}</td>}
          </tr>; })}
          {!risultati.length && <tr><td colSpan={7} className="px-3 py-10 text-center text-muted-foreground">{t("Niente in questo periodo")}</td></tr>}
        </tbody>
      </table>}
    </div>
    {vista === "carico" && per === "person" && (sostituzioni.length > 0 || spostamenti.length > 0) && <section className="border-t px-4 py-3">
      <h3 className="text-sm font-semibold">{t("Proposte")} <span className="text-xs font-normal text-muted-foreground">{t("Prima di spostare il lavoro verifica competenze e cantiere.")}</span></h3>
      <ul className="mt-1 divide-y text-sm">
        {sostituzioni.map(({ row, candidato, ore, stessoCantiere }) => <li key={row.id} className="flex items-center gap-3 py-1.5">
          <span className="min-w-0 flex-1 truncate" title={row.title}><span className="font-medium">{row.title}</span> · {t("{nome} è assente oggi", { nome: persona(row) })} · {numero(ore)} h {stessoCantiere && t("· stessa commessa")}</span>
          <Button type="button" disabled={simulate} size="sm" variant="outline" className="h-8 shrink-0" onClick={() => substitute?.(row, candidato.id)}>{t("Passa a {nome}", { nome: candidato.nome })}</Button></li>)}
        {spostamenti.map(r => <li key={r.source.group.id + r.target.group.id} className="py-2">{t("Sposta {ore} h da {da} a {verso}", { ore: numero(r.amount), da: nomeGruppo(r.source), verso: nomeGruppo(r.target) })}</li>)}
      </ul>
    </section>}
  </FinestraLavoro>;
}
