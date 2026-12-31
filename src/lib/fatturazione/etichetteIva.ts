import { NATURE_IVA } from "@/types/fatturazione";
import { normalizzaNatura, riferimentoPerNatura } from "../../../shared/fiscale/riferimentiNormativiIva";

/** Stessa fonte del generatore XML. Non dedurre la data di una bozza incompleta. */
export function etichettaNaturaIva(natura: string, data?: string): string {
  const codice = normalizzaNatura(natura);
  const descrizione = NATURE_IVA[codice.replace(".", "_") as keyof typeof NATURE_IVA];
  if (!descrizione) return codice;
  const base = `${codice} – ${descrizione}`;
  if (!data) return base;
  const esito = riferimentoPerNatura(codice, data);
  if (!esito.ok) return `${base} (verificare il riferimento normativo)`;
  const articolo = esito.breve.match(/artt?\..*$/)?.[0];
  return articolo ? `${base} (${articolo})` : base;
}
