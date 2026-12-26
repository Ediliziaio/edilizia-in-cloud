/**
 * Il marchio dell'azienda sulle pagine d'accesso aperte dal suo indirizzo web (sottodominio o dominio suo):
 * logo, nome, sfondo, colori dei bottoni, icona e titolo della scheda del browser.
 */
import { useEffect } from "react";
import { useBrandingByDomain } from "@/hooks/useBrandingByDomain";
import { applyBrandTheme, clearBrandTheme, isValidHexColor } from "@/lib/brandTheme";
import { SOTTODOMINI_RISERVATI } from "@/lib/marchio/indirizzi";

export interface MarchioAccesso {
  azienda: { nome: string; testo: string; logo: string | null; sfondo?: string } | null;
  /** Indirizzo che può essere di un'azienda, risposta non ancora arrivata: non si mostra il nostro marchio per sbaglio. */
  inAttesa: boolean;
}

/** `localhost`, il nostro dominio e i nostri sottodomini: lì il marchio è sempre il nostro e non si aspetta niente. */
export function indirizzoNostro(host: string): boolean {
  if (/^(localhost|127\.0\.0\.1|\[?::1\]?)$/.test(host)) return true;
  const sotto = /^(?:(.+)\.)?ediliziaincloud\.(?:com|it)$/.exec(host);
  return !!sotto && (!sotto[1] || SOTTODOMINI_RISERVATI.has(sotto[1]) || sotto[1] === "produttore");
}

export function useMarchioAccesso(): MarchioAccesso {
  const { data: branding, isLoading } = useBrandingByDomain();

  // Bottoni, link e cerchio di luce nei colori dell'azienda, come nell'anteprima «Accesso» di
  // Personalizzazione. All'uscita si pulisce: dopo l'accesso il tema lo mette il layout.
  useEffect(() => {
    if (!branding || !isValidHexColor(branding.primary_color)) return;
    applyBrandTheme({
      primaryColor: branding.primary_color,
      secondaryColor: branding.secondary_color,
      accentColor: branding.accent_color ?? "#DBEAFE",
      textOnPrimary: "#FFFFFF",
    });
    return clearBrandTheme;
  }, [branding]);

  useEffect(() => {
    if (branding?.favicon_url) {
      const link = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
      if (link) link.href = branding.favicon_url;
    }
    if (branding?.platform_name) document.title = branding.platform_name;
  }, [branding]);

  return {
    azienda: branding ? {
      nome: branding.platform_name || branding.login_title || "Edilizia in Cloud",
      testo: branding.login_subtitle || "La piattaforma per l'edilizia moderna",
      logo: branding.login_logo_url || branding.logo_url || null,
      sfondo: branding.login_bg_color || undefined,
    } : null,
    inAttesa: !!isLoading && !indirizzoNostro(window.location.hostname.toLowerCase()),
  };
}
