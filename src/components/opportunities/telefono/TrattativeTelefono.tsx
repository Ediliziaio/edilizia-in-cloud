/**
 * Le trattative sul telefono: le fasi in fila, una sotto l'altra le schede, e quello che serve toccando la riga.
 * «Da seguire» sono le aperte con la prossima azione oggi o in ritardo. Lo spostamento vero lo fa OpportunityListView.
 */
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowRightLeft, CalendarPlus, Check, ChevronDown, ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Schermata, RIGA, RIGA_SCELTA, TITOLETTO } from "@/components/programmazione/telefono/Schermata";
import { TastiPersona, TastoAzione, TastoChiama } from "@/components/shared/ContattoTelefono";
import { DealHealthBadge } from "@/components/opportunities/DealHealthBadge";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { enrichPage, filtroSoloMiei } from "@/hooks/useOpportunitiesData";
import { supabase } from "@/integrations/supabase/client";
import { commercialValueVisible } from "@/lib/commercial/access";
import { linkNaviga, quandoAzione, titoloTrattativa } from "@/lib/crm/telefono";
import { formatCount } from "@/lib/formatters";
import { oggiRoma } from "@/lib/opportunitaAgenda";
import { queryKeys } from "@/lib/queryKeys";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { STATUS_MAP } from "@/types/opportunities";
import { cn } from "@/lib/utils";

/** Quante se ne leggono: di più in un giorno non si seguono, e il numero vero lo dice comunque il conteggio. */
const MASSIMO = 100;
const dataBreve = (g: string) => new Date(`${g.slice(0, 10)}T12:00:00Z`).toLocaleDateString(intlCampo(), { day: "numeric", month: "short", timeZone: "UTC" });

/** Le aperte della pipeline da seguire oggi: chi vede solo le sue riceve solo quelle. */
export function useDaSeguire(pipelineId: string | null, soloMie: boolean, attiva: boolean) {
  const { effectiveCompany, user } = useAuth();
  const { onlyAssigned, isLoading } = usePermissions();
  const azienda = effectiveCompany?.id, oggi = oggiRoma(), mie = soloMie || onlyAssigned;
  return useQuery({
    queryKey: [...queryKeys.opportunities.all, "da-seguire", azienda, pipelineId, oggi, mie ? user?.id : null],
    enabled: attiva && !!azienda && !!pipelineId && !!user && !isLoading,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      let domanda = supabase.from("marketing_opportunities")
        .select("*, marketing_contacts(id, first_name, last_name, email, phone, city, address, province, postal_code)", { count: "exact" })
        .eq("company_id", azienda!).eq("pipeline_id", pipelineId!).eq("status", "open").is("deleted_at", null)
        .lte("next_action_date", oggi);
      if (mie) domanda = domanda.or(filtroSoloMiei(user!.id));
      const { data, error, count } = await domanda.order("next_action_date").order("id").limit(MASSIMO).abortSignal(signal);
      if (error) throw error;
      const righe = await enrichPage(data ?? [], azienda!);
      return { righe, totale: count ?? righe.length };
    },
  });
}

