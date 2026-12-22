/** Ciò che ferie, permessi e Cassa Edile hanno in comune: come si scrivono le ore e come si salva nel registro. */
import { toast } from "sonner";
import type { ComandoPersonale, useRegistroPersonale } from "@/hooks/useRegistroPersonale";
import type { RigaRegistro } from "@/lib/personale/registroEdile";
import { formatDateShort } from "@/lib/formatters";
import { messaggioErrore } from "@/lib/messaggioErrore";

export const oggi = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(new Date());
export const numero = (n: number) => new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(n);
export const ore = (minuti: number) => `${numero(minuti / 60)} ore`;
/** Le date dentro una frase preparata altrove, scritte come si leggono. */
export const conDate = (testo: string) => testo.replace(/\d{4}-\d{2}-\d{2}/g, (d) => formatDateShort(d));

/** Scrive una riga. `richiesta` resta la stessa finché i dati non cambiano: riprovare non crea doppioni. */
export async function scriviRegistro(
  save: ReturnType<typeof useRegistroPersonale>["save"], tipo: ComandoPersonale["tipo"], dati: unknown, richiesta: string,
  esistente: RigaRegistro | null = null,
): Promise<boolean> {
  try {
    await save.mutateAsync({
      tipo, richiesta, dati: dati as Record<string, unknown>,
      entita: esistente && esistente.revisione > 0 ? esistente.entita_id : richiesta,
      attesa: esistente?.revisione ?? 0,
    });
    return true;
  } catch (e) {
    toast.error(messaggioErrore(e, "Non salvato. Riprova."));
    return false;
  }
}
