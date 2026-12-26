// src/components/orders/generali/GraficoUtileMensile.tsx
// L'utile della commessa generale mese per mese, in Panoramica (richiesta di URBAN VISION,
// 18/12/2026: «sotto ogni commessa un grafico dell'utile che si aggiorna da solo a fine mese»).
//
// Asse dall'inizio alla fine del cantiere (dalle voci del piano), con i mesi futuri già
// disegnati e vuoti. Un punto fisso a ogni fotografia di fine mese, più il mese in corso
// come punto provvisorio dai numeri del piano che la Panoramica ha già letto (stesse chiavi
// di cache del riquadro «Piano economico»: nessuna chiamata in più). La serie la costruisce
// lib/orders/generali/utileMensile.ts; il dettaglio resta in Piano economico → Andamento.
import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowRight, TrendingUp } from "lucide-react";
import {
  CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { euro, euroSegno, nomeMese } from "@/components/orders/generali/piano/formato";
import { useFotografieGenerale, useGeneralePianoNumeri } from "@/hooks/useGeneralePiano";
import { useIsMobile } from "@/hooks/use-mobile";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { asseEuro } from "@/lib/orders/generali/cassaLettura";
import { moduliDelModello } from "@/lib/orders/generali/moduli";
import { aggiungiMesi, serieUtileMensile, tacchePerLarghezza, type PuntoUtile } from "@/lib/orders/generali/utileMensile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

const COLORE_STIMATO = "rgb(var(--brand-primary, 37 99 235))";
const COLORE_PREVISTO = "#94a3b8";
/** «nov 2026» → «nov 26»: sull'asse lo spazio è poco. */
const meseCorto = (mese: string) => nomeMese(mese).replace(/ \d{2}(\d{2})$/, " $1");
const oggiLocale = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

type Traduci = ReturnType<typeof useT>;
interface PropsPunto { cx?: number; cy?: number; payload?: PuntoUtile }

/** Il punto di una fotografia: pieno, ben visibile anche quando è l'unico. */
/** Rosso e verde leggibili anche nel tema scuro, dove il rosso «destructive» è cupo su fondo scuro. */
const ROSSO = "text-red-600 dark:text-red-400";
const tonoUtile = (n: number) => (Math.abs(n) < 0.5 ? "text-muted-foreground" : n > 0 ? "text-emerald-700 dark:text-emerald-400" : ROSSO);

function PuntoChiuso({ cx, cy, payload }: PropsPunto) {
  if (cx == null || cy == null || payload?.stimato == null) return null;
  return <circle cx={cx} cy={cy} r={4.5} fill={COLORE_STIMATO} stroke="hsl(var(--card))" strokeWidth={1.5} />;
}
/** Il mese in corso: vuoto, perché cambia fino all'ultimo giorno. */
function PuntoInCorso({ cx, cy, payload }: PropsPunto) {
  if (cx == null || cy == null || payload?.stato !== "in_corso" || payload.inCorso == null) return null;
  return <circle cx={cx} cy={cy} r={5} fill="hsl(var(--card))" stroke={COLORE_STIMATO} strokeWidth={2} />;
}

function Fumetto({ active, payload, t, conImporti }: {
  active?: boolean; payload?: { payload?: PuntoUtile }[]; t: Traduci; conImporti: boolean;
}) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  const utile = p.stimato ?? p.inCorso;
  const riga = (nome: string, valore: string, classe?: string) => (
    <div className="flex justify-between gap-4"><span className="text-muted-foreground">{nome}</span><span className={cn("tabular-nums", classe)}>{valore}</span></div>
  );
  return (
    <div className="min-w-44 rounded-md border bg-popover px-2.5 py-2 text-xs text-popover-foreground shadow-md">
      <p className="mb-1 font-semibold">
        {nomeMese(p.mese)}
        {p.stato === "in_corso" && utile !== null && <span className="font-normal text-muted-foreground"> · {t("mese in corso, provvisorio")}</span>}
      </p>
      {utile !== null ? (
        <>
          {riga(t("Utile stimato"), euro(utile), cn("font-semibold", utile < 0 && ROSSO))}
          {conImporti && riga(t("Ricavi"), euro(p.ricavi))}
          {conImporti && riga(t("Costi"), euro(p.costi))}
          {riga(t("Utile previsto"), euro(p.previsto))}
          {p.differenza !== null && riga(t("Differenza sul previsto"), euroSegno(p.differenza), tonoUtile(p.differenza))}
        </>
      ) : (
        <>
          {p.previsto !== null && riga(t("Utile previsto"), euro(p.previsto))}
          <p className="text-muted-foreground">
            {p.stato === "futuro" || p.stato === "in_corso" ? t("Il punto arriva a fine mese.")
              : p.stato === "mancante" ? t("Mese senza rilevazione.") : t("Prima della prima rilevazione.")}
          </p>
        </>
      )}
    </div>
  );
}

