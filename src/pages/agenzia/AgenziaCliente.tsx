import { Mensile } from "@/components/portali/Mensile";
import { Lettura, Annota } from "@/components/portali/Lettura";
import { marketing } from "@/lib/portali/lettura";
/** /agenzia/clienti/:companyId — il report di un cliente coi numeri di adesso: si commenta, si stampa, si salva nello storico. */
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Archive, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Attesa, Errore, Esporta, Periodo, Testata } from "@/components/agenzia/comuni";
import { scaricaCsv } from "@/components/shared/import-wizard/scaricaRighe";
import { INTESTAZIONI_REPORT, righeReportCsv } from "@/lib/agenzia/reportCsv";
import { ReportCliente } from "@/components/agenzia/ReportCliente";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { useClientiAgenzia, useStoricoCliente } from "@/hooks/agenzia/useAgenzia";
import { confrontoStorico, giorniFra, periodiPrecedenti, periodoIntero, valoriDa } from "@/lib/agenzia/storico";
import { useDatiReport, useMarchio, useReportSalvati, useScriviAgenzia, useSpesaGiorni } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { nomePeriodo } from "@/lib/agenzia/lavoro";
import { creaCsv, dataBreve, giornoIso } from "@/lib/periodoReport";
import { PERIODI_REPORT, intervalloReport, leggiPeriodoReport, periodoChiuso, tipoPeriodoReport } from "@/lib/agenzia/periodo";

export default function AgenziaCliente() {
  const { companyId = "" } = useParams<{ companyId: string }>();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const periodo = leggiPeriodoReport(params.get("periodo"));
  const { dal, al } = intervalloReport(periodo);
  const { data, error, isPending, refetch } = useClientiAgenzia(dal, al);
  const clienti = (data ?? []).filter((c) => c.livello === "completo");
  const cliente = clienti.find((c) => c.company_id === companyId);
  const dati = useDatiReport(companyId, dal, al, !!cliente);
  const spesaGiorni = useSpesaGiorni(companyId, dal, al, cliente?.livello === "completo");
  const salvati = useReportSalvati(companyId, !!cliente);
  const precedenti = useMemo(() => periodiPrecedenti(periodo, dal), [periodo, dal]);
  const storicoLetto = useStoricoCliente(cliente ? companyId : "", precedenti);
  // Senza i tre periodi completi non c'è un «solito»: meglio niente che una media su un pezzo.
  const prima = storicoLetto.periodi.flatMap((p) => (p.cliente ? [{ valori: valoriDa(p.cliente), giorni: giorniFra(p.dal, p.al) }] : []));
  const storico = cliente && storicoLetto.pronto && prima.length === 3 ? {
    righe: confrontoStorico(valoriDa(cliente), giorniFra(dal, al), prima),
    inCorso: !periodoIntero(dal, al, periodo), unita: periodo.startsWith("settimana") ? "settimane" as const : "mesi" as const,
  } : null;
  const { marchio } = useMarchio();
  const { scrivi, inCorso } = useScriviAgenzia();
  // Un commento per cliente e periodo: cambiando cliente non deve finire nel report di un altro.
  const [commenti, setCommenti] = useState<Record<string, string>>({});
  const chiave = `${companyId}|${dal}`;
  // Nel mese in corso la data finale cambia ogni giorno: si riparte dall'ultimo commento salvato per lo stesso periodo.
  const ultimo = (salvati.data ?? []).find((r) => r.company_id === companyId && r.dal === dal && (periodoChiuso(periodo) ? r.al === al : r.al <= al));
  const commento = commenti[chiave] ?? ultimo?.commento ?? "";
  useSEO({ title: cliente ? `Report ${cliente.nome}` : "Report cliente", noindex: true });

  if (error) return <Errore errore={error} riprova={refetch} />;
  if (isPending) return <Attesa>Caricamento del report…</Attesa>;
  if (!cliente) return <div className="rounded-xl border bg-card p-5 text-sm"><p>Questo report non è disponibile col tuo accesso.</p><Button asChild variant="outline" className="mt-3"><Link to="/agenzia">Tutti i clienti</Link></Button></div>;

  async function salva() {
    const inviato = commento;
    const base = { p_azienda: companyId, p_dal: dal, p_al: al, p_commento: inviato };
    // Col periodo il mese in corso resta un report solo; il database di prima non lo conosce.
    const r = await scrivi<string>("agenzia_report_salva", { ...base, p_periodo: tipoPeriodoReport(periodo) }, base);
    if (!r.ok) return;
    toast.success(`Report di ${nomePeriodo(dal, al)} salvato`, { action: { label: "Apri", onClick: () => navigate(`/agenzia/report/${r.esito}`) } });
  }
  const aggiungi = (testo:string) => setCommenti(c=>({...c,[chiave]:[c[chiave] ?? ultimo?.commento,testo].filter(Boolean).join("\n")}));
  const daSalvare = commento.trim() !== (ultimo?.commento ?? "").trim();

  return (
    <div className="space-y-3 lg:space-y-4 print:space-y-3 print:px-px">
      <div className="space-y-3 print:hidden">
        <Testata titolo={cliente.nome} azioni={<><Esporta disabled={!dati.data?.cliente} onClick={() => dati.data && scaricaCsv(`report-${cliente.nome.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${dal}-${al}.csv`, creaCsv(INTESTAZIONI_REPORT, righeReportCsv(dati.data)))} /><Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={!dati.data?.cliente || inCorso} onClick={() => void salva()}><Archive aria-hidden="true" /> {inCorso ? "Salvo…" : "Salva nello storico"}</Button></>}
          nuovo={<Button size="sm" className={BOTTONE_NUOVO} disabled={!dati.data?.cliente} onClick={() => window.print()}><Printer aria-hidden="true" className="size-3.5" /> Stampa o PDF</Button>} />
        <div className="flex flex-wrap items-center gap-2"><Periodo voci={PERIODI_REPORT} periodo={periodo} dal={dal} al={al} onChange={(p) => setParams({ periodo: p }, { replace: true })} /></div>
      </div>

      <section className="rounded-xl border bg-card p-3 sm:p-4 print:hidden">
        {dati.data?.cliente && <Lettura key={chiave} righe={marketing(dati.data)} spazio={7999-commento.length} aggiungi={aggiungi} />}
        <label htmlFor="report-commento" className="text-sm font-semibold">Commento per il cliente</label>
        <Textarea id="report-commento" rows={3} maxLength={8000} className="mt-2" value={commento} placeholder="Cosa è andato bene, cosa cambiamo il prossimo mese" onChange={(e) => setCommenti((c) => ({ ...c, [chiave]: e.target.value }))} />
        <p className="mt-1 text-xs text-muted-foreground">{daSalvare && commento.trim() ? "Finisce nella stampa. Per ritrovarlo, salva il report nello storico." : ultimo ? `Salvato il ${dataBreve(giornoIso(new Date(ultimo.salvato_il)))}.` : "Finisce in cima al report."}</p>
        <Mensile key={companyId} azienda={companyId} />
        <Annota key={chiave+al} dal={dal} al={al} aggiungi={aggiungi} spazio={7999-commento.length} />
      </section>

      {dati.isError ? <Errore errore={dati.error} riprova={dati.refetch} /> : !dati.data?.cliente ? <Attesa>Caricamento dei numeri…</Attesa>
        : <ReportCliente dati={dati.data} dal={dal} al={al} marchio={marchio} commento={commento} storico={storico} spesaGiorni={spesaGiorni.data ?? null} />}
    </div>
  );
}
