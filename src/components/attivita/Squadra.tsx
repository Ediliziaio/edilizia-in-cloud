import { Fragment, lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import { ArrowDown, ArrowUpRight, ChevronRight, Gauge, Plus, Search, TriangleAlert, Workflow, X } from "lucide-react";
import { Link } from "react-router-dom";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { caricoEntro } from "@/lib/attivita/capacity";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { daSistemare } from "@/lib/attivita/daSistemare";
import { giornoRoma, lavoroSquadra } from "@/lib/attivita/squadra";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { Iniziali } from "./CelleAttivita";
import { RigaAttivita, type RigaLavoro } from "./RigaAttivita";
import { filtroScelto } from "./taskViewStyles";

const DaSistemare = lazy(() => import("./DaSistemare").then(m => ({ default: m.DaSistemare })));
const CaricoLavoro = lazy(() => import("./CaricoLavoro").then(m => ({ default: m.CaricoLavoro })));
const RegoleAttivita = lazy(() => import("./RegoleAttivita").then(m => ({ default: m.RegoleAttivita })));

type Props = {
  companyId: string; userId: string; admin: boolean; busy: boolean; canLink: boolean;
  rows: DashboardTask[]; riga: RigaLavoro; project: (r: DashboardTask) => string;
  /** Manca a chi può solo leggere. */
  create?: (project: string, who?: string, title?: string, date?: string, notes?: string) => void;
  substitute?: (row: DashboardTask, owner: string) => void;
};
const riepilogo = z.object({
  riepilogo: z.array(z.object({ user_id: z.string(), persona: z.string().nullable(), operazioni: z.array(z.object({ numero: z.number() })) })),
});
type Lista = "open" | "due" | "overdue" | "active" | "review" | "waiting" | "completed";
const PASSO = 20;

/** Chi ha che cosa: una riga per persona, i numeri aprono le sue attività. Il resto sta in finestre a parte. */
export function Squadra({ companyId, userId, admin, busy, canLink, rows, riga, project, create, substitute }: Props) {
  const t = useT();
  const today = giornoRoma(new Date()), until = format(addDays(parseISO(today), 6), "yyyy-MM-dd");
  const [cerca, setCerca] = useState("");
  const [ordine, setOrdine] = useState<Lista | null>(null);
  const [aperta, setAperta] = useState<{ id: string; lista?: Lista } | null>(null);
  const [quante, setQuante] = useState(PASSO);
  const [ore, setOre] = useState<Record<string, string>>({});
  const [finestra, setFinestra] = useState<"sistemare" | "carico" | "regole" | null>(null);
  const registro = useQuery({
    enabled: companyId !== PLATFORM_ADMIN_COMPANY_ID,
    queryKey: ["registro-giornata", companyId, userId, "squadra", today, admin],
    retry: false, gcTime: 0, refetchInterval: 30000,
    queryFn: async () => {
      if (!admin) {
        const accesso = await supabase.rpc("registro_accesso", { p_company: companyId });
        if (accesso.error || !accesso.data) return null;
      }
      const { data, error } = await supabase.rpc("attivita_registro_giorno", {
        p_company: companyId, p_day: today, p_person: null, p_area: "", p_search: "", p_offset: 0,
      });
      if (error) throw error;
      return riepilogo.parse(data).riepilogo;
    },
  });
  const operazioni = registro.isError || !registro.data ? null
    : new Map(registro.data.map(p => [p.user_id, { nome: p.persona || t("Nome non disponibile"), numero: p.operazioni.reduce((n, o) => n + o.numero, 0) }]));

  const gruppi = lavoroSquadra(rows, riga.statuses, today);
  const persona = (r: DashboardTask) => riga.persona(r) || t(r.assigned_to ? "Responsabile assegnato" : "Da assegnare");
  const nome = (g: (typeof gruppi)[number]) => persona(g.open[0] ?? g.completed[0]);
  const trovato = (testo: string) => testo.toLocaleLowerCase().includes(cerca.trim().toLocaleLowerCase());
  const visibili = gruppi.filter(g => trovato(nome(g)));
  if (ordine) visibili.sort((a, b) => b[ordine].length - a[ordine].length);
  const conAttivita = new Set(gruppi.map(g => g.id));
  const altri = [...(operazioni ?? [])].filter(([id, p]) => !conAttivita.has(id) && trovato(p.nome));
  const problemi = daSistemare(rows, riga.statuses, today).length;

  const usata = (lista: Lista) => gruppi.some(g => g[lista].length);
  // Una colonna di soli zeri non dice niente: queste compaiono quando servono.
  const colonne = ([
    ["open", t("Aperte"), true], ["due", t("Scadono oggi"), true], ["overdue", t("Scadute"), true], ["active", t("In corso"), usata("active")],
    ["review", t("In revisione"), usata("review")], ["waiting", t("In attesa"), usata("waiting")], ["completed", t("Completate oggi"), true],
  ] as [Lista, string, boolean][]).filter(([, , mostra]) => mostra);
  const suTelefono = (lista: Lista) => lista !== "open" && lista !== "overdue" && "max-sm:hidden";
  const settimana = new Map(gruppi.map(g => [g.id, caricoEntro(g.open, until)]));
  const conCarico = [...settimana.values()].some(c => c.ore > 0);
  const larghezza = 1 + colonne.length + Number(conCarico) + Number(!!operazioni);
  const numero = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 1 });

  const apri = (id: string, lista?: Lista) => {
    setAperta(aperta?.id === id && aperta.lista === lista ? null : { id, lista });
    setQuante(PASSO);
  };
  const operazioniDi = (id: string) => {
    const n = operazioni?.get(id)?.numero ?? 0;
    return !n ? <span className="text-muted-foreground/60">{id === "none" ? "—" : 0}</span>
      : <Link className="inline-flex items-center gap-1 font-medium text-primary hover:underline" title={t("Apri nel Report")}
        to={"/azienda/attivita?vista=squadra&tab=registro&giorno=" + today + "&persona=" + encodeURIComponent(id)}>{n}<ArrowUpRight aria-hidden className="size-3" /></Link>;
  };

  return <div className="min-w-0 space-y-3">
    <h2 className="sr-only">{t("Persone")}</h2>
    <div className="flex items-center gap-2">
      <div className="relative min-w-0 grow sm:max-w-xs">
        <Search aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" aria-label={t("Cerca una persona")} placeholder={t("Cerca una persona")} value={cerca}
          onChange={e => { setCerca(e.target.value); setAperta(null); }} className="h-9 bg-card pe-9 ps-8 sm:h-8 md:text-xs [&::-webkit-search-cancel-button]:hidden" />
        {cerca && <button type="button" onClick={() => setCerca("")} aria-label={t("Pulisci ricerca")}
          className="tap-compact absolute end-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:text-foreground"><X aria-hidden className="size-3.5" /></button>}
      </div>
      <div className="ms-auto flex shrink-0 items-center gap-2">
        <Button size="sm" variant="outline" className="h-9 gap-1.5 sm:h-8" onClick={() => setFinestra("sistemare")}>
          <TriangleAlert aria-hidden className="size-4" /><span className="max-sm:sr-only">{t("Da sistemare")}</span>
          {problemi > 0 && <span className={cn("rounded-full border px-1.5 text-[11px] font-semibold tabular-nums leading-4", filtroScelto)}>{problemi}</span>}
        </Button>
        {/* Dal telefono si guarda e si interviene: previsioni e regole si preparano al computer. */}
        <Button size="sm" variant="outline" className="h-8 gap-1.5 max-sm:hidden" onClick={() => setFinestra("carico")}><Gauge aria-hidden className="size-4" />{t("Carico di lavoro")}</Button>
        {admin && create && <Button size="sm" variant="outline" className="h-8 gap-1.5 max-sm:hidden" onClick={() => setFinestra("regole")}><Workflow aria-hidden className="size-4" />{t("Regole")}</Button>}
      </div>
    </div>
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full whitespace-nowrap text-center text-sm tabular-nums">
        <thead className="border-b bg-muted text-xs text-muted-foreground max-lg:whitespace-normal [&_th]:px-2 [&_th]:py-2 [&_th]:font-medium">
          <tr>
            <th scope="col" className="sticky start-0 z-10 bg-inherit !px-3 text-start">{t("Persona")}</th>
            {colonne.map(([lista, titolo]) => <th key={lista} scope="col" aria-sort={ordine === lista ? "descending" : undefined} className={cn(suTelefono(lista))}>
              <button type="button" title={t("Ordina per {nome}", { nome: titolo })} onClick={() => setOrdine(ordine === lista ? null : lista)}
                className={cn("tap-compact inline-flex !min-h-0 items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", ordine === lista && "text-foreground")}>
                {titolo}{ordine === lista && <ArrowDown aria-hidden className="size-3" />}</button>
            </th>)}
            {conCarico && <th scope="col" className="max-md:hidden" title={t("Ore ancora da fare nelle attività scadute o che scadono entro 7 giorni")}>{t("Carico 7 giorni")}</th>}
            {operazioni && <th scope="col" className="max-md:hidden">{t("Operazioni oggi")}</th>}
          </tr>
        </thead>
        <tbody className="[&_td]:px-2 [&_td]:py-1.5">
          {visibili.map(g => {
            const chi = nome(g), attiva = aperta?.id === g.id, lista = attiva ? aperta.lista : undefined;
            const righe = lista ? g[lista] : [...g.open, ...g.completed], carico = settimana.get(g.id)!;
            const disponibili = ore[g.id]?.trim();
            return <Fragment key={g.id}>
              <tr className={cn("border-t first:border-t-0", attiva ? "bg-muted/40" : "hover:bg-muted/30")}>
                <td className="!px-3 text-start">
                  <button type="button" aria-expanded={attiva} onClick={() => apri(g.id, attiva ? lista : undefined)}
                    className="flex w-full items-center gap-2 rounded text-start font-medium hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <ChevronRight aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform rtl:rotate-180", attiva && "rotate-90 rtl:rotate-90")} />
                    {g.id !== "none" && <span aria-hidden><Iniziali nome={chi} /></span>}
                    <span className="truncate max-sm:max-w-[9rem]" title={chi}>{chi}</span>
                  </button>
                </td>
                {colonne.map(([chiave, titolo]) => {
                  const n = g[chiave].length;
                  return <td key={chiave} className={cn(suTelefono(chiave))}>
                    {!n ? <span className="text-muted-foreground/60">0</span>
                      : <button type="button" aria-label={`${chi} · ${titolo}: ${n}`} aria-pressed={lista === chiave} onClick={() => apri(g.id, chiave)}
                        className={cn("tap-compact !min-h-7 min-w-9 rounded-md border border-transparent px-2 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          chiave === "overdue" && "font-semibold text-destructive", chiave === "completed" && "font-medium text-emerald-700 dark:text-emerald-400", lista === chiave && filtroScelto)}>{n}</button>}
                  </td>;
                })}
                {conCarico && <td className={cn("max-md:hidden", !!disponibili && carico.ore > +disponibili && "font-semibold text-destructive", !carico.ore && "text-muted-foreground/60")}>
                  {carico.ore ? numero(carico.ore) + " h" : "—"}</td>}
                {operazioni && <td className="max-md:hidden">{operazioniDi(g.id)}</td>}
              </tr>
              {attiva && <tr><td colSpan={larghezza} className="whitespace-normal !p-0 text-start">
                <div className="task-rows divide-y border-y bg-background">
                  {righe.slice(0, quante).map(r => <RigaAttivita key={r.id} row={r} riga={riga} senzaPersona conCommessa commessa={project(r)} />)}
                  {righe.length > quante && <button type="button" onClick={() => setQuante(quante + 50)}
                    className="w-full px-3 py-2 text-start text-xs font-medium text-primary hover:bg-muted/40">{t("Mostra altre {n}", { n: Math.min(righe.length - quante, 50) })}</button>}
                  {create && admin && <button type="button" disabled={busy} onClick={() => create("", g.id === "none" ? undefined : g.id)}
                    className="flex w-full items-center gap-1.5 px-3 py-2 text-start text-xs font-medium text-muted-foreground hover:bg-muted/40 hover:text-foreground"><Plus aria-hidden className="size-3.5" />{t("Nuova attività")}</button>}
                </div>
              </td></tr>}
            </Fragment>;
          })}
          {!ordine && altri.map(([id, p]) => <tr key={id} className="border-t">
            <td className="!px-3 text-start"><span className="flex items-center gap-2 ps-6"><span aria-hidden><Iniziali nome={p.nome} /></span><span className="truncate max-sm:max-w-[9rem]" title={p.nome}>{p.nome}</span></span></td>
            {colonne.map(([chiave]) => <td key={chiave} className={cn("text-muted-foreground/60", suTelefono(chiave))}>0</td>)}
            {conCarico && <td className="text-muted-foreground/60 max-md:hidden">—</td>}
            <td className="max-md:hidden">{operazioniDi(id)}</td>
          </tr>)}
          {!visibili.length && !altri.length && <tr><td colSpan={larghezza} className="!py-8 text-muted-foreground">{t(cerca.trim() ? "Nessuna persona trovata" : "Nessuna attività")}</td></tr>}
        </tbody>
        {!cerca.trim() && gruppi.length > 1 && <tfoot className="border-t bg-muted/20 text-xs font-medium text-muted-foreground [&_td]:px-2 [&_td]:py-2">
          <tr>
            <td className="!px-3 text-start">{t("Totale")}</td>
            {colonne.map(([chiave]) => <td key={chiave} className={cn(suTelefono(chiave))}>{gruppi.reduce((n, g) => n + g[chiave].length, 0)}</td>)}
            {conCarico && <td className="max-md:hidden">{numero([...settimana.values()].reduce((n, c) => n + c.ore, 0))} h</td>}
            {operazioni && <td className="max-md:hidden">{[...operazioni.values()].reduce((n, p) => n + p.numero, 0)}</td>}
          </tr>
        </tfoot>}
      </table>
    </div>
    {registro.isError && <p role="alert" className="flex items-center gap-2 text-xs text-muted-foreground">{t("Operazioni di oggi non disponibili")}
      <button type="button" className="font-medium text-primary hover:underline" onClick={() => void registro.refetch()}>{t("Riprova")}</button></p>}
    <Suspense fallback={null}>
      {finestra === "sistemare" && <DaSistemare {...{ companyId, userId, today, rows, riga, project }} gestione={admin && !!create} chiudi={() => setFinestra(null)} />}
      {finestra === "carico" && <CaricoLavoro {...{ companyId, userId, today, until, rows, project, persona, ore, setOre, substitute }} statuses={riga.statuses} groups={gruppi}
        gestione={admin && !!create} chiudi={() => setFinestra(null)} />}
      {finestra === "regole" && admin && create && <RegoleAttivita {...{ companyId, userId, today, rows, create, canLink, busy }} statuses={riga.statuses} apri={riga.apri} chiudi={() => setFinestra(null)} />}
    </Suspense>
  </div>;
}