export function GraficoUtileMensile({ riepilogo, conSchedaPiano }: {
  riepilogo: RiepilogoGenerale;
  /** La scheda «Piano economico» è fra quelle in pagina: si può aprire Andamento. */
  conSchedaPiano: boolean;
}) {
  const t = useT();
  const telefono = useIsMobile();
  const [parametri, setParametri] = useSearchParams();
  const generaleId = riepilogo.generale.id;
  // Chi non vede i margini non vede l'utile (stessa regola di lettura di generale_fotografie).
  const visibile = riepilogo.permessi.margini && moduliDelModello(riepilogo.generale.modello).includes("piano");
  const conImporti = riepilogo.permessi.costi && riepilogo.permessi.importi;
  const foto = useFotografieGenerale(generaleId, visibile);
  const numeri = useGeneralePianoNumeri(riepilogo, { enabled: visibile });
  const totali = numeri.piano?.confronto.totali ?? null;
  const oggi = numeri.reale?.oggi ?? oggiLocale();

  const serie = useMemo(() => serieUtileMensile({
    fotografie: foto.data ?? [],
    voci: numeri.voci,
    oggi,
    vivo: totali ? {
      ricaviPrevisti: totali.ricavi.previsto, costiPrevisti: totali.costi.previsto,
      ricaviStima: totali.ricavi.stima, costiStima: totali.costi.stima,
    } : null,
  }), [foto.data, numeri.voci, oggi, totali]);
  const tacche = useMemo(() => tacchePerLarghezza(serie.punti.map((p) => p.mese), telefono ? 4 : 9), [serie.punti, telefono]);

  if (!visibile || foto.isError) return null;
  if (foto.isLoading || numeri.isLoading) return <Skeleton className="h-40 w-full rounded-[14px]" />;
  // Senza piano e senza storico non c'è utile da disegnare: il riquadro del piano dice già di scriverlo.
  if (!serie.ultimo) return null;

  const ultimo = serie.ultimo;
  // L'asse parte da zero: un utile che cala di poco non deve sembrare un crollo. Sotto zero si vede la perdita.
  const valori = serie.punti.flatMap((p) => [p.previsto, p.stimato, p.inCorso]).filter((v): v is number => v !== null);
  const dominio: [number | "auto", number | "auto"] = valori.every((v) => v >= 0) ? [0, "auto"] : valori.every((v) => v <= 0) ? ["auto", 0] : ["auto", "auto"];
  const utile = ultimo.stimato ?? ultimo.inCorso ?? 0;
  // La scritta «oggi» va dalla parte opposta ai punti, per non coprirli.
  const [basso, alto] = [Math.min(0, ...valori), Math.max(0, ...valori)];
  const oggiInBasso = alto > basso && (utile - basso) / (alto - basso) > 0.5;
  const meseOggi = oggi.slice(0, 7);
  // Vicino al bordo sinistro la scritta sta a destra della linea, o copre lo zero dell'asse.
  const posOggi = serie.punti.findIndex((p) => p.mese === meseOggi);
  const latoOggi = posOggi >= 0 && posOggi < serie.punti.length * 0.25 ? "Left" : "Right";
  const apriAndamento = () => {
    const dopo = new URLSearchParams(parametri);
    dopo.set("scheda", "piano");
    dopo.set("vista-piano", "andamento");
    setParametri(dopo, { replace: true });
  };
  const prima = serie.punti.find(p => p.mese === aggiungiMesi(ultimo.mese, -1));
  const nota = t("Aggiornamento automatico il 30, a febbraio l’ultimo giorno. Il mese in corso è provvisorio.");

  return (
    <section className="generale-panel generale-tinta generale-tinta--blu generale-utile px-3 pb-2.5 sm:px-4 sm:pb-3" aria-labelledby="utile-mensile-titolo">
      <header className="generale-tinta-testa -mx-3 mb-2.5 flex-wrap justify-between sm:-mx-4">
        <h2 id="utile-mensile-titolo" className="flex items-center gap-2 text-sm font-semibold">
          <span className="generale-section-icon"><TrendingUp aria-hidden="true" /></span> {t("Utile mese per mese")}
        </h2>
        <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
          <span>
            {ultimo.stato === "in_corso" ? t("Stimato a oggi") : t("Stimato a {mese}", { mese: nomeMese(ultimo.mese) })}{" "}
            <strong className={cn("text-sm tabular-nums text-foreground", utile < 0 && ROSSO)}>{euro(utile)}</strong>
          </span>
          {prima?.stimato != null && <span className={cn("tabular-nums", tonoUtile(utile - prima.stimato))}>
            {t("{importo} sul mese precedente", { importo: euroSegno(utile - prima.stimato) })}
          </span>}
          {ultimo.differenza !== null && Math.abs(ultimo.differenza) >= 1 && (
            <span className={cn("tabular-nums", tonoUtile(ultimo.differenza))}>
              {t("{importo} sul previsto", { importo: euroSegno(ultimo.differenza) })}
            </span>
          )}
        </p>
      </header>

      <div className="generale-utile-grafico mt-1.5 h-40 sm:h-52" role="img"
        aria-label={t("Grafico dell'utile previsto e stimato, mese per mese, dall'inizio alla fine del cantiere")}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={serie.punti} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 3" />
            <XAxis dataKey="mese" ticks={tacche} tickFormatter={meseCorto} interval="preserveStart" minTickGap={6} tickLine={false}
              axisLine={{ stroke: "hsl(var(--border))" }} fontSize={10} padding={{ left: 10, right: 10 }} />
            <YAxis tickFormatter={asseEuro} tickLine={false} axisLine={false} fontSize={10} width={telefono ? 40 : 52}
              domain={dominio} />
            <ReferenceLine y={0} stroke="hsl(var(--muted-foreground))" />
            {serie.punti.some((p) => p.mese === meseOggi) && (
              <ReferenceLine x={meseOggi} stroke="hsl(var(--muted-foreground))" strokeOpacity={0.45} strokeDasharray="2 3"
                label={{ value: t("oggi"), position: oggiInBasso ? `insideBottom${latoOggi}` : `insideTop${latoOggi}`, fontSize: 10, fill: "hsl(var(--muted-foreground))" }} />
            )}
            <Tooltip content={<Fumetto t={t} conImporti={conImporti} />} cursor={{ stroke: "hsl(var(--border))" }} />
            <Line dataKey="previsto" type="stepAfter" stroke={COLORE_PREVISTO} strokeDasharray="5 4" strokeWidth={1.5}
              dot={false} activeDot={false} isAnimationActive={false} />
            <Line dataKey="inCorso" stroke={COLORE_STIMATO} strokeDasharray="3 3" strokeWidth={2}
              dot={<PuntoInCorso />} activeDot={false} isAnimationActive={false} />
            <Line dataKey="stimato" stroke={COLORE_STIMATO} strokeWidth={2} connectNulls
              dot={<PuntoChiuso />} activeDot={{ r: 5 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <footer className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="inline-flex items-center gap-1">
            <svg width="16" height="6" aria-hidden="true"><line x1="0" y1="3" x2="16" y2="3" stroke={COLORE_PREVISTO} strokeWidth="1.5" strokeDasharray="4 3" /></svg>
            {t("Utile previsto")}
          </span>
          <span className="inline-flex items-center gap-1">
            <svg width="16" height="8" aria-hidden="true"><line x1="0" y1="4" x2="16" y2="4" stroke={COLORE_STIMATO} strokeWidth="2" /><circle cx="8" cy="4" r="3" fill={COLORE_STIMATO} /></svg>
            {t("Utile stimato a fine mese")}
          </span>
          {ultimo.stato === "in_corso" && (
            <span className="inline-flex items-center gap-1">
              <svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="3.5" fill="none" stroke={COLORE_STIMATO} strokeWidth="1.5" /></svg>
              {t("Mese in corso")}
            </span>
          )}
        </p>
        {conSchedaPiano && (
          <button type="button" className="generale-text-link" onClick={apriAndamento}>
            {t("Dettaglio in Andamento")} <ArrowRight aria-hidden="true" />
          </button>
        )}
      </footer>
      {conImporti && <details className="my-2 text-sm">
        <summary className="cursor-pointer font-medium">{t("Come cambia l’utile")}</summary>
        {serie.punti.map((p,i)=>{
          if (p.ricavi == null || p.costi == null) return null;
          const prima = serie.punti[i-1];
          const delta = prima?.ricavi != null && prima.costi != null
            ? {ricavi:p.ricavi-prima.ricavi,costi:p.costi-prima.costi} : null;
          return <div key={p.mese} className="flex flex-wrap justify-between gap-2 border-b py-2">
            <b>{nomeMese(p.mese)}</b>
            {delta ? <><span>{t("Ricavi")} {euroSegno(delta.ricavi)}</span><span>{t("Costi")} {euroSegno(delta.costi)}</span>
              <strong>{t("Variazione utile")} {euroSegno(delta.ricavi-delta.costi)}</strong></> :
              <span>{t("Utile")} {euro(p.ricavi-p.costi)} · {t("Mese precedente non disponibile")}</span>}
          </div>;
        })}
      </details>}
      {/* Sul telefono la nota di routine non serve: resta quando dice qualcosa (primo punto, mesi mancanti, piano senza mesi). */}
      <p className={cn("mt-0.5 text-[11px] text-muted-foreground", serie.chiusi > 1 && serie.mancanti === 0 && serie.conDatePiano && "max-sm:hidden")}>
        {nota}
        {serie.mancanti > 0 && ` ${t(serie.mancanti === 1 ? "{n} mese senza rilevazione." : "{n} mesi senza rilevazione.", { n: serie.mancanti })}`}
        {!serie.conDatePiano && ` ${t("Metti il mese sulle voci del piano per vedere tutta la durata del cantiere.")}`}
      </p>
    </section>
  );
}
