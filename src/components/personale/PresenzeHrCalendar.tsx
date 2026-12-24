import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { useIsMobile } from "@/hooks/use-mobile";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, ListFilter, Search, TriangleAlert, X } from "lucide-react";
import { useHrMensile } from "@/hooks/useHrMensile";
import { useGrigliaMensile } from "@/components/personale/HrMensileGrid";
import { HrMensileRettifica } from "@/components/personale/HrMensileRettifica";
import { fonteGiornata, giornateRilevate, type GiornataRilevata } from "@/lib/personale/giornateRilevate";
import type { CellaMensile } from "@/lib/personale/hrMensile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  filtraPresenze,
  giornataDaVerificare,
  intervalloBreve,
  giorniMese,
  orePresenze,
  riepilogoPresenze,
  statoPresenzaHr,
  STATI_PRESENZA,
} from "@/lib/personale/presenze";
import { cn } from "@/lib/utils";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

import { coperturaGiornata } from "@/lib/personale/assenzePresenze";
import { avvisiPresenze } from "@/lib/personale/avvisiPresenze";
import { AvvisiPresenze } from "@/components/personale/AvvisiPresenze";

type Giornata = GiornataRilevata & { source?: string | null };
const PAGE_SIZE = 15;
const nome = (row: Giornata) => `${row.profilo_nome} ${row.profilo_cognome}`.trim();
const dataBreve = (giorno: string) => new Date(`${giorno}T12:00:00`)
  .toLocaleDateString(intlCampo(), { weekday: "short", day: "numeric", month: "short" });
const dataEstesa = (giorno: string) => new Date(`${giorno}T12:00:00`)
  .toLocaleDateString(intlCampo(), { weekday: "long", day: "numeric", month: "long" });
const fonte = (row: Giornata) => fonteGiornata(row, row.source);
const ore = (value: number | null | undefined) => value == null ? "—" : orePresenze(value);
/** Le ore HR esistono solo dove la giornata è consolidata: altrove non si inventa uno zero. */
const oreHr = (row: Giornata) => row.consolidata ? ore(row.ore_lavorate) : "—";
const oreCantiere = (row: Giornata) => row.oreCantiere === 0 && row.oreCantiereAttesa === 0 ? "—"
  : row.oreCantiereAttesa === 0 ? orePresenze(row.oreCantiere)
  : row.oreCantiere === 0 ? `${orePresenze(row.oreCantiereAttesa)} in attesa`
  : `${orePresenze(row.oreCantiere)} + ${orePresenze(row.oreCantiereAttesa)} in attesa`;
const percorsoTimbrature = (giorno: string, profilo?: string) =>
  `/azienda/personale?${new URLSearchParams({ tab: "timbrature", hr_giorno: giorno, ...(profilo ? { hr_profilo: profilo } : {}) })}`;

