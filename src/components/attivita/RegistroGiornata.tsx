import { Fragment, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import { ArrowLeftRight, BarChart3, ChevronLeft, ChevronRight, Download, List, Pencil, Plus, RefreshCw, Search, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { useAuth } from "@/contexts/AuthContext";
import { useDebounce } from "@/hooks/useDebounce";
import { useRoster } from "@/hooks/useRegistroRoster";
import { supabase } from "@/integrations/supabase/client";
import { dateFnsCampo, useLinguaCampo } from "@/lib/campo/lingua/LinguaCampo";
import { oraRoma } from "@/lib/attivita/giornata";
import { giornoRoma } from "@/lib/attivita/squadra";
import { fileRegistro, interoRegistro, MASSIMO_RIGHE, RegistroTroppoLungo } from "@/lib/attivita/reportRegistro";
import { campiCambiati, inizioOra, nomeOggetto, puntiAndamento, registroSchema, righeRegistro, serieRegistro, titoloOperazione, totalePunto, type Evento, type Punto, type Riepilogo, type Riga } from "@/lib/attivita/registro";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { primaRiga } from "./primaRiga";
import { TaskById } from "./TaskById";
import { campoBarra, segmento, tendina } from "./taskViewStyles";
import Giornata from "./Giornata";
import RegistroAndamento from "./RegistroAndamento";
import RegistroOverview, { scaricaRiepilogo } from "./RegistroOverview";
import ReportRegistro from "./ReportRegistro";
import { useSchedeRegistro } from "./registroSchede";
import "./RegistroGiornata.css";

const RIGHE = 40;
const selectStyle = cn(tendina, campoBarra, "w-full px-2.5");
const icone = { insert: Plus, update: Pencil, delete: Trash2 };
const data = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(parseISO(value).getTime());
const sposta = (day: string, giorni: number) => format(addDays(parseISO(day), giorni), "yyyy-MM-dd");
const inizio = { pagina: 0, ora: "", salta: 0, quante: 0 };

export default function RegistroGiornata({ companyId, canOpenTeam, canOpenOrders }: {
  companyId: string;
  canOpenTeam: boolean;
  canOpenOrders: boolean;
}) {
  const { user, role } = useAuth();
  const { t, lingua } = useLinguaCampo();
  const italiano = lingua.codice === "it";
  const [params, setParams] = useSearchParams();
  const schede = useSchedeRegistro(canOpenTeam, canOpenOrders);
  const areas: Record<string, string> = {
    attivita: t("Attività"),
    commerciale: t("Commerciale"),
    cantieri: t("Cantieri"),
    acquisti: t("Acquisti"),
    amministrazione: t("Amministrazione"),
  };

  // Periodo, giorno e persona stanno nell'indirizzo: si condividono e «Indietro» li rimette.
  const today = giornoRoma(new Date());
  const requested = params.get("giorno") || "";
  const day = data(requested) && requested <= today ? requested : today;
  const person = z.string().uuid().safeParse(params.get("persona")).data ?? "";
  const perPersona = params.get("riepilogo") === "persone";
  const preset = params.get("periodo") ?? "1";
  const custom = preset === "custom";
  const requestedStart = params.get("inizioRegistro") ?? "";
  const earliest = sposta(day, -365);
  const validStart = data(requestedStart) && requestedStart >= earliest && requestedStart <= day;
  const days = ["7", "30", "90"].includes(preset) ? Number(preset) : 1;
  const from = custom && validStart ? requestedStart : sposta(day, 1 - days);
  const period = differenceInCalendarDays(parseISO(day), parseISO(from)) + 1;
  const oneDay = period === 1;
  function vai(values: Record<string, string>, replace = true) {
    setParams(prev => {
      const next = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(values)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      return next;
    }, { replace });
  }
  const setPeriod = (value: string, start = from) => vai({ periodo: value, inizioRegistro: value === "custom" ? start : "" });
  function chooseDay(value: string) {
    if (!data(value)) return;
    const end = value > today ? today : value;
    vai({ giorno: end, ...(custom && { inizioRegistro: from > end ? end : from < sposta(end, -365) ? sposta(end, -365) : from }) });
  }
  /** Le frecce spostano il periodo intero: con «7 giorni» si va alla settimana prima. */
  function shift(verso: 1 | -1) {
    const next = sposta(day, verso * period);
    const end = next > today ? today : next;
    vai({ giorno: end, ...(custom && { inizioRegistro: sposta(end, 1 - period) }) });
  }

  const [personName, setPersonName] = useState("");
  const [area, setArea] = useState("");
  const [text, setText] = useState("");
  const search = useDebounce(text.trim(), 250);
  const setPerson = (id: string, name = "") => {
    setPersonName(name);
    vai({ persona: id, ...(id && { riepilogo: "" }) });
  };
  const filtered = !!(person || area || text);
  const reset = () => {
    setArea("");
    setText("");
    setPerson("");
  };
  // Pagina e ora valgono per i filtri con cui sono state scelte: cambiandoli si riparte dall'inizio.
  const filtri = [from, day, person, area, search].join("|");
  const [scelta, setScelta] = useState({ ...inizio, filtri });
  const posto = scelta.filtri === filtri ? scelta : { ...inizio, filtri };
  const { pagina, ora } = posto;
  const offset = posto.salta + pagina * RIGHE;

  const allowed = (role === "company_admin" || role === "company_staff") && !!user?.id;
  const roster = useRoster(companyId, allowed);
  async function leggi(da: string, a: string, chi: string, salta: number, signal: AbortSignal, quante?: number) {
    const { data: result, error } = await supabase.rpc("attivita_registro_periodo" as never, {
      p_company: companyId, p_day: da, p_end: a, p_person: chi || null, p_area: area, p_search: search, p_offset: salta,
      ...(quante && { p_limit: quante }),
    } as never).abortSignal(signal);
    if (error) throw error;
    return registroSchema.parse(result);
  }
  const query = useQuery({
    queryKey: ["registro-giornata", companyId, user?.id, role, day, from, person, area, search, offset],
    enabled: allowed,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => leggi(from, day, person, offset, signal),
  });
  const registro = query.data;
  const stale = query.isPlaceholderData || search !== text.trim();
  const andamento = registro?.andamento;
  // Se nel frattempo è arrivata un'operazione, l'ora scelta comincia un po' più in là.
  if (ora && andamento && !stale) {
    const nuova = inizioOra(andamento, ora);
    if (nuova.salta !== posto.salta || nuova.quante !== posto.quante) setScelta({ ...posto, ...nuova });
  }

  const [openedTask, setOpenedTask] = useState("");
  const [compare, setCompare] = useState(false);
  const previousStart = sposta(from, -period);
  const previousEnd = sposta(from, -1);
  const singleDay = !!person && oneDay && !perPersona;
  const previous = useQuery({
    queryKey: ["registro-confronto", companyId, user?.id, role, previousStart, previousEnd, person, area, search],
    enabled: allowed && compare && !!registro && !query.isError && !singleDay,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { totale, creazioni, modifiche, eliminazioni, riepilogo } = await leggi(previousStart, previousEnd, person, 0, signal);
      return { totale, creazioni, modifiche, eliminazioni, riepilogo };
    },
  });
  const baseline = compare && !singleDay && previous.isSuccess ? previous.data : undefined;
  const [exporting, setExporting] = useState(false);
  const elenco = useRef<HTMLDivElement>(null);
  if (!allowed) return null;

  const people = Array.from(new Map([...(roster ?? []), ...(registro?.persone ?? [])].map(r => [r.id, r])).values())
    .sort((a, b) => (a.nome || "").localeCompare(b.nome || ""));
  const chosenName = people.find(p => p.id === person)?.nome || personName || t("Persona");
  const esteso = (iso: string, formato: string) => format(parseISO(iso), formato, { locale: dateFnsCampo() });
  const intervallo = (da: string, a: string) => da === a ? esteso(a, "EEEE d MMMM yyyy")
    : da.slice(0, 7) === a.slice(0, 7) ? esteso(da, "d") + " – " + esteso(a, "d MMMM yyyy")
    : esteso(da, da.slice(0, 4) === a.slice(0, 4) ? "d MMM" : "d MMM yyyy") + " – " + esteso(a, "d MMM yyyy");
  const operazione = (e: Pick<Evento, "tabella" | "azione">) => titoloOperazione(t, italiano, e);
  const cambiati = (e: Evento) => campiCambiati(e).map(c => t(c)).join(" · ");
  const quante = ora ? posto.quante : registro?.totale ?? 0;
  const pagine = Math.max(1, Math.ceil(quante / RIGHE));
  const righe = registro ? righeRegistro(ora ? registro.eventi.filter(e => oraRoma(e.created_at).startsWith(ora)) : registro.eventi) : [];
  const operazioni = (r: Riepilogo[number], azione?: string) => r.operazioni.reduce((n, o) => n + (!azione || azione === o.azione ? o.numero : 0), 0);
  const perNumero = [...(registro?.riepilogo ?? [])].sort((a, b) => operazioni(b) - operazioni(a));
  const punti = andamento ? puntiAndamento(andamento, from, day) : [];
  const confronto = compare ? t("Confronto con") + " " + intervallo(previousStart, previousEnd)
    : oneDay ? t("Confronta col giorno prima") : t("Confronta col periodo prima");
  const perGiorno = new Map(oneDay ? [] : andamento?.map(x => [x.chiave, x.creazioni + x.modifiche + x.eliminazioni]));

  function cambiaPagina(next: number) {
    setScelta({ ...posto, pagina: next });
    primaRiga(elenco.current);
  }
  function scegliPunto(p: Punto) {
    if (!oneDay) {
      // Con «Indietro» si torna al periodo da cui si è partiti.
      vai({ giorno: p.a, periodo: p.da === p.a ? "1" : "custom", inizioRegistro: p.da === p.a ? "" : p.da }, false);
    } else if (p.chiave === ora) setScelta({ ...inizio, filtri });
    else setScelta({ filtri, pagina: 0, ora: p.chiave, ...inizioOra(andamento!, p.chiave) });
  }
  async function download(formato: "xlsx" | "pdf", id = person, name = person ? chosenName : "") {
    if (exporting) return;
    setExporting(true);
    const avviso = toast.loading(t("Preparazione del file…"));
    try {
      const signal = new AbortController().signal;
      const tutti = await interoRegistro<Evento>(id, salta => leggi(from, day, id, salta, signal, 500));
      const events = ora ? tutti.filter(e => oraRoma(e.created_at).startsWith(ora)) : tutti;
      const file = await fileRegistro(
        formato,
        [t("Registro"), name].filter(Boolean).join(" · "),
        [intervallo(from, day), ora && ora + ":00 – " + ora + ":59", t("Operazioni registrate") + " · " + events.length, areas[area], search].filter(Boolean).join("   /   "),
        [t("Data"), t("Ora"), t("Persona"), t("Modulo"), t("Operazione"), t("Oggetto"), t("Commessa"), t("Cosa è cambiato")],
        events.map(e => [
          giornoRoma(new Date(e.created_at)).split("-").reverse().join("/"),
          oraRoma(e.created_at),
          e.persona || name || t("Nome non disponibile"),
          areas[e.area] ?? e.area,
          operazione(e) + ((e.volte ?? 1) > 1 ? " × " + e.volte : ""),
          nomeOggetto(e),
          e.commessa ?? "",
          cambiati(e),
        ]),
      );
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = ["Registro", name.replace(/[^\p{L}\d-]+/gu, "-"), oneDay ? day : from + "_" + day].filter(Boolean).join("-") + "." + formato;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      toast.dismiss(avviso);
    } catch (error) {
      toast.error(error instanceof RegistroTroppoLungo
        ? t("{n} operazioni sono troppe per un file solo (massimo {max}). Scegli un periodo più corto o un filtro.", { n: error.totale, max: MASSIMO_RIGHE })
        : t("Download non riuscito"), { id: avviso });
    } finally {
      setExporting(false);
    }
  }

  const riga = (e: Riga) => {
    const Icon = icone[e.azione];
    const nome = nomeOggetto(e);
    const task = schede.attivita(e);
    const href = schede.scheda(e);
    const commessa = e.tabella === "orders" ? null : schede.commessa(e);
    const who = e.persona || t("Nome non disponibile");
    const changes = cambiati(e);
    const volte = e.volte ?? 1;
    return <div role="row" className="registro-riga hover:bg-muted/40">
      <span role="cell" className="registro-ora tabular-nums text-muted-foreground">
        <time dateTime={e.created_at} title={e.dalle === e.ora ? undefined : e.dalle + " – " + e.ora}>{e.ora}</time>
      </span>
      {!person && <span role="cell" className="registro-persona truncate">
        <button type="button" className="!min-h-0 max-w-full truncate align-bottom hover:text-primary hover:underline" onClick={() => setPerson(e.user_id, who)}>{who}</button>
      </span>}
      <span role="cell" className="registro-operazione truncate" title={operazione(e)}>
        <Icon aria-hidden className={cn("me-1.5 inline size-3.5 align-[-2px]", serieRegistro.find(s => s.azione === e.azione)!.testo)} />
        {operazione(e)}{volte > 1 && <span className="tabular-nums text-muted-foreground"> × {volte}</span>}
      </span>
      <span role="cell" className="registro-oggetto truncate font-medium" title={nome || undefined}>
        {task ? <button type="button" className="!min-h-0 max-w-full truncate text-start align-bottom text-primary hover:underline" onClick={() => setOpenedTask(task)}>{nome || t("Apri")}</button>
          : href ? <Link to={href} className="text-primary hover:underline">{nome || t("Apri")}</Link>
          : nome || "—"}
      </span>
      <span role="cell" className="registro-commessa truncate text-muted-foreground" title={e.commessa ?? undefined}>
        {commessa && e.commessa ? <Link to={commessa} className="hover:text-primary hover:underline">{e.commessa}</Link> : e.commessa}
      </span>
      <span role="cell" className="registro-campi truncate text-muted-foreground" title={changes || undefined}>{changes}</span>
      {!area && <span role="cell" className="registro-modulo truncate text-muted-foreground">
        <button type="button" className="max-w-full truncate align-bottom hover:text-primary hover:underline" onClick={() => setArea(e.area)}>{areas[e.area] ?? e.area}</button>
      </span>}
    </div>;
  };

  const periodi = [["1", t("Giorno")], ["7", t("7 giorni")], ["30", t("30 giorni")], ["90", t("90 giorni")], ["custom", t("Personalizzato")]] as const;
  const periodoScelto = custom ? "custom" : String(days);
  return (
    <section aria-label={t("Registro operativo")} className="space-y-3 pb-12">
      <p className="flex min-h-7 items-center text-xs text-muted-foreground">{t("Cosa è stato fatto nel gestionale e da chi.")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-32 lg:hidden">
          <select className={selectStyle} aria-label={t("Periodo")} value={periodoScelto} onChange={e => setPeriod(e.target.value)}>
            {periodi.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div role="group" aria-label={t("Periodo")} className="hidden max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border bg-background p-0.5 lg:flex">
          {periodi.map(([value, label]) => <button key={value} type="button" className={segmento} aria-pressed={periodoScelto === value} onClick={() => setPeriod(value)}>{label}</button>)}
        </div>
        <div className="flex min-w-0 items-center gap-1 max-sm:flex-1">
          {custom && <label className="flex items-center gap-1.5 text-sm text-muted-foreground md:text-xs">{t("Dal")}
            <Input type="date" min={earliest} max={day} value={from} className="h-9 w-36 sm:h-8 sm:w-32 md:text-xs" onChange={e => {
              const { value, validity } = e.currentTarget;
              if (value && validity.valid) setPeriod("custom", value);
            }} />
          </label>}
          {!oneDay && <span className="text-sm text-muted-foreground max-sm:sr-only md:text-xs">{t("Al")}</span>}
          <Button size="icon" variant="outline" className="size-9 shrink-0 sm:size-8" aria-label={oneDay ? t("Giorno precedente") : t("Periodo precedente")} title={oneDay ? t("Giorno precedente") : t("Periodo precedente")} onClick={() => shift(-1)}>
            <ChevronLeft className="size-4 rtl:rotate-180" />
          </Button>
          <Input type="date" aria-label={oneDay ? t("Data") : t("Al")} max={today} value={day} className="h-9 min-w-0 flex-1 px-2 sm:h-8 sm:w-32 sm:flex-none md:text-xs"
            onChange={e => { if (e.target.value <= today) chooseDay(e.target.value); }} />
          <Button size="icon" variant="outline" className="size-9 shrink-0 sm:size-8" disabled={day >= today} aria-label={oneDay ? t("Giorno successivo") : t("Periodo successivo")} title={oneDay ? t("Giorno successivo") : t("Periodo successivo")} onClick={() => shift(1)}>
            <ChevronRight className="size-4 rtl:rotate-180" />
          </Button>
          {day !== today && <Button size="sm" variant="outline" className="h-9 text-xs sm:h-8" onClick={() => chooseDay(today)}>{t("Oggi")}</Button>}
        </div>
        <div className="ms-auto flex items-center gap-1.5">
          {canOpenTeam && <Button asChild size="sm" variant="ghost" className="hidden h-8 gap-1.5 text-xs md:inline-flex">
            <Link to="?tab=regia&vista=stats" title={t("Attività del team")}><BarChart3 className="size-4" aria-hidden /><span className="max-xl:sr-only">{t("Analisi")}</span></Link>
          </Button>}
          {role === "company_admin" && <div className="hidden sm:block"><ReportRegistro companyId={companyId} /></div>}
          {!!registro?.totale && !query.isError && <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" className="hidden h-8 gap-1.5 text-xs sm:inline-flex" disabled={exporting || stale}>
                <Download className="size-4" aria-hidden />{t("Esporta")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void download("xlsx")}>{t("Elenco in Excel")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void download("pdf")}>{t("Elenco in PDF")}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => scaricaRiepilogo(t, italiano, areas, { summary: registro.riepilogo, from, day }, baseline && { summary: baseline.riepilogo, from: previousStart, day: previousEnd })}>
                {t("Riepilogo in CSV")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
          <Button size="icon" variant="outline" className="size-9 sm:size-8" aria-label={t("Aggiorna")} title={t("Aggiorna")} disabled={query.isFetching}
            onClick={() => { void query.refetch(); if (baseline) void previous.refetch(); }}>
            <RefreshCw className={cn("size-4", query.isFetching && "motion-safe:animate-spin")} />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <div className="sm:w-44 lg:w-48">
          <select className={selectStyle} aria-label={t("Persona")} value={person} onChange={e => setPerson(e.target.value, e.target.selectedOptions[0].text)}>
            <option value="">{t("Tutte le persone")}</option>
            {person && !people.some(p => p.id === person) && <option value={person}>{chosenName}</option>}
            {people.map(p => <option key={p.id} value={p.id}>{p.nome || t("Nome non disponibile")}</option>)}
          </select>
        </div>
        <div className="sm:w-40 lg:w-44">
          <select className={selectStyle} aria-label={t("Modulo")} value={area} onChange={e => setArea(e.target.value)}>
            <option value="">{t("Tutti i moduli")}</option>
            {Object.entries(areas).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </div>
        <div className="col-span-2 flex items-center gap-2 sm:contents">
          <div className="relative min-w-0 flex-1 sm:order-first sm:w-72 sm:flex-none">
            <Search aria-hidden className="absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" maxLength={100} className="h-9 ps-9 sm:h-8 md:text-xs" aria-label={t("Cerca")} placeholder={t("Persona, oggetto o commessa")} value={text} onChange={e => setText(e.target.value)} />
          </div>
          {filtered && <Button variant="link" className="h-8 px-1 text-xs max-sm:hidden" onClick={reset}>{t("Azzera filtri")}</Button>}
          <div role="group" aria-label={t("Vista")} className="flex shrink-0 items-center gap-0.5 rounded-lg border bg-background p-0.5 sm:ms-auto">
            {([["", t("Cronologia"), List], ["persone", t("Per persona"), Users]] as const).map(([value, label, Icon]) =>
              <button key={value} type="button" className={cn(segmento, "inline-flex items-center gap-1.5")} aria-pressed={perPersona === !!value} title={label} onClick={() => vai({ riepilogo: value })}>
                <Icon className="size-4" aria-hidden /><span className="max-lg:sr-only">{label}</span>
              </button>)}
          </div>
        </div>
      </div>

      {query.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 text-sm">
          {t("Impossibile caricare il registro.")}
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>{t("Riprova")}</Button>
        </div>
      ) : !registro ? (
        <div role="status" className="space-y-3 rounded-xl border bg-card p-4">
          <span className="sr-only">{t("Caricamento…")}</span>
          <Skeleton className="h-5 w-64 max-w-full" />
          {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-7 w-full" />)}
        </div>
      ) : (
        <div ref={elenco} aria-busy={stale} className={cn("scroll-mt-20 overflow-hidden rounded-xl border bg-card transition-opacity", stale && "opacity-60")}>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b px-3 py-2 sm:min-h-12 sm:px-4">
            <h3 aria-live="polite" className="text-sm">
              <span className="inline-block font-semibold first-letter:uppercase">{intervallo(from, day)}</span>
              <span className="text-muted-foreground"> · {t("{n} operazioni", { n: registro.totale })}{baseline && ` (${t("prima")} ${baseline.totale})`}</span>
            </h3>
            {registro.totale > 0 && <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {serieRegistro.map(s => <li key={s.campo} className="flex items-center gap-1.5">
                <span aria-hidden className={cn("size-2 rounded-full", s.fondo)} />{t(s.nome)}
                <strong className="font-semibold tabular-nums text-foreground">{registro[s.campo]}</strong>
                {baseline && <span className="tabular-nums">{t("prima")} {baseline[s.campo]}</span>}
              </li>)}
            </ul>}
            {!singleDay && <div className="ms-auto hidden items-center gap-1.5 sm:flex">
              {compare && previous.isError && <Button size="sm" variant="ghost" className="h-8 px-2 text-xs text-destructive" onClick={() => void previous.refetch()}>{t("Riprova")}</Button>}
              <Button size="sm" variant={compare ? "scelta" : "outline"} className="h-8 gap-1.5 px-2.5 text-xs" aria-pressed={compare} aria-busy={previous.isFetching} title={confronto} onClick={() => setCompare(!compare)}>
                <ArrowLeftRight className="size-3.5" aria-hidden /><span className="max-lg:sr-only">{confronto}</span>
              </Button>
            </div>}
          </div>
          {singleDay && <Giornata key={person + day} company={companyId} day={day} person={person} name={chosenName} />}
          {!perPersona && <RegistroOverview previous={baseline && { summary: baseline.riepilogo, from: previousStart, day: previousEnd }}
            summary={registro.riepilogo} areas={areas} area={area} person={person} onArea={setArea} onPerson={setPerson}>
            {punti.filter(totalePunto).length > 1 && <RegistroAndamento punti={punti} perOra={oneDay} scelta={ora} onScegli={scegliPunto} />}
          </RegistroOverview>}
          {!registro.totale ? (
            <div className="space-y-3 px-4 py-10 text-center text-sm text-muted-foreground">
              <p>{t("Nessuna operazione registrata per questa selezione.")}</p>
              {filtered ? <Button size="sm" variant="outline" onClick={reset}>{t("Azzera filtri")}</Button>
                : oneDay && <Button size="sm" variant="outline" onClick={() => setPeriod("7")}>{t("Ultimi 7 giorni")}</Button>}
            </div>
          ) : perPersona ? (
            <table className="w-full table-fixed text-start text-[13px] [&_td]:px-3 [&_td]:py-1.5 [&_th]:px-3 [&_th]:py-2 [&_th]:text-start sm:[&_:is(td,th):first-child]:ps-4">
              <thead className="border-b bg-muted text-xs text-muted-foreground [&_th]:font-medium">
                <tr>
                  <th className="sm:w-56">{t("Persona")}</th>
                  <th className="w-24">{t("Operazioni")}</th>
                  {serieRegistro.map(s => <th key={s.campo} className="hidden w-24 md:table-cell">{t(s.nome)}</th>)}
                  <th className="hidden sm:table-cell">{t("Dettagli")}</th>
                  <th className="hidden w-36 sm:table-cell"><span className="sr-only">{t("Scarica")}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {perNumero.map(r => {
                  const name = r.persona || t("Nome non disponibile");
                  const conta = (azione?: string) => operazioni(r, azione);
                  const details = [...r.operazioni].sort((a, b) => b.numero - a.numero)
                    .map(o => operazione(o) + (o.numero > 1 ? " × " + o.numero : "")).join(" · ");
                  return <tr key={r.user_id} className="hover:bg-muted/40">
                    <td>
                      <button type="button" className="!min-h-0 max-w-full truncate text-start font-medium text-primary hover:underline" onClick={() => setPerson(r.user_id, name)}>{name}</button>
                      <span className="block truncate text-xs text-muted-foreground sm:hidden">{details}</span>
                    </td>
                    <td className="font-semibold tabular-nums">{conta()}</td>
                    {serieRegistro.map(s => <td key={s.campo} className="hidden tabular-nums text-muted-foreground md:table-cell">{conta(s.azione)}</td>)}
                    <td className="hidden truncate text-muted-foreground sm:table-cell" title={details}>{details}</td>
                    <td className="hidden whitespace-nowrap text-end sm:table-cell">
                      {(["xlsx", "pdf"] as const).map(formato => {
                        const label = formato === "xlsx" ? "Excel" : "PDF";
                        return <Button key={formato} size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground" disabled={exporting || stale}
                          aria-label={t("Scarica") + " " + label + " · " + name} onClick={() => void download(formato, r.user_id, name)}>{label}</Button>;
                      })}
                    </td>
                  </tr>;
                })}
              </tbody>
            </table>
          ) : (
            <div role="table" aria-label={t("Cronologia")} className="registro-elenco divide-y" data-persona={person || undefined} data-modulo={area || undefined}>
              <div role="row" className="registro-riga registro-testa bg-muted font-medium text-muted-foreground">
                <span role="columnheader">{t("Ora")}</span>
                {!person && <span role="columnheader" className="registro-persona">{t("Persona")}</span>}
                <span role="columnheader">{t("Operazione")}</span>
                <span role="columnheader">{t("Oggetto")}</span>
                <span role="columnheader" className="registro-commessa">{t("Commessa")}</span>
                <span role="columnheader" className="registro-campi">{t("Cosa è cambiato")}</span>
                {!area && <span role="columnheader" className="registro-modulo">{t("Modulo")}</span>}
              </div>
              {righe.map((e, i) => <Fragment key={e.id}>
                {!oneDay && e.giornoRiga !== righe[i - 1]?.giornoRiga && <div role="row" className="flex items-baseline gap-2 bg-muted/30 px-3 py-1.5 text-xs sm:px-4">
                  <span role="rowheader" className="font-semibold first-letter:uppercase">
                    <button type="button" className="!min-h-0 first-letter:uppercase hover:text-primary hover:underline" onClick={() => vai({ giorno: e.giornoRiga, periodo: "1", inizioRegistro: "" }, false)}>
                      {esteso(e.giornoRiga, "EEEE d MMMM")}
                    </button>
                  </span>
                  {perGiorno.has(e.giornoRiga) && <span role="cell" className="tabular-nums text-muted-foreground">{perGiorno.get(e.giornoRiga)}</span>}
                </div>}
                {riga(e)}
              </Fragment>)}
            </div>
          )}
          {!perPersona && pagine > 1 && <div className="flex items-center justify-end gap-2 border-t px-3 py-2 text-xs text-muted-foreground sm:px-4">
            <span className="tabular-nums">{t("{da}–{a} di {n}", { da: pagina * RIGHE + 1, a: Math.min(quante, (pagina + 1) * RIGHE), n: quante })}</span>
            <Button size="icon" variant="outline" className="size-8" disabled={!pagina} aria-label={t("Precedenti")} onClick={() => cambiaPagina(pagina - 1)}><ChevronLeft className="size-4 rtl:rotate-180" /></Button>
            <Button size="icon" variant="outline" className="size-8" disabled={pagina + 1 >= pagine} aria-label={t("Successive")} onClick={() => cambiaPagina(pagina + 1)}><ChevronRight className="size-4 rtl:rotate-180" /></Button>
          </div>}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {t("Orari di Roma. Il registro mostra le operazioni salvate nei moduli collegati. Il lavoro svolto fuori dal gestionale può non comparire.")}
      </p>
      {openedTask && canOpenTeam && !query.isError && <TaskById id={openedTask} key={openedTask} company={companyId} close={() => setOpenedTask("")} />}
    </section>
  );
}
