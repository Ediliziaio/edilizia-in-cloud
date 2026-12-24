/**
 * Gli elenchi da telefono, uguali in tutte le pagine dell'area azienda (24/12/2026). Su 390px una tabella di otto
 * colonne si legge a pezzi: qui ogni riga è alta uguale e dice le stesse cose nello stesso posto —
 *   nome e, sotto, le note · a destra l'importo e, sotto, lo stato.
 * Il tocco apre la scheda, dove c'è tutto il resto. Le misure stanno in telefono-azienda.css (`.elenco-telefono`), così
 * valgono anche per gli elenchi scritti a mano, che hanno la stessa classe sul contenitore.
 *
 * Le tabelle di resoconto (percentuali, mesi, confronti) restano tabelle, con la barra di trascinamento di `BarreTabelle`.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

export function ElencoTelefono({ etichetta, className, children }: { etichetta: string; className?: string; children: ReactNode }) {
  return <ul aria-label={etichetta} className={cn("elenco-telefono", className)}>{children}</ul>;
}

/** Le note di una riga: quelle vuote non lasciano il puntino da solo. */
export const note = (...voci: (string | number | null | undefined | false)[]) => voci.filter((v) => v || v === 0).join(" · ");

/** Lo stato in parole, col suo colore: una pillola per riga, su 390px, pesa più del nome. */
const TONI = {
  verde: "text-emerald-700 dark:text-emerald-300",
  arancio: "text-allerta-700 dark:text-allerta-300",
  rosso: "text-red-700 dark:text-red-300",
  blu: "text-blue-700 dark:text-blue-300",
  grigio: "text-muted-foreground",
} as const;
export type TonoStato = keyof typeof TONI;
export function StatoRiga({ tono = "grigio", children }: { tono?: TonoStato; children: ReactNode }) {
  return <span className={cn("font-medium", TONI[tono])}>{children}</span>;
}

export function RigaElenco({ segno, titolo, nota, altraNota, valore, stato, onApri, href, etichetta, azioni, scelta, spenta, dentro: Fuori = "li", className }: {
  /** A sinistra: la casella, la foto o il pallino dello stato. */
  segno?: ReactNode;
  titolo: ReactNode;
  nota?: ReactNode;
  /** Una seconda riga di note, solo dove serve a riconoscere la voce (i lavori di un rapportino). */
  altraNota?: ReactNode;
  /** A destra, in evidenza: l'importo o la quantità. */
  valore?: ReactNode;
  /** Sotto il valore. */
  stato?: ReactNode;
  onApri?: () => void;
  href?: string;
  /** Per chi ascolta, quando il titolo da solo non basta. */
  etichetta?: string;
  /** In fondo: il «⋯» della riga. */
  azioni?: ReactNode;
  scelta?: boolean;
  /** Annullata, archiviata. */
  spenta?: boolean;
  /** `div` dove il contenitore non è un elenco `ul`. */
  dentro?: "li" | "div";
  className?: string;
}) {
  const corpo = <>
    {/* Due righe indipendenti: uno stato lungo non toglie posto al nome, né un importo grande alla nota. */}
    <span className="riga-elenco-fila">
      <span className="riga-elenco-titolo">{titolo}</span>
      {valore != null && <span className="riga-elenco-valore">{valore}</span>}
    </span>
    {(nota || stato) && <span className="riga-elenco-fila">
      <span className="riga-elenco-nota">{nota}</span>
      {stato && <span className="riga-elenco-stato">{stato}</span>}
    </span>}
    {altraNota && <span className="riga-elenco-nota">{altraNota}</span>}
  </>;
  return (
    <Fuori className={cn("riga-elenco", spenta && "opacity-60", className)} data-state={scelta ? "selected" : undefined}>
      {segno && <span className="riga-elenco-segno">{segno}</span>}
      {href ? <Link to={href} aria-label={etichetta} className="riga-elenco-apri tap-compact">{corpo}</Link>
        : onApri ? <button type="button" aria-label={etichetta} className="riga-elenco-apri tap-compact" onClick={onApri}>{corpo}</button>
          : <div className="riga-elenco-apri">{corpo}</div>}
      {azioni && <span className="riga-elenco-azioni">{azioni}</span>}
    </Fuori>
  );
}
