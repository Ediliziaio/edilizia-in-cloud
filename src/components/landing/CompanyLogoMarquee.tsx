import { Pause, Play } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useScrollAnimation } from "@/hooks/useScrollAnimation";
import { companyLogos, type CompanyLogo } from "@/data/companyLogos";
import "./CompanyLogoMarquee.css";

function LogoSequence({ logos, duplicate = false }: { logos: readonly CompanyLogo[]; duplicate?: boolean }) {
  return (
    <ul className={`eic-proof-logo-sequence${duplicate ? " eic-proof-logo-duplicate" : ""}`} aria-hidden={duplicate || undefined}>
      {logos.map((logo) => (
        <li key={logo.name} className="eic-proof-logo-tile">
          <img src={logo.src} alt={duplicate ? "" : logo.name} width={logo.width} height={logo.height} loading="lazy" decoding="async" fetchPriority="low" />
        </li>
      ))}
    </ul>
  );
}

export default function CompanyLogoMarquee() {
  const { ref, isVisible } = useScrollAnimation({ triggerOnce: false, threshold: 0, rootMargin: "80px 0px" });
  const [paused, setPaused] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [focused, setFocused] = useState(false);
  const [tabHidden, setTabHidden] = useState(false);
  const headingId = useId();

  useEffect(() => {
    const updateVisibility = () => setTabHidden(document.hidden);
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  const running = isVisible && !paused && !hovering && !focused && !tabHidden;

  return (
    <section id="aziende" className="eic-company-band" aria-labelledby={headingId}>
      <div ref={ref} className="eic-company-band-container">
        <div className="eic-proof-logo-header">
          <h2 id={headingId}>Le aziende</h2>
          <button type="button" className="eic-proof-pause" onClick={() => setPaused((value) => !value)} aria-pressed={paused} aria-label={paused ? "Riprendi lo scorrimento dei loghi" : "Metti in pausa lo scorrimento dei loghi"}>
            {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}{paused ? "Riprendi" : "Pausa scorrimento"}
          </button>
          <p className="eic-proof-reduced-hint">Scorri per vedere le aziende</p>
        </div>
        <div className="eic-proof-logo-area" data-running={running} onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovering(true); }} onPointerLeave={() => setHovering(false)} onFocusCapture={() => setFocused(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false); }}>
          {[companyLogos.slice(0, 15), companyLogos.slice(15)].map((logos, row) => (
            <div key={row} className="eic-proof-logo-lane" role="region" aria-label={`Loghi delle aziende, fila ${row + 1}`} tabIndex={0}>
              <div className={`eic-proof-logo-track${row === 1 ? " eic-proof-logo-track-reverse" : ""}`}>
                <LogoSequence logos={logos} /><LogoSequence logos={logos} duplicate />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
