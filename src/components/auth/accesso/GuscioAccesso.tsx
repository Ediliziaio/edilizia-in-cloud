/**
 * Il guscio di tutte le pagine d'accesso: a sinistra il pannello blu con la scena, a destra la scheda.
 *
 * È la prima pagina che si apre, quindi la scena arriva DOPO: si scarica a modulo già disegnato, solo sugli schermi
 * larghi, e se non arriva resta il pannello col testo (niente lazy/Suspense: un pezzo mancante non deve mai portarsi
 * via il modulo). Sotto i 1024 px non si scarica proprio: c'è solo la scheda.
 *
 * Sull'indirizzo web di un'azienda (`marchio`) restano il suo logo, i suoi testi e i suoi colori, senza la scena.
 */
import { LogoAzienda } from "@/components/shared/LogoAzienda";
import { createElement, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import ediliziaLogo from "@/assets/edilizia-in-cloud-logo.webp";
import { prioritaCaricamento } from "@/lib/immagini/prioritaCaricamento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { PORTE, type Porta } from "./porte";
import type { MarchioAccesso } from "./useMarchioAccesso";

const SCHERMO_LARGO = "(min-width: 1024px)";

function useScena(attiva: boolean, porta: Porta): ReactNode {
  const [Scena, setScena] = useState<ComponentType<{ porta: Porta }> | null>(null);
  useEffect(() => {
    if (!attiva || typeof window.matchMedia !== "function") return;
    const largo = window.matchMedia(SCHERMO_LARGO);
    let vivo = true;
    let attesa: ReturnType<typeof setTimeout> | undefined;
    const carica = () => {
      if (!largo.matches) return;
      largo.removeEventListener("change", carica);
      // Un respiro dopo il primo disegno: prima il modulo si vede e si può scrivere.
      attesa = setTimeout(() => {
        import("./ScenaAccesso").then((m) => { if (vivo) setScena(() => m.default); }).catch(() => { /* resta il testo */ });
      }, 150);
    };
    largo.addEventListener("change", carica);
    carica();
    return () => { vivo = false; clearTimeout(attesa); largo.removeEventListener("change", carica); };
  }, [attiva]);
  return Scena && createElement(Scena, { porta });
}

/** I quadretti della carta da disegno, appena visibili. */
const QUADRETTI = {
  backgroundImage: "linear-gradient(rgb(255 255 255 / 0.05) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / 0.05) 1px, transparent 1px)",
  backgroundSize: "32px 32px",
};

export function GuscioAccesso({ porta, marchio, larga, children }: {
  porta: Porta; marchio?: MarchioAccesso; /** Moduli lunghi (registrazione). */ larga?: boolean; children: ReactNode;
}) {
  const t = useT();
  const azienda = marchio?.azienda ?? null;
  const scena = useScena(!azienda && !marchio?.inAttesa, porta);
  const sfondo = { ...QUADRETTI, ...(azienda?.sfondo ? { backgroundColor: azienda.sfondo } : {}) };
  const testi = azienda ? { titolo: azienda.nome, testo: azienda.testo } : PORTE[porta];

  return (
    <div className="min-h-dvh bg-background sm:max-lg:bg-eic-navy lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <aside className="relative hidden h-dvh overflow-hidden bg-eic-navy text-white lg:sticky lg:top-0 lg:flex lg:flex-col" style={sfondo}>
        {!marchio?.inAttesa && (azienda ? (
          <div className="m-auto max-w-md space-y-8 px-10 text-center">
            {azienda.logo && <LogoAzienda url={azienda.logo} nome={azienda.nome} fondo="scuro" className="mx-auto h-16 max-w-full" />}
            <div className="space-y-3">
              <p className="text-3xl font-bold leading-tight">{testi.titolo}</p>
              <p className="text-base leading-relaxed text-white/75">{testi.testo}</p>
            </div>
          </div>
        ) : (
          <>
            <div className="relative min-h-0 flex-1">{scena}</div>
            <div className="relative shrink-0 px-10 pb-[clamp(2rem,7vh,4.5rem)] text-center">
              <p className="mx-auto max-w-lg text-balance text-[clamp(1.6rem,2.3vw,2.25rem)] font-bold leading-[1.15] tracking-tight">
                {/* Si va a capo dopo la virgola, non a metà frase. */}
                {t(testi.titolo).split(", ").map((pezzo, i, tutti) => <span key={i} className="inline-block">{pezzo}{i < tutti.length - 1 && ",\u00a0"}</span>)}
              </p>
              <p className="mx-auto mt-3 max-w-md text-balance text-[15px] leading-relaxed text-white/75">{t(testi.testo)}</p>
            </div>
          </>
        ))}
      </aside>

      <main className={cn(
        "flex min-h-dvh justify-center bg-background px-5 pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] pt-[calc(env(safe-area-inset-top,0px)+1.5rem)]",
        "sm:items-center sm:bg-transparent sm:px-8 sm:py-10 lg:bg-muted/60",
      )}>
        <div className={cn(
          "w-full max-w-md sm:rounded-2xl sm:border sm:bg-card sm:p-8 sm:text-card-foreground sm:shadow-xl sm:max-lg:border-transparent lg:shadow-sm",
          larga && "sm:max-w-lg",
        )}>
          {/* Il logo dell'azienda, sugli schermi larghi, è già sul pannello. */}
          {marchio?.inAttesa ? <div className="mb-6 h-9 sm:mb-8 lg:h-10" /> : azienda ? (
            azienda.logo && <LogoAzienda url={azienda.logo} nome={azienda.nome} className="mb-6 h-10 max-w-full object-left sm:mb-8 lg:hidden" />
          ) : (
            <img src={ediliziaLogo} alt="Edilizia in Cloud" width={720} height={174} {...prioritaCaricamento("high")} decoding="async" className="mb-6 -ml-1 h-9 w-auto sm:mb-8 lg:h-10" />
          )}
          {children}
        </div>
      </main>
    </div>
  );
}

/** Mentre si capisce se si è già dentro: uguale per tutte le porte, senza far lampeggiare il modulo. */
export function AttesaAccesso({ testo = "Caricamento..." }: { testo?: string }) {
  return (
    <div role="status" className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background">
      <Loader2 aria-hidden="true" className="h-8 w-8 animate-spin text-eic-orange motion-reduce:animate-none" />
      <p className="text-sm text-muted-foreground">{testo}</p>
    </div>
  );
}
