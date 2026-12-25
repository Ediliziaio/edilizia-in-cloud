import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { spiegaBlocchi, type PassoPrimaNota } from "@/lib/paghe/spiegaBlocchi";

/**
 * Un rifiuto o un blocco del server, detto in parole comprensibili, con il pulsante che porta al
 * passo dove si risolve. Il testo originale resta leggibile in piccolo: è quello da riferire
 * all'assistenza.
 */
export function MessaggioServer({
  testo,
  onPasso,
  tono = "errore",
}: {
  testo: string | null | undefined;
  onPasso?: (passo: PassoPrimaNota) => void;
  tono?: "errore" | "avviso";
}) {
  const t = useT();
  const spiegati = spiegaBlocchi(testo);
  if (!spiegati.length) return null;
  return (
    <div className="space-y-2">
      {spiegati.map((b) => (
        <div
          key={b.originale}
          role="alert"
          className={
            "flex flex-wrap items-center gap-x-3 gap-y-1 border-l-2 pl-3 " +
            (tono === "errore"
              ? "border-red-500 text-red-900"
              : "border-amber-400 text-amber-900")
          }
        >
          <span className="min-w-0 flex-1 basis-64">
            {t(b.messaggio, b.valori)}
            {b.messaggio !== b.originale && (
              <small className="block text-xs text-muted-foreground">
                {b.originale}
              </small>
            )}
          </span>
          {b.passo && b.azione && onPasso && (
            <button
              type="button"
              className="font-medium text-primary underline"
              onClick={() => onPasso(b.passo!)}
            >
              {t(b.azione)}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
