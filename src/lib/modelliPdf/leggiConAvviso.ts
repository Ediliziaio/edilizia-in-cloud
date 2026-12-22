/**
 * Il modello PDF dell'azienda, o quello standard CON un avviso (22/12/2026). Prima il ripiego era muto: se la lettura
 * non riusciva, il documento usciva coi colori e i testi di serie e nessuno se ne accorgeva. Si riprova una volta,
 * perché quasi sempre è la rete; poi il documento esce lo stesso, ma chi lo stampa lo sa.
 *
 * Chi spedisce senza far vedere il PDF (il rendiconto mandato in firma) usa invece `leggiModelloPdf` e si ferma:
 * un avviso arriverebbe a documento già partito.
 */
import { toast } from "sonner";
import { tCorrente as t } from "@/lib/campo/lingua/traduttore";
import { NOMI_MODELLI_PDF, modelloPdfStandard, type ModelloPdf, type TipoModelloPdf } from "./catalogo";
import { leggiModelloPdf } from "./repository";

export const AVVISO_MODELLO_STANDARD = "Il tuo modello PDF non si è letto: il documento esce con quello standard";

export async function leggiModelloPdfConAvviso(companyId: string, tipo: TipoModelloPdf): Promise<ModelloPdf> {
  try {
    return await leggiModelloPdf(companyId, tipo).catch(() => leggiModelloPdf(companyId, tipo));
  } catch {
    // Lo stesso id: dieci documenti stampati insieme danno un avviso solo.
    toast.warning(t(AVVISO_MODELLO_STANDARD), {
      id: `modello-pdf-standard-${tipo}`,
      description: t("{nome}: controllalo prima di mandarlo, oppure ristampalo fra poco.", { nome: t(NOMI_MODELLI_PDF[tipo]) }),
      duration: 12_000,
    });
    return modelloPdfStandard(tipo);
  }
}
