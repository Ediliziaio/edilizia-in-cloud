/** /agenzia/report/:reportId — un report dello storico: i numeri sono fermi al giorno in cui è stato salvato. */
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FileText, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { Attesa, Errore } from "@/components/agenzia/comuni";
import { ReportCliente } from "@/components/agenzia/ReportCliente";
import { useMarchio, useReportSalvato, useScriviAgenzia } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { nomePeriodo } from "@/lib/agenzia/lavoro";
import { formatDateTime } from "@/lib/formatters";

export default function AgenziaReportSalvato() {
  const { reportId = "" } = useParams<{ reportId: string }>();
  const { data: r, error, isPending, refetch } = useReportSalvato(reportId);
  const { marchio } = useMarchio();
  const { scrivi, inCorso } = useScriviAgenzia();
  const [testi, setTesti] = useState<Record<string, string>>({});
  useSEO({ title: r ? `Report ${r.dati.cliente.nome}` : "Report salvato", noindex: true });
  if (error) return <Errore errore={error} riprova={refetch} />;
  if (isPending) return <Attesa>Caricamento del report…</Attesa>;
  if (!r) return <div className="rounded-xl border bg-card p-5 text-sm"><p>Questo report non c’è più.</p><Button asChild variant="outline" className="mt-3"><Link to="/agenzia/report">Tutti i report</Link></Button></div>;
  const commento = testi[r.id] ?? r.commento;
  return (
    <div className="space-y-4 print:space-y-3 print:px-px">
      <StudioPageHeader title={r.dati.cliente.nome} icon={FileText} description={`${nomePeriodo(r.dal, r.al)}, numeri fermi al ${formatDateTime(r.salvato_il)}`} action={
        <div className="flex flex-wrap gap-2 print:hidden"><Button asChild variant="outline"><Link to="/agenzia/report">Tutti i report</Link></Button><Button className="gap-1.5" onClick={() => window.print()}><Printer aria-hidden="true" className="size-4" /> Stampa o PDF</Button></div>} />
      <section className="rounded-xl border bg-card p-3 sm:p-4 print:hidden">
        <label htmlFor="commento-salvato" className="text-sm font-semibold">Commento per il cliente</label>
        <Textarea id="commento-salvato" rows={3} maxLength={8000} className="mt-2" value={commento} onChange={(e) => setTesti((t) => ({ ...t, [r.id]: e.target.value }))} />
        <Button size="sm" className="mt-2" disabled={inCorso || commento.trim() === r.commento} onClick={async () => { if ((await scrivi("agenzia_report_commenta", { p_id: r.id, p_commento: commento })).ok) toast.success("Commento salvato"); }}>{inCorso ? "Salvo…" : "Salva commento"}</Button>
      </section>
      <ReportCliente dati={r.dati} dal={r.dal} al={r.al} marchio={marchio} commento={commento} />
    </div>
  );
}
