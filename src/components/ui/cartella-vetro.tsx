import type { DragEventHandler, ReactNode } from "react";
import { AlertTriangle, type LucideIcon } from "lucide-react";
import { tintaCartella, type TintaCartella } from "@/lib/documenti/tintaCartella";
import { cn } from "@/lib/utils";
import "./cartella-vetro.css";

/**
 * La cartella di vetro: dietro il pannello colorato, in mezzo i fogli, davanti il vetro smerigliato col nome.
 * Al passaggio del mouse il vetro si inclina e i fogli salgono; scelta resta aperta, arancione.
 * I fogli dicono qualcosa: nessuno se la cartella è vuota, fino a tre secondo quanti documenti contiene.
 *
 * Due misure: `CartellaVetro` (104 px, da mettere in griglia) e `CartellaVetroMini` (32 px, al posto
 * dell'icona negli elenchi stretti). Il colore dice l'argomento e lo decide il nome (lib/documenti/tintaCartella);
 * arancione è la cartella scelta, grigia quella vuota.
 */

// Finisce 5 px sopra il vetro: a filo, il colore pieno sbordava negli angoli in basso.
const DIETRO = "M0 16.8A6.9 6.9 0 0 1 6.9 9.9L44.4 9.9C52 9.9 52.8 0 60.4 0L97.1 0A6.9 6.9 0 0 1 104 6.9L104 58.9A6.9 6.9 0 0 1 97.1 65.8L6.9 65.8A6.9 6.9 0 0 1 0 58.9Z";
const DAVANTI = "M0 6.9A6.9 6.9 0 0 1 6.9 0L35.9 0C43.6 0 44.4 9.2 52 9.2L97.1 9.2A6.9 6.9 0 0 1 104 16.1L104 43.6A6.9 6.9 0 0 1 97.1 50.5L6.9 50.5A6.9 6.9 0 0 1 0 43.6Z";

const quantiFogli = (documenti: number) => Math.min(3, Math.max(0, documenti));

interface CartellaVetroProps {
  nome: string;
  documenti: number;
  attiva?: boolean;
  /** Un file trascinato è sopra la cartella: si apre per riceverlo. */
  sopra?: boolean;
  /** Il pannello blu pieno, per la voce che raccoglie tutto. */
  raccolta?: boolean;
  /** Il colore, dove il nome non dice un argomento (i clienti). Di norma lo decide il nome. */
  tinta?: TintaCartella;
  /** Testo dell'avviso (es. cartella obbligatoria ancora vuota). */
  avviso?: string;
  etichetta?: string;
  onClick: () => void;
  onDragOver?: DragEventHandler;
  onDrop?: DragEventHandler;
}

export function CartellaVetro({ nome, documenti, attiva, sopra, raccolta, tinta, avviso, etichetta, onClick, onDragOver, onDrop }: CartellaVetroProps) {
  return (
    <button
      type="button"
      title={nome}
      aria-label={etichetta}
      aria-current={attiva ? "true" : undefined}
      onClick={onClick}
      onDragOver={onDragOver}
      onDrop={onDrop}
      className="cartella-vetro tap-compact"
      data-attiva={attiva || undefined}
      data-sopra={sopra || undefined}
      data-raccolta={raccolta || undefined}
      data-tinta={tinta ?? tintaCartella(nome)}
      data-vuota={documenti === 0 || undefined}
    >
      <span className="cv-dietro" style={{ clipPath: `path("${DIETRO}")` }} aria-hidden="true" />
      {Array.from({ length: quantiFogli(documenti) }, (_, i) => <span key={i} className="cv-foglio" data-foglio={i} aria-hidden="true" />)}
      <span className="cv-davanti">
        <span className="cv-vetro" style={{ clipPath: `path("${DAVANTI}")` }} aria-hidden="true" />
        <svg className="cv-bordo" viewBox="0 0 104 50.5" aria-hidden="true"><path d={DAVANTI} /></svg>
        <span className="cv-testo">
          <span className="cv-nome">{nome}</span>
          <span className="cv-conto">
            {avviso && <AlertTriangle className="cv-avviso" aria-label={avviso} />}
            {documenti}
          </span>
        </span>
      </span>
    </button>
  );
}

export function CartellaVetroMini({ documenti = 0, attiva, icona: Icona, nome, className }: { documenti?: number; nome?: string; attiva?: boolean; icona?: LucideIcon; className?: string }) {
  return (
    <span className={cn("cartella-vetro-mini", className)} data-tinta={nome ? tintaCartella(nome) : undefined} data-attiva={attiva || undefined} data-vuota={documenti === 0 || undefined} aria-hidden="true">
      <svg viewBox="0 0 32 26">
        <path className="cvm-dietro" d="M0 6.5A3 3 0 0 1 3 3.5H13C15.5 3.5 15.5 0 18 0H29A3 3 0 0 1 32 3V22A3 3 0 0 1 29 25H3A3 3 0 0 1 0 22Z" />
        {documenti > 1 && <rect className="cvm-foglio" x="5" y="3.6" width="21" height="12" rx="1.6" transform="rotate(-3 16 10)" />}
        {documenti > 0 && <rect className="cvm-foglio" x="5" y="5.4" width="22" height="12" rx="1.6" />}
        <path className="cvm-davanti" d="M0 12A3 3 0 0 1 3 9H11.5C14 9 14 11.5 16.5 11.5H29A3 3 0 0 1 32 14.5V22A3 3 0 0 1 29 25H3A3 3 0 0 1 0 22Z" />
      </svg>
      {Icona && <Icona className="cvm-icona" />}
    </span>
  );
}

/** Le cartelle in fila: a capo sul computer, una riga che scorre di lato sul telefono. */
export function FilaCartelle({ etichetta, className, children }: { etichetta?: string; className?: string; children: ReactNode }) {
  return <div role={etichetta ? "group" : undefined} aria-label={etichetta} className={cn("fila-cartelle", className)}>{children}</div>;
}
