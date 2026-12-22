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

export default function RegistroOverview({ summary, areas, from, day, area, person, onArea, onPerson }: {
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
  const totals = new Map<string, number>();
  const people = summary.map(row => {
    let count = 0;
    for (const op of row.operazioni) {
      const key = moduleByTable.get(op.tabella) ?? "other";
      totals.set(key, (totals.get(key) ?? 0) + op.numero);
      count += op.numero;
    }
    return { id: row.user_id, name: row.persona || t("Nome non disponibile"), count };
  }).sort((a,b) => b.count - a.count || a.name.localeCompare(b.name));
  const modules = Array.from(totals, ([id,count]) => ({id, count, name: areas[id] ?? t("Altro")}))
    .sort((a,b) => b.count - a.count);
  const exportSummary = () => {
    const rows = summary.flatMap(row => row.operazioni.map(op => ({
      name: row.persona || t("Nome non disponibile"),
      module: areas[moduleByTable.get(op.tabella) ?? ""] ?? t("Altro"),
      action: t(voceDaAzione({...op, id:row.user_id, created_at:day}).titolo),
      count: op.numero,
    })));
    scaricaCsv(`registro-${from}-${day}.csv`, costruisciCsv(rows, [
      {label:t("Periodo"), valore:()=>from === day ? day : from+" – "+day},
      {label:t("Persona"), valore:r=>r.name.trimStart()},
      {label:t("Modulo"), valore:r=>r.module},
      {label:t("Operazione"), valore:r=>r.action},
      {label:t("Operazioni"), valore:r=>r.count},
    ]));
  };
  function bars(title: string, rows: typeof people, byArea: boolean) {
    return <section aria-label={title} className="min-w-0">
      <h4 className="mb-1 text-xs font-semibold text-muted-foreground">{title} · {rows.length}</h4>
      <div className="max-h-48 overflow-y-auto">
        {rows.map(({id,name,count})=>{
          const selected = id === (byArea ? area : person);
          return <button type="button" key={id} aria-label={name+" "+count} aria-pressed={selected}
            disabled={byArea && !areas[id]} title={name}
            onClick={()=>byArea ? onArea(selected ? "" : id) : onPerson(selected ? "" : id, selected ? "" : name)}
            className="grid min-h-9 w-full grid-cols-[minmax(0,1.3fr)_1fr_auto] items-center gap-3 rounded-md px-2 text-start text-sm hover:bg-muted aria-pressed:bg-primary/5 aria-pressed:text-primary">
            <span className="truncate">{name}</span>
            <span aria-hidden className="overflow-hidden rounded-full bg-muted">
              <span className={byArea ? "block h-1.5 bg-primary" : "block h-1.5 bg-teal-600"}
                style={{width:100*count/Math.max(1,rows[0].count)+"%"}}/>
            </span>
            <strong className="min-w-8 text-end tabular-nums">{count}</strong>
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
    <div className="mt-2 flex justify-end">
      <Button variant="outline" size="sm" onClick={exportSummary}>
        <Download className="me-2 size-4"/>{t("Esporta CSV")}
      </Button>
    </div>
  </div>;
}
