import type { PreventivoTipo } from "@/components/marketing/preventivi/UnifiedPreventiviList";
import { linkFotovoltaico } from "@/lib/preventivi/linkPreventivo";

export interface NuovaVersione { href: string; avviso: string | null }

/**
 * Gli allegati del computo entrano nel PDF: la copia sul server nasce senza, qui si ricaricano sulla versione nuova.
 * Ogni file ha il suo percorso, quindi quelli dell'originale firmato non si toccano.
 */
async function portaAllegatiDelComputo(companyId: string, userId: string, daId: string, aId: string): Promise<boolean> {
  const [{ leggiComputoCloud, preparaAllegatiCloud, salvaComputoCloud }, { chiaveBozzaComputo }] = await Promise.all([
    import("@/lib/computo/cloudComputo"), import("@/lib/computo/editorNativo"),
  ]);
  const originale = await leggiComputoCloud(companyId, daId, { includiCosti: false });
  if (!originale?.bozza.allegati.length) return true;
  const nuova = await leggiComputoCloud(companyId, aId);
  if (!nuova) return false;
  const chiave = chiaveBozzaComputo(companyId, userId, `preventivo:${aId}`);
  await preparaAllegatiCloud(companyId, daId, chiave, originale.bozza);
  await salvaComputoCloud(companyId, aId, chiave, { ...nuova.bozza, allegati: originale.bozza.allegati, fotoCopertina: originale.bozza.fotoCopertina }, nuova.revision);
  return true;
}

/** Crea la versione successiva di un preventivo e dice dove aprirla. L'originale resta com'è. */
export async function nuovaVersionePreventivo({ tipo, id, companyId, userId, analisiCosti, modificaFv }: {
  tipo: PreventivoTipo; id: string; companyId: string; userId: string;
  /** Classico: chi vede costi e margini porta anche l'analisi. */
  analisiCosti: boolean;
  modificaFv: boolean;
}): Promise<NuovaVersione> {
  if (tipo === "classico") {
    const [{ duplicaPreventivo }, { avvisoSchedeNonAllegate }] = await Promise.all([import("./duplicaPreventivo"), import("./allegatiPreventivo")]);
    const copia = await duplicaPreventivo(id, companyId, { comeRevisione: true, conAnalisiCosti: analisiCosti });
    return { href: `/azienda/marketing/preventivi/${copia.id}/modifica`, avviso: avvisoSchedeNonAllegate(copia.nonAllegate)?.descrizione ?? null };
  }
  if (tipo === "serramenti") {
    const { duplicaProgetto } = await import("@/lib/serramenti/api");
    return { href: `/azienda/serramenti/${(await duplicaProgetto(id, { comeRevisione: true })).newId}/modifica`, avviso: null };
  }
  if (tipo === "fotovoltaico") {
    const { duplicaProgettoFv } = await import("@/lib/fotovoltaico/queries");
    return { href: linkFotovoltaico(await duplicaProgettoFv(id, { comeRevisione: true }), "bozza", modificaFv), avviso: null };
  }
  const { duplicaPreventivoDaElenco } = await import("./duplicaPreventivoDaElenco");
  const copia = await duplicaPreventivoDaElenco(tipo, id, companyId, { nuovaVersione: true });
  let avviso = copia.costiNonCopiati ? "I costi interni non sono stati copiati: restano sul preventivo di partenza." : null;
  if (tipo === "computo") {
    const portati = await portaAllegatiDelComputo(companyId, userId, id, copia.id).catch((e: unknown) => { console.error("allegati del computo non portati", e); return false; });
    if (!portati) avviso = "Gli allegati del documento non sono stati copiati: restano sul preventivo di partenza.";
  }
  return { href: copia.href, avviso };
}
