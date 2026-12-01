/**
 * Il pannello «Scadenze» dei filtri delle fatture ricevute (01/12/2026).
 *
 * Risponde a una domanda che si fa a voce così: «fammi vedere le fatture ricevute che
 * hanno una RiBa con scadenza a novembre» — e poi su più mesi insieme, perché i soldi si
 * guardano a periodi. Dentro: i periodi pronti, la scelta di più mesi, un intervallo di
 * date, la modalità di pagamento (che prima stava in «Altri filtri» e diceva solo «c'è una
 * RiBa», senza il quando) e la spunta per le sole rate non ancora pagate.
 *
 * La logica di corrispondenza sta in `lib/fatturazione/filtroScadenzeRicevute`: qui c'è
 * solo come si sceglie.
 */
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { CalendarClock, X } from "lucide-react";
import {
  FILTRO_SCADENZE_VUOTO, mesePiu, nomeMese, scadenzeAttive,
  type FiltroScadenze, type ModoScadenza,
} from "@/lib/fatturazione/filtroScadenzeRicevute";

export interface FiltroScadenzeProps {
  filtro: FiltroScadenze;
  /** Cambia una o più parti del filtro in un colpo solo (una scrittura sola dell'indirizzo). */
  cambia: (parti: Partial<FiltroScadenze>) => void;
  /** I mesi in cui cadono scadenze, dal più recente: le spunte da mostrare. */
  mesiDisponibili: readonly string[];
  /** Le modalità di pagamento che compaiono nelle fatture caricate. */
  modalitaDisponibili: readonly string[];
  /** Oggi in `YYYY-MM-DD`, ora di Roma: per «questo mese» e «scadute». */
  oggi: string;
  /** Acceso quando l'elenco è limitato a un anno: il periodo chiesto può stare fuori. */
  avvisoAnno?: { anno: string; tuttiGliAnni: () => void };
}

