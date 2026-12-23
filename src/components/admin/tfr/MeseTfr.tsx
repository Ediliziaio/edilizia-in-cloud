import { useRef, useState, type FormEvent } from "react";
import { ExternalLink, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Coefficiente, useCoefficientiTfr } from "@/components/admin/tfr/useCoefficientiTfr";
import { coefficienteAnno, erroreCoefficiente, formattaNumero, formattaPct, MESI, meseFinito, meseUscito, parseCoefficiente, saltoSospetto } from "@/lib/controlloGestione/coefficientiTfr";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { cn } from "@/lib/utils";

const ISTAT = "https://www.istat.it/notizia/indice-dei-prezzi-per-le-rivalutazioni-monetarie/";

interface Dati {
  anno: number; mese: number; righe: Coefficiente[]; salva: ReturnType<typeof useCoefficientiTfr>["salva"];
}

function Modulo({ anno, mese, righe, salva, onFatto }: Dati & { onFatto: () => void }) {
  const prima = righe.find((r) => r.mese === mese);
  const [testo, setTesto] = useState(prima ? formattaNumero(prima.coefficiente_pct) : "");
  const [fonte, setFonte] = useState(prima?.fonte ?? "");
  const [errore, setErrore] = useState<string | null>(null);
  const inCorso = useRef(false);
  const nomeMese = `${MESI[mese - 1]} ${anno}`;
  const valore = parseCoefficiente(testo);
  const valido = erroreCoefficiente(valore, mese) === null;
  const altre = righe.filter((r) => r.mese !== mese);
  const ora = coefficienteAnno(righe);
  const dopo = valido && valore !== null ? coefficienteAnno([...altre, { mese, coefficiente_pct: valore }]) : null;
  const avviso = valido && valore !== null ? saltoSospetto(valore, mese, righe) : null;

  const invia = (e: FormEvent) => {
    e.preventDefault();
    if (salva.isPending || inCorso.current) return;
    const problema = erroreCoefficiente(valore, mese);
    setErrore(problema);
    if (problema || valore === null) return;
    inCorso.current = true;
    salva.mutate({ anno, mese, coefficiente_pct: valore, fonte: fonte.trim() || `ISTAT, indice FOI ${nomeMese}` }, {
      onSuccess: () => { toast.success(`Coefficiente di ${nomeMese} ${prima ? "corretto" : "salvato"}`); onFatto(); },
      onSettled: () => { inCorso.current = false; },
      onError: (er) => setErrore(`Non salvato. ${messaggioErrore(er)}`),
    });
  };

  return (
    <form onSubmit={invia} className="space-y-3" noValidate>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold first-letter:uppercase">{nomeMese}</p>
        <a href={ISTAT} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded text-xs text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-blue-300">
          Apri ISTAT<ExternalLink aria-hidden="true" className="h-3 w-3" />
        </a>
      </div>
      <div className="space-y-1">
        <Label htmlFor="tfr-valore" className="text-xs">Coefficiente (%)</Label>
        <Input id="tfr-valore" inputMode="decimal" autoComplete="off" placeholder="es. 4,285617" value={testo} className="h-9 tabular-nums"
          aria-invalid={!!errore} aria-describedby="tfr-esito" onChange={(e) => { setTesto(e.target.value); setErrore(null); }} />
        <p id="tfr-esito" aria-live="polite" className={cn("text-xs", errore ? "text-destructive" : avviso ? "text-amber-800 dark:text-amber-300" : "text-muted-foreground")}>
          {errore ?? avviso ?? (!dopo ? "Il numero intero, con tutti i decimali." : dopo.valore === ora.valore && dopo.stimato === ora.stimato ? `Il ${anno} resta a ${formattaPct(ora.valore)}.`
            : `Il ${anno} passa da ${formattaPct(ora.valore)} a ${formattaPct(dopo.valore)}${dopo.stimato ? " (stima)" : ", definitivo"}.`)}
        </p>
      </div>
      <div className="space-y-1">
        <Label htmlFor="tfr-fonte" className="text-xs">Fonte (facoltativa)</Label>
        <Input id="tfr-fonte" maxLength={200} placeholder={`ISTAT, indice FOI ${nomeMese}`} value={fonte} className="h-9" onChange={(e) => setFonte(e.target.value)} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">Vale per tutte le aziende</span>
        <Button type="submit" size="sm" className="max-md:h-10" disabled={salva.isPending || !testo.trim()}>
          {salva.isPending && <Loader2 aria-hidden="true" className="mr-1.5 h-4 w-4 animate-spin" />}{prima ? "Correggi" : "Salva"}
        </Button>
      </div>
    </form>
  );
}

