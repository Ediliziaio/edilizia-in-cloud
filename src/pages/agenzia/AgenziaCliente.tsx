/** /agenzia/clienti/:companyId — il report di un cliente coi numeri di adesso: si commenta, si stampa, si salva nello storico. */
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Archive, ChartNoAxesColumn, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { Attesa, CAMPO, Errore } from "@/components/agenzia/comuni";
import { ReportCliente } from "@/components/agenzia/ReportCliente";
import { BarraPeriodo } from "@/components/piu-aziende/BarraPeriodo";
import { useClientiAgenzia } from "@/hooks/agenzia/useAgenzia";
import { useDatiReport, useMarchio, useReportSalvati, useScriviAgenzia } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { nomePeriodo } from "@/lib/agenzia/lavoro";
import { dataBreve, giornoIso, intervalloPeriodo, leggiPeriodo } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

export default function AgenziaCliente() {
  const { companyId = "" } = useParams<{ companyId: string }>();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const periodo = leggiPeriodo(params.get("periodo"));
  const { dal, al } = intervalloPeriodo(periodo);
  const { data, error, isPending, refetch } = useClientiAgenzia(dal, al);
  const clienti = (data ?? []).filter((c) => c.livello === "completo");
  const cliente = clienti.find((c) => c.company_id === companyId);
  const dati = useDatiReport(companyId, dal, al, !!cliente);
  const salvati = useReportSalvati(companyId, !!cliente);
  const { marchio } = useMarchio();
  const { scrivi, inCorso } = useScriviAgenzia();
  // Un commento per cliente e periodo: cambiando cliente non deve finire nel report di un altro.
  const [commenti, setCommenti] = useState<Record<string, string>>({});
  const chiave = `${companyId}|${dal}`;
  // Nel mese in corso la data finale cambia ogni giorno: si riparte dall'ultimo commento salvato per lo stesso periodo.
  const ultimo = (salvati.data ?? []).find((r) => r.company_id === companyId && r.dal === dal && (periodo.endsWith("scorso") ? r.al === al : r.al <= al));
  const commento = commenti[chiave] ?? ultimo?.commento ?? "";
  useSEO({ title: cliente ? `Report ${cliente.nome}` : "Report cliente", noindex: true });

  if (error) return <Errore errore={error} riprova={refetch} />;
  if (isPending) return <Attesa>Caricamento del report…</Attesa>;
  if (!cliente) return <div className="rounded-xl border bg-card p-5 text-sm"><p>Questo report non è disponibile col tuo accesso.</p><Button asChild variant="outline" className="mt-3"><Link to="/agenzia">Tutti i clienti</Link></Button></div>;

  async function salva() {
    const inviato = commento;
    const r = await scrivi<string>("agenzia_report_salva", { p_azienda: companyId, p_dal: dal, p_al: al, p_commento: inviato });
    if (!r.ok) return;
    toast.success(`Report di ${nomePeriodo(dal, al)} salvato`, { action: { label: "Apri", onClick: () => navigate(`/agenzia/report/${r.esito}`) } });
  }
  const daSalvare = commento.trim() !== (ultimo?.commento ?? "").trim();

  return (
    <div className="space-y-4 print:space-y-3 print:px-px">
      <StudioPageHeader title={cliente.nome} icon={ChartNoAxesColumn} description="Report marketing" action={
        <div className="flex flex-wrap gap-2 print:hidden">
          <select aria-label="Cambia cliente" value={companyId} onChange={(e) => navigate(`/agenzia/clienti/${e.target.value}?periodo=${periodo}`)} className={cn(CAMPO, "max-w-56")}>
            {clienti.map((c) => <option key={c.company_id} value={c.company_id}>{c.nome}</option>)}
          </select>
          <Button variant="outline" className="gap-1.5" disabled={!dati.data?.cliente || inCorso} onClick={() => void salva()}><Archive aria-hidden="true" className="size-4" /> {inCorso ? "Salvo…" : "Salva nello storico"}</Button>
          <Button className="gap-1.5" disabled={!dati.data?.cliente} onClick={() => window.print()}><Printer aria-hidden="true" className="size-4" /> Stampa o PDF</Button>
        </div>
      } />
      <div className="print:hidden"><BarraPeriodo periodo={periodo} dal={dal} al={al} onChange={(p) => setParams({ periodo: p }, { replace: true })} /></div>

      <section className="rounded-xl border bg-card p-3 sm:p-4 print:hidden">
        <label htmlFor="report-commento" className="text-sm font-semibold">Commento per il cliente</label>
        <Textarea id="report-commento" rows={3} maxLength={8000} className="mt-2" value={commento} placeholder="Cosa è andato bene, cosa cambiamo il prossimo mese" onChange={(e) => setCommenti((c) => ({ ...c, [chiave]: e.target.value }))} />
        <p className="mt-1 text-xs text-muted-foreground">{daSalvare && commento.trim() ? "Finisce nella stampa. Per ritrovarlo, salva il report nello storico." : ultimo ? `Salvato il ${dataBreve(giornoIso(new Date(ultimo.salvato_il)))}.` : "Finisce in cima al report."}</p>
      </section>

      {dati.isError ? <Errore errore={dati.error} riprova={dati.refetch} /> : !dati.data?.cliente ? <Attesa>Caricamento dei numeri…</Attesa>
        : <ReportCliente dati={dati.data} dal={dal} al={al} marchio={marchio} commento={commento} />}
    </div>
  );
}
