import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router-dom";
import { MousePointer2 } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { useVociImpostazioni } from "@/hooks/useVociImpostazioni";
import { useMetricheGuide } from "./statisticheGuide";
import { ancore, type Procedura } from "./ancore";

type Punto = { x: number; y: number; w: number; h: number };

export default function Percorso({ guida, chiudi }: { guida: Procedura; chiudi: () => void }) {
  const { pathname } = useLocation();
  const { voci, isMobile } = useVociImpostazioni();
  const { isAdmin } = usePermissions();
  const permesso = isAdmin && !isMobile && voci.some(v => v.url === guida.percorso);
  const metriche = useMetricheGuide();
  const [indice, vai] = useState(0);
  const [ridotta, riduci] = useState(false);
  const [punto, indica] = useState<Punto>();
  const [attesa, attendi] = useState(true);
  const [testo, mostra] = useState(false);
  const [tentativo, riprova] = useState(0);
  const freccia = useRef<HTMLDivElement>(null);
  const da = useRef<Punto | undefined>(undefined);
  useEffect(() => {
    if (!punto) return;
    const origine = da.current;
    da.current = punto;
    if (!origine || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
    const dx = origine.x + origine.w - punto.x - punto.w;
    const dy = origine.y + origine.h - punto.y - punto.h;
    freccia.current?.animate?.([{ transform: "translate(" + dx + "px," + dy + "px)" }, { transform: "none" }],
      { duration: 370, easing: "cubic-bezier(.2,.8,.25,1)" });
  }, [punto]);
  const pannello = useRef<HTMLElement>(null);
  useEffect(() => {
    const t = window.setTimeout(() => pannello.current?.focus({ preventScroll: true }), 350);
    return () => clearTimeout(t);
  }, []);
  // Mantiene la guida nel perimetro di focus del dialogo, senza intercettare
  // i clic destinati all'applicazione o chiudere la finestra sottostante.
  const [dialogo, ospita] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const sincronizza = () => {
      const aperti = document.querySelectorAll<HTMLElement>('[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]');
      ospita(aperti.item(aperti.length - 1) ?? null);
    };
    const observer = new MutationObserver(sincronizza);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-state"] });
    sincronizza();
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const el = pannello.current;
    if (!dialogo || !el?.showPopover || !el.isConnected) return;
    el.setAttribute("popover", "manual");
    el.showPopover();
    return () => { if (el.isConnected && el.matches(":popover-open")) el.hidePopover(); };
  }, [dialogo]);
  const qui = pathname === guida.percorso;
  const [primaScelta, setPrimaScelta] = useState(false);
  const fine = indice === guida.passi.length;
  const id = ancore[guida.numero]?.[indice];
  const attiva = permesso && qui && !ridotta && !testo && !fine;
  const fase = [indice, attiva, tentativo].join("-");
  const [precedente, aggiorna] = useState(fase);
  if (fase !== precedente) {
    aggiorna(fase);
    attendi(true);
    indica(undefined);
  }
  useEffect(() => {
    if (!permesso) chiudi();
  }, [permesso, chiudi]);
  useEffect(() => {
    function esc(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector('[role="dialog"][data-state="open"]')) chiudi();
    }
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [chiudi]);
  useEffect(() => {
    if (attiva) metriche?.registra("passoLetto");
  }, [attiva, indice, metriche]);
  useEffect(() => {

    if (!attiva || !id || !/^[a-zA-Z0-9_-]+$/.test(id)) return;
    let scorso = false, osservata = false;
    let attuale: HTMLElement | undefined;
    function controlla() {
      if (guida.numero === 360) {
        const domanda = document.querySelector<HTMLElement>('[data-guide-id="fatt-prima-scelta"]');
        setPrimaScelta(!!domanda?.getClientRects().length && !domanda.closest('[hidden],[inert],[aria-hidden="true"]'));
      }
      const elementi = Array.from(document.querySelectorAll<HTMLElement>('[data-guide-id="' + id + '"]'))
        .filter(el => el.getClientRects().length && !el.closest('[hidden],[inert],[aria-hidden="true"]'));
      attuale = undefined;
      if (elementi.length !== 1) return indica(undefined);
      const el = elementi[0];
      if (!scorso) {
        scorso = true;
        el.scrollIntoView?.({ block: "center", inline: "nearest", behavior: "instant" });
      }
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (pannello.current) {
        pannello.current.style.top = cy > innerHeight / 2 ? "12px" : "auto";
        pannello.current.style.bottom = cy > innerHeight / 2 ? "auto" : "12px";
      }
      const sopra = document.elementFromPoint?.(cx, cy);
      if (!sopra || !el.contains(sopra) || getComputedStyle(el).visibility !== "visible") return indica(undefined);
      attuale = el;
      const p = { x: r.left, y: r.top, w: r.width, h: r.height };
      indica(prev => prev && prev.x === p.x && prev.y === p.y && prev.w === p.w && prev.h === p.h ? prev : p);
    }
    function osserva(event: Event) {
      if (!attuale || osservata || !(event.target instanceof Node) || !attuale.contains(event.target)) return;
      if (event.type === "click" && event.target instanceof HTMLInputElement && event.target.type !== "checkbox") return;
      osservata = true;
      metriche?.registra("azioneOsservata");
      // Segui solo i cambi di scheda effettuati dalla persona.
      if (event.type === "click" && attuale.matches('a[href^="#"],[role="tab"]') && indice + 1 < guida.passi.length) {
        vai(indice + 1);
      }
    }
    const timer = window.setTimeout(() => attendi(false), 2200);
    const loop = window.setInterval(controlla, 250);
    document.addEventListener("click", osserva, true);
    document.addEventListener("change", osserva, true);
    window.addEventListener("scroll", controlla, true);
    window.addEventListener("resize", controlla);
    const primo = window.requestAnimationFrame(controlla);
    return () => {
      window.cancelAnimationFrame(primo);
      clearTimeout(timer);
      clearInterval(loop);
      window.removeEventListener("scroll", controlla, true);
      window.removeEventListener("resize", controlla);
      document.removeEventListener("click", osserva, true);
      document.removeEventListener("change", osserva, true);
    };
  }, [id, attiva, indice, tentativo, metriche, guida.numero, guida.passi.length]);

  if (!permesso) return null;
  const bottone = "rounded-md border px-3 py-2 hover:bg-muted";
  return <>
    {createPortal(<>
    {attiva && punto && <div aria-hidden className="pointer-events-none fixed z-[100] rounded-md ring-4 ring-orange-500"
      style={{ left: punto.x, top: punto.y, width: punto.w, height: punto.h }}>
      <div ref={freccia} className="absolute -bottom-5 right-0"><MousePointer2 size={32} className="fill-slate-950 text-white drop-shadow-lg" /></div>
    </div>}
    </>, document.body)}
    {createPortal(<aside tabIndex={-1} ref={pannello} aria-label="Guida passo per passo" className="pointer-events-auto fixed bottom-3 left-auto right-3 top-auto z-[101] m-0 max-h-[45dvh] w-[min(24rem,94vw)] overflow-auto rounded-xl border bg-background p-4 text-sm text-foreground shadow-xl">
      <div className="flex items-center justify-between gap-2">
        <strong>{guida.titolo}</strong>
        <button type="button" className={bottone} onClick={() => riduci(!ridotta)}>{ridotta ? "Riprendi" : "Riduci"}</button>
        <button type="button" onClick={chiudi}>Esci</button>
      </div>
      {!ridotta && <div className="mt-3 space-y-3">
        {!qui && <Link className="block underline" to={guida.percorso}>Torna alla pagina della guida</Link>}
        <div aria-live="polite">
          <small>{fine ? "Controllo finale" : "Passaggio " + (indice + 1) + " di " + guida.passi.length}</small>
          <p>{primaScelta && guida.numero === 360 && qui ? "Se vedi «Come fatturi?» senza una scelta già confermata, il sistema non è ancora impostato. Chiudi la guida senza scegliere un programma." : fine ? guida.verifica : guida.passi[indice]}</p>
        </div>
        {indice === 0 && <p className="rounded bg-muted p-2">{guida.attenzione}</p>}
        {attiva && id && !primaScelta && !punto && (attesa ? <p>Cerco il comando…</p> :
          <p>Comando non visibile. Controlla la scheda aperta e i tuoi permessi. <button className="underline" onClick={() => riprova(n => n + 1)}>Riprova</button></p>)}
        <button className="underline" onClick={() => mostra(!testo)}>{testo ? "Torna al passaggio" : "Leggi tutta la procedura"}</button>
        {testo && <><ol className="list-decimal space-y-2 pl-4">{guida.passi.map((s,i) => <li key={i}>{s}</li>)}</ol><p>{guida.verifica}</p></>}
        <div className="flex justify-between gap-2">
          <button type="button" className={bottone} disabled={!indice} onClick={() => vai(indice - 1)}>Indietro</button>
          <button type="button" disabled={!qui} className="rounded-md bg-primary px-3 py-2 text-primary-foreground" onClick={() => {
            if (!fine) { vai(indice + 1); mostra(false); }
            else { metriche?.registra("esitoConfermato"); chiudi(); }
          }}>{fine ? "Ho verificato il risultato" : "Avanti"}</button>
        </div>
      </div>}
    </aside>, dialogo ?? document.body)}
  </>;
}
