/**
 * Dashboard Operativa (/azienda da computer) — la regia operativa.
 * Si chiamava «Dashboard Gestione» fino all'08/11/2026: si confondeva col
 * Controllo di Gestione, che parla di soldi.
 *
 * Risponde a una domanda sola: cosa succede in cantiere e in magazzino oggi e
 * nei prossimi giorni, e cosa è fermo. Niente soldi: venduto, incassi e costi
 * stanno nel Cruscotto, con le loro regole (un numero, un posto).
 *
 * Prima (fino al 22/10/2026) qui c'erano 2.916 px e 48 bottoni: il titolo tre
 * volte, otto periodi, le stesse 9 uscite in cinque riquadri, ticket e anomalie
 * in tre, un «saldo dopo costi» che era venduto meno costi pianificati, e un
 * calendario di 30 caselle quasi tutte «libero». Sul telefono /azienda apre
 * Attività: questa pagina è da scrivania.
 */
import { lazy, Suspense, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import { oggiRoma } from "@/lib/opportunitaAgenda";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CircleCheck,
  Plus,
  Clock3,
  ClipboardCheck,
  HardHat,
  Loader2,
  RefreshCw,
  Truck,
  Users,
  ChevronDown,
  ArrowUpRight,
} from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { COMPANY_APP_HOME } from "@/lib/auth/appHome";
import { cn } from "@/lib/utils";
import { DashboardSelectorBar } from "@/components/dashboard/DashboardSelectorBar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { StatoFonteRegia, type StatoFonte } from "@/components/regia/StatoFonteRegia";
import { RiquadroNumero } from "@/components/dashboard/RiquadroNumero";
import { OnboardingChecklist } from "@/components/onboarding/OnboardingChecklist";
import {
  useRegiaOperativa,
  type CommessaDaSeguire,
} from "@/hooks/useRegiaOperativa";
import {
  giorniDaOggi,
  type EventoAgenda,
  type TipoEvento,
} from "@/lib/regia/agendaOperativa";
import { useAzioniRegia } from "@/hooks/useAzioniRegia";
import { useProntezzaOperativa } from "@/hooks/useProntezzaOperativa";
import { ProntezzaPanel } from "@/components/operations/ProntezzaOperativa";
const CaricoSettimana = lazy(() => import("@/components/regia/CaricoSettimanaDifferito"));
import { useIsMobile } from "@/hooks/use-mobile";
import { SegnaFinita, SpostaData } from "@/components/regia/AzioniRegia";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import type { Traduttore } from "@/lib/campo/lingua/traduttore";

export default function CompanyDashboard() {
  const {
    isModuleEnabled,
    currentPlan,
    isLoading: planLoading,
  } = useSubscriptionLimits({ includeUsageCounts: false });
  const soloMarketing =
    !planLoading && !!currentPlan && !isModuleEnabled("orders");
  if (soloMarketing) return <Navigate to={COMPANY_APP_HOME} replace />;
  return <RegiaOperativa />;
}

function quando(giorno: string, t: Traduttore): string {
  const d = giorniDaOggi(giorno);
  if (d === 0) return t("Oggi");
  if (d === 1) return t("Domani");
  return format(parseISO(giorno), "EEEE d MMMM", { locale: dateFnsCampo() }).replace(
    /^./,
    (c) => c.toUpperCase(),
  );
}

const ICONA_EVENTO = {
  lavoro: HardHat,
  merce: Truck,
  appuntamento: CalendarDays,
} as const;
const COLORE_EVENTO = {
  lavoro: "text-blue-600 bg-blue-500/10 dark:text-blue-400",
  merce: "text-amber-700 bg-amber-500/10 dark:text-amber-400",
  appuntamento: "text-violet-600 bg-violet-500/10 dark:text-violet-400",
} as const;

const EVENTI_ANTEPRIMA = 4;

const FILTRI_AGENDA: Array<{ id: "tutti" | TipoEvento; nome: string }> = [
  { id: "tutti", nome: "Tutto" },
  { id: "lavoro", nome: "Cantieri" },
  { id: "merce", nome: "Consegne" },
  { id: "appuntamento", nome: "Appuntamenti" },
];

