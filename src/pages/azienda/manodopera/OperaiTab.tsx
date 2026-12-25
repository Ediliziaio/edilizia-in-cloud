import { BOTTONE_SECONDARIO, type VoceAltre } from "@/components/orders/TestataScheda";
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useStatiAppOperai, StatoAppOperaio, type AccessoOperaio } from "@/components/manodopera/AccessoAppOperaio";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { CalendarDays, Clock, Crown, HardHat,
  MoreHorizontal, Pencil, Plus, RefreshCw, Search, Smartphone, Users, UsersRound,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
import { useIsMobile } from "@/hooks/use-mobile";
import { KpiMobili, RigaMobile } from "@/components/mobile/FiltriMobile";
import { AvatarOperaio } from "@/components/manodopera/AvatarOperaio";
import { DaiAppDialog } from "@/components/manodopera/DaiAppDialog";
import { OperaioDialog } from "@/components/manodopera/OperaioDialog";
import { SquadraDialog } from "@/components/manodopera/SquadraDialog";
import { SquadraCommessaDialog } from "@/components/manodopera/SquadraCommessaDialog";
import { usePermissions } from "@/hooks/usePermissions";
import {
  messaggioErroreOperai, oggiRoma, useGiornataOperai, useOperai, useSciogliSquadra, useSquadre,
  type OperaioElenco, type Squadra,
} from "@/hooks/useOperai";
import {
  PALLINO_STATO, etichettaGiornata, statoNoto,
} from "@/lib/manodopera/giornata";
import { formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { CALENDARI_SQUADRE, percorsoSquadra } from "@/lib/manodopera/collegamentiSquadre";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Vista = "squadre" | "elenco";
type FiltroElenco = "tutti" | "app" | "documenti" | "senza_squadra";

export default function OperaiTab() {
  const t = useT();
  const perms = usePermissions();
  const puoModificare = (perms.canEditOperai || perms.isAdmin) && !perms.solaLettura;
  const [searchParams, setSearchParams] = useSearchParams();
  const richiesta = searchParams.get("vista");
  const vista: Vista = richiesta === "squadre" ? "squadre" : "elenco";
  const [nuovoAperto, setNuovoAperto] = useState(false);
  const [nuovaSquadra, setNuovaSquadra] = useState(false);
  const [linkAperto, setLinkAperto] = useState(false);
  const navigate = useNavigate();
  const telefono = useIsMobile(640);
  const [cerca, setCerca] = useState("");
  const [soloAttivi, setSoloAttivi] = useState(true);
  const [filtro, setFiltro] = useState<FiltroElenco>("tutti");
  const { data: operai, isLoading } = useOperai();
  const stati = useStatiAppOperai().data;
  const numeri = useMemo(() => {
    const attivi = (operai ?? []).filter((o) => o.attivo);
    return {
      attivi: attivi.length,
      nonAttivi: (operai ?? []).length - attivi.length,
      conApp: attivi.filter((o) => stati?.[o.id]?.stato === "attivo").length,
      documenti: attivi.filter((o) => o.documenti_scaduti > 0 || o.documenti_in_scadenza > 0).length,
      senzaSquadra: attivi.filter((o) => !o.squadra_id).length,
    };
  }, [operai, stati]);
  const senzaApp = useMemo(
    () => (operai ?? []).filter((o) => o.attivo && stati?.[o.id]?.stato === "mai_dato" && !!o.employee_id),
    [operai, stati],
  );

  const cambiaVista = (v: Vista) => {
    const next = new URLSearchParams(searchParams);
    next.set("vista", v);
    setSearchParams(next, { replace: true });
  };

  // I numeri contano gli operai: premuti dalle squadre, aprono l'elenco già filtrato.
  const alterna = (f: FiltroElenco) => {
    setSoloAttivi(true);
    setFiltro((attuale) => (f !== "tutti" && attuale === f && soloAttivi && vista === "elenco" ? "tutti" : f));
    if (vista !== "elenco") cambiaVista("elenco");
  };
  const togliFiltri = () => { setCerca(""); setFiltro("tutti"); setSoloAttivi(true); };
  const acceso = (f: FiltroElenco) => vista === "elenco" && soloAttivi && filtro === f;

  const calendari = vista === "squadre" && !perms.isLoading && (perms.canViewSettingsOrders === true || perms.isAdmin);
  const puoDareApp = senzaApp.length > 0 && perms.isAdmin;
  const scritteApp = t("Dai l'app ({n})", { n: senzaApp.length });
  // Telefono: un bottone in vista, il resto nel menu.
  const altre: VoceAltre[] = !telefono ? [] : [
    ...(puoModificare ? [{ etichetta: t("Nuova squadra"), icona: UsersRound, onSelect: () => setNuovaSquadra(true) }] : []),
    ...(puoModificare && puoDareApp ? [{ etichetta: scritteApp, icona: Smartphone, onSelect: () => setLinkAperto(true) }] : []),
    ...(calendari ? [{ etichetta: t("Calendari delle squadre"), icona: CalendarDays, onSelect: () => navigate(CALENDARI_SQUADRE) }] : []),
  ];
  const viste = (
    <VisteElenco label={t("Vista")} valore={vista} onCambia={cambiaVista}
      viste={[{ id: "elenco", nome: t("Elenco") }, { id: "squadre", nome: t("Squadre") }]} className="max-sm:[&>button]:h-8" />
  );

  return (
    <div className="space-y-3">
      <ComandiPagina
        azioni={!telefono && (
          <>
            {calendari && (
              <Button asChild size="sm" variant="outline" className={BOTTONE_SECONDARIO}>
                <Link to={CALENDARI_SQUADRE}><CalendarDays aria-hidden="true" />{t("Calendari delle squadre")}</Link>
              </Button>
            )}
            {puoModificare && puoDareApp && (
              <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setLinkAperto(true)}>
                <Smartphone aria-hidden="true" />{scritteApp}
              </Button>
            )}
            {puoModificare && (
              <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setNuovaSquadra(true)}>
                <UsersRound aria-hidden="true" />{t("Nuova squadra")}
              </Button>
            )}
          </>
        )}
        altre={altre}
        nuovo={puoModificare ? { etichetta: t("Nuovo operaio"), breve: t("Nuovo"), onClick: () => setNuovoAperto(true) } : undefined}
      />

      <KpiMobili
        className="sm:hidden"
        voci={[
          { label: t("Operai"), valore: String(numeri.attivi) },
          { label: t("Documenti da rifare"), valore: String(numeri.documenti), tono: numeri.documenti > 0 ? "text-red-600 dark:text-red-300" : undefined, onClick: () => alterna("documenti"), attivo: acceso("documenti") },
        ]}
      />
      <div className="max-sm:hidden">
        <OperationalSummary compatto fascia label={t("Operai")} title={t("Manodopera")} icon={Users}>
          <OperationalSummaryMetric label={t("Operai")} value={numeri.attivi} hint={t("che lavorano in cantiere")} isLoading={isLoading} active={acceso("tutti")} onClick={() => alterna("tutti")} />
          <OperationalSummaryMetric label={t("Con l'app di cantiere")} value={numeri.conApp} hint={t("timbrano dal telefono")} isLoading={isLoading} active={acceso("app")} onClick={() => alterna("app")} />
          <OperationalSummaryMetric label={t("Documenti da rifare")} value={numeri.documenti} hint={t("scaduti o in scadenza")} tone="orange" isLoading={isLoading} active={acceso("documenti")} onClick={() => alterna("documenti")} />
          <OperationalSummaryMetric label={t("Senza squadra")} value={numeri.senzaSquadra} hint={t("da mettere in una squadra")} tone="orange" isLoading={isLoading} active={acceso("senza_squadra")} onClick={() => alterna("senza_squadra")} />
        </OperationalSummary>
      </div>

      <BarraElenco label={t("Cerca operai")} destra={!telefono && viste}>
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input id="cerca-operai" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={t("Cerca per nome, squadra, mezzo…")} aria-label={t("Cerca operai")} className="h-8 pl-8 sm:text-xs max-sm:h-9 max-sm:bg-white dark:max-sm:bg-card" />
        </div>
        {vista === "elenco" && numeri.nonAttivi > 0 && (
          <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:h-9")} onClick={() => { setSoloAttivi((x) => !x); setFiltro("tutti"); }} aria-pressed={!soloAttivi}>
            {soloAttivi ? t("Non più attivi ({nonAttivi})", { nonAttivi: String(numeri.nonAttivi) }) : t("Torna agli attivi")}
          </Button>
        )}
        {telefono && viste}
      </BarraElenco>

      {vista === "squadre" && <SquadreOperai puoModificare={puoModificare} cerca={cerca} onNuova={() => setNuovaSquadra(true)} />}
      {vista === "elenco" && <ElencoOperai cerca={cerca} filtro={filtro} soloAttivi={soloAttivi} onTogliFiltri={togliFiltri} onNuovo={puoModificare ? () => setNuovoAperto(true) : undefined} />}

      {linkAperto && <DaiAppDialog onClose={() => setLinkAperto(false)}
        persone={senzaApp.map((o) => ({ id: o.id, employee_id: o.employee_id as string, nome: `${o.cognome} ${o.nome}`.trim(), mansione: o.mansione, telefono: o.telefono }))} />}
      <OperaioDialog
        aperto={nuovoAperto}
        onAperto={setNuovoAperto}
        onSalvato={(id) => navigate(`/azienda/manodopera/operai/${id}`)}
      />
      <SquadraDialog
        aperto={nuovaSquadra}
        onAperto={setNuovaSquadra}
        onSalvata={() => cambiaVista("squadre")}
      />
    </div>
  );
}

