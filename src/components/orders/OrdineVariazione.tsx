import { OdVSection } from "./OdVSection";
import type { VariationContext } from "./VariationEditor";

interface OrdineVariazioneProps {
  orderId: string;
  companyId: string;
  context?: VariationContext;
  onOpenDocuments?:()=>void;
  importa?: { daPreventivo?: () => void; daContratto?: () => void };
  /** Dalla variante approvata alla sua fase, nelle Lavorazioni. */
  onFase?: (id: string) => void;
}

// Una sola sezione varianti sulla commessa: l'OdV formale (Ordine di Variazione
// con firma cliente). La VariantiCard (varianti_cliente) era una duplicazione
// confondente — rimossa da qui. I dati restano in tabella e il componente è
// ancora usato altrove (es. vista cliente), quindi nessuna perdita.
export function OrdineVariazione({ orderId, companyId, context, onOpenDocuments, importa, onFase }: OrdineVariazioneProps) {
  return <OdVSection key={orderId} orderId={orderId} companyId={companyId} context={context} onOpenDocuments={onOpenDocuments} importa={importa} onFase={onFase} vista />;
}