export function PresenzeHrCalendar({ periodo, mese, oggi, giornoSelezionato, onAccendiAutomatiche }: { /** Il giorno o il mese da guardare: sta in testa ai filtri. */ periodo?: ReactNode; mese: string; oggi: string; giornoSelezionato?: string; onAccendiAutomatiche?: () => void }) {
  const t = useT();
  const telefono = useIsMobile(640);
  const [ricerca, setRicerca] = useState("");
  const [reparto, setReparto] = useState("");
  const [stato, setStato] = useState("");
  const [giorno, setGiorno] = useState("");
  const [anomalie, setAnomalie] = useState(false);
  const [filtriAperti, setFiltriAperti] = useState(false);
  const [pagina, setPagina] = useState(0);
  const [selezionata, setSelezionata] = useState<string | null>(null);
  const apertura = useRef<HTMLButtonElement | null>(null);
  const ricercaRef = useRef<HTMLInputElement | null>(null);
  const giorni = useMemo(() => giorniMese(mese).filter((day): day is string => day !== null), [mese]);
  // Una sola architettura per le tre viste: la griglia mensile unisce giornate HR,
  // timbrature, richieste e ore di cantiere senza sommarle fra loro.
  const dati = useHrMensile(mese);
  const cantieri = { nomi: new Map((dati.cantiere.data?.orders ?? []).map(o => [o.id, o.name])), modificabili: !!dati.cantiere.canEdit };
  const griglia = useGrigliaMensile(mese, dati);
  const celle = useMemo(() => {
    const mappa = new Map<string, CellaMensile>();
    for (const riga of griglia) for (const [data, cella] of riga.celle) mappa.set(`${riga.persona.id}:${data}`, cella);
    return mappa;
  }, [griglia]);
  const rows = useMemo(() => giornateRilevate(griglia)
    .filter(g => !giornoSelezionato || g.data === giornoSelezionato), [griglia, giornoSelezionato]);
  const avvisi = useMemo(() => avvisiPresenze(griglia, dati.assenzeScheda.data ?? [],
    giornoSelezionato ?? giorni[0], giornoSelezionato ?? giorni[giorni.length - 1], oggi),
  [griglia, dati.assenzeScheda.data, giornoSelezionato, giorni, oggi]);
  const fonti = [dati.persone, dati.giornate, dati.richieste, dati.timbrature];
  const query = {
    isError: fonti.some(q => q.isError) || (dati.cantiere.allowed && !!dati.cantiere.error),
    isLoading: fonti.some(q => q.isPending) || (dati.cantiere.allowed && dati.cantiere.loading),
    refetch: () => {
      for (const fonte of fonti) void fonte.refetch();
      if (dati.cantiere.allowed) dati.cantiere.retry();
    },
  };
  const reparti = useMemo(() => [...new Set(rows.map(g => g.profilo_reparto?.trim() || "Non indicato"))]
    .sort((a, b) => a.localeCompare(b, "it")), [rows]);
  const stati = useMemo(() => [...new Set([...Object.keys(STATI_PRESENZA), ...rows.map(g => g.stato)])], [rows]);
  const filtered = useMemo(() => filtraPresenze(rows, ricerca, reparto, stato, anomalie, oggi)
    .filter(g => giornoSelezionato ? g.data === giornoSelezionato : !giorno || g.data === giorno)
    .sort((a, b) => b.data.localeCompare(a.data)
      || a.profilo_cognome.localeCompare(b.profilo_cognome, "it")
      || a.profilo_nome.localeCompare(b.profilo_nome, "it") || a.id.localeCompare(b.id)),
  [rows, ricerca, reparto, stato, anomalie, oggi, giorno, giornoSelezionato]);
  const summary = riepilogoPresenze(filtered, oggi);
  const persone = new Set(filtered.map(g => g.profilo_id)).size;
  const pagine = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const corrente = Math.min(pagina, pagine - 1);
  const offset = corrente * PAGE_SIZE;
  const page = filtered.slice(offset, offset + PAGE_SIZE);
  const dettaglio = selezionata && rows.find(row => row.id === selezionata);
  const hasFilters = Boolean(ricerca.trim() || reparto || stato || giorno || anomalie);
  const campiAttivi = [reparto, stato, giorno, anomalie].filter(Boolean).length;

  // Un solo giorno senza dato non deve nascondere il totale: si dice quanti ne mancano.
  function totaleNoto(valori: (number | null | undefined)[]) {
    const noti = valori.filter((v): v is number => v != null);
    if (!noti.length) return "—";
    const somma = orePresenze(noti.reduce((sum, v) => sum + v, 0));
    return noti.length === valori.length ? somma : `${somma} (${t("{n} senza dato", { n: valori.length - noti.length })})`;
  }

  function cambiaFiltro(update: (value: string) => void, value: string) {
    update(value);
    setPagina(0);
  }

  function reset() {
    setRicerca("");
    setReparto("");
    setStato("");
    setGiorno("");
    setAnomalie(false);
    setFiltriAperti(false);
    setPagina(0);
    ricercaRef.current?.focus();
  }

  // [nome, valore, c'è da fare?, nota]
  const numeri: [string, string | number, boolean?, string?][] = [
    [t("Giornate"), filtered.length],
    [t("Ore HR"), filtered.some(g => g.consolidata && g.ore_lavorate != null) ? orePresenze(summary.ore) : "—"],
    [t("Ore di cantiere"), dati.cantiere.allowed ? orePresenze(filtered.reduce((sum, g) => sum + g.oreCantiere, 0)) : "—", false, t("Ore di cantiere approvate")],
    [t("In attesa"), dati.cantiere.allowed ? orePresenze(filtered.reduce((sum, g) => sum + g.oreCantiereAttesa, 0)) : "—", false, t("Ore di cantiere in attesa")],
    [t("Ore di assenza"), totaleNoto(filtered.map(g => g.ore_assenza))],
    [t("Da coprire"), totaleNoto(filtered.map(mancanti))],
    [t("Da verificare"), summary.anomalie, true],
  ];

  return (
    <section aria-label={t("Calendario presenze HR")} className="min-w-0 space-y-3">
      {/* Se la lettura non riesce, niente numeri a zero. */}
      {!query.isError && (telefono ? <KpiMobili voci={numeri.filter(([, value]) => value !== "—").map(([label, value, daFare]) => ({
        label, valore: query.isLoading ? "…" : value, tono: daFare && value ? "text-orange-700 dark:text-orange-300" : "text-[color:var(--blu)]",
      }))} /> : <OperationalSummary compatto fascia label={t("Riepilogo delle giornate visibili")} title={t("Riepilogo")} icon={CalendarDays}>
        {numeri.map(([label, value, daFare, nota]) => <OperationalSummaryMetric key={label} tone={daFare ? "orange" : "blue"} label={label} value={value} hint={nota} isLoading={query.isLoading} />)}
      </OperationalSummary>)}
      <BarraElenco label={t("Filtri")} classeFiltri="max-sm:flex-wrap" sotto={
        <div id="presenze-filtri" hidden={!filtriAperti} className={cn("mt-2 flex-wrap items-center gap-2 border-t pt-2", filtriAperti && "flex")}>
          {!giornoSelezionato && <UniformSelect aria-label={t("Giorno delle presenze")} value={giorno}
            onChange={event => cambiaFiltro(setGiorno, event.target.value)} className="h-8 w-auto bg-white text-xs">
            <option value="">{t("Tutti i giorni")}</option>
            {giorni.map(g => <option key={g} value={g}>{dataEstesa(g)}</option>)}
          </UniformSelect>}
          <UniformSelect aria-label={t("Reparto presenze")} value={reparto}
            onChange={event => cambiaFiltro(setReparto, event.target.value)} className="h-8 w-auto bg-white text-xs">
            <option value="">{t("Tutti i reparti")}</option>
            {reparti.map(r => <option key={r} value={r}>{r === "Non indicato" ? t("Non indicato") : r}</option>)}
          </UniformSelect>
          <UniformSelect aria-label={t("Causale presenza")} value={stato}
            onChange={event => cambiaFiltro(setStato, event.target.value)} className="h-8 w-auto bg-white text-xs">
            <option value="">{t("Tutte le causali")}</option>
            {stati.map(s => <option key={s} value={s}>{t(statoPresenzaHr(s).label)}</option>)}
          </UniformSelect>
          <Button size="sm" variant={anomalie ? "secondary" : "outline"} aria-pressed={anomalie} className="h-8 gap-1.5 text-xs"
            onClick={() => { setAnomalie(v => !v); setPagina(0); }}>
            <TriangleAlert aria-hidden="true" className="h-3.5 w-3.5" />{t("Solo anomalie")}
          </Button>
          {hasFilters && (
            <Button size="sm" variant="ghost" className="h-8 gap-1 text-xs" onClick={reset}>
              <X aria-hidden="true" className="h-3.5 w-3.5" />{t("Azzera filtri")}
            </Button>
          )}
        </div>
      } destra={
        <Link className="flex h-8 shrink-0 items-center text-xs font-medium text-primary underline-offset-2 hover:underline"
          to={percorsoTimbrature(giornoSelezionato || giorno || (oggi.startsWith(mese) ? oggi : giorni[0]))}>
          {t("Apri timbrature")}
        </Link>
      }>
        {periodo}
        <div className={RICERCA_ELENCO}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input ref={ricercaRef} type="search" aria-label={t("Cerca persona o mansione")} placeholder={t("Cerca persona o mansione…")}
            value={ricerca} onChange={event => cambiaFiltro(setRicerca, event.target.value)} className="h-8 pl-8 text-xs" />
        </div>
        <Button size="sm" variant={campiAttivi > 0 ? "secondary" : "outline"} aria-expanded={filtriAperti} aria-controls="presenze-filtri"
          className="h-8 shrink-0 gap-1.5 px-2.5 text-xs" onClick={() => setFiltriAperti(v => !v)}>
          <ListFilter aria-hidden="true" className="h-3.5 w-3.5" />
          {campiAttivi ? t("Filtri ({n})", { n: campiAttivi }) : t("Filtri")}
        </Button>
      </BarraElenco>

      <div className="overflow-hidden rounded-xl border bg-white">
      {query.isError ? (
        <div role="alert" className="p-4">
          <p className="text-sm font-medium">{t("Impossibile caricare le presenze")}</p>
          <Button onClick={() => { void query.refetch(); }} variant="outline" className="mt-2 min-h-11">{t("Riprova")}</Button>
        </div>
      ) : query.isLoading ? (
        <p role="status" className="p-5 text-sm text-muted-foreground">{t("Caricamento delle presenze…")}</p>
      ) : (
        <>
          <AvvisiPresenze onAccendiAutomatiche={onAccendiAutomatiche} avvisi={avvisi} erroreAssenze={dati.assenzeScheda.isError} />
          {filtered.length === 0 ? (
            <p role="status" className="p-4 text-sm text-muted-foreground">
              {rows.length ? t("Nessuna presenza corrisponde ai filtri selezionati.") : t(giornoSelezionato ? "Nessuna giornata rilevata in questo giorno." : "Nessuna giornata rilevata in questo mese.")}
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm max-sm:table-fixed">
                  <caption className="sr-only">{t("Giornate HR per persona e data")}</caption>
                  <thead className="border-b bg-slate-50 text-xs font-medium text-slate-600">
                    <tr>
                      <th scope="col" className="hidden px-4 py-2 sm:table-cell">{t("Giorno")}</th>
                      <th scope="col" className="px-3 py-2 sm:px-4">{t("Persona")}</th>
                      <th scope="col" className="hidden px-3 py-2 sm:table-cell">{t("Reparto")}</th>
                      <th scope="col" className="hidden px-3 py-2 sm:table-cell">{t("Causale")}</th>
                      <th scope="col" className="hidden px-3 py-2 sm:table-cell">{t("Fonte")}</th>
                      <th scope="col" className="w-16 whitespace-nowrap px-2 py-2 text-right sm:w-24">{t("Ore HR")}</th>
                      <th scope="col" className="hidden whitespace-nowrap px-2 py-2 text-right sm:table-cell">{t("Ore di cantiere")}</th>
                      <th scope="col" className="hidden px-2 py-2 text-right sm:table-cell">{t("Ore di assenza")}</th>
                      <th scope="col" className="hidden px-2 py-2 text-right sm:table-cell">{t("Da coprire")}</th>
                      <th scope="col" className="w-14 px-1 py-2 text-right sm:pr-3"><span className="sr-only">{t("Dettaglio")}</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {page.map(row => {
                      const info = statoPresenzaHr(row.causale ?? row.stato);
                      const verifica = giornataDaVerificare(row, oggi);
                      return (
                        <tr key={row.id} className="hover:bg-slate-50">
                          <td className="hidden whitespace-nowrap px-4 py-2 font-medium sm:table-cell">{dataBreve(row.data)}</td>
                          <th scope="row" className="break-words px-3 py-2 font-medium sm:px-4">
                            <span className="block">{nome(row) || t("Profilo senza nome")}</span>
                            {row.profilo_reparto && <span className="block text-xs font-normal text-muted-foreground sm:hidden">{row.profilo_reparto}</span>}
                            <span className="mt-1 flex flex-wrap items-center gap-1 text-xs font-normal sm:hidden">
                              <span className="text-slate-600">{dataBreve(row.data)}</span>
                              <span className={cn("rounded px-1.5 py-0.5", info.className)}>{t(info.label)}</span>
                            </span>
                          </th>
                          <td className="hidden px-3 py-2 text-xs text-muted-foreground sm:table-cell">{row.profilo_reparto || "—"}</td>
                          <td className="hidden px-3 py-2 sm:table-cell">
                            <span className={cn("inline-block rounded px-2 py-1 text-xs", info.className)}>{t(info.label)}</span>
                          </td>
                          <td className="hidden px-3 py-2 text-xs text-slate-600 sm:table-cell">{t(fonte(row))}</td>
                          <td className="whitespace-nowrap px-2 py-2 text-right font-medium tabular-nums">{oreHr(row)}</td>
                          <td className="hidden whitespace-nowrap px-2 py-2 text-right tabular-nums sm:table-cell">{oreCantiere(row)}</td>
                          <td className="hidden px-2 py-2 text-right tabular-nums sm:table-cell">{ore(row.ore_assenza)}</td>
                          <td className="hidden px-2 py-2 text-right tabular-nums sm:table-cell">{ore(mancanti(row))}</td>
                          <td className="px-1 text-right sm:pr-3">
                            <Button size="icon" variant="ghost" className="h-11 w-11 lg:h-9 lg:w-9"
                              aria-label={t(verifica ? "Verifica {nome}, {giorno}" : "Apri {nome}, {giorno}", {
                                nome: nome(row) || t("profilo senza nome"), giorno: dataEstesa(row.data),
                              })}
                              onClick={event => { apertura.current = event.currentTarget; setSelezionata(row.id); }}>
                              {verifica ? <TriangleAlert aria-hidden="true" className="h-4 w-4 text-amber-700" />
                                : <ChevronRight aria-hidden="true" className="h-4 w-4" />}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <footer className="flex flex-wrap items-center justify-between gap-x-3 border-t px-3 py-2 sm:px-4">
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {t(persone === 1 ? "{n} persona" : "{n} persone", { n: persone })} ·{" "}
                  {t("{inizio}–{fine} di {n} giornate registrate", { inizio: offset + 1, fine: offset + page.length, n: filtered.length })}
                </p>
                {pagine > 1 && <div className="flex items-center gap-1">
                  <Button size="icon" variant="ghost" className="h-11 w-11"
                    aria-label={t("Pagina precedente delle presenze")} disabled={corrente === 0} onClick={() => setPagina(corrente - 1)}>
                    <ChevronLeft aria-hidden="true" className="h-4 w-4" />
                  </Button>
                  <span className="text-xs tabular-nums" aria-label={t("Pagina {pagina} di {pagine}", { pagina: corrente + 1, pagine })}>
                    {corrente + 1}/{pagine}
                  </span>
                  <Button size="icon" variant="ghost" className="h-11 w-11"
                    aria-label={t("Pagina successiva delle presenze")} disabled={corrente === pagine - 1} onClick={() => setPagina(corrente + 1)}>
                    <ChevronRight aria-hidden="true" className="h-4 w-4" />
                  </Button>
                </div>}
              </footer>
            </>
          )}
        </>
      )}

      <Dialog open={!!dettaglio} onOpenChange={open => { if (!open) setSelezionata(null); }}>
        {dettaglio && <DialogContent className="sm:max-w-2xl"
          onCloseAutoFocus={event => {
            event.preventDefault();
            (apertura.current?.isConnected ? apertura.current : ricercaRef.current)?.focus();
          }}>
          <DettaglioGiornata row={dettaglio} oggi={oggi}
            cella={celle.get(`${dettaglio.profilo_id}:${dettaglio.data}`)} cantieri={cantieri}
            puoRettificare={dati.puoRettificare && dettaglio.data <= oggi} onChiudi={() => setSelezionata(null)} />
        </DialogContent>}
      </Dialog>
      </div>
    </section>
  );
}

function mancanti(row: Giornata) {
  return row.ore_assenza == null || row.ore_lavorate == null ? null : coperturaGiornata(row.ore_previste,row.ore_lavorate,row.ore_assenza,row.ore_straordinario??0).mancanti;
}
function DettaglioGiornata({ row, oggi, cella, cantieri, puoRettificare, onChiudi }: {
  row: Giornata; oggi: string; cella?: CellaMensile; cantieri: { nomi: ReadonlyMap<string, string>; modificabili: boolean }; puoRettificare?: boolean; onChiudi: () => void;
}) {
  const t = useT();
  const info = statoPresenzaHr(row.causale ?? row.stato);
  const orari = row.consolidata ? [
    [t("Prima entrata"), row.prima_entrata?.slice(0, 5) || "—"],
    [t("Ultima uscita"), row.ultima_uscita?.slice(0, 5) || "—"],
    [t("Ore registrate"), ore(row.ore_lavorate)],
    [t("Ore previste"), ore(row.ore_previste)],
    [t("Ore di assenza"), ore(row.ore_assenza)],
    [t("Ore ancora da coprire"), ore(mancanti(row))],
    [t("Straordinario"), ore(row.ore_straordinario)],
  ] : [
    // Chi può confermare la giornata le ritrova, modificabili, subito sotto.
    ...(puoRettificare ? [] : [[t("Ore di cantiere approvate"), ore(row.oreCantiere)]]),
    ...(row.oreCantiereAttesa > 0 || !puoRettificare ? [[t("Ore di cantiere in attesa"), ore(row.oreCantiereAttesa)]] : []),
  ];
  return (
    <>
      <DialogHeader className="pr-10 text-left">
        <DialogTitle>{nome(row) || t("Profilo senza nome")}</DialogTitle>
        <DialogDescription className="first-letter:uppercase">{dataEstesa(row.data)}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className={cn("rounded px-2 py-0.5 text-xs font-medium", info.className)}>{t(info.label)}</span>
        <span className="text-muted-foreground"><span className="sr-only">{t("Fonte della giornata")}: </span>{t(fonte(row))}</span>
        <Link to={percorsoTimbrature(row.data, row.profilo_id)} className="ml-auto inline-flex min-h-9 items-center gap-1.5 text-primary underline-offset-4 hover:underline">
          <Clock3 aria-hidden="true" className="h-4 w-4" />{t("Apri timbrature del giorno")}
        </Link>
      </div>
      {orari.length > 0 && <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-4">
        {orari.map(([label, value]) => <div key={label}>
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="font-medium tabular-nums">{value}</dd>
        </div>)}
      </dl>}
      {giornataDaVerificare(row, oggi) && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          {intervalloBreve(row) ? t("Intervallo inferiore a 5 minuti") : row.anomalia_motivo || (row.prima_entrata && !row.ultima_uscita
            ? t("Entrata senza uscita: verifica la giornata") : t("Anomalia da verificare"))}
        </p>
      )}
      {row.consolidata && row.rapportini > 0 && (
        <p className="text-sm text-slate-700">
          {t("Su questa giornata ci sono anche {ore} di cantiere, su {n} rapportini. Le due fonti non si sommano.", {
            ore: oreCantiere(row), n: String(row.rapportini),
          })}
        </p>
      )}
      {row.note && <p className="whitespace-pre-wrap break-words text-sm text-slate-700">{row.note}</p>}
      {puoRettificare && (
        <HrMensileRettifica key={`${row.profilo_id}:${row.data}:${row.updated_at}`} inizialmenteAperto={!row.consolidata} onCancel={row.consolidata ? undefined : onChiudi}
          profiloId={row.profilo_id} giorno={row.data} cella={cella} cantieri={cantieri} />
      )}
    </>
  );
}