// ── Vista «Squadre» ──────────────────────────────────────────────────────────

function SquadreOperai({ puoModificare, cerca, onNuova }: { puoModificare: boolean; cerca: string; onNuova: () => void }) {
  const t = useT();
  const perms = usePermissions();
  const [params, setParams] = useSearchParams();
  const richiesta = params.get("squadra");
  const { data: squadre = [], isLoading, error, refetch, isFetching } = useSquadre();
  const { data: operai = [] } = useOperai();
  const { data: giornata = [] } = useGiornataOperai(oggiRoma());
  const sciogli = useSciogliSquadra();
  const [modifica, setModifica] = useState<Squadra | null>(null);
  const [suCommessa, setSuCommessa] = useState<Squadra | null>(null);
  const [daSciogliere, setDaSciogliere] = useState<Squadra | null>(null);
  const [perNuova, setPerNuova] = useState<string[] | null>(null);

  const stati = useStatiAppOperai().data;
  const statoOggi = useMemo(() => new Map(giornata.map((r) => [r.profilo_id, statoNoto(r.stato)])), [giornata]);
  const senzaSquadra = useMemo(() => operai.filter((o) => o.attivo && !o.squadra_id), [operai]);
  const linkCommesse = perms.canViewOrders === true || perms.isAdmin;
  const linkCalendari = !perms.isLoading && (perms.canViewSettingsOrders === true || perms.isAdmin);
  const selezionata = squadre.find(s => s.id === richiesta);
  const q = cerca.trim().toLowerCase();
  const visibili = (selezionata ? [selezionata] : squadre).filter((s) => !q
    || [s.nome, ...s.componenti.map((p) => `${p.nome} ${p.cognome}`), ...s.commesse.flatMap((c) => [c.codice, c.cliente])].some((x) => x?.toLowerCase().includes(q)));

  if (error) return <ErroreCaricamento testo={t("Non riesco a caricare le squadre.")} onRiprova={() => refetch()} inCorso={isFetching} />;
  if (isLoading) return <ScheletroLista />;

  return (
    <div className="space-y-3">
      {richiesta && <p className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">{selezionata ? t("Squadra selezionata: {nome}.", { nome: String(selezionata.nome ?? "") }) : t("La squadra richiesta non è attiva o non è disponibile.")} <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setParams(prev => { const next = new URLSearchParams(prev); next.delete("squadra"); return next; }, { replace: true })}>{t("Mostra tutte le squadre")}</Button></p>}
      {squadre.length === 0 ? (
        <div className="rounded-2xl border border-dashed bg-white px-6 py-10 text-center dark:bg-card">
          <UsersRound className="mx-auto h-8 w-8 text-orange-500" aria-hidden="true" />
          <p className="mt-3 font-semibold text-slate-900 dark:text-foreground">{t("Non ci sono ancora squadre")}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            {t("Dai un nome alla squadra, scegli chi ci lavora e chi la guida. Poi la metti sulle commesse: i suoi operai si trovano il cantiere nell'app.")}
          </p>
          {puoModificare && (
            <Button onClick={onNuova} className="mt-4 gap-1.5 bg-gradient-to-r from-orange-500 to-eic-amber-strong text-white hover:from-orange-600 hover:to-amber-600">
              <Plus className="h-4 w-4" aria-hidden="true" />{t("Crea la prima squadra")}
            </Button>
          )}
        </div>
      ) : (
        <div className="grid items-start gap-3 lg:grid-cols-2">
          {visibili.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground lg:col-span-2">{t("Nessuna squadra corrisponde ai filtri.")}</p>}
          {visibili.map((s) => (
            <article key={s.id} className="flex flex-col overflow-hidden rounded-2xl border bg-white shadow-sm dark:bg-card" aria-label={s.nome}>
              <div className="h-1.5" style={{ backgroundColor: s.colore ?? "#94A3B8" }} aria-hidden="true" />
              <div className="flex items-start justify-between gap-3 px-4 pb-2 pt-3">
                <div className="min-w-0">
                  <h3 className="truncate text-base font-semibold text-slate-950 dark:text-foreground">{s.nome}</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {s.componenti.length === 1 ? t("1 operaio") : t("{n} operai", { n: s.componenti.length })}
                    {s.responsabile ? (
                      <> · <Crown className="inline h-3 w-3 text-orange-600 dark:text-orange-300" aria-hidden="true" /> {s.responsabile.nome} {s.responsabile.cognome}
                        {!s.responsabile.e_componente && <span> ({s.responsabile.mansione ?? t("fuori squadra")})</span>}
                      </>
                    ) : ` ${t("· nessun responsabile")}`}
                  </p>
                </div>
                {puoModificare && (
                  <div className="flex shrink-0 items-center gap-1">
                    <Button size="sm" variant="outline" className="h-8 gap-1.5 max-sm:w-8 max-sm:px-0" aria-label={t("Modifica {nome}", { nome: String(s.nome ?? "") })} onClick={() => setModifica(s)}>
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" /><span className="max-sm:hidden">{t("Modifica")}</span>
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={t("Altre azioni per {nome}", { nome: String(s.nome ?? "") })}>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {linkCommesse && <DropdownMenuItem onSelect={() => setSuCommessa(s)}>{t("Mettila su una commessa")}</DropdownMenuItem>}
                        <DropdownMenuItem className="text-red-600 focus:text-red-700 dark:text-red-300 dark:focus:text-red-300" onSelect={() => setDaSciogliere(s)}>{t("Sciogli la squadra")}</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                )}
              </div>

              {linkCalendari && <Link to={percorsoSquadra(CALENDARI_SQUADRE, s.id)} className="mx-4 mb-3 inline-flex items-center gap-1.5 self-start text-xs font-medium text-primary hover:underline"><CalendarDays className="h-3.5 w-3.5" />{t("Calendario Google della squadra")}</Link>}
              {s.componenti.length === 0 ? (
                <p className="px-4 pb-3 text-sm text-muted-foreground">{t("Nessun operaio: premi «Modifica» e scegli chi ci lavora.")}</p>
              ) : (
                <ul className="divide-y border-y">
                  {s.componenti.map((p) => {
                    const st = statoOggi.get(p.id);
                    return (
                      <li key={p.id} className="flex items-center gap-2.5 px-4 py-2">
                        <AvatarOperaio nome={p.nome} cognome={p.cognome} colore={p.colore_avatar} pallino={st ? PALLINO_STATO[st] : undefined} />
                        <Link to={`/azienda/manodopera/operai/${p.id}`} className="tap-compact min-w-0 flex-1 truncate text-sm text-slate-800 hover:text-orange-700 dark:text-foreground dark:hover:text-orange-300">
                          {p.nome} {p.cognome}
                          {s.responsabile?.id === p.id && <Crown className="ml-1 inline h-3 w-3 text-orange-600 dark:text-orange-300" aria-label={t("responsabile")} />}
                          {p.mansione && <span className="text-muted-foreground"> · {p.mansione}</span>}
                        </Link>
                        {st && <span className="shrink-0 text-[11px] text-muted-foreground">{etichettaGiornata(st)}</span>}
                        <StatoAppOperaio accesso={stati?.[p.id]} />
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="mt-auto space-y-1.5 px-4 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-muted-foreground">{t("Commesse")}</p>
                {s.commesse.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {t("Non è su nessuna commessa.")}
                    {puoModificare && linkCommesse && (
                      <> <button type="button" className="font-medium text-orange-700 hover:underline dark:text-orange-300" onClick={() => setSuCommessa(s)}>{t("Mettila al lavoro")}</button></>
                    )}
                  </p>
                ) : (
                  <ul className="flex flex-wrap gap-1.5">
                    {s.commesse.map((c) => {
                      const testo = [c.codice, c.cliente].filter(Boolean).join(" · ") || t("Commessa");
                      const quando = c.dal && !c.oggi ? ` · ${t("dal {data}", { data: formatDateIt(c.dal) })}` : c.al ? ` · ${t("fino al {data}", { data: formatDateIt(c.al) })}` : "";
                      const cls = cn(
                        "inline-flex max-w-full items-center gap-1 truncate rounded-full border px-2.5 py-1 text-xs",
                        c.oggi ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200" : "border-slate-200 bg-white text-slate-600 dark:border-border dark:bg-card dark:text-muted-foreground",
                      );
                      return (
                        <li key={c.order_id} className="max-w-full">
                          {linkCommesse
                            ? <Link to={`/azienda/ordini/${c.order_id}`} className={cn(cls, "tap-compact hover:border-orange-300 dark:hover:border-orange-500/30")}>{testo}{quando}</Link>
                            : <span className={cls}>{testo}{quando}</span>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {senzaSquadra.length > 0 && squadre.length > 0 && (
        <section className="rounded-2xl border border-dashed bg-white px-4 py-3 dark:bg-card" aria-label={t("Operai senza squadra")}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-900 dark:text-foreground">
              {t("Senza squadra")} <span className="font-normal text-muted-foreground">· {senzaSquadra.length}</span>
            </p>
            {puoModificare && (
              <Button size="sm" variant="ghost" className="h-8 gap-1.5 text-orange-700 dark:text-orange-300" onClick={() => setPerNuova(senzaSquadra.map((o) => o.id))}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />{t("Fanne una squadra")}
              </Button>
            )}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
            {senzaSquadra.map((o) => (
              <li key={o.id}>
                <Link to={`/azienda/manodopera/operai/${o.id}`} className="tap-compact flex items-center gap-1.5 text-sm text-slate-700 hover:text-orange-700 dark:text-muted-foreground dark:hover:text-orange-300">
                  <AvatarOperaio nome={o.nome} cognome={o.cognome} colore={o.colore_avatar} />
                  {o.nome} {o.cognome}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {modifica && <SquadraDialog aperto={!!modifica} onAperto={(v) => { if (!v) setModifica(null); }} squadra={modifica} />}
      {perNuova && <SquadraDialog aperto={!!perNuova} onAperto={(v) => { if (!v) setPerNuova(null); }} preselezionati={perNuova} />}
      {suCommessa && <SquadraCommessaDialog aperto={!!suCommessa} onAperto={(v) => { if (!v) setSuCommessa(null); }} squadraId={suCommessa.id} />}

      <AlertDialog open={!!daSciogliere} onOpenChange={(o) => { if (!o) setDaSciogliere(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Sciogli «{nome}»?", { nome: String(daSciogliere?.nome ?? "") })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Gli operai restano, senza squadra. Dalle commesse spariscono gli accessi dati dalla squadra; le ore già timbrate restano.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              onClick={() => {
                if (!daSciogliere) return;
                const nome = daSciogliere.nome;
                sciogli.mutate(daSciogliere.id, {
                  onSuccess: () => toast.success(t("«{nome}» sciolta", { nome })),
                  onError: (err) => toast.error(messaggioErroreOperai(err, t("Non sono riuscito a sciogliere la squadra. Riprova tra qualche secondo."))),
                });
                setDaSciogliere(null);
              }}
            >
              {t("Sciogli")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ── Vista «Elenco» ───────────────────────────────────────────────────────────

function ElencoOperai({ cerca, filtro, soloAttivi, onTogliFiltri, onNuovo }: {
  cerca: string; filtro: FiltroElenco; soloAttivi: boolean; onTogliFiltri: () => void; onNuovo?: () => void;
}) {
  const t = useT();
  const { data = [], isLoading, error, refetch, isFetching } = useOperai();
  const [tabella, setTabella] = useState<HTMLDivElement | null>(null);
  const stati = useStatiAppOperai().data;

  const righe = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    return data.filter((o) => {
      if (soloAttivi !== o.attivo) return false;
      if (filtro === "app" && stati?.[o.id]?.stato !== "attivo") return false;
      if (filtro === "documenti" && !(o.documenti_scaduti > 0 || o.documenti_in_scadenza > 0)) return false;
      if (filtro === "senza_squadra" && o.squadra_id) return false;
      if (!q) return true;
      return [o.nome, o.cognome, `${o.nome} ${o.cognome}`, `${o.cognome} ${o.nome}`, o.mansione, o.telefono, o.mezzi, o.squadra].some((x) => x?.toLowerCase().includes(q));
    });
  }, [data, cerca, soloAttivi, filtro, stati]);

  return (
    <>
      {error ? (
        <ErroreCaricamento testo={t("Non riesco a caricare gli operai.")} onRiprova={() => refetch()} inCorso={isFetching} />
      ) : isLoading ? (
        <ScheletroLista />
      ) : data.length === 0 ? (
        <NessunOperaio onNuovo={onNuovo} />
      ) : righe.length === 0 ? (
        <p className="rounded-xl border border-dashed bg-white px-4 py-8 text-center text-sm text-muted-foreground dark:bg-card">
          {t("Nessun operaio con questi filtri.")}{" "}
          <button type="button" className="font-medium text-orange-700 hover:underline dark:text-orange-300" onClick={onTogliFiltri}>{t("Togli i filtri")}</button>
        </p>
      ) : (
        <>
          <div className="elenco-telefono divide-y overflow-hidden rounded-xl border bg-white sm:hidden dark:bg-card">
            {righe.map((o) => (
              <RigaMobile
                key={o.id}
                to={`/azienda/manodopera/operai/${o.id}`}
                sinistra={<AvatarOperaio nome={o.nome} cognome={o.cognome} colore={o.colore_avatar} />}
                titolo={`${o.nome} ${o.cognome}`}
                sottotitolo={[o.squadra, o.mansione, o.mezzi].filter(Boolean).join(" · ") || undefined}
                altra={<>{t("Documenti")}: <DocumentiTesto o={o} /></>}
                stato={<StatoAppOperaio accesso={stati?.[o.id]} />}
              />
            ))}
          </div>

          <div className="hidden overflow-hidden rounded-xl border bg-white sm:block dark:bg-card">
            <BarraScorrimentoOrizzontale contenitore={tabella} className="mx-3" />
            <div ref={setTabella} className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-sm">
              <thead className="bg-slate-50 text-left text-xs font-medium text-slate-500 dark:bg-muted dark:text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-1.5">{t("Operaio")}</th>
                  <th scope="col" className="px-3 py-1.5">{t("Mansione")}</th>
                  <th scope="col" className="px-3 py-1.5">{t("Squadra")}</th>
                  <th scope="col" className="px-3 py-1.5">{t("Telefono")}</th>
                  <th scope="col" className="px-3 py-1.5">{t("Documenti")}</th>
                  <th scope="col" className="px-3 py-1.5">{t("Mezzo in carico")}</th>
                  <th scope="col" className="px-3 py-1.5 text-center">{t("Cantieri")}</th>
                  <th scope="col" className="px-3 py-1.5">{t("App")}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {righe.map((o) => <RigaElenco key={o.id} o={o} accesso={stati?.[o.id]} />)}
              </tbody>
            </table>
            </div>
          </div>
        </>
      )}
    </>
  );
}

function RigaElenco({ o, accesso }: { o: OperaioElenco; accesso?: AccessoOperaio }) {
  const navigate = useNavigate();
  return (
    <tr className="cursor-pointer hover:bg-slate-50 dark:hover:bg-muted" onClick={() => navigate(`/azienda/manodopera/operai/${o.id}`)}>
      <td className="px-3 py-1.5">
        <Link
          to={`/azienda/manodopera/operai/${o.id}`}
          onClick={(e) => e.stopPropagation()}
          className="flex items-center gap-2.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <AvatarOperaio nome={o.nome} cognome={o.cognome} colore={o.colore_avatar} />
          <span className="min-w-0">
            <span className="block truncate font-medium text-slate-900 dark:text-foreground">{o.nome} {o.cognome}</span>

          </span>
        </Link>
      </td>
      <td className="px-3 py-1.5">
        {o.mansione || "—"}
      </td>
      <td className="px-3 py-1.5">
        {o.squadra ? (
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-muted-foreground">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: o.squadra_colore ?? "#94A3B8" }} aria-hidden="true" />{o.squadra}
          </span>
        ) : <span className="text-muted-foreground">—</span>}
      </td>
      <td className="px-3 py-1.5 tabular-nums text-slate-700 dark:text-muted-foreground">
        {o.telefono ? <a href={`tel:${o.telefono}`} onClick={(e) => e.stopPropagation()} className="hover:text-orange-700 hover:underline dark:hover:text-orange-300">{o.telefono}</a> : "—"}
      </td>
      <td className="px-3 py-1.5"><DocumentiTesto o={o} /></td>
      <td className="max-w-[12rem] truncate px-3 py-1.5 text-slate-700 dark:text-muted-foreground">{o.mezzi ?? "—"}</td>
      <td className="px-3 py-1.5 text-center tabular-nums">{o.cantieri_attivi || "—"}</td>
      <td className="px-3 py-1.5">
        <StatoAppOperaio accesso={accesso} />
      </td>
    </tr>
  );
}

function DocumentiTesto({ o }: { o: OperaioElenco }) {
  const t = useT();
  if (o.documenti_scaduti > 0) {
    return <span className="font-medium text-red-600 dark:text-red-300">{o.documenti_scaduti === 1 ? t("1 scaduto") : t("{importo} scaduti", { importo: String(o.documenti_scaduti ?? "") })}</span>;
  }
  if (o.documenti_in_scadenza > 0 && o.prossima_scadenza) {
    return <span className="text-amber-700 max-sm:text-orange-700 dark:text-amber-300 dark:max-sm:text-orange-300">{t("Scade il {data}", { data: formatDateIt(o.prossima_scadenza) })}</span>;
  }
  if (o.prossima_scadenza) return <span className="text-emerald-700 dark:text-emerald-300">{t("In regola")}</span>;
  return <span className="text-muted-foreground">{t("Nessuno")}</span>;
}

// ── Stati comuni ─────────────────────────────────────────────────────────────

function NessunOperaio({ onNuovo }: { onNuovo?: () => void }) {
  const t = useT();
  return (
    <div className="rounded-2xl border border-dashed bg-white px-6 py-10 text-center dark:bg-card">
      <HardHat className="mx-auto h-8 w-8 text-orange-500" aria-hidden="true" />
      <p className="mt-3 font-semibold text-slate-900 dark:text-foreground">{t("Non ci sono ancora operai")}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
        {t("Aggiungi chi lavora nei tuoi cantieri. Se è già nel Personale, apri la sua scheda e accendi «Lavora in cantiere».")}
      </p>
      {onNuovo && (
        <Button onClick={onNuovo} className="mt-4 gap-1.5 bg-gradient-to-r from-orange-500 to-eic-amber-strong text-white hover:from-orange-600 hover:to-amber-600">
          <Plus className="h-4 w-4" aria-hidden="true" />{t("Aggiungi il primo operaio")}
        </Button>
      )}
    </div>
  );
}

function ErroreCaricamento({ testo, onRiprova, inCorso }: { testo: string; onRiprova: () => void; inCorso: boolean }) {
  const t = useT();
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50/60 px-6 py-8 text-center dark:border-amber-500/30 dark:bg-amber-500/10">
      <Clock className="h-6 w-6 text-amber-600 dark:text-amber-300" aria-hidden="true" />
      <p className="text-sm font-medium text-slate-900 dark:text-foreground">{testo}</p>
      <Button variant="outline" size="sm" onClick={onRiprova} disabled={inCorso} className="gap-1.5">
        <RefreshCw className={cn("h-4 w-4", inCorso && "animate-spin")} aria-hidden="true" />{t("Riprova")}
      </Button>
    </div>
  );
}

function ScheletroLista() {
  const t = useT();
  return (
    <div className="space-y-2" aria-busy="true" aria-label={t("Caricamento")}>
      {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full rounded-lg" />)}
    </div>
  );
}