/** Un mese dell'anno: il suo numero, oppure il posto dove metterlo. */
export function MeseTfr({ aperto, onAperto, manca, oggi, ...dati }: Dati & {
  aperto: boolean; onAperto: (aperto: boolean) => void; manca: boolean; oggi: Date;
}) {
  const { anno, mese, righe, salva } = dati;
  const riga = righe.find((r) => r.mese === mese);
  // Conta solo l'ultimo mese inserito: è lui a fare il coefficiente dell'anno.
  const usato = !!riga && riga.mese === Math.max(...righe.map((r) => r.mese));
  const breve = MESI[mese - 1].slice(0, 3);
  const nomeMese = `${MESI[mese - 1]} ${anno}`;
  // Finito ma non ancora atteso: si può già inserire, senza chiederlo.
  const inArrivo = !riga && !meseUscito(anno, mese, oggi);
  // Sul telefono le caselle vuote si stringono e l'anno sta in due file.
  const largo = "max-sm:grow max-sm:basis-[68px]", stretto = "max-sm:grow max-sm:basis-9";
  const casella = "flex h-11 w-full flex-col items-center justify-center rounded-md border text-center leading-tight";
  if (!riga && !meseFinito(anno, mese, oggi)) {
    return (
      <div className={cn(casella, largo, "border-transparent text-slate-500 dark:text-slate-400")} title={`Esce verso il 15 ${MESI[mese % 12]}`}>
        <span className="text-[11px] capitalize">{breve}</span><span className="text-[11px]">non uscito</span>
      </div>
    );
  }
  return (
    <Popover open={aperto} onOpenChange={onAperto}>
      <PopoverTrigger asChild>
        <button type="button" title={riga ? riga.fonte ?? undefined : manca ? undefined : inArrivo ? `Di solito esce verso il 15 ${MESI[mese % 12]}` : "Non serve ai conti: conta solo l’ultimo mese dell’anno"}
          aria-label={riga ? `${nomeMese}: ${formattaPct(riga.coefficiente_pct)}${usato ? ", usato per l’anno" : ""}. Correggi` : `${nomeMese}: ${manca ? "da inserire" : inArrivo ? "in uscita" : "vuoto, non serve ai conti"}. Inserisci`}
          className={cn(casella, riga || manca ? largo : stretto, "transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            usato ? "border-emerald-300 bg-emerald-100 text-emerald-950 hover:bg-emerald-200 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-100"
            : riga ? "border-sky-200 bg-sky-50 text-sky-950 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100"
            : manca ? "border-orange-400 bg-orange-100 font-medium text-orange-950 hover:bg-orange-200 dark:border-orange-700 dark:bg-orange-950 dark:text-orange-100"
            : "border-transparent text-slate-500 hover:border-slate-300 hover:bg-muted dark:text-slate-400")}>
          <span className="text-[11px] capitalize">{breve}</span>
          {riga ? <span className="text-xs font-semibold tabular-nums">{formattaNumero(riga.coefficiente_pct)}</span>
            : manca ? <span className="text-[11px]">da inserire</span>
            : <Plus aria-hidden="true" className="h-3 w-3 opacity-50" />}
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label={`Coefficiente di ${nomeMese}`} className="max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto p-3" collisionPadding={12}
        // Il pulsante in alto apre questo stesso riquadro: premerlo di nuovo non deve buttare quanto scritto.
        onInteractOutside={(e) => { if (manca && (e.target as Element).closest("[data-tfr-inserisci]")) e.preventDefault(); }}>
        <Modulo {...dati} onFatto={() => onAperto(false)} />
      </PopoverContent>
    </Popover>
  );
}
