/**
 * La scheda di un verbale SAL nell'elenco della commessa (22/12/2026): testata su una riga, i tre numeri che
 * contano, e sotto il pagamento. Solo disegno: i conti e i passaggi di stato li fa `SalTab`.
 *
 * Prima ogni verbale occupava quasi 400 px: fino a sette pulsanti in fila, i numeri in un riquadro, il
 * certificato in un altro riquadro, e le voci in un pulsante a tutta larghezza con la freccia.
 */
import type { ReactNode, MouseEvent } from "react";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { StatoPill, type TonoStato } from "./TabellaCommessa";

/** Il colore dello stato: ambra dove c'è da finire, verde quando il cliente ha detto sì. */
const TONO: Record<string, TonoStato> = { bozza: "ambra", emesso: "blu", approvato: "verde", firmato: "verde" };

export function SalScheda({ numero, stato, etichettaStato, data, dataEstesa, firma, nVoci, onVoci, importi, azioni, menu, children }: {
  numero: number;
  stato: string;
  etichettaStato: string;
  /** La data del verbale. La parola «Emesso» si aggiunge solo quando non la dice già lo stato. */
  data: string;
  /** «Emesso il …», «Bozza del …»: per esteso, passandoci sopra. */
  dataEstesa?: string;
  /** Chi ha firmato dal link, se si sa. */
  firma?: string | null;
  nVoci: number;
  onVoci: (pulsante: HTMLButtonElement) => void;
  /** Assente per chi non vede gli importi. */
  importi: { cumulativo: number; precedente: number; quota: number } | null;
  /** I comandi del momento, in vista. */
  azioni?: ReactNode;
  /** Il resto, nel menu «…»: le voci di `DropdownMenuItem`. */
  menu?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <article aria-label={`SAL #${numero}`} className="sal-scheda" data-stato={stato}>
      <div className="sal-scheda-testa">
        <div className="sal-scheda-chi">
          <h4>SAL #{numero}</h4>
          <StatoPill tono={TONO[stato] ?? "grigio"}>{etichettaStato}</StatoPill>
          <span className="text-muted-foreground" title={dataEstesa}>{data}</span>
          {firma && <span className="text-emerald-700 dark:text-emerald-400">{firma}</span>}
          {nVoci > 0 && (
            <button type="button" aria-haspopup="dialog" className="sal-scheda-voci" aria-label={t("Voci del verbale ({n})", { n: nVoci })}
              onClick={(e: MouseEvent<HTMLButtonElement>) => onVoci(e.currentTarget)}>{t("Voci")} ({nVoci})</button>
          )}
        </div>
        {(azioni || menu) && (
          <div className="sal-scheda-azioni">
            {azioni}
            {menu && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className="sal-scheda-altro" aria-label={t("Altre azioni su {nome}", { nome: `SAL #${numero}` })}>
                    <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">{menu}</DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
      </div>
      {importi && (
        <dl className="sal-scheda-importi" aria-label={t("Importi SAL {n}", { n: numero })}>
          <div><dt>{t("Avanzamento cumulativo netto")}</dt><dd>{formatCurrency(importi.cumulativo)}</dd></div>
          <div><dt>{t("Già riconosciuto nei SAL precedenti")}</dt><dd>{formatCurrency(importi.precedente)}</dd></div>
          <div data-rettifica={importi.quota < 0}>
            <dt>{importi.quota < 0 ? t("Rettifica da verificare") : t("Quota nuova del SAL")}</dt><dd>{formatCurrency(importi.quota)}</dd>
          </div>
        </dl>
      )}
      <div className="sal-scheda-righe">{children}</div>
    </article>
  );
}
