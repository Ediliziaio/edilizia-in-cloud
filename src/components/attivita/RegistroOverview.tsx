import { Fragment, type ReactNode } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { costruisciCsv, scaricaCsv } from "@/lib/csv";
import { serieRegistro, titoloOperazione, type Azione, type Riepilogo } from "@/lib/attivita/registro";
import { cn } from "@/lib/utils";

// Stesse fonti di registro_fonti(). Il riepilogo copre il periodo intero,
// anche quando la cronologia visualizza solo 40 eventi.
const sources = {
  attivita: ["tasks", "tickets", "task_projects", "task_comments", "task_checklist_items", "task_attachments"],
  commerciale: ["marketing_contacts", "marketing_opportunities", "quotes", "appointments"],
  cantieri: ["orders", "order_work_phases", "campo_rapportini", "giornale_lavori", "sal_records", "site_deliveries", "note_cantiere"],
  acquisti: ["suppliers", "purchase_orders", "ddt_ricezione", "goods_receipts", "warehouse_movements", "warehouse_stock"],
  amministrazione: ["invoices", "invoice_payments", "fatture_ricevute", "documenti_fiscali", "scadenze"],
};
const moduleByTable = new Map(Object.entries(sources).flatMap(([area, tables]) =>
  tables.map(table => [table, area] as const)));

type Traduci = ReturnType<typeof useT>;
type Periodo = { summary: Riepilogo; from: string; day: string };

/** Il riepilogo del periodo (e di quello prima, se si confrontano) in un file CSV. */
export function scaricaRiepilogo(t: Traduci, italiano: boolean, areas: Record<string, string>, corrente: Periodo, prima?: Periodo) {
  const righe = [corrente, ...(prima ? [prima] : [])].flatMap(({ summary, from, day }) => summary.flatMap(row => row.operazioni.map(op => ({
    period: from === day ? day : from+" – "+day,
    name: row.persona || t("Nome non disponibile"),
    module: areas[moduleByTable.get(op.tabella) ?? ""] ?? t("Altro"),
    action: titoloOperazione(t, italiano, op),
    count: op.numero,
  }))));
  scaricaCsv(`registro-${corrente.from}-${corrente.day}.csv`, costruisciCsv(righe, [
    {label:t("Periodo"), valore:r=>r.period},
    {label:t("Persona"), valore:r=>r.name.trimStart()},
    {label:t("Modulo"), valore:r=>r.module},
    {label:t("Operazione"), valore:r=>r.action},
    {label:t("Operazioni"), valore:r=>r.count},
  ]));
}

export default function RegistroOverview({ previous, summary, areas, area, person, onArea, onPerson, children }: {
  previous?: Periodo;
  summary: Riepilogo;
  areas: Record<string, string>;
  area: string;
  person: string;
  onArea: (id: string) => void;
  onPerson: (id: string, name: string) => void;
  /** L'andamento, sulla stessa riga dei due riepiloghi. */
  children?: ReactNode;
}) {
  const t = useT();
  type Counts = Record<Azione, number>;
  const blank = (): Counts => ({ insert: 0, update: 0, delete: 0 });
  function aggregate(summary: Riepilogo) {
    const totals = new Map<string, Counts>();
    const people = summary.map(row => {
      let count = 0;
      const breakdown = blank();
      for (const op of row.operazioni) {
        const key = moduleByTable.get(op.tabella) ?? "other";
        const bucket = totals.get(key) ?? blank();
        bucket[op.azione] += op.numero;
        totals.set(key, bucket);
        breakdown[op.azione] += op.numero;
        count += op.numero;
      }
      return { id: row.user_id, name: row.persona || t("Nome non disponibile"), count, breakdown };
    }).sort((a,b) => b.count - a.count || a.name.localeCompare(b.name));
    const modules = Array.from(totals, ([id,breakdown]) => ({id, breakdown, count:breakdown.insert+breakdown.update+breakdown.delete, name: areas[id] ?? t("Altro")}))
      .sort((a,b) => b.count - a.count);
    return { modules, people };
  }
  const { modules, people } = aggregate(summary);
  const before = previous && aggregate(previous.summary);
  function bars(title: string, rows: typeof people, byArea: boolean) {
    const old = before && (byArea ? before.modules : before.people);
    const counts = new Map(old?.map(row => [row.id, row.count]));
    const ids = new Set(rows.map(row => row.id));
    const all = rows.concat((old ?? []).filter(row => !ids.has(row.id))
      .map(row => ({ ...row, count: 0, breakdown: blank() })));
    // Una voce sola ripeterebbe il totale scritto sopra.
    if (all.length < 2) return null;
    return <section aria-label={title} className="min-w-0">
      <h4 className="text-xs font-semibold text-muted-foreground">{title} · {all.length}</h4>
      <div className="mt-1 max-h-36 overflow-y-auto">
        {all.map(({id,name,count,breakdown})=>{
          const prior = counts.get(id) ?? 0;
          const delta = count - prior;
          const change = (delta > 0 ? "+" : "") + delta;
          const selected = id === (byArea ? area : person);
          return <button type="button" key={id} aria-label={name+" "+count+(before ? " · "+t("Periodo precedente")+" "+prior+" · "+t("Variazione")+" "+change : "")} aria-pressed={selected}
            disabled={byArea && !areas[id]} title={name+" · "+serieRegistro.map(s=>t(s.nome)+" "+breakdown[s.azione]).join(" · ")}
            onClick={()=>byArea ? onArea(selected ? "" : id) : onPerson(selected ? "" : id, selected ? "" : name)}
            className="grid h-7 !min-h-0 w-full grid-cols-[minmax(0,1.2fr)_1fr_auto] items-center gap-2.5 rounded-md px-1.5 text-start text-[13px] hover:bg-muted aria-pressed:bg-orange-50 aria-pressed:text-primary">
            <span className="truncate">{name}</span>
            <span aria-hidden className="flex h-1.5 gap-px overflow-hidden rounded-full bg-muted">
              {serieRegistro.map(s => breakdown[s.azione] > 0 && <span key={s.azione} className={cn("min-w-[2px]", s.fondo)}
                style={{width:100*breakdown[s.azione]/Math.max(1,rows[0]?.count ?? 0)+"%"}}/>)}
            </span>
            <span className="flex items-baseline justify-end gap-1.5 tabular-nums">
              {before && <span className="text-xs text-muted-foreground">{t("prima")} {prior}</span>}
              <strong className="min-w-6 text-end">{count}</strong>
            </span>
          </button>;
        })}
      </div>
    </section>;
  }
  const liste = [bars(t("Moduli"), modules, true), bars(t("Persone"), people, false)].filter(Boolean);
  if (!liste.length && !children) return null;
  return <div className="hidden border-b px-4 py-3 sm:block">
    <div className={cn("grid gap-x-8 gap-y-4", children && liste.length === 2 ? "md:grid-cols-2 xl:grid-cols-[1.3fr_1fr_1fr] [&>:first-child]:md:max-xl:col-span-2"
      : children && !liste.length ? "" : liste.length + (children ? 1 : 0) === 2 ? "md:grid-cols-2" : "")}>
      {children}
      {liste.map((lista, i) => <Fragment key={i}>{lista}</Fragment>)}
    </div>
  </div>;
}
