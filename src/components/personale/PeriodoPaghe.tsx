import { Fragment, useRef, useEffect, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { NOMI_MESI } from "@/lib/paghe/lettoreBustePaga";

export interface PeriodoPaghe {
  anno: string;
  mese: string;
} // mese: «1»…«12» oppure «tutti»

export const annoCorrente = () => String(new Date().getFullYear());

type Riga = { mese: number | null; netto: number | null; stato: string | null };
type Documento = {
  mese?: number | null;
  tipo: string;
  cedolino_id?: string | null;
};
export function SelettorePeriodo({
  periodo,
  onChange,
  conTutti,
  paghe,
  documenti,
  errore,
}: {
  periodo: PeriodoPaghe;
  onChange: (p: PeriodoPaghe) => void;
  conTutti: boolean;
  paghe?: Riga[];
  documenti?: Documento[];
  errore: boolean;
}) {
  const anno = Number(periodo.anno);
  const celle = Array.from({ length: 13 }, () => ({
    netto: 0,
    n: 0,
    bozze: 0,
    sospese: 0,
    incompleto: false,
  }));
  for (const p of paghe ?? []) {
    if (!p.mese || !celle[p.mese]) continue;
    for (const c of [celle[p.mese], celle[0]]) {
      if (p.stato === "bozza") c.bozze++;
      if (p.stato !== "emesso" && p.stato !== "pagato") continue;
      c.n++;
      if (p.netto == null) c.incompleto = true;
      else c.netto += Math.round(p.netto * 100);
    }
  }
  for (const d of documenti ?? []) {
    if (d.tipo === "cedolino" && !d.cedolino_id && d.mese && celle[d.mese]) {
      celle[d.mese].sospese++;
      celle[0].sospese++;
    }
  }
  const corrente = periodo.mese === "tutti" ? 0 : Number(periodo.mese);
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = selected.current,
      box = el?.parentElement;
    if (el && box && box.scrollWidth > box.clientWidth)
      box.scrollLeft = el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2;
  }, [corrente]);
  function descrizione(i: number) {
    const c = celle[i];
    if (errore) return "Riepilogo non disponibile";
    if (!paghe || !documenti) return "Caricamento…";
    return [
      c.n === 1
        ? "1 cedolino emesso o pagato"
        : c.n + " cedolini emessi o pagati",
      c.incompleto ? "Netto incompleto" : formatCurrency(c.netto / 100),
      c.bozze && c.bozze + " in bozza",
      c.sospese &&
        (c.sospese === 1
          ? "1 busta senza cedolino"
          : c.sospese + " buste senza cedolino"),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  return (
    <div role="group" aria-label="Periodo paghe" className="min-w-0">
      <div className="flex items-stretch overflow-hidden rounded-lg border bg-background text-xs">
        <div className="flex shrink-0 items-center font-semibold">
          {[-1, 1].map((delta) => (
            <Fragment key={delta}>
              {delta === 1 && anno}
              <button
                type="button"
                className="px-1 py-2 hover:bg-muted disabled:opacity-30"
                aria-label={delta === 1 ? "Anno successivo" : "Anno precedente"}
                disabled={anno + delta < 1900 || anno + delta > 9999}
                onClick={() =>
                  onChange({ ...periodo, anno: String(anno + delta) })
                }
              >
                {delta === 1 ? (
                  <ChevronRight size={16} />
                ) : (
                  <ChevronLeft size={16} />
                )}
              </button>
            </Fragment>
          ))}
        </div>
        <div className="relative flex flex-1 overflow-x-auto">
          {[...NOMI_MESI, "Totale"].map((nome, index) => {
            const i = (index + 1) % 13,
              c = celle[i],
              active = i === corrente;
            const label = nome + " · " + descrizione(i);
            return (
              <button
                key={nome}
                ref={active ? selected : null}
                type="button"
                aria-pressed={active}
                aria-label={label}
                title={label}
                disabled={!i && !conTutti}
                onClick={() =>
                  onChange({ ...periodo, mese: i ? String(i) : "tutti" })
                }
                className={
                  "flex grow shrink-0 basis-auto whitespace-nowrap items-center justify-center gap-1 border-l px-1.5 h-10 focus-visible:ring-inset focus-visible:ring-2 " +
                  (active
                    ? "bg-blue-50 text-blue-800 shadow-[inset_0_-2px_0_#2563eb]"
                    : "enabled:hover:bg-muted")
                }
              >
                <span className="uppercase text-[11px]">
                  {i ? nome.slice(0, 3) : nome}
                </span>
                <strong className="whitespace-nowrap tabular-nums">
                  {errore || c.incompleto
                    ? "?"
                    : !paghe
                      ? "…"
                      : c.n
                        ? compatto.format(c.netto / 100) + " €"
                        : "—"}
                </strong>
                {!errore && c.sospese + c.bozze > 0 && (
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                )}
              </button>
            );
          })}
        </div>
      </div>
      <p
        aria-live="polite"
        className="mt-1.5 flex gap-2 items-center text-xs text-muted-foreground overflow-x-auto whitespace-nowrap"
      >
        <span className="sr-only">
          {corrente ? NOMI_MESI[corrente - 1] : "Tutto l’anno"} {anno}
        </span>
        {errore || !paghe || !documenti ? (
          descrizione(corrente)
        ) : (
          <>
            <span>
              Netti{" "}
              <b className="tabular-nums text-foreground">
                {celle[corrente].incompleto
                  ? "da verificare"
                  : formatCurrency(celle[corrente].netto / 100)}
              </b>
            </span>
            <span>
              · {celle[corrente].n}{" "}
              {celle[corrente].n === 1
                ? "cedolino emesso o pagato"
                : "cedolini emessi o pagati"}
            </span>
            {celle[corrente].bozze > 0 && (
              <span>· In bozza {celle[corrente].bozze}</span>
            )}
            {celle[corrente].sospese > 0 && (
              <span className="font-medium text-blue-700">
                · Senza cedolino {celle[corrente].sospese}
              </span>
            )}
          </>
        )}
      </p>
    </div>
  );
}
const compatto = new Intl.NumberFormat("it-IT", {
  maximumFractionDigits: 1,
  notation: "compact",
  compactDisplay: "short",
});
/** Titolo con icona, contatore e una riga di spiegazione sola; a destra le azioni della scheda. */
export function IntestazionePaghe({
  icona,
  titolo,
  conteggio,
  nota,
  children,
}: {
  icona: ReactNode;
  titolo: string;
  conteggio?: number;
  nota?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        {icona}
        <h3 className="font-semibold">{titolo}</h3>
        {conteggio != null && <Badge variant="secondary">{conteggio}</Badge>}
        {nota && <span className="text-xs text-muted-foreground">{nota}</span>}
      </div>
      {children && (
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      )}
    </div>
  );
}
