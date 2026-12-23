import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";
import { lazy, Suspense, useMemo, useState } from "react";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useLoadingTimeout } from "@/hooks/useLoadingTimeout";
import { useQuery } from "@tanstack/react-query";
import { scaricaTimbratureAdmin } from "@/hooks/useTimbratura";
import { aRiga, useRegistroGiornate } from "@/hooks/useRegistroGiornate";
import { RegistroGiornate, useColonneRegistro } from "@/components/personale/RegistroGiornate";
import { filtraGiornate } from "@/lib/personale/registroGiornate";
import type { PersonaOggi } from "@/lib/personale/attesiOggi";
import { useAttesiOggi } from "@/hooks/useAttesiOggi";
import { usePermissions } from "@/hooks/usePermissions";
import { toast } from "sonner";
import { UsciteDimenticate } from "@/components/personale/UsciteDimenticate";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { PannelloPresenze } from "./PannelloPresenze";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { filtraTimbrature, valoriDistinti, type Raggruppa } from "@/lib/personale/timbrature";
import { esportaTimbratureCsv, esportaTimbratureXlsx } from "@/lib/personale/esportaTimbrature";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { ChevronDown, Download, Loader2, Search } from "lucide-react";
import { CercaConFiltri, PannelloFiltri, PilloleFiltro } from "@/components/mobile/FiltriMobile";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const TUTTI = "__tutti__";
const RegistraPiuPersoneDialog = lazy(() => import("@/components/personale/RegistraPiuPersoneDialog").then((m) => ({ default: m.RegistraPiuPersoneDialog })));
const RegistraPresenzaDialog = lazy(() => import("@/components/personale/RegistraPresenzaDialog").then((m) => ({ default: m.RegistraPresenzaDialog })));

// Timbrature dal cantiere che il trigger DB non ha potuto specchiare nel
// registro HR (l'operaio non ha un profilo HR collegato). Non spariscono in
// silenzio: restano qui finché l'ufficio non collega la persona.
type CampoOrfanaRow = Tables<"campo_timbrature"> & {
  profile?: { first_name: string | null; last_name: string | null } | null;
  order?: { order_code: string | null; description: string | null } | null;
};