function RegiaOperativa() {
  const tr = useT();
  const queryClient = useQueryClient();
  const { effectiveCompany, isImpersonating, impersonatedCompanyId } =
    useAuth();
  const permissions = usePermissions();
  const r = useRegiaOperativa();
  const azioni = useAzioniRegia();
  const isMobile = useIsMobile();
  const giornoProntezza = oggiRoma();
  const commesseVerificate = r.fonti?.commesse.status === "ready" || r.fonti?.commesse.status === "partial";
  const ordiniProntezza = commesseVerificate ? r.daSeguire.slice(0, 8).map(order => ({ id: order.id, label: order.codice })) : [];
  const prontezza = useProntezzaOperativa({ companyId: effectiveCompany?.id ?? null, giorno: giornoProntezza, orderIds: ordiniProntezza.map(order => order.id), enabled: commesseVerificate });
  const ordiniConfermatiProntezza = ordiniProntezza.filter(order => prontezza.orderIdsConfermati.includes(order.id)).map(order => ({
    id: order.id, label: prontezza.ordiniConfermati[order.id]?.codice || prontezza.ordiniConfermati[order.id]?.descrizione || tr("Commessa"),
  }));
  const erroreProntezza = prontezza.error || (!prontezza.isPending && ordiniProntezza.length > 0 && ordiniConfermatiProntezza.length === 0 ? new Error("Commesse non verificabili nel profilo corrente") : null);
  const [filtroAgenda, setFiltroAgenda] = useState<"tutti" | TipoEvento>(
    "tutti",
  );
  const [agendaEstesa, setAgendaEstesa] = useState(false);
  const [periodo, setPeriodo] = useState<"oggi" | "domani" | "7" | "14">("14");
  const [mostraCarico, setMostraCarico] = useState(false);
  // le azioni dirette scrivono su commesse e ordini fornitore: stesso permesso dell'elenco commesse
  const puoModificare =
    (permissions.isAdmin || permissions.canEditOrders) &&
    !permissions.solaLettura && !permissions.isLoading && !permissions.loadError;

  if (!effectiveCompany?.id) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
        {isImpersonating || impersonatedCompanyId ? (
          <>
            <Loader2 className="mb-4 h-8 w-8 animate-spin" />
            <p className="font-medium text-foreground">{tr("Caricamento azienda…")}</p>
          </>
        ) : (
          <>
            <Users className="mb-4 h-12 w-12 opacity-50" />
            <p className="font-medium text-foreground">
              {tr("Nessuna azienda selezionata")}
            </p>
          </>
        )}
      </div>
    );
  }

  const aggiorna = () => queryClient.invalidateQueries({ queryKey: ["regia-operativa"] });
  const sconosciuta: StatoFonte = { status: "loading", updatedAt: null };
  const fonte = (nome: keyof typeof r.fonti): StatoFonte => r.fonti?.[nome] ?? sconosciuta;
  const riprova = (nome: keyof typeof r.fonti) => () => { void r.aggiornaFonte(nome); };
  const fonteAgenda = fonte("agenda");
  const fonteCommesse = fonte("commesse");
  const controlli = ["approvazioni", "merce", "commesse", "documenti", "ticket"] as const;
  const controlliCompleti = controlli.every(nome => fonte(nome).status === "ready");
  const controlliInCorso = controlli.some(nome => fonte(nome).status === "loading");
  const fontiConProblemi = [...Object.values(r.fonti ?? {}), ...Object.values(r.fontiAgenda ?? {})].some(f => f.status === "error");
  const crea = [
    { label: "Nuova commessa", href: "/azienda/ordini/nuovo", allowed: permissions.isAdmin || permissions.canEditOrders },
    { label: "Nuovo cliente", href: "/azienda/clienti/nuovo", allowed: permissions.isAdmin || (permissions.canEditCustomers && !azioneNegata(permissions, "can_view_customers.2")) },
    { label: "Nuovo preventivo", href: "/azienda/marketing/preventivi/nuovo", allowed: permissions.isAdmin || (permissions.canEditPreventivi && !azioneNegata(permissions, "can_view_preventivi.2")) },
  ].filter(item => item.allowed && !permissions.solaLettura && !permissions.isLoading && !permissions.loadError);
  const oggi = new Date().toLocaleDateString(intlCampo(), {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  // Da sbloccare: in ordine di quanto fermano il lavoro
  const blocchi: Array<{
    id: string;
    titolo: string;
    dettaglio: string;
    to: string;
    grave: boolean;
    voci?: typeof r.merceInRitardo.voci;
  }> = [];
  if (fonte("approvazioni").status === "ready" && (r.daApprovare ?? 0) > 0)
    blocchi.push({
      id: "approvare",
      titolo: tr("{n} da approvare dal cantiere", { n: r.daApprovare ?? 0 }),
      dettaglio: tr("Rapportini, correzioni di timbratura e bolle in attesa"),
      to: "/azienda/attivita",
      grave: true,
    });
  if (fonte("merce").status === "ready" && (r.merceInRitardo.totale ?? 0) > 0)
    blocchi.push({
      id: "merce",
      grave: true,
      titolo: tr(r.merceInRitardo.totale === 1 ? "{n} ordine fornitore in ritardo" : "{n} ordini fornitore in ritardo", { n: r.merceInRitardo.totale ?? 0 }),
      dettaglio: r.merceInRitardo.voci
        .map(
          (v) =>
            tr("{fornitore} (dal {data})", { fornitore: v.suppliers?.name || v.oda_number || tr("Fornitore"), data: format(parseISO(v.expected_delivery_date), "d MMM", { locale: dateFnsCampo() }) }),
        )
        .join(" · "),
      to: "/azienda/ordini-acquisto",
      // con il permesso, ogni ordine ha la sua riga e la sua data da spostare
      voci: puoModificare ? r.merceInRitardo.voci : undefined,
    });
  if (fonteCommesse.status === "ready" && (r.cantieriInRitardo ?? 0) > 0)
    blocchi.push({
      id: "ritardo",
      titolo: tr(r.cantieriInRitardo === 1 ? "{n} cantiere oltre la fine lavori" : "{n} cantieri oltre la fine lavori", { n: r.cantieriInRitardo ?? 0 }),
      dettaglio: tr("Aggiorna la fase o sposta la data"),
      to: "/azienda/ordini",
      grave: false,
    });
  if (fonte("documenti").status === "ready" && (r.documentiDaConfermare ?? 0) > 0)
    blocchi.push({
      id: "documenti",
      titolo: tr(r.documentiDaConfermare === 1 ? "{n} documento dalle email da confermare" : "{n} documenti dalle email da confermare", { n: r.documentiDaConfermare ?? 0 }),
      dettaglio: tr("Fatture e bolle lette dagli allegati"),
      to: "/azienda/email/documenti",
      grave: false,
    });
  if (fonte("ticket").status === "ready" && (r.numeri.ticket ?? 0) > 0)
    blocchi.push({
      id: "ticket",
      titolo: tr(r.numeri.ticket === 1 ? "{n} richiesta di assistenza aperta" : "{n} richieste di assistenza aperte", { n: r.numeri.ticket ?? 0 }),
      dettaglio: "Clienti in attesa di una risposta",
      to: "/azienda/assistenza",
      grave: false,
    });

  const inizioPeriodo = format(addDays(new Date(), periodo === "domani" ? 1 : 0), "yyyy-MM-dd");
  const finePeriodo = format(addDays(new Date(), periodo === "oggi" ? 0 : periodo === "domani" ? 1 : Number(periodo) - 1), "yyyy-MM-dd");
  const fontiAgenda = r.fontiAgenda;
  const eventiFiltrati = r.agenda.filter(e => (fontiAgenda?.[e.tipo]?.status === "ready" || fontiAgenda?.[e.tipo]?.status === "partial") && (filtroAgenda === "tutti" || e.tipo === filtroAgenda) && e.giorno >= inizioPeriodo && e.giorno <= finePeriodo);
  const statoFiltro = filtroAgenda === "tutti" ? fonteAgenda : fontiAgenda?.[filtroAgenda] ?? sconosciuta;
  const agendaVisibile = statoFiltro.status === "ready" || statoFiltro.status === "partial";
  const limiteAgenda = agendaEstesa ? 24 : EVENTI_ANTEPRIMA;
  const totaliPerGiorno = new Map<string, number>();
  for (const e of eventiFiltrati)
    totaliPerGiorno.set(e.giorno, (totaliPerGiorno.get(e.giorno) ?? 0) + 1);
  const perGiorno = new Map<string, EventoAgenda[]>();
  for (const e of eventiFiltrati.slice(0, limiteAgenda))
    perGiorno.set(e.giorno, [...(perGiorno.get(e.giorno) ?? []), e]);

  return (
    <div className="space-y-5 pb-6">
      <OnboardingChecklist />
      <header className="relative overflow-hidden rounded-2xl border bg-gradient-to-br from-primary/[0.07] via-background to-background p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <DashboardSelectorBar title={tr("Dashboard Operativa")} soloSelettore />
              <span className="h-3 w-px bg-border" aria-hidden />
              <span className="font-medium text-foreground">{effectiveCompany.name}</span>
              <span>· {oggi.replace(/^./, c => c.toUpperCase())}</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{tr("Regia operativa")}</h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">{tr("Le priorità da gestire e il programma dei prossimi giorni, in un solo posto.")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" className="gap-2 bg-background/80" onClick={aggiorna} aria-label={tr("Aggiorna")} title={tr("Aggiorna dati")}><RefreshCw className="h-3.5 w-3.5" aria-hidden />{tr("Aggiorna")}</Button>
            {crea.length > 0 && <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" className="gap-2"><Plus className="h-4 w-4" aria-hidden />{tr("Crea")}<ChevronDown className="h-3 w-3" aria-hidden /></Button></DropdownMenuTrigger><DropdownMenuContent align="end">{crea.map(item => <DropdownMenuItem key={item.href} asChild><Link to={item.href}>{tr(item.label)}</Link></DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu>}
          </div>
        </div>
        <nav aria-label={tr("Aree operative")} className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border/70 pt-4 text-xs font-medium">
          <Link className="inline-flex items-center gap-1.5 text-primary hover:underline" to="/azienda/attivita"><ClipboardCheck className="h-3.5 w-3.5" aria-hidden />{tr("Attività")}</Link>
          {fonteCommesse.status !== "denied" && <Link className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground" to="/azienda/ordini"><HardHat className="h-3.5 w-3.5" aria-hidden />{tr("Commesse")}</Link>}
          {(permissions.isAdmin || permissions.canViewCruscotto) && <Link className="ml-auto inline-flex items-center gap-1 text-muted-foreground hover:text-foreground" to="/azienda/cruscotto/aziendale">{tr("Cruscotto Economico")}<ArrowUpRight className="h-3 w-3" aria-hidden /></Link>}
        </nav>
      </header>

      {fontiConProblemi && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
        >
          {tr("Non riesco a caricare una parte della regia. Riprova con il tasto aggiorna.")}
        </p>
      )}


      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(280px,0.85fr)_minmax(0,1.6fr)]">
        <section aria-label={tr("Da fare adesso")} className="space-y-4">
          <Card className="overflow-hidden rounded-2xl border shadow-sm">
            <CardHeader className="border-b bg-muted/20 pb-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold">
                  {tr("Da fare adesso")}
                </h2>
                {blocchi.length > 0 && (
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">{tr("{n} aree", { n: blocchi.length })}</span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {tr("Parti dalle situazioni che richiedono una decisione.")}
              </p>
            </CardHeader>
            <CardContent className="pt-4">
              {blocchi.length === 0 ? (
                <div className="flex min-h-32 flex-col items-center justify-center gap-3 py-4 text-center">
                  {controlliCompleti ? <CircleCheck className="h-8 w-8 text-muted-foreground/60" aria-hidden /> : controlliInCorso ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden /> : <Clock3 className="h-7 w-7 text-muted-foreground/60" aria-hidden />}
                  <p className="text-sm font-medium">{tr(controlliCompleti ? "Nessuna attenzione segnalata nelle fonti consultate" : controlliInCorso ? "Verifico cosa richiede attenzione…" : "Panoramica da completare")}</p>
                  <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">{tr(controlliCompleti ? "Verifica i singoli cantieri prima di avviare i lavori." : "Alcune informazioni non sono disponibili: non possiamo escludere altre priorità.")}</p>
                </div>
              ) : (
                <ul className="space-y-2">
                  {blocchi.map((b) => (
                    <li
                      key={b.id}
                      className={cn(
                        "rounded-lg border-l-2 px-3",
                        b.grave
                          ? "border-rose-300 bg-rose-50/40 dark:border-rose-500/60 dark:bg-rose-500/10"
                          : "border-amber-300 bg-amber-50/40 dark:border-amber-500/60 dark:bg-amber-500/10",
                      )}
                    >
                      <Link
                        to={b.to}
                        className="group flex items-center gap-3 py-2.5"
                      >
                        {b.grave ? (
                          <AlertTriangle className="h-4 w-4 shrink-0 text-red-500" />
                        ) : (
                          <ClipboardCheck className="h-4 w-4 shrink-0 text-amber-500" />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-foreground">
                            {b.titolo}
                          </span>
                          {!b.voci && (
                            <span className="block truncate text-xs text-muted-foreground">
                              {b.dettaglio}
                            </span>
                          )}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50 group-hover:text-muted-foreground" />
                      </Link>
                      {b.voci && (
                        <details className="pb-2 pl-7">
                          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">{tr("Mostra i primi {n} ordini", { n: b.voci.length })}</summary>
                          <ul className="mt-2 space-y-1">
                            {b.voci.map((v) => (
                              <li
                                key={v.id}
                                className="flex items-center gap-2"
                              >
                                <Link
                                  to={`/azienda/ordini-acquisto/${v.id}`}
                                  className="min-w-0 flex-1 truncate text-xs text-muted-foreground hover:text-foreground hover:underline"
                                  title={tr("Apri l'ordine per registrare l'arrivo")}
                                >
                                  {v.suppliers?.name ||
                                    v.oda_number ||
                                    tr("Fornitore")}{" "}
                                  {tr("· atteso il")}{" "}
                                  {format(
                                    parseISO(v.expected_delivery_date),
                                    "d MMM",
                                    { locale: dateFnsCampo() },
                                  )}
                                </Link>
                                <SpostaData
                                  etichetta={tr("Sposta l'arrivo")}
                                  attuale={v.expected_delivery_date}
                                  inCorso={
                                    azioni.spostaArrivo.isPending &&
                                    azioni.spostaArrivo.variables?.odaId ===
                                      v.id
                                  }
                                  onScegli={(giorno) =>
                                    azioni.spostaArrivo.mutate({
                                      odaId: v.id,
                                      giorno,
                                    })
                                  }
                                />
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {blocchi.length > 0 && !controlliCompleti && <p className="mt-4 border-t pt-3 text-xs leading-relaxed text-muted-foreground">{tr("Sono mostrate le priorità verificate. Altre informazioni sono ancora da controllare.")}</p>}
            </CardContent>
          </Card>
        </section>
        {/* Agenda: solo i giorni con qualcosa */}
        <Card role="region" aria-label={tr("Agenda operativa")} className="overflow-hidden rounded-2xl border shadow-sm">
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
            <div>
              <h2 className="text-base font-semibold">
                {tr("Il programma")}
              </h2>
            </div>
            <Link
              to="/azienda/calendario"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary/5 px-2.5 py-2 text-xs font-medium text-primary hover:bg-primary/10"
            >
              {tr("Calendario")} <ArrowRight className="h-3 w-3" />
            </Link>
          </CardHeader>
          <CardContent className="pt-0">
            <div role="group" aria-label={tr("Periodo dell’agenda")} className="mb-3 mt-2 flex flex-wrap gap-1 border-b pb-3">
              {([['oggi', 'Oggi'], ['domani', 'Domani'], ['7', '7 giorni'], ['14', '14 giorni']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={periodo === id} onClick={() => { setPeriodo(id); setAgendaEstesa(false); }} className={cn("min-h-11 rounded-lg px-3 py-2 text-xs font-medium transition sm:min-h-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary", periodo === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{tr(label)}</button>)}
            </div>
            <div
              className="mb-4 flex flex-wrap gap-1 rounded-lg bg-muted/60 p-1"
              role="group"
              aria-label={tr("Tipo di evento in agenda")}
            >
              {FILTRI_AGENDA.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={filtroAgenda === f.id}
                  onClick={() => {
                    setFiltroAgenda(f.id);
                    setAgendaEstesa(false);
                  }}
                  className={cn(
                    "min-h-11 rounded-md px-3 py-1.5 text-xs font-medium transition sm:min-h-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    filtroAgenda === f.id
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tr(f.nome)}
                </button>
              ))}
            </div>
            <StatoFonteRegia fonte={statoFiltro} onRetry={riprova("agenda")} compact={agendaVisibile} />
            {statoFiltro.status === "loading" ? (
              <Skeleton className="mt-4 h-48 w-full" />
            ) : !agendaVisibile ? null : perGiorno.size === 0 ? (
              <div className="flex min-h-52 flex-col items-center justify-center gap-2 text-center">
                <CalendarDays className="mb-1 h-7 w-7 text-muted-foreground/50" />
                <p className="text-sm font-medium text-muted-foreground">
                  {statoFiltro.status === "partial" ? tr("Nessun evento nelle fonti disponibili") : filtroAgenda === "tutti"
                    ? tr("Niente in programma")
                    : tr("Nessun evento di questo tipo")}
                </p>
                <p className="max-w-xs text-xs text-muted-foreground">
                  {filtroAgenda === "tutti"
                    ? tr("I lavori, le consegne e gli appuntamenti compariranno qui.")
                    : tr("Scegli un altro filtro o apri il calendario completo.")}
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-5">
                {[...perGiorno.entries()].map(([g, eventi]) => (
                  <div key={g} className="relative border-l-2 border-primary/15 pl-4">
                    <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-foreground">
                      <span>{quando(g, tr)}</span>
                      <span className="h-px flex-1 bg-muted" />
                      <span className="font-normal">
                        {eventi.length < (totaliPerGiorno.get(g) ?? 0)
                          ? tr("{n} di {totale} eventi", { n: eventi.length, totale: totaliPerGiorno.get(g) ?? 0 })
                          : `${eventi.length} ${eventi.length === 1 ? "evento" : "eventi"}`}
                      </span>
                    </p>
                    <ul className="divide-y divide-border/60">
                      {eventi.map((e) => {
                        const Icona = ICONA_EVENTO[e.tipo];
                        const riga = (
                          <>
                            <span
                              className={cn(
                                "flex h-7 w-7 shrink-0 items-center justify-center rounded-md",
                                COLORE_EVENTO[e.tipo],
                              )}
                            >
                              <Icona className="h-3.5 w-3.5" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span
                                className="block truncate text-sm font-medium text-foreground"
                                title={`${e.cosa} · ${e.riferimento}`}
                              >
                                {e.cosa}
                                <span className="font-normal text-muted-foreground">
                                  {" "}
                                  · {e.riferimento}
                                </span>
                              </span>
                              <span className="block truncate text-xs text-muted-foreground">
                                {[e.cliente, e.dettaglio]
                                  .filter(Boolean)
                                  .join(" · ") || " "}
                              </span>
                            </span>
                          </>
                        );
                        return (
                          <li key={e.id}>
                            {e.orderId ? (
                              <Link
                                to={`/azienda/ordini/${e.orderId}`}
                                className="group flex items-center gap-3 rounded-lg px-2 py-3 transition hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                              >
                                {riga}
                              </Link>
                            ) : (
                              <div className="flex items-center gap-3 px-1 py-2">
                                {riga}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                  <span className="text-xs text-muted-foreground">{tr("{n} di {totale} eventi", { n: Math.min(eventiFiltrati.length, limiteAgenda), totale: eventiFiltrati.length })}</span>
                  {eventiFiltrati.length > EVENTI_ANTEPRIMA && !agendaEstesa ? (
                    <button
                      type="button"
                      onClick={() => setAgendaEstesa(true)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      {tr("Mostra altri eventi")}{" "}
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  ) : agendaEstesa ? (
                    <button
                      type="button"
                      onClick={() => setAgendaEstesa(false)}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      {tr("Mostra meno")}
                    </button>
                  ) : null}
                  {agendaEstesa && eventiFiltrati.length > 24 && (
                    <Link
                      to="/azienda/calendario"
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      {tr("Tutti gli eventi nel calendario")}
                    </Link>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>


      </div>
      <section aria-label={tr("Riepilogo operativo")} className="space-y-2">
        <div className="flex items-center justify-between gap-2"><h2 className="text-sm font-semibold">{tr("La settimana a colpo d’occhio")}</h2><span className="text-xs text-muted-foreground">{tr("Prossimi 7 giorni")}</span></div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {([
            { label: "Lavori programmati", value: r.numeri.lavori, state: fontiAgenda?.lavoro ?? sconosciuta, to: "/azienda/calendario" },
            { label: "Consegne in arrivo", value: r.numeri.merce, state: fontiAgenda?.merce ?? sconosciuta, to: "/azienda/ordini-acquisto" },
            { label: "Appuntamenti", value: r.numeri.appuntamenti, state: fontiAgenda?.appuntamento ?? sconosciuta, to: "/azienda/calendario" },
            { label: "Assistenza aperta", value: r.numeri.ticket, state: fonte("ticket"), to: "/azienda/assistenza" },
          ]).map(item => {
            const available = (item.state.status === "ready" || item.state.status === "partial") && item.value != null;
            return <div key={item.label} className="min-w-0">
              {item.state.status === "loading" ? <Skeleton aria-label={tr("Caricamento {area}", { area: item.label })} className="h-[88px] rounded-xl" /> : <RiquadroNumero etichetta={tr(item.label)} valore={available ? String(item.value) : "—"} periodo={item.label === "Assistenza aperta" ? tr("A oggi") : tr("Prossimi 7 giorni")} contesto={!available ? tr("Dato non disponibile") : item.state.status === "partial" ? tr("Copertura parziale") : undefined} tono="neutro" to={available ? item.to : undefined} />}
            </div>;
          })}
        </div>
      </section>
      {commesseVerificate && ordiniProntezza.length > 0 && <ProntezzaPanel companyId={effectiveCompany.id} giorno={giornoProntezza} orders={ordiniConfermatiProntezza} byOrder={prontezza.byOrder} isPending={prontezza.isPending} error={erroreProntezza} onRefresh={prontezza.refetch} />}

      <section aria-label={tr("Commesse da seguire")}>
        <Card className="overflow-hidden rounded-2xl border shadow-sm">
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-4">
            <div>
              <h2 className="text-base font-semibold">
                {tr("Commesse da seguire")}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {tr("Prima le scadenze superate, poi i prossimi lavori.")}
              </p>
            </div>
            <Link
              to="/azienda/ordini"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              {tr("Commesse")} <ArrowRight className="h-3 w-3" />
            </Link>
          </CardHeader>
          <CardContent className="pt-0">
            <StatoFonteRegia fonte={fonteCommesse} onRetry={riprova("commesse")} compact={r.daSeguire.length > 0} />
            {fonteCommesse.status === "loading" ? (
              <Skeleton className="h-40 w-full" />
            ) : fonteCommesse.status !== "ready" && fonteCommesse.status !== "partial" ? null : r.daSeguire.length === 0 ? (
              <p className="py-3 text-sm text-muted-foreground">
                {tr(fonteCommesse.status === "partial" ? "Nessuna commessa nelle informazioni verificate" : "Nessuna commessa aperta con lavori in programma.")}
              </p>
            ) : (
              <ul className="divide-y divide-border/60">
                {r.daSeguire.map((c: CommessaDaSeguire) => (
                  <li key={c.id} className="flex items-center gap-2 py-1.5">
                    <Link
                      to={`/azienda/ordini/${c.id}`}
                      className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 rounded-lg px-1 py-2 hover:bg-muted/50 sm:flex-nowrap"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">
                          {c.cliente || c.codice}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                          {c.cliente ? c.codice : tr("Commessa")}
                        </span>
                      </span>
                      <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground sm:block">
                        {c.fase || tr("Fase non indicata")}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-md px-2 py-1 text-xs font-medium tabular-nums",
                          c.ritardo !== null
                            ? "bg-rose-50 text-rose-700"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {c.ritardo !== null
                          ? tr(c.ritardo === 1 ? "{n} giorno di ritardo" : "{n} gg di ritardo", { n: c.ritardo })
                          : c.prossima
                            ? quando(c.prossima, tr)
                            : ""}
                      </span>
                    </Link>
                    {puoModificare && c.ritardo !== null && (
                      <>
                        <SpostaData
                          etichetta={tr("Sposta la fine lavori")}
                          attuale={c.scadenza}
                          inCorso={
                            azioni.spostaFineLavori.isPending &&
                            azioni.spostaFineLavori.variables?.orderId === c.id
                          }
                          onScegli={(giorno) =>
                            azioni.spostaFineLavori.mutate({
                              orderId: c.id,
                              giorno,
                            })
                          }
                        />
                        {r.faseFinale && (
                          <SegnaFinita
                            codice={c.codice}
                            fase={r.faseFinale.nome}
                            inCorso={
                              azioni.segnaFinita.isPending &&
                              azioni.segnaFinita.variables?.orderId === c.id
                            }
                            onConferma={() =>
                              azioni.segnaFinita.mutate({
                                orderId: c.id,
                                statusId: r.faseFinale!.id,
                              })
                            }
                          />
                        )}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>
      {!isMobile && fonteAgenda.status === "ready" && <section aria-label={tr("Distribuzione degli impegni")} className="rounded-2xl border bg-card p-4"><button type="button" aria-expanded={mostraCarico} onClick={() => setMostraCarico(value => !value)} className="flex w-full items-center justify-between gap-3 rounded-lg text-left text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><span>{tr("Carico dei prossimi 7 giorni")}</span><ChevronDown className={cn("h-4 w-4 transition-transform", mostraCarico && "rotate-180")} aria-hidden /></button>{mostraCarico && <Suspense fallback={<Skeleton className="mt-4 h-48" />}><div className="mt-4"><CaricoSettimana eventi={r.agenda} /></div></Suspense>}</section>}
      <details className="rounded-xl border bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
        <summary className="cursor-pointer font-medium">{tr("Stato delle informazioni")}</summary>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{([['agenda', 'Agenda'], ['approvazioni', 'Approvazioni Campo'], ['merce', 'Consegne in ritardo'], ['commesse', 'Commesse'], ['documenti', 'Documenti email'], ['ticket', 'Assistenza']] as const).map(([name, label]) => <li key={name} className="rounded-lg border bg-background px-3 py-2"><p className="mb-1 font-medium text-foreground">{tr(label)}</p>{fonte(name).status === "ready" ? <p>{tr("Aggiornata")}{fonte(name).updatedAt ? ` · ${new Date(fonte(name).updatedAt!).toLocaleTimeString(intlCampo(), { hour: '2-digit', minute: '2-digit' })}` : ''}</p> : <StatoFonteRegia fonte={fonte(name)} onRetry={riprova(name)} compact />}</li>)}</ul>
      </details>
    </div>
  );
}
