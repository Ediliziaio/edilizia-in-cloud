import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import "./fish-agent-pipeline.css";

/**
 * Contenuto dei riquadri con un numero, uguale in Centralino e Agenti AI: icona chiara, numero
 * grande e sotto di che cosa si tratta. Il contenitore (div o button) porta la classe `eic-numero`
 * e, per l'arancione al posto del blu del marchio, `data-colore="arancio"`.
 */
export function ContenutoNumero({ icon: Icon, valore, etichetta, nota }: {
  icon: LucideIcon;
  valore: ReactNode;
  etichetta: string;
  nota?: string;
}) {
  return (
    <>
      <Icon aria-hidden="true" className="eic-numero-icona" />
      <span className="eic-numero-testo">
        <strong>{valore}</strong>{" "}
        <span>{etichetta}{nota && <span className="eic-numero-nota"> {nota}</span>}</span>
      </span>
    </>
  );
}
