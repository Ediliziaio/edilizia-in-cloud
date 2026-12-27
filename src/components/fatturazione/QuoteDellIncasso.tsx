import { RipartisciIncasso } from "@/components/fatturazione/RipartisciIncasso";
import type { RipartizioneIncasso } from "@/hooks/useRipartizioneIncasso";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Le quote dell'incasso per commessa, con attesa ed errore. Vuoto se la fattura non le chiede. */
export function QuoteDellIncasso({ ripartizione }: { ripartizione: RipartizioneIncasso }) {
  const t = useT();
  const { disponibilita, configurazione, importi, setImporti, centesimi } = ripartizione;
  return (
    <>
      {disponibilita.isLoading && <p className="text-xs text-muted-foreground">{t("Caricamento…")}</p>}
      {disponibilita.isError && <p role="alert" className="text-xs text-destructive">{t("Ripartizione dell'incasso non disponibile.")}</p>}
      {configurazione?.richiedeQuote && configurazione.daVerificare && (
        <p role="alert" className="text-xs text-destructive">{t("Verifica le quote della fattura prima di registrare l'incasso.")}</p>
      )}
      {configurazione?.richiedeQuote && !configurazione.daVerificare && (
        <RipartisciIncasso commesse={configurazione.commesse} importi={importi}
          totaleCentesimi={centesimi} onChange={setImporti} />
      )}
    </>
  );
}
