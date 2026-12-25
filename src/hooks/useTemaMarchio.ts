import { useEffect } from "react";
import { applyBrandFavicon } from "@/lib/brandFavicon";
import { applyBrandTheme, clearBrandTheme } from "@/lib/brandTheme";
import { useBrandSettings } from "@/hooks/useBrandSettings";

/** Colori e icona dell'azienda finché chi lo usa è a schermo; senza marchio attivo restano quelli di serie. */
export function useTemaMarchio(companyId?: string) {
  const { effectiveBrand } = useBrandSettings(companyId);
  const { isWhiteLabel, primaryColor, secondaryColor, accentColor, textOnPrimary, faviconUrl } = effectiveBrand;
  useEffect(() => {
    if (!isWhiteLabel) return;
    const rimettiIcona = applyBrandFavicon(faviconUrl);
    applyBrandTheme({ primaryColor, secondaryColor, accentColor, textOnPrimary });
    return () => { clearBrandTheme(); rimettiIcona(); };
  }, [isWhiteLabel, primaryColor, secondaryColor, accentColor, textOnPrimary, faviconUrl]);
  return effectiveBrand;
}