export function TrattativeTelefono({ fasi, fase, onFase, trattative, perFase, totale, caricamento, altre, caricaAltre, pipelineId, soloMie, cerca, modificabile, onApri, onSposta, onAppuntamento }: {
  fasi: { id: string; name: string }[];
  /** La fase scelta; null è «Tutte». */
  fase: string | null;
  onFase: (id: string | null) => void;
  trattative: any[];
  /** Assenti finché i conti non sono arrivati: «0» sarebbe una bugia. */
  perFase: Record<string, { count: number }> | null;
  totale: number | null;
  caricamento: boolean;
  altre: boolean;
  /** Assente mentre si stanno già leggendo le successive. */
  caricaAltre?: () => void;
  pipelineId: string | null;
  soloMie: boolean;
  /** Si sta cercando o filtrando: conta tutto l'elenco, non solo le cose di oggi. */
  cerca: boolean;
  modificabile: boolean;
  onApri: (o: any) => void;
  onSposta: (o: any) => void;
  onAppuntamento?: (o: any) => void;
}) {
  const t = useT();
  const oggi = oggiRoma();
  const [scelte, setScelte] = useState(false);
  const [aperta, setAperta] = useState<string | null>(null);
  const seguire = useDaSeguire(pipelineId, soloMie, true);
  const daSeguire = scelte && !cerca;
  const righe: any[] = daSeguire ? seguire.data?.righe ?? [] : trattative;
  const attesa = daSeguire ? seguire.isLoading : caricamento;
  const nomeFase = new Map(fasi.map((f) => [f.id, f.name]));
  const scegli = (id: string | null) => { setScelte(false); setAperta(null); onFase(id); };

  const pillola = (chiave: string, nome: string, n: number | null, attiva: boolean, tocca: () => void, urgente = false): ReactNode => (
    <button key={chiave} type="button" aria-pressed={attiva} onClick={tocca}
      className={cn("inline-flex h-11 max-md:h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border bg-card px-4 text-[15px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        attiva ? "border-primary bg-primary text-primary-foreground" : urgente && !!n && "border-orange-300 text-orange-800 dark:border-orange-800 dark:text-orange-300")}>
      {nome}{n != null && <span className={cn("tabular-nums", !attiva && !urgente && "text-muted-foreground")}>{formatCount(n)}</span>}
    </button>
  );

  const scheda = (o: any) => {
    const c = o.marketing_contacts, cliente = c ? `${c.first_name || ""} ${c.last_name || ""}`.trim() : "";
    const titolo = titoloTrattativa(o.name || cliente || t("Senza nome"), cliente), apre = aperta === o.id;
    const quando = o.status === "open" ? quandoAzione(o.next_action_date, oggi) : null;
    const scadenza = !quando ? "" : quando === "oggi" ? t("Oggi") : quando === "domani" ? t("Domani") : dataBreve(o.next_action_date);
    const azione = [scadenza, o.next_action || (quando ? t("Da risentire") : "")].filter(Boolean).join(" · ");
    const valore = commercialValueVisible(o) ? (Number(o.value) ? `€ ${formatCount(Math.round(Number(o.value)))}` : "") : "—";
    const naviga = linkNaviga({ via: c?.address, citta: c?.city, cap: c?.postal_code, provincia: c?.province });
    const sotto = [cliente && !titolo.toLocaleLowerCase("it-IT").includes(cliente.toLocaleLowerCase("it-IT")) ? cliente : null, c?.city].filter(Boolean).join(" · ");
    return <li key={o.id} data-trattativa={o.id} className="overflow-hidden rounded-2xl border bg-card">
      <div className="flex items-center pr-1.5">
        <button type="button" aria-expanded={apre} onClick={() => setAperta(apre ? null : o.id)} className="flex min-h-[4.5rem] min-w-0 flex-1 items-start gap-2.5 p-3 text-left active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
          {o.status === "open" && <DealHealthBadge opportunity={o} compact className="mt-1.5 shrink-0" />}
          <span className="min-w-0 flex-1 space-y-0.5">
            <span className="line-clamp-2 text-base font-semibold leading-snug">{titolo}</span>
            {sotto && <span className="block truncate text-[13px] text-muted-foreground">{sotto}</span>}
            <span className="flex flex-wrap gap-x-2 text-[13px]">
              {valore && <span className="font-semibold tabular-nums">{valore}</span>}
              {o.status !== "open" ? <span className={o.status === "won" ? "text-green-700 dark:text-green-400" : "text-muted-foreground"}>{t((STATUS_MAP[o.status] ?? STATUS_MAP.open).label)}</span>
                : (daSeguire || !fase) && <span className="text-muted-foreground">{nomeFase.get(o.stage_id)}</span>}
            </span>
            {azione && <span className={cn("block text-[13px]", quando === "ritardo" ? "font-medium text-rose-700 dark:text-rose-300" : quando === "oggi" ? "font-medium text-orange-800 dark:text-orange-300" : "text-muted-foreground")}>
              {quando === "ritardo" ? t("In ritardo dal {giorno}", { giorno: azione }) : azione}</span>}
          </span>
          <ChevronDown className={cn("mt-1 size-5 shrink-0 text-muted-foreground transition-transform", apre && "rotate-180")} aria-hidden="true" />
        </button>
        {!apre && <TastoChiama telefono={c?.phone} nome={cliente || titolo} />}
      </div>
      {apre && <div className="grid grid-cols-2 gap-2 border-t p-3">
        <TastiPersona telefono={c?.phone} naviga={naviga} />
        {modificabile && o.commercial_access?.move !== false && <TastoAzione icona={ArrowRightLeft} onClick={() => onSposta(o)}>{t("Cambia fase")}</TastoAzione>}
        {onAppuntamento && o.contact_id && <TastoAzione icona={CalendarPlus} onClick={() => onAppuntamento(o)}>{t("Fissa un appuntamento")}</TastoAzione>}
        <TastoAzione icona={ExternalLink} onClick={() => onApri(o)}>{t("Apri la scheda")}</TastoAzione>
      </div>}
    </li>;
  };

  return <div className="space-y-3">
    <div role="group" aria-label={t("Fase")} className="-mx-1 flex gap-2 overflow-x-auto px-1 py-0.5 [scrollbar-width:none]">
      {!cerca && pillola("seguire", t("Da seguire"), seguire.data?.totale ?? null, daSeguire, () => { setAperta(null); setScelte(true); if (fase) onFase(null); }, true)}
      {pillola("tutte", t("Tutte"), totale, !daSeguire && !fase, () => scegli(null))}
      {fasi.map((f) => pillola(f.id, f.name, perFase ? perFase[f.id]?.count ?? 0 : null, !daSeguire && fase === f.id, () => scegli(f.id)))}
    </div>
    {daSeguire && seguire.isError ? <div role="alert" className="rounded-2xl border bg-card p-4 text-center text-[15px]">
      <p>{t("Non riesco a leggere le trattative da seguire.")}</p>
      <Button type="button" variant="outline" className="mt-3 h-11 max-md:h-11 px-5 text-[15px]" onClick={() => void seguire.refetch()}>{t("Riprova")}</Button>
    </div> : attesa && !righe.length ? <div role="status" aria-label={t("Caricamento")} className="space-y-3">{[0, 1, 2, 3].map((n) => <div key={n} className="h-24 animate-pulse rounded-2xl bg-muted" />)}</div>
      : !righe.length ? <p className="rounded-2xl border border-dashed px-4 py-8 text-center text-[15px] text-muted-foreground">{daSeguire ? t("Per oggi niente da seguire") : cerca || !fase ? t("Nessuna trattativa trovata") : t("Nessuna opportunità in questa fase")}</p>
        : <ul className="space-y-3">{righe.map(scheda)}</ul>}
    {daSeguire && (seguire.data?.totale ?? 0) > righe.length && <p className="text-center text-[13px] text-muted-foreground">{t("Le prime {n} di {totale}, dalla più vecchia", { n: righe.length, totale: formatCount(seguire.data!.totale) })}</p>}
    {!daSeguire && altre && <Button type="button" variant="outline" className="h-12 w-full text-base" disabled={!caricaAltre} onClick={caricaAltre}>
      {caricaAltre ? t("Mostra altre") : <><Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />{t("Carico altre…")}</>}
    </Button>}
  </div>;
}

/** Dove si sposta: si tocca la fase e basta. Con più pipeline si può cambiare anche quella. */
export function CambiaFaseTelefono({ trattativa, fasi, attuale, pipeline, pipelineScelta, onPipeline, inCorso, onScegli, onChiudi }: {
  trattativa: any;
  fasi: { id: string; name: string }[];
  /** La fase in cui sta adesso; null se si guarda un'altra pipeline. */
  attuale: string | null;
  pipeline: { id: string; name: string }[];
  pipelineScelta: string | null;
  onPipeline: (id: string) => void;
  inCorso: boolean;
  onScegli: (id: string) => void;
  onChiudi: () => void;
}) {
  const t = useT();
  return <Schermata titolo={t("In che fase la metti?")} onIndietro={onChiudi}>
    <p className="mb-3 text-[15px] text-muted-foreground">{trattativa.name}</p>
    <ul className="space-y-2">{fasi.map((f) => <li key={f.id}>
      <button type="button" disabled={inCorso} aria-current={f.id === attuale ? "true" : undefined} onClick={() => onScegli(f.id)} className={cn(RIGA, f.id === attuale && RIGA_SCELTA)}>
        <span className="min-w-0 flex-1 text-base font-semibold">{f.name}{f.id === attuale && <span className="block text-[13px] font-normal text-muted-foreground">{t("È qui adesso")}</span>}</span>
        {f.id === attuale ? <Check className="size-5 shrink-0 text-primary" aria-hidden="true" /> : <ArrowRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
      </button></li>)}</ul>
    {pipeline.length > 1 && <><h2 className={TITOLETTO}>{t("In un'altra pipeline")}</h2>
      <div className="flex flex-wrap gap-2">{pipeline.map((p) => <button key={p.id} type="button" aria-pressed={p.id === pipelineScelta} disabled={inCorso} onClick={() => onPipeline(p.id)}
        className={cn("min-h-11 rounded-full border bg-card px-4 text-[15px]", p.id === pipelineScelta && "border-primary bg-primary/5 font-semibold")}>{p.name}</button>)}</div></>}
  </Schermata>;
}
