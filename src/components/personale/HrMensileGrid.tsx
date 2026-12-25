import { useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Clock3, HardHat, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import type { useHrMensile } from "@/hooks/useHrMensile";
import { anomalieCella, causaleGiornata, creaGrigliaMensile, type CellaMensile, type RigaMensile } from "@/lib/personale/hrMensile";
import { orePresenze, statoPresenzaHr } from "@/lib/personale/presenze";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export type SelezioneMensile = { personaId: string; giorno: string };
const PER_PAGINA = 20;
const GIORNI_MOBILE = 7;

const GIORNO_BREVE = new Intl.DateTimeFormat("it-IT", { weekday: "short", timeZone: "UTC" });
const GIORNO_ESTESO = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const CAUSALI_COMPATTE: Record<string, string> = {
  presente: "Pres.",
  permesso: "Perm.",
  malattia: "Mal.",
  assente: "Ass.",
  smart_working: "Smart",
  trasferta: "Trasf.",
  festivita: "Fest.",
  infortunio: "Inf.",
  maternita: "Mat.",
  paternita: "Pat.",
  non_lavorativo: "Riposo",
  missione: "Miss.",
  legge_104: "L. 104",
  sciopero: "Sciop.",
  congedo_studio: "Studio",
};

type GiornoGriglia = { data: string; numero: string; breve: string; esteso: string; fineSettimana: boolean; oggi: boolean };

export function useGrigliaMensile(mese: string, dati: ReturnType<typeof useHrMensile>, options?: { includeHr?: boolean; includeCantiere?: boolean }) {
  const { persone, giornate, richieste, timbrature, cantiere } = dati;
  const days = options?.includeHr === false ? undefined : giornate.data;
  const requests = options?.includeHr === false ? undefined : richieste.data;
  const punches = options?.includeHr === false ? undefined : timbrature.data;
  const lines = options?.includeCantiere !== false && cantiere.allowed && !cantiere.error ? cantiere.data?.lines : undefined;
  return useMemo(() => creaGrigliaMensile({
    mese, persone: persone.data ?? [], giornate: days ?? [], richieste: requests ?? [],
    timbrature: punches ?? [], oreCantiere: lines ?? [],
  }), [mese, persone.data, days, requests, punches, lines]);
}

export const chiaveCella = (personaId: string, giorno: string) => `${personaId}|${giorno}`;

export function HrMensileGrid({ righe, giorni, oggi, onApri, scelte, onScegli }: {
  righe: RigaMensile[]; giorni: string[]; oggi: string;
  /** Quando c'è, si stanno scegliendo più giornate da correggere insieme: il clic mette o toglie la spunta. */
  scelte?: ReadonlySet<string>; onScegli?: (celle: SelezioneMensile[]) => void;
  onApri: (personaId: string, giorno: string, origine: HTMLElement) => void;
}) {
  const t = useT();
  const mobile = useIsMobile();
  const [offset, setOffset] = useState(0);
  const [pagina, setPagina] = useState(0);
  const numeroPagine = Math.max(1, Math.ceil(righe.length / PER_PAGINA));
  const paginaCorrente = Math.min(pagina, numeroPagine - 1);
  const visibili = righe.slice(paginaCorrente * PER_PAGINA, (paginaCorrente + 1) * PER_PAGINA);
  const calendario = useMemo(() => giorni.map((data): GiornoGriglia => {
    const giorno = new Date(`${data}T12:00:00Z`);
    const settimana = giorno.getUTCDay();
    return {
      data, numero: String(Number(data.slice(8))), breve: GIORNO_BREVE.format(giorno),
      esteso: GIORNO_ESTESO.format(giorno), fineSettimana: settimana === 0 || settimana === 6, oggi: data === oggi,
    };
  }), [giorni, oggi]);
  const offsetCorrente = Math.min(offset, Math.max(0, Math.ceil(calendario.length / GIORNI_MOBILE) - 1) * GIORNI_MOBILE);
  const periodo = calendario.slice(offsetCorrente, offsetCorrente + GIORNI_MOBILE);
  const scelta = (personaId: string, giorno: string) => scelte && { attiva: scelte.has(chiaveCella(personaId, giorno)), spenta: giorno > oggi, cambia: () => onScegli?.([{ personaId, giorno }]) };
  const intestazione = (giorno: GiornoGriglia) => scelte && giorno.data <= oggi
    ? <button type="button" className="w-full hover:bg-blue-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary" title={t("Scegli questo giorno per tutti")}
      onClick={() => onScegli?.(visibili.map(r => ({ personaId: r.persona.id, giorno: giorno.data })))}><EtichettaGiorno giorno={giorno} /></button>
    : <EtichettaGiorno giorno={giorno} />;
  if (!righe.length) return <p className="rounded-lg border p-4 text-sm">{t("Nessuna persona corrisponde al periodo e ai filtri.")}</p>;
  return <div className="space-y-3">
    {mobile && <nav aria-label={t("Giorni del prospetto")} className="flex items-center justify-between gap-2 rounded-lg border bg-white p-2">
      <Button variant="outline" aria-label={t("Precedenti")} className="min-h-11 min-w-11 px-2.5" disabled={offsetCorrente === 0}
        onClick={() => setOffset(offsetCorrente - GIORNI_MOBILE)}>
        <ChevronLeft className="size-4" aria-hidden="true" />
        <span className="hidden min-[375px]:inline">{t("Precedenti")}</span>
      </Button>
      <span className="text-sm font-semibold tabular-nums text-slate-800" aria-live="polite">
        {periodo[0]?.numero}–{periodo.at(-1)?.numero}
      </span>
      <Button variant="outline" aria-label={t("Successivi")} className="min-h-11 min-w-11 px-2.5" disabled={offsetCorrente + GIORNI_MOBILE >= giorni.length}
        onClick={() => setOffset(offsetCorrente + GIORNI_MOBILE)}>
        <span className="hidden min-[375px]:inline">{t("Successivi")}</span>
        <ChevronRight className="size-4" aria-hidden="true" />
      </Button>
    </nav>}
    {mobile ? <ul className="space-y-2.5" aria-label={t("Giornate per persona")}>
      {visibili.map(r => <li key={r.persona.id} className="overflow-hidden rounded-lg border bg-white">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-3 py-2.5">
          <p className="min-w-0 break-words text-sm font-semibold text-slate-900">{r.persona.nome} {r.persona.cognome}</p>
          <p className="text-xs text-slate-600">{t("Totale HR del mese")} <span className="whitespace-nowrap font-semibold tabular-nums text-slate-800">{totaleHr(r)}</span></p>
        </div>
        <div className="overflow-x-auto">
          <div className="grid min-w-[315px] grid-cols-7 border-t border-slate-200">
            {periodo.map(giorno => <div key={giorno.data} className={cn("min-w-11 border-r border-slate-100 last:border-r-0", sfondoGiorno(giorno))}>
              <EtichettaGiorno giorno={giorno} />
              <BottoneCella riga={r} giorno={giorno.data} oggi={oggi} onApri={onApri} scelta={scelta(r.persona.id, giorno.data)} />
            </div>)}
          </div>
        </div>
      </li>)}
    </ul> :
      <div className="max-h-[min(70dvh,52rem)] max-w-full overflow-auto rounded-lg border bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
        role="region" tabIndex={0} aria-label={t("Scorri i giorni del mese")}>
        <table className="w-full border-separate border-spacing-0 text-sm">
          <caption className="sr-only">{t("Ore e causali HR per persona e giorno")}</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 top-0 z-30 min-w-36 border-b border-r border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-slate-700 sm:min-w-40">
                {t("Persona")}
              </th>
              {calendario.map(giorno => <th key={giorno.data} scope="col" aria-label={giorno.oggi ? `${giorno.esteso} · ${t("Oggi")}` : giorno.esteso}
                className={cn("sticky top-0 z-20 w-11 min-w-11 border-b border-r border-slate-200", sfondoGiorno(giorno, true))}>
                {intestazione(giorno)}
              </th>)}
              <th scope="col" aria-label={t("Totale HR del mese")} className="sticky right-0 top-0 z-30 min-w-20 border-b border-l border-slate-200 bg-slate-50 px-2 py-2 text-center text-xs font-semibold text-slate-700">
                {t("Totale HR")}
              </th>
            </tr>
          </thead>
          <tbody>{visibili.map(r => <tr key={r.persona.id} className="group">
            <th scope="row" className="sticky left-0 z-10 max-w-48 min-w-36 break-words border-b border-r border-slate-200 bg-white px-3 py-2 text-left font-semibold text-slate-900 shadow-[1px_0_3px_#0f172a0a] group-hover:bg-slate-50 sm:min-w-40">
              {r.persona.nome} {r.persona.cognome}
            </th>
            {calendario.map(giorno => <td key={giorno.data} className={cn("w-11 min-w-11 border-b border-r border-slate-100 p-0", sfondoGiorno(giorno))}>
              <BottoneCella riga={r} giorno={giorno.data} oggi={oggi} onApri={onApri} scelta={scelta(r.persona.id, giorno.data)} />
            </td>)}
            <td className="sticky right-0 z-10 min-w-20 whitespace-nowrap border-b border-l border-slate-200 bg-white px-2 text-center text-xs font-semibold tabular-nums text-slate-800 shadow-[-1px_0_3px_#0f172a0a] group-hover:bg-slate-50">
              {totaleHr(r)}
            </td>
          </tr>)}</tbody>
        </table>
      </div>}
    <LegendaGriglia />
    {numeroPagine > 1 && <nav aria-label={t("Paginazione persone del prospetto")} className="flex items-center justify-between gap-2">
      <Button size="sm" variant="outline" className="min-h-11" disabled={paginaCorrente === 0} onClick={() => setPagina(paginaCorrente - 1)}>{t("Persone precedenti")}</Button>
      <span className="text-sm" aria-live="polite">{paginaCorrente + 1} / {numeroPagine}</span>
      <Button size="sm" variant="outline" className="min-h-11" disabled={paginaCorrente + 1 >= numeroPagine} onClick={() => setPagina(paginaCorrente + 1)}>{t("Persone successive")}</Button>
    </nav>}
  </div>;
}

function sfondoGiorno(giorno: GiornoGriglia, intestazione = false) {
  if (giorno.oggi) return intestazione ? "bg-blue-100" : "bg-blue-50";
  if (giorno.fineSettimana) return intestazione ? "bg-slate-100" : "bg-slate-50";
  return intestazione ? "bg-white" : "";
}

function EtichettaGiorno({ giorno }: { giorno: GiornoGriglia }) {
  return <time dateTime={giorno.data} title={giorno.esteso} aria-current={giorno.oggi ? "date" : undefined}
    className={cn("flex min-h-9 flex-col items-center justify-center gap-0.5 py-1 text-[11px] leading-none",
      giorno.oggi ? "font-semibold text-blue-800" : "text-slate-600")}>
    <span className={cn("flex min-h-4 min-w-4 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
      giorno.oggi ? "bg-blue-700 px-1 text-white" : "text-slate-900")}>{giorno.numero}</span>
    <span>{giorno.breve}</span>
  </time>;
}

function LegendaGriglia() {
  const t = useT();
  return <ul aria-label={t("Legenda della griglia")} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-0.5 text-xs text-slate-600">
    <li className="flex items-center gap-1">
      <span className="size-2 rounded-full bg-slate-800" aria-hidden="true" />{t("Ore HR")}
    </li>
    <li className="flex items-center gap-1">
      <HardHat className="size-3 text-blue-700" aria-hidden="true" />{t("Ore di cantiere")}
    </li>
    <li className="flex items-center gap-1">
      <Clock3 className="size-3 text-slate-600" aria-hidden="true" />{t("Timbrature")}
    </li>
    <li className="flex items-center gap-1">
      <TriangleAlert className="size-3 text-orange-700" aria-hidden="true" />{t("Da verificare")}
    </li>
  </ul>;
}

function totaleHr(riga: RigaMensile) {
  const ore = [...riga.celle.values()].flatMap((cella): number[] => cella.giornata?.ore_lavorate == null ? [] : [Number(cella.giornata.ore_lavorate)]);
  return ore.length ? orePresenze(ore.reduce((somma, valore) => somma + valore, 0)) : "—";
}

function BottoneCella({ riga, giorno, oggi, onApri, scelta }: {
  riga: RigaMensile; giorno: string; oggi: string; scelta?: { attiva: boolean; spenta: boolean; cambia: () => void };
  onApri: (personaId: string, giorno: string, origine: HTMLElement) => void;
}) {
  const t = useT();
  const cella: CellaMensile | undefined = riga.celle.get(giorno);
  const causale = cella ? causaleGiornata(cella) ?? cella.richieste[0]?.tipo : undefined;
  const ore = cella?.giornata?.ore_lavorate;
  const oreCantiere = cella?.oreCantiere.reduce((totale, riga) => totale + riga.hours, 0) ?? 0;
  const anomalia = cella ? anomalieCella(cella, oggi).length > 0 : false;
  const presenza = causale ? statoPresenzaHr(causale) : null;
  const stato = presenza ? t(presenza.label) : "";
  const mostraOreHr = ore != null && (Number(ore) !== 0 || !causale || causale === "presente");
  const mostraCausale = presenza && (causale !== "presente" || !mostraOreHr);
  const mostraTimbrature = !mostraOreHr && !mostraCausale && !oreCantiere && !!cella?.timbrature.length;
  const accessibile = [
    `${riga.persona.nome} ${riga.persona.cognome}`, giorno, stato,
    ore != null ? `${t("Ore HR")} ${orePresenze(Number(ore))}` : "",
    oreCantiere ? `${t("Ore di cantiere")} ${orePresenze(oreCantiere)}` : "",
    mostraTimbrature && !anomalia ? t("Timbrature") : "",
    anomalia ? t("Da verificare") : "", !cella ? t("Nessuna registrazione") : "",
  ].filter(Boolean).join(" · ");
  return <button type="button" aria-label={accessibile} title={accessibile} aria-pressed={scelta?.attiva} disabled={scelta?.spenta}
    className={cn("relative flex min-h-11 min-w-11 w-full flex-col items-center justify-center gap-0.5 px-0.5 py-1 text-[11px] leading-none tabular-nums hover:bg-blue-100/70 focus-visible:bg-blue-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
      scelta && "disabled:opacity-40", scelta?.attiva && "bg-blue-100 ring-2 ring-inset ring-primary")}
    onClick={event => scelta ? scelta.cambia() : onApri(riga.persona.id, giorno, event.currentTarget)}>
    {scelta?.attiva && <Check aria-hidden="true" className="absolute left-0.5 top-0.5 size-3 text-primary" />}
    {mostraOreHr && <span className="whitespace-nowrap font-semibold text-slate-900">{orePresenze(Number(ore))}</span>}
    {mostraCausale && <span className={cn("max-w-full truncate rounded-sm px-0.5 py-0.5 text-[11px] font-medium", presenza.className)}>
      {t(CAUSALI_COMPATTE[causale] ?? presenza.label)}
    </span>}
    {oreCantiere > 0 && <span className="inline-flex max-w-full items-center gap-0.5 whitespace-nowrap font-medium text-blue-700">
      <HardHat className="size-3 shrink-0" aria-hidden="true" />{oreCantiere.toLocaleString("it-IT", { maximumFractionDigits: 2 })}
    </span>}
    {mostraTimbrature && <Clock3 aria-hidden="true" className="size-3.5 text-slate-600" />}
    {!mostraOreHr && !mostraCausale && !oreCantiere && !mostraTimbrature && <span className="text-slate-400">—</span>}
    {anomalia && <TriangleAlert aria-hidden="true" className="absolute right-0.5 top-0.5 size-2.5 fill-orange-100 text-orange-700" />}
  </button>;
}
