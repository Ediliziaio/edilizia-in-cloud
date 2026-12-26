import { OperationalDateRange } from "@/components/orders/OperationalDateRange";
import { useOperationalDeletion } from "@/hooks/useOperationalDeletion";
import { OperationalExtraFilters } from "@/components/orders/OperationalExtraFilters";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { TestataScheda, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { PipelineCardHeading } from "@/components/orders/PipelineDrag";
import { useOperationalViewMemory } from "@/hooks/useOperationalViewMemory";
import {
  useOperationalArchive,
  inOperationalScope,
} from "@/hooks/useOperationalArchive";
import { OperationalHelp } from "@/components/orders/OperationalHelp";
import { OperationalArchive } from "@/components/orders/OperationalArchive";
import { OperationalTable } from "@/components/orders/OperationalTable";
import { PaginaVuota } from "@/components/dashboard/PezziCruscotti";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { Fragment, useMemo, useState } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { Link, useSearchParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { listaSopralluoghiBacheca } from "@/lib/api/surveysBoard";
import { withAbortableClientTimeout } from "@/lib/query-timeout";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { usePermissions } from "@/hooks/usePermissions";
import { sopralluoghiAuthorization } from "@/lib/authorization/commercialiAccess";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Map as IconaScheda,
  ClipboardList,
  MapPin,
  Search,
  Calendar,
  CalendarClock,
  AlertCircle,
  Settings,
  Phone,
  User,
  Navigation,
  FileCheck,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { OperationalViewSwitch } from "@/components/orders/OperationalViewSwitch";
import { OperationalBoard } from "@/components/orders/OperationalBoard";
import { usePipelineTransition } from "@/hooks/usePipelineTransition";
import { PianificaSopralluogoDialog } from "@/components/sopralluoghi/PianificaSopralluogoDialog";
import { TipoSopralluogoBadge } from "@/components/sopralluoghi/TipoSopralluogoBadge";
import {
  FASI,
  contaPerFase,
  cosaFareOra,
  cosaManca,
  fasePratica,
  filtraBacheca,
  GRUPPI_AGENDA,
  gruppoAgenda,
  linkNavigatore,
  luogo,
  ordinaBacheca,
  quandoIn,
  type FasePratica,
  type FiltriBacheca,
  type PeriodoFiltro,
  type SopralluogoBacheca,
} from "@/lib/sopralluoghi/bacheca";
import {
  FILTRI_SOPRALLUOGHI,
  leggiFiltriBacheca,
  scriviFiltriBacheca,
} from "@/lib/sopralluoghi/filtriBacheca";
import { useFormatiCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { linkTelefono } from "@/hooks/campo/useCampoGiornata";

const COLORI: Record<
  FasePratica,
  { badge: string; bordo: string; descrizione: string }
> = {
  da_pianificare: {
    badge: "bg-slate-100 text-slate-700",
    bordo: "#64748b",
    descrizione: "Fissa data e tecnico",
  },
  pianificato: {
    badge: "bg-sky-50 text-sky-700",
    bordo: "#0284c7",
    descrizione: "Appuntamenti già fissati",
  },
  in_corso: {
    badge: "bg-orange-50 text-orange-700",
    bordo: "#ea580c",
    descrizione: "Rilievi da completare",
  },
  completato: {
    badge: "bg-emerald-50 text-emerald-700",
    bordo: "#059669",
    descrizione: "In attesa della firma cliente",
  },
  firmato: {
    badge: "bg-violet-50 text-violet-700",
    bordo: "#7c3aed",
    descrizione: "Pronti per il preventivo",
  },
  preventivo: {
    badge: "bg-teal-50 text-teal-700",
    bordo: "#0d9488",
    descrizione: "Pratiche collegate a preventivo o commessa",
  },
};
const TONO = {
  normale: "text-slate-500",
  oggi: "font-medium text-orange-700",
  ritardo: "font-medium text-red-600",
  nessuna: "text-slate-500",
};
/** Rilievo già cominciato: la data passata non è un ritardo, conta cosa manca. */
const VISITA_COMINCIATA: readonly FasePratica[] = ["in_corso", "completato", "firmato", "preventivo"];
const PERIODI: { value: PeriodoFiltro; label: string }[] = [
  { value: "tutti", label: "Tutte le date" },
  { value: "oggi", label: "Oggi" },
  { value: "settimana", label: "Prossimi 7 giorni" },
  { value: "mese", label: "Prossimi 30 giorni" },
  { value: "in_ritardo", label: "In ritardo" },
  { value: "senza_data", label: "Senza data" },
  { value: "personalizzato", label: "Intervallo di date" },
];

function Scheda({ s, adesso }: { s: SopralluogoBacheca; adesso: Date }) {
  const t = useT();
  const { locale } = useFormatiCampo();
  const fase = fasePratica(s);
  if (!fase) return null;
  const q = quandoIn(t, locale, s.scheduled_at, adesso, VISITA_COMINCIATA.includes(fase));
  const manca = cosaManca(s, t);
  const naviga = linkNavigatore(s);
  return (
    <Card className="min-w-0 rounded-lg border-slate-200  bg-white shadow-sm transition hover:border-orange-200 hover:shadow-sm">
      <CardContent className="flex flex-col gap-2 p-2">
        <div className="min-w-0 flex-1 space-y-1">
          <PipelineCardHeading>
            <Link
              to={`/azienda/sopralluoghi/${s.id}`}
              className="min-w-0 max-w-full truncate font-mono text-xs font-semibold text-primary hover:underline"
              title={s.code}
            >
              {s.code}
            </Link>
            <TipoSopralluogoBadge tipo={s.tipo} soloCommerciale />
          </PipelineCardHeading>
          <Link
            to={`/azienda/sopralluoghi/${s.id}`}
            className="block truncate text-sm font-semibold text-slate-900 hover:text-primary"
            title={s.cliente_nome || t("Cliente non indicato")}
          >
            {s.cliente_nome || t("Cliente non indicato")}
          </Link>
          <p className={cn("flex items-start gap-1.5 text-xs", TONO[q.tono])}>
            <Calendar className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {q.testo}
          </p>
          <p className="flex items-start gap-1.5 text-xs text-slate-500">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {naviga ? (
              <a href={naviga} target="_blank" rel="noreferrer" className="line-clamp-2 hover:text-primary hover:underline" title={t("Portami lì")}>{luogo(s)}</a>
            ) : (
              <span className="line-clamp-2">{luogo(s) || t("Indirizzo da indicare")}</span>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <User className="h-3 w-3" />
              {s.tecnico_nome || t("Tecnico da assegnare")}
            </span>
            {s.cliente_telefono && (
              <a
                href={linkTelefono(s.cliente_telefono) ?? undefined}
                className="inline-flex items-center gap-1 text-sky-700 hover:underline"
              >
                <Phone className="h-3 w-3" />
                {s.cliente_telefono}
              </a>
            )}
          </div>
        </div>
        {manca && (
          <p className="border-t pt-2 text-xs font-medium text-orange-700">{manca}</p>
        )}
      </CardContent>
    </Card>
  );
}

function PipelineSopralluoghi({
  righe,
  adesso,
  puoCreare,
  pianifica,
  onMove,
  saving,
}: {
  righe: SopralluogoBacheca[];
  adesso: Date;
  puoCreare: boolean;
  pianifica: (s: SopralluogoBacheca) => void;
  onMove: (id: string, target: string) => void;
  saving: boolean;
}) {
  const t = useT();
  const navigate = useNavigate();
  const accent: Record<FasePratica, string> = {
    da_pianificare: "border-t-slate-500",
    pianificato: "border-t-sky-500",
    in_corso: "border-t-orange-500",
    completato: "border-t-emerald-500",
    firmato: "border-t-violet-500",
    preventivo: "border-t-teal-500",
  };
  return (
    <>
      <OperationalBoard
        label={t("Pipeline sopralluoghi")}
        onOpen={(s) => navigate(`/azienda/sopralluoghi/${s.id}`)}
        renderActions={(s) =>
          puoCreare &&
          ["da_pianificare", "pianificato"].includes(fasePratica(s) ?? "") ? (
            <Button
              size="icon"
              variant="ghost"
              className="h-6 w-6"
              aria-label={t("Pianifica")}
              title={t("Pianifica sopralluogo")}
              onClick={() => pianifica(s)}
            >
              <CalendarClock className="h-3.5 w-3.5" />
            </Button>
          ) : null
        }
        onMove={puoCreare ? onMove : undefined}
        disabled={saving}
        getLabel={(s) => s.code}
        columns={FASI.map(({ fase, etichetta }) => ({
          id: fase,
          label: t(etichetta),
          hint: t(COLORI[fase].descrizione),
          accent: accent[fase],
          items: righe
            .filter((s) => fasePratica(s) === fase)
            .sort((a, b) =>
              ["completato", "firmato", "preventivo"].includes(fase)
                ? (
                    b.scheduled_at ||
                    b.updated_at ||
                    b.created_at
                  ).localeCompare(
                    a.scheduled_at || a.updated_at || a.created_at,
                  )
                : 0,
            ),
        }))}
        renderCard={(s) => <Scheda s={s} adesso={adesso} />}
      />
    </>
  );
}

export default function SopralluoghiList() {
  const t = useT();
  const { locale } = useFormatiCampo();
  const vaiA = useNavigate();
  const permessi = usePermissions();
  const puoCreare = !permessi.solaLettura && sopralluoghiAuthorization(permessi).crea;
  const companyId = useEffectiveCompanyId();
  const [params, setParams] = useSearchParams();
  useOperationalViewMemory("sop", [
    "sop_vista",
    "sop_ambito",
    "sop_cerca",
    "sop_fase",
    "sop_periodo", "sop_da", "sop_a",
    "sop_tecnico",
    "sop_tipo",
    "sop_senza_preventivo",
    "sop_ferme",
  ], { restoreView: false });
  const filtri = useMemo(() => leggiFiltriBacheca(params), [params]);
  // Telefono: sempre l'elenco a righe (la bacheca a colonne è da tablet in su).
  const telefono = useIsMobile();
  const vista = !telefono && params.get("sop_vista") === "pipeline" ? "pipeline" : "elenco";
  const [pagina, setPagina] = useState(1);
  const [daPianificare, setDaPianificare] = useState<SopralluogoBacheca | null>(
    null,
  );
  const {
    data: tutti = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ["sopralluoghi-bacheca", companyId],
    enabled: !!companyId,
    retry: false,
    queryFn: ({ signal }) => withAbortableClientTimeout(
      readSignal => listaSopralluoghiBacheca(companyId as string, readSignal),
      "Caricamento sopralluoghi", 20_000, signal,
    ),
  });
  const movement = usePipelineTransition({
    kind: "survey",
    enabled: puoCreare,
    onPlan: (id) => setDaPianificare(tutti.find((s) => s.id === id) ?? null),
  });
  const moveSurvey = (id: string, target: string) => {
    const s = tutti.find((s) => s.id === id);
    if (!s) return;
    movement.request(
      {
        id: s.id,
        label: s.code,
        status: s.status,
        stage: fasePratica(s) ?? "",
        href: `/azienda/sopralluoghi/${s.id}`,
        scheduled: s.scheduled_at,
        linked: !!(s.estimate_id || s.order_id),
      },
      target,
    );
  };

  const { data: staff = [] } = useCompanyStaffUsers(companyId);
  const adesso = useMemo(() => new Date(), [tutti]); // eslint-disable-line react-hooks/exhaustive-deps
  const ora = useMemo(() => cosaFareOra(tutti, adesso), [tutti, adesso]);
  const base = useMemo(
    () => filtraBacheca(tutti, { ...filtri, fase: "tutte" }, adesso),
    [tutti, filtri, adesso],
  );
  const conteggi = useMemo(() => contaPerFase(base), [base]);
  const archive = useOperationalArchive(
    "sop_ambito",
    filtri.fase !== "tutte" || vista === "elenco" ? "all" : "active",
  );
  const elencoCompleto = useMemo(
    () => ordinaBacheca(filtraBacheca(tutti, filtri, adesso), adesso),
    [tutti, filtri, adesso],
  );
  const elenco = elencoCompleto.filter((s) =>
    inOperationalScope(fasePratica(s) === "preventivo", archive.scope),
  );
  const totale = Object.values(contaPerFase(tutti)).reduce((a, b) => a + b, 0);
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026): senza un ordine scelto
  // resta quello della bacheca.
  const colonneSop = useTabellaAScelta<(typeof elenco)[number]>("sopralluoghi", [
    { chiave: "codice", titolo: t("Codice"), prima: true, valore: (s) => s.code },
    { chiave: "data", titolo: t("Data e ora"), valore: (s) => s.scheduled_at ?? null },
    { chiave: "cliente", titolo: t("Cliente"), valore: (s) => s.cliente_nome ?? null },
    { chiave: "fase", titolo: t("Fase"), valore: (s) => FASI.findIndex((f) => f.fase === fasePratica(s)) },
    { chiave: "manca", titolo: t("Cosa manca"), valore: (s) => cosaManca(s, t) },
    { chiave: "tecnico", titolo: t("Tecnico"), valore: (s) => s.tecnico_nome ?? null },
    { chiave: "indirizzo", titolo: t("Indirizzo"), valore: (s) => luogo(s) || null },
    { chiave: "telefono", titolo: t("Telefono"), valore: (s) => s.cliente_telefono ?? null },
    { chiave: "tipo", titolo: t("Tipo"), valore: (s) => (s.tipo === "commerciale" ? 0 : 1) },
    { chiave: "azioni", titolo: t("Azioni"), ultima: true },
  ]);
  const elencoOrdinato = colonneSop.ordina(elenco);
  const pagine = Math.max(1, Math.ceil(elenco.length / 24));
  const paginaAttuale = Math.min(pagina, pagine);
  const selection = useOperationalDeletion("surveys", elencoOrdinato.slice((paginaAttuale - 1) * 24, paginaAttuale * 24).map(s => ({
    id: s.id, label: s.code, href: `/azienda/sopralluoghi/${s.id}`,
    phase: { id: s.id, label: s.code, href: `/azienda/sopralluoghi/${s.id}`, status: s.status, stage: fasePratica(s) ?? "", scheduled: s.scheduled_at, linked: !!(s.estimate_id || s.order_id) },
    values: { cliente: s.cliente_nome ?? "", indirizzo: s.address ?? "", tecnico: s.tecnico_nome ?? "", data: s.scheduled_at ?? "", stato: FASI.find(f => f.fase === fasePratica(s))?.etichetta ?? s.status },
  })), puoCreare && vista === "elenco", {
    canDelete: !!permessi.isAdmin,
    filename: "sopralluoghi", columns: [{ key: "documento", label: "Codice" }, { key: "cliente", label: "Cliente" }, { key: "indirizzo", label: "Indirizzo" }, { key: "tecnico", label: "Tecnico" }, { key: "data", label: "Appuntamento" }, { key: "stato", label: "Fase" }],
  });
  const inPagina = elencoOrdinato.slice((paginaAttuale - 1) * 24, paginaAttuale * 24);
  // I gruppi (Oggi, Prossimi…) valgono con l'ordine di serie; chi ordina per una colonna vuole un elenco solo.
  const perGruppo = colonneSop.ordinamento
    ? [{ gruppo: "tutti", titolo: null as string | null, quanti: 0, righe: inPagina }]
    : GRUPPI_AGENDA.map((g) => ({
        gruppo: g.gruppo as string,
        titolo: t(g.etichetta) as string | null,
        quanti: elenco.filter((s) => gruppoAgenda(s, adesso) === g.gruppo).length,
        righe: inPagina.filter((s) => gruppoAgenda(s, adesso) === g.gruppo),
      })).filter((g) => g.righe.length > 0);
  const imposta = (p: Partial<FiltriBacheca>) => {
    setPagina(1);
    setParams(
      (prima) => {
        const next = scriviFiltriBacheca(prima, p);
        if (p.fase) next.set("sop_ambito", "all");
        return next;
      },
      { replace: true },
    );
  };
  const azzera = () => imposta(FILTRI_SOPRALLUOGHI);
  const attivi =
    Number(filtri.fase !== "tutte") +
    Number(filtri.periodo !== "tutti") +
    Number(filtri.tecnico !== "tutti") +
    Number(!!filtri.testo?.trim()) +
    Number(!!filtri.soloSenzaPreventivo) +
    Number(!!filtri.soloBozzeFerme);

  return (
    <div className="min-w-0 space-y-3">
      {/* Testata comune delle schede di Commesse (25/11/2026): niente frase sotto il titolo,
          «Modelli e impostazioni» nel «⋯», «Nuovo» arancio sfumato come «Nuova Commessa». */}
      <TestataScheda
        icona={IconaScheda} titolo={t("Sopralluoghi")}
        altre={permessi.isAdmin || permessi.canViewSettingsCustomization ? [{ etichetta: t("Modelli e impostazioni"), icona: Settings, onSelect: () => vaiA("/azienda/impostazioni/sopralluoghi") }] : undefined}
        nuovo={puoCreare ? { etichetta: t("Nuovo sopralluogo"), onClick: () => vaiA("/azienda/sopralluoghi/nuovo") } : undefined}
      />
      {!isError && (
        <OperationalSummary label={t("Riepilogo sopralluoghi")} title={t("Dalla visita al preventivo")} icon={Calendar} note={t("I numeri principali seguono le regole dell’agenda e delle fasi. Seleziona un indicatore per filtrare.")}>
          {isLoading ? (
            [0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 rounded-lg" />
            ))
          ) : (
            <>
              <OperationalSummaryMetric
                label={t("Oggi in agenda")}
                value={ora.oggi.length}
                icon={Calendar}
                tone="blue"
                onClick={() =>
                  imposta({ ...FILTRI_SOPRALLUOGHI, periodo: "oggi" })
                }
                active={filtri.periodo === "oggi"}
              />
              <OperationalSummaryMetric
                label={t("Da pianificare")}
                value={contaPerFase(tutti).da_pianificare}
                icon={CalendarClock}
                tone="amber"
                onClick={() =>
                  imposta({ ...FILTRI_SOPRALLUOGHI, fase: "da_pianificare" })
                }
                active={filtri.fase === "da_pianificare"}
              />
              <OperationalSummaryMetric
                label={t("In ritardo")}
                value={ora.inRitardo.length}
                icon={AlertCircle}
                tone={ora.inRitardo.length > 0 ? "red" : "green"}
                onClick={() =>
                  imposta({ ...FILTRI_SOPRALLUOGHI, periodo: "in_ritardo" })
                }
                active={filtri.periodo === "in_ritardo"}
              />
              <OperationalSummaryMetric
                label={t("Da preventivare")}
                value={ora.senzaPreventivo.length}
                icon={FileCheck}
                tone="green"
                hint={t("completati o firmati")}
                onClick={() =>
                  imposta({ ...FILTRI_SOPRALLUOGHI, soloSenzaPreventivo: true })
                }
                active={filtri.soloSenzaPreventivo}
              />
            </>
          )}
        </OperationalSummary>
      )}
      <BarraElenco label={t("Filtri sopralluoghi")} classeFiltri="max-md:flex-wrap"
        destra={<>
          {!telefono && vista === "elenco" && <SceltaColonne colonne={colonneSop.scelta} compatto />}
          {!telefono && <OperationalViewSwitch
            value={vista}
            label={t("Vista sopralluoghi")}
            onChange={(v) =>
              setParams(
                (prima) => {
                  const p = new URLSearchParams(prima);
                  p.set("sop_ambito", archive.scope);
                  p.set("sop_vista", v);
                  return p;
                },
                { replace: true },
              )
            }
          />}
        </>}>
        <div className={cn(RICERCA_ELENCO, "max-md:!basis-full")}>
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400 max-md:top-[15px]" />
            <Input
              aria-label={t("Cerca per cliente, telefono, indirizzo o codice")}
              placeholder={t("Cliente, indirizzo, codice o telefono…")}
              className="h-8 pl-8 text-xs max-md:h-11 max-md:text-base"
              value={filtri.testo}
              onChange={(e) => imposta({ testo: e.target.value })}
            />
          </div><Select value={filtri.fase} onValueChange={value => imposta({fase:value as FasePratica | "tutte"})}>
          <SelectTrigger aria-label={t("Fase dei sopralluoghi")} className={cn(TENDINA_STATO_BARRA, "max-md:h-11 max-md:min-w-0 max-md:flex-1 max-md:text-sm")}><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="tutte">{t("Tutte le fasi")}</SelectItem>{FASI.map(f => <SelectItem key={f.fase} value={f.fase}>{t(f.etichetta)}</SelectItem>)}</SelectContent>
        </Select><Select value={filtri.ambito ?? "tutti"} onValueChange={value => imposta({ambito:value as FiltriBacheca["ambito"]})}>
          <SelectTrigger aria-label={t("Tipo di sopralluogo")} className="h-8 w-[172px] max-w-full text-xs max-md:h-11 max-md:min-w-0 max-md:flex-1 max-md:text-sm"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="tutti">{t("Commerciali e tecnici")}</SelectItem><SelectItem value="commerciali">{t("Commerciali")}</SelectItem><SelectItem value="tecnici">{t("Tecnici")}</SelectItem></SelectContent>
        </Select><OperationalExtraFilters count={Number(filtri.periodo !== "tutti") + Number(filtri.tecnico !== "tutti") + Number(!!filtri.soloSenzaPreventivo) + Number(!!filtri.soloBozzeFerme) + Number(archive.scope !== "all")}>      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">

          <OperationalHelp>
            {t("Trascina la scheda nella fase desiderata oppure usa l’icona con le frecce. Firma, preventivo e pianificazione aprono il passaggio dedicato.")}
          </OperationalHelp>

          <Select
            value={filtri.periodo}
            onValueChange={(v) => imposta({ periodo: v as PeriodoFiltro })}
          >
            <SelectTrigger
              aria-label={t("Periodo sopralluoghi")}
              className="h-8 w-44 text-xs "
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERIODI.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {t(p.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {filtri.periodo === "personalizzato" && <OperationalDateRange from={filtri.da ?? ""} to={filtri.a ?? ""} onChange={values => imposta(values)} />}
          <Select
            value={filtri.tecnico}
            onValueChange={(v) => imposta({ tecnico: v })}
          >
            <SelectTrigger aria-label={t("Tecnico")} className="h-8 w-44 text-xs ">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tutti">{t("Tutti i tecnici")}</SelectItem>
              <SelectItem value="nessuno">{t("Senza tecnico")}</SelectItem>
              {staff.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {[u.first_name, u.last_name].filter(Boolean).join(" ") ||
                    t("Utente")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!!attivi && (
            <Button
              size="sm"
              variant="ghost"
              className="h-9 gap-1 text-xs"
              onClick={azzera}
            >
              <X className="h-3.5 w-3.5" />
              {t("Azzera filtri ({n})", { n: attivi })}
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <OperationalArchive
            label={t("sopralluoghi")}
            scope={archive.scope}
            onChange={(v) => archive.setScope(v, ["sop_fase", "sop_pagina"])}
            active={base.filter((s) => fasePratica(s) !== "preventivo").length}
            history={base.filter((s) => fasePratica(s) === "preventivo").length}
          />
          <span>
            {isLoading
              ? t("Caricamento…")
              : isError
                ? t("Dati non disponibili")
                : t("{n} di {totale} sopralluoghi", { n: elenco.length, totale })}
          </span>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              aria-pressed={!!filtri.soloSenzaPreventivo}
              onClick={() =>
                imposta({ soloSenzaPreventivo: !filtri.soloSenzaPreventivo })
              }
              className={cn(
                "hover:text-primary",
                filtri.soloSenzaPreventivo && "font-medium text-orange-700",
              )}
            >
              {t("Solo completati senza preventivo")}
            </button>
            {ora.bozzeFerme.length > 0 && (
              <button
                type="button"
                aria-pressed={!!filtri.soloBozzeFerme}
                onClick={() =>
                  imposta({ soloBozzeFerme: !filtri.soloBozzeFerme })
                }
                className={cn(
                  "hover:text-primary",
                  filtri.soloBozzeFerme && "font-medium text-orange-700",
                )}
              >{t("Bozze ferme da oltre 14 giorni ({n})", { n: ora.bozzeFerme.length })}</button>
            )}
          </div>
        </div>
      </div></OperationalExtraFilters>
      </BarraElenco>
      {isLoading ? (
        <div className="grid gap-3 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-64 rounded-xl" />
          ))}
        </div>
      ) : isError ? (
        <Card role="alert">
          <CardContent className="p-8 text-center">
            <AlertCircle className="mx-auto mb-3 h-8 w-8 text-red-500" />
            <p className="font-semibold">{t("Impossibile caricare i sopralluoghi")}</p>
            <Button
              variant="outline"
              className="mt-3"
              onClick={() => refetch()}
            >
              {t("Riprova")}
            </Button>
          </CardContent>
        </Card>
      ) : elenco.length === 0 && !attivi ? (
        <PaginaVuota icona={ClipboardList} azione={puoCreare && <Button variant="outline" size="sm" onClick={() => vaiA("/azienda/sopralluoghi/nuovo")}>{t("Crea il primo sopralluogo")}</Button>}>
          {t("Qui programmi i rilievi e ritrovi misure, foto e note di ogni visita.")}
        </PaginaVuota>
      ) : elenco.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center">
            <ClipboardList className="mx-auto mb-3 h-8 w-8 text-slate-300" />
            <p className="font-semibold">
              {t("Nessun sopralluogo per questi filtri")}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {t("Modifica la ricerca o azzera i filtri per rivedere le pratiche.")}
            </p>
            <Button variant="outline" className="mt-3" onClick={azzera}>
              {t("Azzera filtri")}
            </Button>
          </CardContent>
        </Card>
      ) : vista === "pipeline" ? (
        <PipelineSopralluoghi
          key={companyId}
          righe={elenco}
          adesso={adesso}
          puoCreare={puoCreare}
          onMove={moveSurvey}
          saving={movement.saving}
          pianifica={setDaPianificare}
        />
      ) : (
        <>
          {telefono && (
            <div className="space-y-3" role="region" aria-label={t("Elenco sopralluoghi")}>
              {perGruppo.map((g) => (
                <section key={g.gruppo} aria-label={g.titolo ?? undefined}>
                  {g.titolo && <h2 className="flex items-baseline gap-2 px-1 pb-1.5 text-sm font-semibold">{g.titolo}<span className="text-xs font-normal tabular-nums text-muted-foreground">{g.quanti}</span></h2>}
                  <ul className="divide-y overflow-hidden rounded-lg border bg-card">
                    {g.righe.map((s) => {
                      const fase = fasePratica(s)!;
                      const data = quandoIn(t, locale, s.scheduled_at, adesso, VISITA_COMINCIATA.includes(fase));
                      const manca = cosaManca(s, t);
                      const naviga = linkNavigatore(s), chiama = linkTelefono(s.cliente_telefono);
                      const nome = s.cliente_nome || t("Cliente non indicato");
                      return (
                        <li key={s.id} className="flex items-center gap-1 pr-1.5">
                          <Link to={`/azienda/sopralluoghi/${s.id}`} className="min-w-0 flex-1 py-2.5 pl-3">
                            <span className="flex items-center gap-2">
                              <span className="min-w-0 truncate text-sm font-semibold">{nome}</span>
                              <Badge className={cn("ml-auto shrink-0 whitespace-nowrap text-[11px]", COLORI[fase].badge)}>{t(FASI.find((f) => f.fase === fase)?.etichetta ?? "")}</Badge>
                            </span>
                            <span className="block truncate text-[13px]"><span className={TONO[data.tono]}>{data.testo}</span><span className="text-muted-foreground"> · {s.tecnico_nome || t("Tecnico da assegnare")}</span></span>
                            <span className="block truncate text-[13px] text-muted-foreground">{luogo(s) || t("Indirizzo da indicare")}</span>
                            {manca && <span className="block truncate text-[13px] font-medium text-orange-700">{manca}</span>}
                          </Link>
                          {(naviga || chiama) && <span className="flex shrink-0 flex-col">
                            {naviga && <a href={naviga} target="_blank" rel="noreferrer" aria-label={t("Portami da {nome}", { nome })} className="flex size-11 items-center justify-center rounded-lg text-primary active:bg-muted"><Navigation aria-hidden="true" className="size-5" /></a>}
                            {chiama && <a href={chiama} aria-label={t("Chiama {nome}", { nome })} className="flex size-11 items-center justify-center rounded-lg text-primary active:bg-muted"><Phone aria-hidden="true" className="size-5" /></a>}
                          </span>}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
          {!telefono && selection.toolbar}
          {!telefono && selection.confirmation}
          {!telefono && <OperationalTable label={t("Elenco sopralluoghi")}>
            <thead>
              <tr>
                {selection.enabled && <th scope="col">{selection.header}</th>}
                {colonneSop.teste()}
              </tr>
            </thead>
            <tbody>
              {perGruppo.map((g) => <Fragment key={g.gruppo}>
                {g.titolo && <tr className="bg-slate-50/70 dark:bg-white/5">
                  <th scope="rowgroup" colSpan={colonneSop.quante + Number(selection.enabled)} className="!py-1.5">
                    <span className="sticky left-3">{g.titolo} <span className="font-normal tabular-nums text-muted-foreground">{g.quanti}</span></span>
                  </th>
                </tr>}
                {g.righe.map((s) => {
                  const fase = fasePratica(s)!;
                  const data = quandoIn(t, locale, s.scheduled_at, adesso, VISITA_COMINCIATA.includes(fase));
                  const manca = cosaManca(s, t);
                  const naviga = linkNavigatore(s);
                  const href = `/azienda/sopralluoghi/${s.id}`;
                  const canPlan =
                    puoCreare &&
                    ["da_pianificare", "pianificato"].includes(fase);
                  return (
                    <tr key={s.id}>
                      {selection.enabled && <td>{selection.checkbox(s.id, s.code)}</td>}
                      {colonneSop.celle({
                        codice: (
                      <td>
                        <Link
                          to={href}
                          className="block max-w-44 truncate font-mono text-xs font-medium text-primary hover:underline"
                          title={s.code}
                        >
                          {s.code}
                        </Link>
                      </td>
                        ),
                        tipo: <td><TipoSopralluogoBadge tipo={s.tipo} /></td>,
                        cliente: (
                      <td>
                        <div className="flex items-center justify-between gap-1">
                        <Link
                          to={href}
                          className="block min-w-32 max-w-48 truncate font-medium hover:text-primary hover:underline"
                          title={s.cliente_nome ?? undefined}
                        >
                          {s.cliente_nome || t("Cliente non indicato")}
                        </Link>
                        {s.cliente_telefono && linkTelefono(s.cliente_telefono) && (
                          <a href={linkTelefono(s.cliente_telefono)!} title={s.cliente_telefono} aria-label={t("Chiama {nome}", { nome: s.cliente_nome || s.cliente_telefono })}
                            className="grid size-8 shrink-0 place-items-center rounded-lg text-primary hover:bg-muted">
                            <Phone aria-hidden="true" className="size-3.5" />
                          </a>
                        )}
                        </div>
                      </td>
                        ),
                        fase: (
                      <td>
                        <Badge
                          className={cn(
                            "whitespace-nowrap text-[10px]",
                            COLORI[fase].badge,
                          )}
                        >
                          {t(FASI.find((f) => f.fase === fase)?.etichetta ?? "")}
                        </Badge>
                      </td>
                        ),
                        data: (
                      <td className="whitespace-nowrap">
                        <span className={cn("text-xs", TONO[data.tono])} title={s.scheduled_at ? new Date(s.scheduled_at).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) : undefined}>
                          {data.testo}
                        </span>
                      </td>
                        ),
                        manca: (
                      <td>
                        {manca ? <span className="block max-w-64 truncate text-xs font-medium text-orange-700" title={manca}>{manca}</span> : <span className="text-xs text-muted-foreground">—</span>}
                      </td>
                        ),
                        tecnico: (
                      <td className="whitespace-nowrap text-xs text-slate-500">
                        {s.tecnico_nome || t("Da assegnare")}
                      </td>
                        ),
                        indirizzo: (
                      <td>
                        {naviga ? (
                          <a href={naviga} target="_blank" rel="noreferrer" title={`${t("Portami lì")}: ${luogo(s)}`} className="flex min-w-48 max-w-72 items-center gap-1.5 text-xs text-primary hover:underline">
                            <Navigation aria-hidden="true" className="size-3.5 shrink-0" />
                            <span className="truncate">{luogo(s)}</span>
                          </a>
                        ) : (
                          <span className="block text-xs text-slate-500">{luogo(s) || t("Indirizzo da indicare")}</span>
                        )}
                      </td>
                        ),
                        telefono: (
                      <td className="whitespace-nowrap text-xs">
                        {s.cliente_telefono ? (
                          <a
                            href={linkTelefono(s.cliente_telefono) ?? undefined}
                            className="inline-flex items-center gap-1.5 text-primary hover:underline"
                          >
                            <Phone aria-hidden="true" className="size-3.5 shrink-0" />
                            {s.cliente_telefono}
                          </a>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                        ),
                        azioni: (
                      <td>
                        <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                          {canPlan && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              onClick={() => setDaPianificare(s)}
                            >
                              {fase === "da_pianificare"
                                ? t("Pianifica")
                                : t("Sposta data")}
                            </Button>
                          )}
                          <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
                            <Link to={href}>{t("Apri")}</Link>
                          </Button>
                        </div>
                      </td>
                        ),
                      })}
                    </tr>
                  );
                })}
              </Fragment>)}
            </tbody>
          </OperationalTable>}
          {pagine > 1 && (
            <div className="flex items-center justify-between gap-3 text-xs text-slate-500">
              <span>{t("Pagina {pagina} di {pagine} · {n} sopralluoghi", { pagina: paginaAttuale, pagine, n: elenco.length })}</span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={paginaAttuale === 1}
                  onClick={() => setPagina((p) => Math.max(1, p - 1))}
                >
                  {t("Precedenti")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={paginaAttuale === pagine}
                  onClick={() => setPagina((p) => p + 1)}
                >
                  {t("Successivi")}
                </Button>
              </div>
            </div>
          )}
        </>
      )}
      {movement.dialog}
      <PianificaSopralluogoDialog
        sopralluogo={daPianificare}
        onClose={() => setDaPianificare(null)}
      />
    </div>
  );
}
