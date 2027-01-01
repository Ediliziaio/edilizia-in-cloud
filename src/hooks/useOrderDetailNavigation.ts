import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  orderDetailLocation,
  resolveOrderDetailDestination,
  resolveCantiereView,
  resolveSezioneDiario,
  resolveEconomiaView,
  resolveMaterialiView,
  resolveCostiView,
  type OrderDetailDestination,
} from "@/lib/orders/detailNavigation";

/**
 * Chi arriva da un link a una sezione in fondo la perdeva: i riquadri sopra finiscono di caricarsi dopo lo
 * scorrimento e la spingono giù (22/12/2026). Per 6 secondi, a ogni cambio di altezza, la si riporta in
 * vista; al primo gesto di chi guarda si smette, la pagina è sua.
 */
function inseguiSezione(target: Element, vai: () => void) {
  const area = document.getElementById("order-detail-sections")?.parentElement ?? target.parentElement;
  if (typeof ResizeObserver === "undefined" || !area) return () => {};
  let altezza = area.getBoundingClientRect().height;
  const osserva = new ResizeObserver(() => {
    const nuova = area.getBoundingClientRect().height;
    if (Math.abs(nuova - altezza) < 1) return;
    altezza = nuova;
    if (target.isConnected) vai();
  });
  osserva.observe(area);
  const gesti = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  const smetti = () => {
    osserva.disconnect();
    clearTimeout(tempo);
    gesti.forEach((g) => window.removeEventListener(g, smetti));
  };
  const tempo = setTimeout(smetti, 6000);
  gesti.forEach((g) => window.addEventListener(g, smetti, { passive: true }));
  return smetti;
}

/** A scorrere è la finestra; da telefono è `<main>`, sotto la testata dell'app. */
function areaCheScorre(elemento: HTMLElement): Element {
  let padre = elemento.parentElement;
  while (padre && padre !== document.body) {
    if (/auto|scroll/.test(getComputedStyle(padre).overflowY) && padre.scrollHeight > padre.clientHeight) return padre;
    padre = padre.parentElement;
  }
  return document.scrollingElement ?? document.documentElement;
}

/**
 * Passando a una scheda più corta la pagina si accorciava e il browser la tirava su: barra e contenuto
 * saltavano di colpo (misurato il 23/12/2026: fino a 475px). Finché si è scesi, la commessa resta alta
 * quanto basta perché quel punto esista ancora; risalendo, lo spazio tenuto da parte si ritira.
 */
function useAltezzaFerma(ready: boolean) {
  useEffect(() => {
    const pagina = ready ? document.getElementById("order-detail-overview") : null;
    if (!pagina) return;
    let frame = 0;
    const misura = () => {
      frame = 0;
      const area = areaCheScorre(pagina);
      const sotto = Math.max(0, area.scrollHeight - area.scrollTop - area.clientHeight);
      const serve = area.scrollTop > 0 ? Math.floor(pagina.offsetHeight - sotto) : 0;
      // Sotto l'altezza dello schermo basta `min-h-screen` della pagina.
      pagina.style.minHeight = serve > window.innerHeight ? `${serve}px` : "";
    };
    const chiedi = () => { frame ||= requestAnimationFrame(misura); };
    // In cattura: lo scorrimento di `<main>` non risale fino al documento.
    document.addEventListener("scroll", chiedi, { capture: true, passive: true });
    window.addEventListener("resize", chiedi);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", chiedi, { capture: true });
      window.removeEventListener("resize", chiedi);
      pagina.style.minHeight = "";
    };
  }, [ready]);
}

/**
 * Cambio di scheda o di sotto-scheda: la pagina NON si muove (07/11/2026: da metà pagina ogni clic riportava
 * alla testata; 23/12/2026: ogni sotto-scheda faceva scivolare tutto di 225px). Solo se l'inizio del contenuto
 * è già coperto dalle barre ferme la scheda nuova riparte da subito sotto, di colpo.
 */
function ripartiSottoLaBarra() {
  const barra = document.getElementById("order-detail-sections");
  const pannello = barra?.parentElement?.querySelector<HTMLElement>(':scope > [role="tabpanel"][data-state="active"]');
  if (!barra || !pannello) return;
  // Con le sotto-schede ferme conta la loro barra: il contenuto comincia dopo di lei. Si guardano le barre vere e
  // non `scroll-margin-top`: da telefono a scorrere è <main>, che parte sotto la testata dell'app.
  const sotto = pannello.querySelector(":scope > .commessa-subnav-sticky");
  const inizio = (sotto?.nextElementSibling ?? pannello).getBoundingClientRect().top;
  // «instant», non «auto»: il CSS del sito rende morbido ogni scorrimento «auto».
  if (inizio < (sotto ?? barra).getBoundingClientRect().bottom) pannello.scrollIntoView({ behavior: "instant", block: "start" });
}