export function TabTimbrature({ giornoIniziale, profiloIniziale, usciteAperte }: { usciteAperte?: boolean; giornoIniziale?: string | null; profiloIniziale?: string | null } = {}) {
  const tr = useT();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
  const giorno = giornoIniziale && /^\d{4}-\d{2}-\d{2}$/.test(giornoIniziale) && !Number.isNaN(Date.parse(giornoIniziale)) ? giornoIniziale : today;
  const [dateFrom, setDateFrom] = useState(giorno);
  const [dateTo, setDateTo] = useState(giorno);
  const [profilo, setProfilo] = useState(profiloIniziale);
  const [filterName, setFilterName] = useState("");
  const [filtroReparto, setFiltroReparto] = useState(TUTTI);
  const [filtroRuolo, setFiltroRuolo] = useState(TUTTI);
  const [vuoleSegnali, setVuoleSegnali] = useState(false);
  const [esportando, setEsportando] = useState(false);
  // Mobile: date in un pannello dal basso.
  const [filtriMobileAperti, setFiltriMobileAperti] = useState(false);
  const ieri = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toLocaleDateString("en-CA", { timeZone: "Europe/Rome" }); })();
  const settimana = (() => { const d = new Date(); d.setDate(d.getDate() - 6); return d.toLocaleDateString("en-CA", { timeZone: "Europe/Rome" }); })();
  const periodoMobile = dateFrom === today && dateTo === today ? "oggi"
    : dateFrom === ieri && dateTo === ieri ? "ieri"
    : dateFrom === settimana && dateTo === today ? "settimana" : "altro";

  const companyId = useEffectiveCompanyId();
  const rangeFrom = dateFrom <= dateTo ? dateFrom : dateTo;
  const rangeTo = dateFrom <= dateTo ? dateTo : dateFrom;

  const registro = useRegistroGiornate(rangeFrom, rangeTo);
  const attesi = useAttesiOggi();
  const permessi = usePermissions();
  const scrive = !permessi.isLoading && !!permessi.canEditPersone && !permessi.solaLettura;
  const [daRegistrare, setDaRegistrare] = useState<string | null>(null);
  const [insieme, setInsieme] = useState<PersonaOggi[] | null>(null);

  const { data: orfane = [], isLoading: loadingOrfane } = useQuery({
    queryKey: ["campo-timbrature-orfane", companyId, rangeFrom, rangeTo],
    queryFn: async () => {
      // hr_timbratura_id non è ancora nei types generati: convenzione del repo.
      const { data, error } = await (supabase as any)
        .from("campo_timbrature")
        .select(`
          *,
          profile:profiles(first_name, last_name),
          order:orders(order_code, description)
        `)
        .eq("company_id", companyId)
        .is("hr_timbratura_id", null)
        .gte("timestamp_evento", `${rangeFrom}T00:00:00`)
        .lte("timestamp_evento", `${rangeTo}T23:59:59`)
        .order("timestamp_evento", { ascending: false });
      if (error) throw error;
      return (data ?? []) as CampoOrfanaRow[];
    },
    enabled: !!companyId,
  });
  const uscite = giornoIniziale ? null : <UsciteDimenticate aperte={usciteAperte} />;
  const timbratureTimedOut = useLoadingTimeout(registro.isLoading);

  const normalizedFilter = filterName.trim().toLowerCase();

  const senzaSegnali = filtraGiornate(registro.giornate, { testo: filterName, profilo, reparto: filtroReparto === TUTTI ? undefined : filtroReparto, mansione: filtroRuolo === TUTTI ? undefined : filtroRuolo });
  const daControllare = senzaSegnali.filter((g) => g.segnali.length > 0).length;
  // Sistemata l'ultima, il filtro si spegne da solo: niente elenco vuoto senza motivo.
  const soloSegnali = vuoleSegnali && daControllare > 0;
  const giornate = soloSegnali ? senzaSegnali.filter((g) => g.segnali.length > 0) : senzaSegnali;
  const reparti = useMemo(() => valoriDistinti(registro.giornate, "reparto"), [registro.giornate]);
  const ruoli = useMemo(() => valoriDistinti(registro.giornate, "mansione"), [registro.giornate]);
  const nFiltri = [filtroReparto, filtroRuolo].filter((v) => v !== TUTTI).length;
  const tab = useColonneRegistro();

  const impostaPeriodo = (da: string, a: string) => { setDateFrom(da); setDateTo(a); };
  const inizioMese = (offset: number) => {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + offset);
    return d.toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
  };
  const fineMese = (offset: number) => {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + offset + 1); d.setDate(0);
    return d.toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
  };

  // Si scarica quello che si vede. Se il periodo era troppo lungo per lo schermo, si rilegge tutto.
  const esporta = async (formato: "xlsx" | "csv", raggruppa: Raggruppa = "nessuno") => {
    if (!companyId) return;
    setEsportando(true);
    try {
      const viste = new Set(giornate.flatMap((g) => g.eventi.map((e) => e.id)));
      const righe = !registro.dal || soloSegnali ? registro.righe.filter((r) => viste.has(r.id)).sort((a, b) => (a.timestamp ?? "").localeCompare(b.timestamp ?? ""))
        : filtraTimbrature((await scaricaTimbratureAdmin(companyId, rangeFrom, rangeTo)).filter((t) => !profilo || t.profilo_id === profilo).map(aRiga),
          { testo: filterName, reparto: filtroReparto === TUTTI ? undefined : filtroReparto, mansione: filtroRuolo === TUTTI ? undefined : filtroRuolo });
      if (righe.length === 0) { toast.info(tr("Nessuna timbratura da esportare con questi filtri")); return; }
      if (formato === "csv") esportaTimbratureCsv({ righe, da: rangeFrom, a: rangeTo });
      else await esportaTimbratureXlsx({ righe, da: rangeFrom, a: rangeTo, raggruppa });
      toast.success(tr("{n} timbrature esportate", { n: righe.length }));
    } catch (e) {
      toast.error(tr("Esportazione non riuscita"), { description: messaggioErrore(e, tr("Dati temporaneamente non disponibili")) });
    } finally {
      setEsportando(false);
    }
  };

  const orfaneFiltrate = orfane.filter((t) => {
    if (!normalizedFilter) return true;
    const operaio = `${t.profile?.first_name ?? ""} ${t.profile?.last_name ?? ""}`.toLowerCase();
    const cantiere = `${t.order?.order_code ?? ""} ${t.order?.description ?? ""}`.toLowerCase();
    return operaio.includes(normalizedFilter) || cantiere.includes(normalizedFilter);
  });

  // Timbrature dal cantiere rimaste fuori dal registro: chi timbra senza avere un profilo HR non entra nelle ore né nel
  // cedolino. È l'unica cosa che l'ufficio deve sapere; una seconda tabella con tutte le timbrature le mostrava doppie.
  const avvisi = <>
    {!loadingOrfane && orfaneFiltrate.length > 0 && (
      <AvvisoInRiga largo testo={tr("{n} timbrature senza profilo HR", { n: orfaneFiltrate.length })}>
        <p>
          {tr("Queste persone hanno timbrato dall'app di cantiere ma non hanno un profilo HR collegato: le loro ore non entrano nelle presenze né nel cedolino. Creane il profilo in")} <span className="font-medium">{tr("Profili")}</span> {tr("(o collega l'utente al dipendente in anagrafica) e le timbrature successive arriveranno da sole.")}
        </p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{tr("Persona")}</TableHead>
              <TableHead>{tr("Tipo")}</TableHead>
              <TableHead>{tr("Quando")}</TableHead>
              <TableHead className="hidden md:table-cell">{tr("Cantiere")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orfaneFiltrate.map((t) => (
              <TableRow key={t.id}>
                <TableCell className="font-medium text-sm">
                  {`${t.profile?.first_name ?? ""} ${t.profile?.last_name ?? ""}`.trim() || tr("Utente sconosciuto")}
                </TableCell>
                <TableCell>
                  <Badge variant="outline" className="capitalize text-[11px]">
                    {t.tipo.replace("_", " ")}
                  </Badge>
                </TableCell>
                <TableCell className="text-sm">
                  {new Date(t.timestamp_evento!).toLocaleString(intlCampo(), {
                    day: "2-digit", month: "2-digit", year: "numeric",
                    hour: "2-digit", minute: "2-digit",
                  })}
                </TableCell>
                <TableCell className="hidden md:table-cell text-sm text-muted-foreground">
                  {t.order?.order_code ?? "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </AvvisoInRiga>
    )}
    {registro.dal && <AvvisoInRiga testo={tr("Dati parziali")}><p>{tr("Periodo molto lungo: qui ci sono le giornate dal {giorno}. Con «Scarica» le hai tutte.", { giorno: new Date(`${registro.dal}T12:00:00`).toLocaleDateString(intlCampo()) })}</p></AvvisoInRiga>}
  </>;

  return (
    <div className="space-y-3">
      <ComandiPagina azioni={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className={`${BOTTONE_SECONDARIO} max-sm:hidden`} disabled={esportando}>
              {esportando ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
              {tr("Scarica")}
              <ChevronDown aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
              {tr("Tutto il periodo ({periodo}), con i filtri scelti", { periodo: rangeFrom === rangeTo ? rangeFrom : `${rangeFrom} → ${rangeTo}` })}
            </DropdownMenuLabel>
            <DropdownMenuItem onClick={() => esporta("xlsx")}>{tr("Excel: riepilogo ore + dettaglio")}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => esporta("xlsx", "reparto")}>{tr("Excel diviso per reparto")}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => esporta("xlsx", "mansione")}>{tr("Excel diviso per ruolo")}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => esporta("xlsx", "dipendente")}>{tr("Excel diviso per dipendente")}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => esporta("csv")}>{tr("CSV (una tabella sola)")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      } />
      {profilo && <Button variant="outline" size="sm" onClick={() => setProfilo(null)}>{tr("Mostra tutte le persone del giorno")}</Button>}
      {attesi.isError && uscite}
      {attesi.isError ? <HrQueryError label={tr("Presenze live non disponibili")} onRetry={attesi.refetch} />
        : attesi.isLoading ? <p role="status" className="p-4 text-sm text-muted-foreground">{tr("Aggiornamento presenze…")}</p>
        : <PannelloPresenze azioni={uscite} persone={attesi.persone} onRegistra={scrive ? setDaRegistrare : undefined} onRegistraPiu={scrive ? setInsieme : undefined} />}
      {daRegistrare && <Suspense fallback={null}>
        <RegistraPresenzaDialog personaIniziale={daRegistrare} modoIniziale="assenza" dataIniziale={today} oggi={today} onClose={() => setDaRegistrare(null)} onSaved={() => setDaRegistrare(null)} />
      </Suspense>}
      {insieme && <Suspense fallback={null}><RegistraPiuPersoneDialog persone={insieme} giorno={today} onClose={() => setInsieme(null)} /></Suspense>}

      {/* Mobile: ricerca per nome e bottone delle date. */}
      <CercaConFiltri
        className="sm:hidden"
        valore={filterName}
        onCambia={setFilterName}
        segnaposto={tr("Cerca persona o cantiere")}
        filtriAttivi={periodoMobile === "oggi" ? 0 : 1}
        onApriFiltri={() => setFiltriMobileAperti(true)}
      />

      <BarraElenco className="max-sm:hidden" label={tr("Filtri")} destra={<>
        <span className="flex h-8 items-center text-xs text-muted-foreground tabular-nums">
          {registro.isLoading ? "" : giornate.length === 1 ? tr("1 giornata") : tr("{n} giornate", { n: giornate.length })}
        </span>
        {giornate.length > 0 && <SceltaColonne colonne={tab.scelta} compatto />}
      </>}>
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input placeholder={tr("Cerca persona o cantiere...")} aria-label={tr("Cerca persona o cantiere...")} value={filterName} onChange={(e) => setFilterName(e.target.value)} className="h-8 pl-8 text-xs" />
        </div>
        <div className="flex h-8 shrink-0 items-center rounded-lg border p-0.5" role="group" aria-label={tr("Periodo")}>
          {[
            { k: "oggi", label: tr("Oggi"), da: today, a: today },
            { k: "ieri", label: tr("Ieri"), da: ieri, a: ieri },
            { k: "7", label: tr("7 giorni"), da: settimana, a: today },
            { k: "mese", label: tr("Questo mese"), da: inizioMese(0), a: today },
            { k: "scorso", label: tr("Mese scorso"), da: inizioMese(-1), a: fineMese(-1) },
          ].map((p) => (
            <button
              key={p.k}
              type="button"
              onClick={() => impostaPeriodo(p.da, p.a)}
              className={`whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium transition-colors ${dateFrom === p.da && dateTo === p.a ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300" : "text-muted-foreground hover:bg-muted"}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-8 w-[136px] px-2 text-xs" aria-label={tr("Dal")} />
          <span className="text-xs text-muted-foreground" aria-hidden="true">–</span>
          <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-8 w-[136px] px-2 text-xs" aria-label={tr("Al")} />
        </div>
        {/* Senza timbrature non c'è niente da filtrare: restano solo date e ricerca. */}
        {(registro.giornate.length > 0 || nFiltri > 0) && <>
          <Select value={filtroReparto} onValueChange={setFiltroReparto}>
            <SelectTrigger className="h-8 w-auto max-w-[180px] shrink-0 gap-1 text-xs" aria-label={tr("Reparto")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={TUTTI}>{tr("Tutti i reparti")}</SelectItem>
              {reparti.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={filtroRuolo} onValueChange={setFiltroRuolo}>
            <SelectTrigger className="h-8 w-auto max-w-[180px] shrink-0 gap-1 text-xs" aria-label={tr("Ruolo")}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={TUTTI}>{tr("Tutti i ruoli")}</SelectItem>
              {ruoli.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
            </SelectContent>
          </Select>
        </>}
        {nFiltri > 0 && (
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => { setFiltroReparto(TUTTI); setFiltroRuolo(TUTTI); }}>{tr("Azzera filtri")}</Button>
        )}
        {daControllare > 0 && <Button variant={soloSegnali ? "secondary" : "ghost"} size="sm" className="h-8 gap-1 px-2 text-xs font-normal" aria-pressed={soloSegnali} onClick={() => setVuoleSegnali(!soloSegnali)}>
          {tr("Da controllare")} <b className="tabular-nums text-orange-700 dark:text-orange-300">{daControllare}</b>
        </Button>}
        {avvisi}
      </BarraElenco>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 empty:hidden sm:hidden">
      {daControllare > 0 && <Button variant={soloSegnali ? "secondary" : "ghost"} size="sm" className="h-9 gap-1 font-normal" aria-pressed={soloSegnali} onClick={() => setVuoleSegnali(!soloSegnali)}>
        {tr("Da controllare")} <b className="tabular-nums text-orange-700 dark:text-orange-300">{daControllare}</b>
      </Button>}
      {avvisi}
      </div>

      {registro.errore || timbratureTimedOut ? (
        <HrQueryError label={registro.errore ? tr("Timbrature non caricate") : tr("La risposta sta impiegando troppo tempo. Puoi riprovare senza cambiare pagina.")} onRetry={registro.refetch} />
      ) : registro.isLoading ? <p role="status" className="p-4 text-sm text-muted-foreground">{tr("Caricamento...")}</p>
      : giornate.length === 0 ? (
        <div className="flex flex-col items-center gap-1 rounded-xl border bg-card py-6 text-center max-sm:border-0 max-sm:bg-transparent max-sm:py-1">
          <p className="text-sm font-medium max-sm:text-xs max-sm:font-normal max-sm:text-muted-foreground">{tr("Nessuna timbratura trovata")}</p>
          <p className="text-xs text-muted-foreground max-sm:hidden">
            {filterName ? tr("Nessuna timbratura per \"{filterName}\" nel periodo selezionato.", { filterName }) : tr("Non ci sono timbrature nel periodo selezionato. Prova a cambiare le date.")}
          </p>
          {rangeFrom === today && rangeTo === today && !filterName && nFiltri === 0 && !profilo &&
            <Button size="sm" variant="outline" className="mt-2 max-sm:min-h-11" onClick={() => impostaPeriodo(settimana, today)}>{tr("Guarda gli ultimi 7 giorni")}</Button>}
        </div>
      ) : <RegistroGiornate giornate={giornate} tab={tab} chiave={`${rangeFrom}|${rangeTo}|${filterName}|${filtroReparto}|${filtroRuolo}|${soloSegnali}`} />}

      {/* Mobile: il periodo delle timbrature. */}
      <PannelloFiltri
        aperto={filtriMobileAperti}
        onAperto={setFiltriMobileAperti}
        attivi={periodoMobile === "oggi" ? 0 : 1}
        onAzzera={() => { setDateFrom(today); setDateTo(today); }}
        risultati={registro.isLoading ? undefined : giornate.length}
      >
        <PilloleFiltro
          titolo={tr("Periodo")}
          valore={periodoMobile}
          onScegli={(v) => {
            if (v === "oggi") { setDateFrom(today); setDateTo(today); }
            if (v === "ieri") { setDateFrom(ieri); setDateTo(ieri); }
            if (v === "settimana") { setDateFrom(settimana); setDateTo(today); }
          }}
          scelte={[
            { value: "oggi", label: "Oggi" },
            { value: "ieri", label: "Ieri" },
            { value: "settimana", label: "Ultimi 7 giorni" },
          ]}
        />
        <div className="grid grid-cols-2 gap-2">
          <Input type="date" aria-label={tr("Dal")} value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-9 text-xs" />
          <Input type="date" aria-label={tr("Al")} value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-9 text-xs" />
        </div>
      </PannelloFiltri>
    </div>
  );
}
