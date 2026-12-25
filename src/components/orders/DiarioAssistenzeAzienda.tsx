import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Search, Wrench } from "lucide-react";
import { BarraElenco, RICERCA_ELENCO } from "./BarraElenco";
import { DocumentiVuoti } from "./DocumentiVuoti";
import { TestataScheda } from "./TestataScheda";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { usePeriodoDocumenti } from "@/hooks/usePeriodoDocumenti";
import { ScriviRendicontoScegliCommessa } from "./ScriviRendicontoScegliCommessa";
import { ScriviRapportiniScegliCommessa } from "./ScriviRapportiniScegliCommessa";
import { RendicontoAssistenza } from "@/components/tickets/RendicontoAssistenza";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface DocumentoAssistenza {
  id: string; ticket_id: string; data?: string; data_intervento?: string;
  descrizione?: string | null; note?: string; numero?: number | null; stato?: string | null;
}
interface Q extends PromiseLike<{ data: DocumentoAssistenza[] | null; error: unknown }> {
  eq: (c: string, v: string) => Q;
  order: (c: string, options: { ascending: boolean }) => Q;
  range: (da: number, a: number) => Q;
}
const db = supabase as unknown as { from: (table: string) => { select: (columns: string) => Q } };

/** I documenti autonomi dell'assistenza restano raggiungibili anche dalla sezione generale. */
export function DiarioAssistenzeAzienda({ rendiconti, manutenzioni = false }: { rendiconti: boolean; manutenzioni?: boolean }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const p = usePermissions();
  const { intervallo, comando, mesePrima, tuttiIPeriodi } = usePeriodoDocumenti();
  const [cerca, setCerca] = useState("");
  const [aperto, setAperto] = useState<{ id: string; subject: string; impianto_id: string | null } | null>(null);
  const [daRapportini, setDaRapportini] = useState(false);
  const [salvataggio, setSalvataggio] = useState(false);
  const lettura = useQuery({
    queryKey: [rendiconti ? "rendiconti-assistenza-azienda" : "rapportini-assistenza-azienda", effectiveCompany?.id, manutenzioni],
    enabled: !!effectiveCompany?.id && p.canViewTickets && (!manutenzioni || p.canViewManutenzione) && (!rendiconti || p.canViewCosts),
    queryFn: async () => {
      const righe: DocumentoAssistenza[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await db.from(rendiconti ? "rendiconti_assistenza" : "rapportini_intervento")
          .select(rendiconti ? "id,ticket_id,data,note" : "id,ticket_id,data_intervento,descrizione,numero,stato")
          .eq("company_id", effectiveCompany!.id).order(rendiconti ? "data" : "data_intervento", { ascending: false }).order("id", { ascending: true }).range(offset, offset + 499);
        if (error) throw error;
        righe.push(...(data ?? []));
        if ((data?.length ?? 0) < 500) break;
      }
      const ids = [...new Set(righe.map((r) => r.ticket_id).filter(Boolean))];
      const tickets = new Map<string, { id: string; subject: string; impianto_id: string | null }>();
      for (let offset = 0; offset < ids.length; offset += 100) {
        const { data, error } = await supabase.from("tickets").select("id,subject,impianto_id").eq("company_id", effectiveCompany!.id).in("id", ids.slice(offset, offset + 100));
        if (error) throw error;
        for (const ticket of data ?? []) if (!!ticket.impianto_id === manutenzioni) tickets.set(ticket.id, ticket);
      }
      return righe.flatMap((r) => { const ticket = tickets.get(r.ticket_id); return ticket ? [{ ...r, ticket }] : []; });
    },
  });
  const giornoDi = (r: DocumentoAssistenza) => (r.data ?? r.data_intervento ?? "").slice(0, 10);
  // Lo stesso periodo di Rapportini e Rendiconti: i documenti sono già tutti letti, qui si scelgono i giorni.
  const delPeriodo = !intervallo ? [] : (lettura.data ?? []).filter((r) => (!intervallo.da || giornoDi(r) >= intervallo.da) && (!intervallo.a || giornoDi(r) <= intervallo.a));
  const righe = delPeriodo.filter((r) => [r.ticket.subject, r.descrizione, r.note, String(r.numero ?? "")].join(" ").toLocaleLowerCase("it").includes(cerca.trim().toLocaleLowerCase("it")));
  return <div className="space-y-3">
    <TestataScheda titolo={manutenzioni ? rendiconti ? t("Rendiconti manutenzioni") : t("Rapportini manutenzioni") : rendiconti ? t("Rendiconti assistenze") : t("Rapportini assistenze")} nuovo={p.canEditOrders && p.canEditTickets ? rendiconti
      ? <ScriviRendicontoScegliCommessa contestoIniziale={manutenzioni ? "manutenzione" : "assistenza"} daRapportini={daRapportini} onDaRapportiniChange={setDaRapportini} />
      : <ScriviRapportiniScegliCommessa contestoIniziale={manutenzioni ? "manutenzione" : "assistenza"} /> : undefined} />
    <OperationalSummary compatto fascia label={rendiconti ? t("Rendiconti") : t("Rapportini")} title={rendiconti ? t("Rendiconti") : t("Rapportini")} icon={Wrench} destra={comando}>
      {lettura.data && intervallo && <>
        <OperationalSummaryMetric label={rendiconti ? t("Rendiconti") : t("Rapportini")} value={righe.length} />
        <OperationalSummaryMetric label={manutenzioni ? t("Manutenzioni") : t("Assistenze")} value={new Set(righe.map((r) => r.ticket_id)).size} />
      </>}
    </OperationalSummary>
    <BarraElenco label={t("Filtri")}>
      <div className={RICERCA_ELENCO}>
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <Input className="h-8 w-full pl-8 text-xs max-sm:h-10" aria-label={manutenzioni ? t("Cerca nei documenti delle manutenzioni") : t("Cerca nei documenti delle assistenze")} placeholder={manutenzioni ? t("Cerca nei documenti delle manutenzioni") : t("Cerca nei documenti delle assistenze")} value={cerca} onChange={(e) => setCerca(e.target.value)} />
      </div>
    </BarraElenco>
    {!intervallo ? <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{t("Scegli una data iniziale e una finale valide. La data finale deve essere uguale o successiva a quella iniziale.")}</p>
      : lettura.isLoading ? <Skeleton className="h-64 w-full rounded-xl" /> : lettura.isError ? <div role="alert" className="rounded-lg border p-4">{t("Documenti non caricati.")} <Button variant="link" onClick={() => void lettura.refetch()}>{t("Riprova")}</Button></div>
      : !righe.length ? <DocumentiVuoti icona={Wrench} mesePrima={delPeriodo.length ? null : mesePrima} tuttiIPeriodi={delPeriodo.length ? null : tuttiIPeriodi}>{manutenzioni ? t("Nessun documento di manutenzione trovato.") : t("Nessun documento di assistenza trovato.")}</DocumentiVuoti>
      : <ul className="divide-y rounded-xl border bg-background">{righe.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="min-w-0 break-words"><p className="font-medium">{r.ticket.subject}</p><p className="text-sm text-muted-foreground">{giornoDi(r).split("-").reverse().join("/")}{r.numero != null ? ` · n. ${r.numero}` : ""} · {r.stato ?? t("Bozza")}</p>{r.descrizione && <p className="line-clamp-2 text-sm">{r.descrizione}</p>}</div>
        {rendiconti ? <Button variant="outline" size="sm" onClick={() => setAperto(r.ticket)}>{t("Apri rendiconto")}</Button>
          : <Button asChild variant="outline" size="sm"><Link to={manutenzioni ? `/azienda/manutenzione/impianto/${r.ticket.impianto_id}?scheda=lavoro&vista_lavoro=rapportini` : `/azienda/assistenza/${r.ticket_id}?scheda=lavoro&vista_lavoro=rapportini`}>{manutenzioni ? t("Apri manutenzione") : t("Apri assistenza")}</Link></Button>}
      </li>)}</ul>}
    <Dialog open={!!aperto} onOpenChange={(v) => { if (!v && !salvataggio) setAperto(null); }}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl" onInteractOutside={(e) => { if (salvataggio) e.preventDefault(); }} onEscapeKeyDown={(e) => { if (salvataggio) e.preventDefault(); }}>
      <DialogHeader><DialogTitle>{manutenzioni ? t("Rendiconto manutenzione") : t("Rendiconto assistenza")}</DialogTitle><DialogDescription>{aperto?.subject}</DialogDescription></DialogHeader>
      {aperto && effectiveCompany?.id && <RendicontoAssistenza ticketId={aperto.id} companyId={effectiveCompany.id} titolo={aperto.subject} canEdit={p.canEditTickets && p.canViewCosts} onPendingChange={setSalvataggio} />}
    </DialogContent></Dialog>
  </div>;
}
