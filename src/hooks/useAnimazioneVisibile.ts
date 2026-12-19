import { useEffect, useState, type RefObject } from "react";

// Ferma il lavoro fuori schermo senza smontare i componenti o perdere la selezione.
export function useAnimazioneVisibile(ref: RefObject<HTMLElement>) {
  const [attiva, setAttiva] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ridotto = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let visibile = typeof IntersectionObserver === "undefined";
    const aggiorna = () => {
      const attiva = visibile && !document.hidden && !ridotto?.matches;
      el.toggleAttribute("data-animazione-ferma", !attiva);
      setAttiva(attiva);
    };
    const observer = visibile ? null : new IntersectionObserver(([entry]) => {
      visibile = entry.isIntersecting;
      aggiorna();
    });
    observer?.observe(el);
    document.addEventListener("visibilitychange", aggiorna);
    ridotto?.addEventListener?.("change", aggiorna);
    aggiorna();
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", aggiorna);
      ridotto?.removeEventListener?.("change", aggiorna);
      el.removeAttribute("data-animazione-ferma");
    };
  }, [ref]);
  return attiva;
}
