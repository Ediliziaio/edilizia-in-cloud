import { Download } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { costruisciCsv, scaricaCsv } from "@/lib/csv";
import { voceDaAzione } from "@/lib/users/logAttivitaUtente";
import { Button } from "@/components/ui/button";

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

type Summary = {
  user_id: string;
  persona?: string | null;
  operazioni: { tabella: string; azione: "insert" | "update" | "delete"; numero: number }[];
};

export default function RegistroOverview({ previous, summary, areas, from, day, area, person, onArea, onPerson }: {
  previous?: { summary: Summary[]; from: string; day: string };
  summary: Summary[];
  areas: Record<string, string>;
  from: string;
  day: string;
  area: string;
  person: string;
  onArea: (id: string) => void;
  onPerson: (id: string, name: string) => void;
}) {
  const t = useT();
  type Counts = Record<"insert"|"update"|"delete", number>;
  const blank = (): Counts => ({ insert: 0, update: 0, delete: 0 });
  const series = [
    ["insert", t("Creazioni"), "bg-teal-600"],
    ["update", t("Modifiche"), "bg-amber-500"],
    ["delete", t("Eliminazioni"), "bg-rose-500"],
  ] as const;
  function aggregate(summary: Summary[]) {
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
  const exportSummary = () => {
    const exportRows = ({ summary, from, day }: { summary: Summary[]; from: string; day: string }) => summary.flatMap(row => row.operazioni.map(op => ({
      period: from === day ? day : from+" – "+day,
      name: row.persona || t("Nome non disponibile"),
      module: areas[moduleByTable.get(op.tabella) ?? ""] ?? t("Altro"),
      action: t(voceDaAzione({...op, id:row.user_id, created_at:day}).titolo),
      count: op.numero,
    })));
    const rows = exportRows({ summary, from, day });
    if (previous) rows.push(...exportRows(previous));
    scaricaCsv(`registro-${from}-${day}.csv`, costruisciCsv(rows, [
      {label:t("Periodo"), valore:r=>r.period},
      {label:t("Persona"), valore:r=>r.name.trimStart()},
      {label:t("Modulo"), valore:r=>r.module},
      {label:t("Operazione"), valore:r=>r.action},
      {label:t("Operazioni"), valore:r=>r.count},
    ]));
  };
  function bars(title: string, rows: typeof people, byArea: boolean) {
    const old = before && (byArea ? before.modules : before.people);
    const counts = new Map(old?.map(row => [row.id, row.count]));
    const ids = new Set(rows.map(row => row.id));
    const all = rows.concat((old ?? []).filter(row => !ids.has(row.id))
      .map(row => ({ ...row, count: 0, breakdown: blank() })));
    return <section aria-label={title} className="min-w-0">
      <h4 className="mb-1 text-xs font-semibold text-muted-foreground">{title} · {all.length}
        {before && <span className="float-end">{t("Periodo precedente")} → {t("Periodo")} · {t("Variazione")}</span>}
      </h4>
      <div className="max-h-48 overflow-y-auto">
        {all.map(({id,name,count,breakdown})=>{
          const prior = counts.get(id) ?? 0;
          const delta = count - prior;
          const change = (delta > 0 ? "+" : "") + delta;
          const selected = id === (byArea ? area : person);
          return <button type="button" key={id} aria-label={name+" "+count+(before ? " · "+t("Periodo precedente")+" "+prior+" · "+t("Variazione")+" "+change : "")} aria-pressed={selected}
            disabled={byArea && !areas[id]} title={name+" · "+series.map(([key,label])=>label+" "+breakdown[key]).join(" · ")}
            onClick={()=>byArea ? onArea(selected ? "" : id) : onPerson(selected ? "" : id, selected ? "" : name)}
            className="grid min-h-9 w-full grid-cols-[minmax(0,1.3fr)_1fr_auto] items-center gap-3 rounded-md px-2 text-start text-sm hover:bg-muted aria-pressed:bg-primary/5 aria-pressed:text-primary">
            <span className="truncate">{name}</span>
            <span aria-hidden className="flex h-2 overflow-hidden rounded-full bg-muted">
              {series.map(([key,,tone]) => <span key={key} className={tone}
                style={{width:100*breakdown[key]/Math.max(1,rows[0]?.count ?? 0)+"%"}}/>)}
            </span>
            <span className="flex items-center justify-end gap-1 tabular-nums">
              {before && <span className="text-xs text-muted-foreground">{prior} →</span>}
              <strong className="min-w-5 text-end">{count}</strong>
              {before && <span className="min-w-10 rounded bg-muted px-1 text-center text-xs">{change}</span>}
            </span>
          </button>;
        })}
      </div>
    </section>;
  }
  return <div className="border-b px-4 py-3">
    <div className="grid gap-5 md:grid-cols-2">
      {bars(t("Moduli"), modules, true)}
      {bars(t("Persone"), people, false)}
    </div>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {series.map(([key,label,tone])=><span key={key} className="flex items-center gap-1"><span className={"size-2 rounded-full "+tone}/>{label}</span>)}
      </div>
      <Button variant="outline" size="sm" onClick={exportSummary}>
        <Download className="me-2 size-4"/>{t("Esporta CSV")}
      </Button>
    </div>
  </div>;
}
