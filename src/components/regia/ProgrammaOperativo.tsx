/**
 * «Il programma»: i prossimi giorni a colpo d'occhio e, sotto, cosa succede. Le colonne sono anche
 * il filtro: un clic sul giorno mostra quello che lo impegna, un secondo clic torna alla settimana.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { format, parseISO } from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight, HardHat, Truck, type LucideIcon } from "lucide-react";
import { ApriPagina, DatoNonLetto, Pannello } from "@/components/dashboard/PezziCruscotti";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { coloreTinta, TINTA_DI, type Tinta } from "@/lib/cruscotto/tinte";
import type { EventoAgenda, TipoEvento } from "@/lib/regia/agendaOperativa";
import { caricoPerGiorno, giorniDelProgramma, gruppiDelProgramma, primeRighe } from "@/lib/regia/programma";
import { fonteDisponibile, type FonteRegia } from "@/lib/regia/sourceStatus";
import { cn } from "@/lib/utils";

const TIPI: ReadonlyArray<{ id: TipoEvento; nome: string; icona: LucideIcon; tinta: Tinta }> = [
  { id: "lavoro", nome: "Cantieri", icona: HardHat, tinta: TINTA_DI.lavori },
  { id: "merce", nome: "Consegne", icona: Truck, tinta: TINTA_DI.consegne },
  { id: "appuntamento", nome: "Appuntamenti", icona: CalendarDays, tinta: TINTA_DI.appuntamenti },
];
const PRIMI = { computer: 6, telefono: 3 };
const ALTEZZA_COLONNA = 30;

export function ProgrammaOperativo({ eventi, fonti, oggi, onRiprova }: {
  eventi: readonly EventoAgenda[];
  fonti: Record<TipoEvento, FonteRegia>;
  /** Il giorno di oggi a Roma, yyyy-MM-dd. */
  oggi: string;
  /** Assente quando l'avviso in cima alla pagina lo offre già. */
  onRiprova?: () => void;
}) {
  const t = useT();
  const primi = PRIMI[useIsMobile() ? "telefono" : "computer"];
  const [dopo, setDopo] = useState(false);
  const [giorno, setGiorno] = useState<string | null>(null);
  const [tipo, setTipo] = useState<TipoEvento | null>(null);
  const [tutti, setTutti] = useState(false);

  const tipi = TIPI.filter((x) => fonti[x.id].status !== "denied");
  const scelti = tipi.filter((x) => !tipo || x.id === tipo);
  const letti = scelti.filter((x) => fonteDisponibile(fonti[x.id]));
  const inCorso = scelti.some((x) => fonti[x.id].status === "loading");
  const giorni = giorniDelProgramma(oggi, 14).slice(dopo ? 7 : 0, dopo ? 14 : 7);
  const visibili = eventi.filter((e) => letti.some((x) => x.id === e.tipo));
  const carico = caricoPerGiorno(visibili, giorni);
  const massimo = Math.max(1, ...carico.map((g) => g.totale));
  const gruppi = gruppiDelProgramma(visibili, giorni, giorno);
  const totale = gruppi.reduce((somma, g) => somma + g.eventi.length, 0);

  const data = (g: string, forma: string) => format(parseISO(g), forma, { locale: dateFnsCampo() });
  const nomeGiorno = (g: string) => {
    const indice = dopo ? -1 : giorni.indexOf(g);
    const esteso = data(g, "EEEE d MMMM").replace(/^./, (c) => c.toUpperCase());
    return indice === 0 ? t("Oggi") : indice === 1 ? t("Domani") : esteso;
  };
  /** Ogni scelta riparte dalle prime righe: «Mostra tutti» vale solo per l'elenco che si sta leggendo. */
  const scegli = (cambia: () => void) => () => { cambia(); setTutti(false); };

  return (
    <Pannello icona={CalendarDays} tinta={TINTA_DI.appuntamenti} titolo={t("Il programma")} azione={<ApriPagina to="/azienda/calendario">{t("Calendario")}</ApriPagina>}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        {tipi.length > 1 && (
          <div role="group" aria-label={t("Cosa mostrare")} className="flex flex-wrap gap-1 max-sm:hidden">
            <Button type="button" size="sm" className="h-7 px-2.5 text-xs" variant={tipo ? "ghost" : "scelta"} aria-pressed={!tipo} onClick={scegli(() => setTipo(null))}>{t("Tutto")}</Button>
            {tipi.map((x) => (
              <Button key={x.id} type="button" size="sm" className="h-7 gap-1.5 px-2.5 text-xs" variant={tipo === x.id ? "scelta" : "ghost"} aria-pressed={tipo === x.id} onClick={scegli(() => setTipo(x.id))}>
                <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: coloreTinta(x.tinta) }} />{t(x.nome)}
              </Button>
            ))}
          </div>
        )}
        <div className="ml-auto flex items-center gap-0.5 text-xs font-medium text-muted-foreground">
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7" disabled={!dopo} aria-label={t("Settimana prima")} onClick={scegli(() => { setDopo(false); setGiorno(null); })}><ChevronLeft aria-hidden="true" className="h-4 w-4" /></Button>
          <span className="tabular-nums">{data(giorni[0], "d MMM")} – {data(giorni[6], "d MMM")}</span>
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7" disabled={dopo} aria-label={t("Settimana dopo")} onClick={scegli(() => { setDopo(true); setGiorno(null); })}><ChevronRight aria-hidden="true" className="h-4 w-4" /></Button>
        </div>
      </div>

      {letti.length === 0 && !inCorso ? (
        <DatoNonLetto testo={t("Non riesco a leggere il programma.")} onRiprova={onRiprova} giaDetto={!onRiprova} />
      ) : letti.length === 0 ? (
        <div role="status" aria-label={t("Caricamento")} className="space-y-2">
          <Skeleton className="h-20 rounded-lg" />
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-11 rounded-lg" />)}
        </div>
      ) : (
        <>
          <div role="group" aria-label={t("Giorni")} className="grid grid-cols-7 gap-1.5">
            {carico.map((g) => {
              const scelto = giorno === g.giorno;
              const festivo = parseISO(g.giorno).getDay() === 0;
              return (
                <button
                  key={g.giorno}
                  type="button"
                  aria-pressed={scelto}
                  aria-label={`${data(g.giorno, "EEEE d MMMM")}: ${g.totale === 0 ? t("libero") : t(g.totale === 1 ? "{n} impegno" : "{n} impegni", { n: g.totale })}`}
                  onClick={scegli(() => setGiorno(scelto ? null : g.giorno))}
                  className={cn(
                    "flex min-w-0 flex-col items-center rounded-lg border px-1 pb-1.5 pt-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    scelto ? "border-orange-200 bg-orange-50 dark:border-orange-500/40 dark:bg-orange-500/15" : "border-border/70 hover:border-primary/35",
                  )}
                >
                  <span aria-hidden="true" className="flex w-full flex-col items-center justify-end gap-px" style={{ height: ALTEZZA_COLONNA + 18 }}>
                    <span className="text-xs font-bold leading-4 tabular-nums text-foreground">{g.totale || ""}</span>
                    {TIPI.map((x) => g[x.id] > 0 && (
                      <span key={x.id} className="w-6 max-w-full rounded-[3px]" style={{ height: Math.max(3, (g[x.id] / massimo) * ALTEZZA_COLONNA), background: coloreTinta(x.tinta) }} />
                    ))}
                    {g.totale === 0 && <span className="h-0.5 w-6 max-w-full rounded-full bg-muted" />}
                  </span>
                  <span aria-hidden="true" className={cn("mt-1 truncate text-xs font-semibold first-letter:uppercase", festivo ? "text-muted-foreground" : "text-foreground")}>
                    {g.giorno === oggi ? t("Oggi") : data(g.giorno, "EEE")}
                  </span>
                  <span aria-hidden="true" className="text-[11px] leading-tight tabular-nums text-muted-foreground">{data(g.giorno, "d")}</span>
                </button>
              );
            })}
          </div>

          {gruppi.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2.5 py-7 text-center text-sm text-muted-foreground">
              <span className="eic-icona-vuoto"><CalendarDays aria-hidden="true" /></span>
              {giorno ? t("Niente in programma {giorno}.", { giorno: data(giorno, "EEEE d MMMM") }) : t("Niente in programma in questi giorni.")}
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              {(tutti ? gruppi : primeRighe(gruppi, primi)).map((g) => (
                <div key={g.chiave}>
                  <p className="text-xs font-bold text-muted-foreground">{g.chiave === "in-corso" ? t("Già aperti") : nomeGiorno(g.chiave)}</p>
                  <ul className="-mx-1.5 divide-y divide-border/60">
                    {g.eventi.map((e) => <Evento key={e.id} evento={e} data={data} />)}
                  </ul>
                </div>
              ))}
              {totale > primi && (
                <button type="button" onClick={() => setTutti((v) => !v)} className="rounded-md text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {tutti ? t("Mostra meno") : t("Mostra tutti ({n})", { n: totale })}
                </button>
              )}
            </div>
          )}
          {letti.some((x) => fonti[x.id].status === "partial") && (
            <p className="mt-2 text-xs text-muted-foreground">{t("Sono tanti: qui ne vedi una parte, tutti sono nel calendario.")}</p>
          )}
        </>
      )}
    </Pannello>
  );
}

