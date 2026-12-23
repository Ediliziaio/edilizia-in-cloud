import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Native disclosure: keyboard accessible and compatible with section deep links.
 *
 * Il contenuto si monta alla PRIMA apertura (anche da link a una sezione: il
 * <details> si apre da codice e scatta lo stesso l'evento) e poi resta montato,
 * così chiudere e riaprire non perde lo stato. Prima era sempre montato: le
 * sezioni chiuse («Comunicazioni», «Assistenza», «Documenti di cantiere») facevano
 * le loro richieste all'apertura della commessa, in coda a quelle che servono
 * per vedere la pagina — su telefono, secondi in più per niente.
 */
export function OrderDisclosure({
  id,
  title,
  description,
  children,
}: {
  id?: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const t = useT();
  const [montato, setMontato] = useState(false);
  return (
    <details
      id={id}
      onToggle={(e) => { if (e.currentTarget.open) setMontato(true); }}
      className="group/order-disclosure rounded-2xl border bg-card scroll-mt-24"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-3 py-2 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-600 md:min-h-12 md:gap-3 md:px-4 [&::-webkit-details-marker]:hidden">
        <span>
          <span className="block text-[15px] font-bold leading-6">{title}</span>
          {description && (
            <span className="hidden text-xs text-muted-foreground md:block">
              {description}
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-1 text-xs font-semibold">
          <span className="group-open/order-disclosure:hidden">{t("Apri")}</span>
          <span className="hidden group-open/order-disclosure:inline">
            {t("Chiudi")}
          </span>
          <ChevronDown
            className="h-4 w-4 transition-transform group-open/order-disclosure:rotate-180"
            aria-hidden="true"
          />
        </span>
      </summary>
      <div className="space-y-4 border-t p-3 sm:p-4">
        {montato ? children : null}
      </div>
    </details>
  );
}
