/**
 * Il periodo e l'intestazione delle quattro schede delle paghe (Cedolini, F24 e Cassa Edile,
 * Benefit e rimborsi, TFR e welfare): stesso aspetto, stessa scelta del periodo, che resta
 * quando si passa da una scheda all'altra.
 */
import type { ReactNode } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { NOMI_MESI } from "@/lib/paghe/lettoreBustePaga";

export interface PeriodoPaghe { anno: string; mese: string } // mese: «1»…«12» oppure «tutti»

export const annoCorrente = () => String(new Date().getFullYear());

export function SelettorePeriodo({ periodo, onChange, conTutti }: { periodo: PeriodoPaghe; onChange: (p: PeriodoPaghe) => void; conTutti: boolean }) {
  const anni = [...new Set([periodo.anno, ...Array.from({ length: 5 }, (_, i) => String(new Date().getFullYear() - i))])].sort().reverse();
  return (
    <div className="flex items-center gap-2" role="group" aria-label="Periodo">
      <Select value={periodo.mese} onValueChange={(mese) => onChange({ ...periodo, mese })}>
        <SelectTrigger className="h-8 w-32" aria-label="Mese"><SelectValue /></SelectTrigger>
        <SelectContent>
          {conTutti && <SelectItem value="tutti">Tutti i mesi</SelectItem>}
          {NOMI_MESI.map((m, i) => <SelectItem key={m} value={String(i + 1)}>{m}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={periodo.anno} onValueChange={(anno) => onChange({ ...periodo, anno })}>
        <SelectTrigger className="h-8 w-24" aria-label="Anno"><SelectValue /></SelectTrigger>
        <SelectContent>{anni.map((y) => <SelectItem key={y} value={y}>{y}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}

/** Titolo con icona, contatore e una riga di spiegazione sola; a destra le azioni della scheda. */
export function IntestazionePaghe({ icona, titolo, conteggio, nota, children }: { icona: ReactNode; titolo: string; conteggio?: number; nota?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        {icona}
        <h3 className="font-semibold">{titolo}</h3>
        {conteggio != null && <Badge variant="secondary">{conteggio}</Badge>}
        {nota && <span className="text-xs text-muted-foreground">{nota}</span>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
