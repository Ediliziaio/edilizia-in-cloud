/**
 * I pezzi comuni delle cinque viste di «Costi» della commessa (18/12/2026): Tutte, Fornitori,
 * Subappaltatori, Manodopera, Altri costi. Prima ogni vista aveva la sua testata (riquadri
 * giganti con un numero solo, contatori a griglia, filtri su tre righe) e la sua tabella.
 *
 * Una vista è fatta così, sempre nello stesso ordine:
 *  1. titolo e conteggio (`RiquadroCommessa`);
 *  2. una fascia di numeri, tutti alti uguali (`NumeriCosti`);
 *  3. una riga sola con i filtri a pillola, la ricerca e «Colonne» a destra (`barra` di `TabellaCommessa`);
 *  4. la tabella, una riga per voce; il clic sulla riga apre la voce in un pop-up.
 *
 * Le regole di stile stanno in `cost-workspace.css`: valgono solo dentro la scheda Costi.
 */
import type { ReactNode } from "react";
import { SENZA_CONTO, type ContoUscita } from "@/lib/orders/contoCostoUscita";
import { etichettaCategoria as nomeConto } from "@/lib/fatturazione/contoPerRiga";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export interface NumeroCosti {
  titolo: string;
  valore: ReactNode;
  /** Una riga piccola sotto il numero: «2.000 € scaduti», «su 40 h». */
  nota?: ReactNode;
  tono?: "rosso" | "ambra" | "verde";
}

const COLORE = { rosso: "text-red-700 dark:text-red-400", ambra: "text-amber-700 dark:text-amber-400", verde: "text-green-700 dark:text-green-400" } as const;

/** La fascia dei numeri: una riga sola di riquadri uguali, quanti ne servono alla vista. */
export function NumeriCosti({ voci, etichetta }: { voci: NumeroCosti[]; etichetta?: string }) {
  return (
    <dl className="commessa-totali commessa-numeri-costi" aria-label={etichetta}>
      {voci.map((v) => (
        <div key={v.titolo}>
          <dt>{v.titolo}</dt>
          <dd className={cn("commessa-numero", v.tono && COLORE[v.tono])}>{typeof v.valore === "number" ? formatCurrency(v.valore) : v.valore}</dd>
          {v.nota && <dd className={cn("commessa-numero-nota", v.tono === "rosso" && COLORE.rosso)}>{v.nota}</dd>}
        </div>
      ))}
    </dl>
  );
}

export interface PillolaFiltro {
  chiave: string;
  etichetta: string;
  /** Il numero accanto all'etichetta. Una pillola a zero non filtra niente e non si mostra. */
  valore?: number | string;
  avviso?: boolean;
  /** Si mostra anche a zero (per «Tutti»). */
  sempre?: boolean;
}

/**
 * I filtri a pillola: un clic filtra, un secondo clic sulla stessa toglie il filtro.
 * `onScegli(null)` = nessun filtro.
 */
export function FiltriPillola({ voci, attivo, onScegli, etichetta }: {
  voci: PillolaFiltro[]; attivo: string | null; onScegli: (chiave: string | null) => void; etichetta: string;
}) {
  const mostrate = voci.filter((v) => v.sempre || attivo === v.chiave || (v.valore !== 0 && v.valore !== "0"));
  if (!mostrate.length) return null;
  return (
    <div role="group" aria-label={etichetta} className="commessa-pillole">
      {mostrate.map((v) => (
        <button key={v.chiave} type="button" aria-pressed={attivo === v.chiave} data-avviso={v.avviso || undefined}
          onClick={() => onScegli(attivo === v.chiave && !v.sempre ? null : v.chiave)}>
          {v.etichetta}
          {v.valore != null && <span className="commessa-pillola-numero">{v.valore}</span>}
        </button>
      ))}
    </div>
  );
}

/** La ricerca, sulla stessa riga dei filtri. */
export function CercaCosti({ valore, onCambia, segnaposto }: { valore: string; onCambia: (v: string) => void; segnaposto: string }) {
  return (
    <input type="search" className="commessa-cerca" aria-label={segnaposto} placeholder={segnaposto}
      value={valore} onChange={(e) => onCambia(e.target.value)} />
  );
}

/** Testo lungo su una riga: troncato, intero al passaggio del mouse. */
export function Troncato({ testo, className, vuoto = "—" }: { testo: string | null | undefined; className?: string; vuoto?: string }) {
  const t = (testo ?? "").trim();
  return <span className={cn("commessa-troncato", className)} title={t || undefined}>{t || vuoto}</span>;
}

/** Il nome di un conto di costo, tradotto; «Da classificare» per il conto vuoto. */
export function useNomeConto() {
  const t = useT();
  return (c: string | null | undefined) => (!c || c === SENZA_CONTO ? t("Da classificare") : t(nomeConto(c)));
}

/**
 * Il conto di costo come chip, uguale in tutte le viste. Con una fattura dietro, il clic la apre
 * in pop-up (lì si corregge il conto riga per riga).
 */
export function ChipConto({ conto, onApriFattura }: { conto: ContoUscita; onApriFattura?: (fatturaId: string) => void }) {
  const t = useT();
  const nome = useNomeConto();
  const prima = conto.parti[0];
  const altri = conto.parti.length - 1;
  const titolo = [
    conto.parti.map((x) => `${nome(x.conto)} ${formatCurrency(x.importo)}`).join(" · "),
    conto.fatturaId ? t("Apri la fattura per vedere e correggere il conto riga per riga") : conto.letto ? null : t("Dedotto dal tipo di uscita: non c'è ancora una fattura"),
  ].filter(Boolean).join(" — ");
  const chip = (
    <span title={titolo} className={cn("commessa-chip-conto", prima.conto === SENZA_CONTO && "commessa-chip-conto-vuoto", !conto.letto && "italic")}>
      {nome(prima.conto)}{altri > 0 && <span className="ml-1 font-medium">+{altri}</span>}
    </span>
  );
  return conto.fatturaId && onApriFattura
    ? <button type="button" className="hover:opacity-80" onClick={(e) => { e.stopPropagation(); onApriFattura(conto.fatturaId!); }}>{chip}</button>
    : chip;
}
