/**
 * In fondo a Economia → Fatture e Incassi: i soldi del cliente che stanno fuori dal piano rate.
 * Blocca prezzo e ripartizione dei bonus si nascondono da sé quando l'azienda non li usa.
 *
 * IVA e ritenute di garanzia non sono più qui (22/12/2026): ripetevano il riepilogo di Margini e costi.
 * Riepilogo e dettaglio stanno insieme là; qui resta una riga che ci porta.
 */
import { BloccaPrezzoCard } from "./BloccaPrezzoCard";
import { BonusRipartizioneCard } from "./BonusRipartizioneCard";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function AltroIncassiCommessa({ orderId, vatRate, hasBuildingBonus, customerId, saldoPagato, pivaImpresa, conImporti, onIvaRitenute }: {
  orderId: string; vatRate: number; hasBuildingBonus: boolean; customerId?: string | null; saldoPagato: boolean;
  pivaImpresa?: string | null;
  /** Blocca prezzo e bonus sono importi del cliente. */
  conImporti: boolean;
  /** Porta al riquadro «IVA, trattenute e cassa» di Margini e costi. */
  onIvaRitenute: () => void;
}) {
  const t = useT();
  return (
    <div className="space-y-2">
      {conImporti && (
        <>
          {/* Blocca prezzo: soldi che stanno FUORI dal contratto e vanno restituiti. */}
          <BloccaPrezzoCard compatta orderId={orderId} customerId={customerId} hasBuildingBonus={hasBuildingBonus} saldoPagato={saldoPagato} />
          {/* Ripartizione su più bonus: quanti bonifici parlanti servono e con che causale. */}
          <div className="max-sm:hidden empty:hidden">
            <BonusRipartizioneCard orderId={orderId} vatRate={vatRate} hasBuildingBonus={hasBuildingBonus} datiCausale={{ pivaImpresa: pivaImpresa ?? null }} />
          </div>
        </>
      )}
      <button type="button" className="px-3 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline sm:px-4" onClick={onIvaRitenute}>
        {t("IVA e ritenute di garanzia sono in Margini e costi")} <span aria-hidden="true">→</span>
      </button>
    </div>
  );
}