export function useOrderDetailNavigation(ready: boolean) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigation = useRef(location.pathname + location.search + location.hash);
  useLayoutEffect(() => {
    navigation.current = location.pathname + location.search + location.hash;
  }, [location.key, location.pathname, location.search, location.hash]);
  const { tab, section } = resolveOrderDetailDestination(
    location.search,
    location.hash,
  );
  const activeCantiereView = resolveCantiereView(location.search, section);
  const sezioneDiario = resolveSezioneDiario(location.search, section);
  const activeEconomiaView = resolveEconomiaView(location.search, section);
  const activeMaterialiView = resolveMaterialiView(location.search, section);
  const activeCostiView = resolveCostiView(location.search, section);
  const vista = [tab, activeCantiereView, sezioneDiario, activeEconomiaView, activeMaterialiView, activeCostiView].join("|");
  const vistaPrima = useRef<string | null>(null);
  useAltezzaFerma(ready);
  // Prima che la pagina si disegni: un fotogramma dopo, la barra si vedrebbe saltare. In coda al giro, perché
  // Radix riempie il pannello appena scelto con un secondo aggiornamento, subito dopo questo.
  useLayoutEffect(() => {
    if (ready && !section && vistaPrima.current !== null && vistaPrima.current !== vista) queueMicrotask(ripartiSottoLaBarra);
  }, [ready, section, vista]);

  const navigateTo = useCallback(
    (destination: OrderDetailDestination) => {
      const next = {
        pathname: location.pathname,
        ...orderDetailLocation(location.search, destination),
      };
      const href = next.pathname + next.search + next.hash;
      // Radix fires both focus and mousedown when selecting a tab. Do not
      // push the same destination twice, otherwise browser Back appears stuck.
      if (navigation.current === href) return;
      navigation.current = href;
      navigate(next);
    },
    [location.pathname, location.search, navigate],
  );

  useEffect(() => {
    const arrivo = vistaPrima.current === null;
    const altraVista = vistaPrima.current !== vista;
    if (ready) vistaPrima.current = vista;
    if (
      !ready ||
      (!section && !new URLSearchParams(location.search).has("tab"))
    )
      return;
    // Wait for the active panel, not an arbitrary mobile/desktop timeout.
    // Le viste di economia e cantiere si caricano all'apertura: una sezione che
    // sta dentro una di loro compare qualche istante dopo, quindi la si cerca
    // a ogni fotogramma per al massimo 2 secondi.
    const inizio = performance.now();
    let frame = 0;
    let smetti = () => {};
    const cerca = () => {
      if (section && !document.getElementById(section) && performance.now() - inizio < 2000) {
        frame = requestAnimationFrame(cerca);
        return;
      }
      // Senza destinazione non si muove niente (vedi `ripartiSottoLaBarra`), tranne all'arrivo da un
      // link che nomina una vista interna: lì si va alla vista.
      const vistaInterna = arrivo && (
        (tab === "cantiere" && new URLSearchParams(location.search).has("vista_cantiere"))
        || (tab === "finanza" && new URLSearchParams(location.search).has("vista_economia"))
        || (tab === "articoli" && new URLSearchParams(location.search).has("vista_materiali"))
        || (tab === "costi" && new URLSearchParams(location.search).has("vista_costi")));
      if (!section && !vistaInterna) return;
      // Explicit section links still jump straight to the requested content.
      const target = section
        ? document.getElementById(section)
        : tab === "cantiere" && new URLSearchParams(location.search).has("vista_cantiere")
        ? document.getElementById("cantiere-workspace")
        : tab === "finanza" && new URLSearchParams(location.search).has("vista_economia")
        ? document.getElementById("economia-workspace")
        : tab === "articoli" && new URLSearchParams(location.search).has("vista_materiali")
        ? document.getElementById("materiali-workspace")
        : tab === "costi" && new URLSearchParams(location.search).has("vista_costi")
        ? document.getElementById("costi-workspace")
        : null;
      // Legacy deep links can point inside a collapsed details element.
      if (target instanceof HTMLDetailsElement) target.open = true;
      let parent = target?.parentElement;
      while (parent) {
        if (parent instanceof HTMLDetailsElement) parent.open = true;
        parent = parent.parentElement;
      }
      // Si scivola solo dentro la stessa vista, dove il movimento dice da dove si viene. Su una vista
      // appena aperta non c'è un «prima» da collegare: ci si trova già al posto giusto.
      const fermo = altraVista || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const vai = () => target?.scrollIntoView({ behavior: fermo ? "instant" : "smooth", block: "start" });
      vai();
      if (section && target) smetti = inseguiSezione(target, vai);
    };
    frame = requestAnimationFrame(cerca);
    return () => { cancelAnimationFrame(frame); smetti(); };
  }, [ready, tab, section, vista, location.key, location.search]);

  return { activeTab: tab, activeCantiereView, sezioneDiario, activeEconomiaView, activeMaterialiView, activeCostiView, navigateTo };
}
