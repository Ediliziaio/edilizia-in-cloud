import { Consegna } from "@/components/portali/Condivisione";
/** /agenzia/report/:reportId — un report dello storico: i numeri sono fermi al giorno in cui è stato salvato. */
import { useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { INTESTAZIONI_REPORT, righeReportCsv } from "@/lib/agenzia/reportCsv";
import { creaCsv } from "@/lib/periodoReport";
import { Esporta, Attesa, Errore, Testata } from "@/components/agenzia/comuni";
import { ReportCliente } from "@/components/agenzia/ReportCliente";
import { useIoAgenzia, useMarchio, useReportSalvato, useScriviAgenzia } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { nomePeriodo } from "@/lib/agenzia/lavoro";
import { formatDateTime } from "@/lib/formatters";

export default function AgenziaReportSalvato() {
  const { search } = useLocation();
  const { reportId = "" } = useParams<{ reportId: string }>();
  const { data: r, error, isPending, refetch } = useReportSalvato(reportId);
  const { marchio } = useMarchio();
  const io = useIoAgenzia();
  const { scrivi, inCorso } = useScriviAgenzia();
  const [testi, setTesti] = useState<Record<string, string>>({});
  useSEO({ title: r ? `Report ${r.dati.cliente.nome}` : "Report salvato", noindex: true });
  if (error) return <Errore errore={error} riprova={refetch} />;
  if (isPending) return <Attesa>Caricamento del report…</Attesa>;
  if (!r) return <div className="rounded-xl border bg-card p-5 text-sm"><p>Questo report non c’è più.</p><Button asChild variant="outline" className="mt-3"><Link to={`/agenzia/report${search}`}>Tutti i report</Link></Button></div>;
  const commento = testi[r.id] ?? r.commento;
  return (
    <div className="space-y-4 print:space-y-3 print:px-px">
      <div className="space-y-1 print:hidden"><Testata titolo={r.dati.cliente.nome} azioni={<><Button asChild size="sm" variant="outline" className={BOTTONE_SECONDARIO}><Link to={`/agenzia/report${search}`}>Tutti i report</Link></Button>
          <Esporta onClick={() => scaricaCsv(`report-${r.dati.cliente.nome.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${r.dal}-${r.al}.csv`, creaCsv(INTESTAZIONI_REPORT, righeReportCsv(r.dati)))} /></>}
        nuovo={<Button size="sm" className={BOTTONE_NUOVO} onClick={() => window.print()}><Printer aria-hidden="true" className="size-3.5" /> Stampa o PDF</Button>} />
        <p className="text-sm text-muted-foreground">{nomePeriodo(r.dal, r.al)}, numeri fermi al {formatDateTime(r.salvato_il)}</p></div>
      <section className="rounded-xl border bg-card p-3 sm:p-4 print:hidden">
        <label htmlFor="commento-salvato" className="text-sm font-semibold">Commento per il cliente</label>
        <Textarea id="commento-salvato" rows={3} maxLength={8000} className="mt-2" value={commento} onChange={(e) => setTesti((t) => ({ ...t, [r.id]: e.target.value }))} />
        <Button size="sm" className="mt-2" disabled={inCorso || commento.trim() === r.commento} onClick={async () => { if ((await scrivi("agenzia_report_commenta", { p_id: r.id, p_commento: commento })).ok) toast.success("Commento salvato"); }}>{inCorso ? "Salvo…" : "Salva commento"}</Button>
      </section>
      {io.data?.ruolo === "titolare" && <Consegna key={r.id} r={r} modificato={commento !== r.commento} />}
      <ReportCliente dati={r.dati} dal={r.dal} al={r.al} marchio={marchio} commento={commento} />
    </div>
  );
}