export function FiltroScadenzeRicevute(props: FiltroScadenzeProps) {
  const tr = useT();
  const attivi = scadenzeAttive(props.filtro);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} aria-label={tr("Scadenze")}>
          <CalendarClock />{tr("Scadenze")}
          {attivi > 0 && <Badge variant="secondary" className="ml-0.5 h-5 px-1.5 text-xs">{attivi}</Badge>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-2.5">
        <PannelloScadenze {...props} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * Il contenuto del pannello, senza il bollo che lo apre: così si prova da solo, senza
 * dover far aprire un popover dentro jsdom.
 */
export function PannelloScadenze({
  filtro, cambia, mesiDisponibili, modalitaDisponibili, oggi, avvisoAnno,
}: FiltroScadenzeProps) {
  const tr = useT();
  const attivi = scadenzeAttive(filtro);
  const meseCorrente = oggi.slice(0, 7);

  const preset = (modo: ModoScadenza, mesi: readonly string[] = []) =>
    cambia({ modo, mesi, da: "", a: "" });
  const spuntaMese = (mese: string, acceso: boolean) => {
    const mesi = acceso ? [...filtro.mesi, mese].sort() : filtro.mesi.filter((m) => m !== mese);
    cambia({ modo: "mesi", mesi, da: "", a: "" });
  };
  const presetAttivo = (modo: ModoScadenza, mesi: readonly string[] = []) =>
    filtro.modo === modo && (modo !== "mesi" || (filtro.mesi.length === mesi.length && mesi.every((m) => filtro.mesi.includes(m))));

  const PRESET: Array<{ testo: string; modo: ModoScadenza; mesi?: string[] }> = [
    { testo: tr("Questo mese"), modo: "mesi", mesi: [meseCorrente] },
    { testo: tr("Mese prossimo"), modo: "mesi", mesi: [mesePiu(oggi, 1)] },
    { testo: tr("Scadute"), modo: "scadute" },
    { testo: tr("Senza scadenza"), modo: "senza" },
  ];

  return (
    <>
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">{tr("Scadenza di pagamento")}</span>
          {attivi > 0 && (
            <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs text-muted-foreground"
              onClick={() => cambia(FILTRO_SCADENZE_VUOTO)}>
              <X className="mr-1 h-3 w-3" />{tr("Azzera")}
            </Button>
          )}
        </div>

        {/* I periodi che si chiedono quasi sempre, a un clic. */}
        <div className="flex flex-wrap gap-1.5">
          {PRESET.map((p) => (
            <button key={p.testo} type="button" onClick={() => preset(p.modo, p.mesi)}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs transition-colors",
                presetAttivo(p.modo, p.mesi)
                  ? "border-amber-300 bg-amber-50 font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                  : "border-border text-muted-foreground hover:bg-muted",
              )}>
              {p.testo}
            </button>
          ))}
        </div>

        {/* Più mesi insieme: «la RiBa di novembre e quella di dicembre». */}
        {mesiDisponibili.length > 0 && (
          <div className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">{tr("Mesi con scadenze")}</span>
            <div className="max-h-36 space-y-0.5 overflow-y-auto rounded-md border px-2 py-1.5">
              {mesiDisponibili.map((m) => (
                <label key={m} className="flex cursor-pointer items-center gap-2 py-0.5 text-[13px]">
                  <Checkbox checked={filtro.modo === "mesi" && filtro.mesi.includes(m)}
                    onCheckedChange={(v) => spuntaMese(m, v === true)}
                    aria-label={nomeMese(m)} />
                  <span className={cn(m === meseCorrente && "font-medium")}>{nomeMese(m)}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        {/* Un intervallo quando il periodo non coincide coi mesi (il 30 di novembre esatto). */}
        <div className="space-y-1">
          <span className="text-xs font-medium text-muted-foreground">{tr("Oppure dal… al…")}</span>
          <div className="flex items-center gap-2">
            <Input type="date" value={filtro.da} aria-label={tr("Scadenza dal")} className="h-8 text-xs"
              onChange={(e) => cambia({ modo: "intervallo", mesi: [], da: e.target.value })} />
            <Input type="date" value={filtro.a} aria-label={tr("Scadenza al")} className="h-8 text-xs"
              onChange={(e) => cambia({ modo: "intervallo", mesi: [], a: e.target.value })} />
          </div>
        </div>

        {modalitaDisponibili.length > 0 && (
          <label className="block space-y-1 text-sm">
            <span className="font-medium">{tr("Modalità di pagamento")}</span>
            <Select value={filtro.metodo} onValueChange={(v) => cambia({ metodo: v })}>
              <SelectTrigger aria-label={tr("Modalità di pagamento")} className="h-8 text-xs">
                <SelectValue placeholder={tr("Modalità")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{tr("Tutte")}</SelectItem>
                {modalitaDisponibili.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
        )}

        <label className="flex cursor-pointer items-start gap-2 text-sm">
          <Checkbox checked={filtro.soloNonPagate} className="mt-0.5"
            onCheckedChange={(v) => cambia({ soloNonPagate: v === true })} />
          <span>
            {tr("Solo rate non pagate")}
            <span className="block text-xs text-muted-foreground">{tr("Le rate già segnate pagate non contano")}</span>
          </span>
        </label>

        {/* Con la modalità scelta il periodo vale sulla stessa rata: va detto, altrimenti
            «RiBa a novembre» sembra «ha una RiBa» più «ha una scadenza a novembre». */}
        {filtro.metodo !== "all" && filtro.modo !== "all" && (
          <p className="rounded-md bg-muted px-2 py-1.5 text-xs text-muted-foreground">
            {tr("Cerca una rata che sia insieme «{metodo}» e nel periodo scelto.", { metodo: filtro.metodo })}
          </p>
        )}

        {avvisoAnno && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            {tr("Stai guardando solo le fatture del {anno}: una scadenza può stare su una fattura di un altro anno.", { anno: avvisoAnno.anno })}
            <Button variant="link" size="sm" className="h-auto p-0 pl-1 text-xs" onClick={avvisoAnno.tuttiGliAnni}>
              {tr("Guarda tutti gli anni")}
            </Button>
          </div>
        )}
    </>
  );
}