function Evento({ evento: e, data }: { evento: EventoAgenda; data: (g: string, forma: string) => string }) {
  const t = useT();
  const { icona: Icona, tinta } = TIPI.find((x) => x.id === e.tipo)!;
  const cosa = e.fornitore ? t("Arrivo da {fornitore}", { fornitore: e.fornitore }) : t(e.cosa);
  const sotto = [e.cliente ?? e.descrizione, e.fino && t("fino al {data}", { data: data(e.fino, "d MMM") }), e.dettaglio && t(e.dettaglio)].filter(Boolean).join(" · ");
  const corpo = (
    <>
      <span data-tinta={tinta} className="tinta-segno flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"><Icona aria-hidden="true" className="h-3.5 w-3.5" /></span>
      <span className="min-w-0 flex-1" title={[`${cosa} · ${e.riferimento}`, sotto].filter(Boolean).join(" — ")}>
        <span className="block truncate text-sm leading-snug">
          <span className="font-semibold text-foreground">{cosa}</span>
          <span className="text-muted-foreground"> · {e.riferimento}</span>
        </span>
        {sotto && <span className="block truncate text-xs leading-4 text-muted-foreground">{sotto}</span>}
      </span>
    </>
  );
  const classi = "flex items-center gap-3 rounded-lg px-1.5 py-1.5";
  return (
    <li>
      {e.orderId ? (
        <Link to={`/azienda/ordini/${e.orderId}`} className={cn(classi, "hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")}>
          {corpo}
          <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground/60" />
        </Link>
      ) : <div className={classi}>{corpo}</div>}
    </li>
  );
}
