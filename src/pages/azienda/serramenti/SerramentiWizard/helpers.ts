/**
 * SerramentiWizard — helpers
 * Estratto da SerramentiWizard.tsx (MP-MKT-001).
 *
 * Helper di formatting e validazione completezza step. Nessuna logica
 * fiscale/pricing — solo controllo presenza dati per UX (badge step
 * completato vs incompleto).
 */
import type {
  SrWizardStep, SrProgettoRow, SrProgettoDetail,
} from "@/types/serramenti";
import { leggiAnalisiIntervento } from "@/lib/serramenti/analisiIntervento";

export const compactText = (...parts: Array<string | null | undefined>) =>
  parts.map((part) => part?.trim()).filter(Boolean).join(" ");

export const compactAddress = (...parts: Array<string | null | undefined>) =>
  parts.map((part) => part?.trim()).filter(Boolean).join(", ");

type Voce = string | { titolo?: string | null; descrizione?: string | null };
const testoVoce = (v: Voce) =>
  typeof v === "string" ? v.trim() : `${v?.titolo?.trim() ?? ""}|${v?.descrizione?.trim() ?? ""}`;
const vociPiene = (elenco: unknown) =>
  (Array.isArray(elenco) ? (elenco as Voce[]) : []).map(testoVoce).filter((v) => v && v !== "|");

/** Un elenco scelto per questo cliente: ha delle voci e non sono quelle che il modello ha messo da solo. */
const elencoScelto = (elenco: unknown, delModello: unknown) => {
  const voci = vociPiene(elenco);
  return voci.length > 0 && voci.join("\n") !== vociPiene(delModello).join("\n");
};

/**
 * Il passo «Immobile e contenuti» è fatto se qualcuno ci ha scritto qualcosa di questo lavoro. Non bastano il tipo
 * «Sostituzione», che è il valore di partenza, né le voci che un preventivo nato da un modello si porta già dentro.
 * I «prossimi passi» non contano: si scrivono anche nel passo Consulenza.
 */
function passoImmobileCompilato(form: Partial<SrProgettoRow>): boolean {
  const modello = form.modello_snapshot?.template;
  return Boolean(
    form.cantiere_piano?.trim()
    || (form.tipo_intervento && form.tipo_intervento !== "sostituzione")
    || leggiAnalisiIntervento(form.analisi_intervento)?.attiva
    || elencoScelto(form.esigenze, modello?.esigenze_default)
    || elencoScelto(form.soluzione, modello?.soluzione_default)
    || elencoScelto(form.perche_noi, modello?.perche_noi_default)
    || elencoScelto(form.incluso_investimento, modello?.incluso_default),
  );
}

/**
 * Controlla se uno step del wizard ha i dati minimi compilati.
 * Usato solo per UI (badge "step completato" verde vs neutro), non per
 * blocco di avanzamento (che resta libero).
 */
export function isWizardStepComplete(
  step: SrWizardStep,
  form: Partial<SrProgettoRow>,
  detail?: SrProgettoDetail,
): boolean {
  switch (step) {
    case "cliente":
      return Boolean(form.cliente_id || form.cliente_nome || form.cliente_cognome);
    case "immobile":
      return passoImmobileCompilato(form);
    case "esigenze":
      return Boolean((form.esigenze?.length ?? 0) > 0 || (form.soluzione?.length ?? 0) > 0);
    case "bom":
      return Boolean((detail?.serramenti.length ?? 0) > 0);
    case "accessori_foto":
      return Boolean((detail?.media.length ?? 0) > 0 || (detail?.accessori.length ?? 0) > 0);
    case "economia":
      return Boolean((form.totale_min ?? 0) > 0 || (form.totale_max ?? 0) > 0 || form.schema_pagamento);
    case "consulenza":
      return Boolean(form.consulenza_at || (form.prossimi_passi?.length ?? 0) > 0);
    case "pdf":
      return Boolean(form.pdf_url || form.pdf_generated_at);
    default:
      return false;
  }
}
