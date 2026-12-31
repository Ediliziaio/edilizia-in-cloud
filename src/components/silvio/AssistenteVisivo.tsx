import { MousePointer2 } from "lucide-react";
import { campiDaCorreggere } from "@/lib/silvio/contestoVisivo";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import { ordine, percorsoModulo, riferimenti } from "@/lib/silvio/percorsiModuli";
import { controlliPagina, utilizzabile, type PassoVisivo } from "@/lib/silvio/controlliPagina";
import { passiGuidati, type PassoGuidato } from "@/lib/silvio/passiGuidati";
import { bersaglio } from "@/lib/silvio/bersaglio";
import { useEffect, useState } from "react";

// Il piede del preventivatore può arrivare dopo il caricamento della pagina
// e crescere quando compare un avviso. Non coprire i comandi o l’avviso.
function useSpazioPiede(attivo: boolean) {
  const [spazio, imposta] = useState(0);
  useEffect(() => {
    if (!attivo || typeof ResizeObserver === "undefined") return;
    let piede: HTMLElement | null = null;
    const misura = () => {
      const r = piede?.getBoundingClientRect();
      imposta(r && r.height > 0 && r.bottom > 0 && r.top < innerHeight
        ? Math.min(innerHeight * 0.6, Math.ceil(innerHeight - r.top) + 12) : 0);
    };
    const dimensioni = new ResizeObserver(misura);
    const collega = () => {
      const trovato = document.querySelector<HTMLElement>('[data-ui="piede-preventivatore"]');
      if (trovato === piede) return;
      dimensioni.disconnect();
      piede = trovato;
      if (piede) dimensioni.observe(piede);
      misura();
    };
    const modifiche = new MutationObserver(cambi => {
      if (piede?.isConnected) return;
      if (piede || cambi.some(c => c.addedNodes.length)) collega();
    });
    collega();
    modifiche.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", misura);
    return () => {
      modifiche.disconnect();
      dimensioni.disconnect();
      window.removeEventListener("resize", misura);
    };
  }, [attivo]);
  return attivo ? spazio : 0;
}

// Il confronto è una pagina in dialogo. Solo questi due riferimenti statici
// sono ammessi, mai i comandi che approvano o modificano il documento.
const passiConfronto: readonly PassoGuidato[] = [
  ["titolo-confronto", "Controlla se stai confrontando un ordine o una richiesta di offerta."],
  ["riferimento-confronto", "Verifica il riferimento del fornitore prima di esaminare le differenze."],
];

type Ascolto = {
  lang: string; start(): void; abort(): void;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void; onerror: () => void;
};
type Voce = new () => Ascolto;
// Il disegno a schermo intero ha un proprio contesto di sovrapposizione.
// Ospita il cursore dentro l’editor, lasciando i dialoghi in primo piano.
export function AssistenteVisivo(props: PropsVisivo) {
  const [editor, impostaEditor] = useState<HTMLElement | null>(null);
  const sede = /^\/azienda\/controllo-documento\/[^/]+\/?$/.test(props.pagina) ? "confronto"
    : /^\/azienda\/planimetrie\/[^/]+\/modifica\/?$/.test(props.pagina) ? "planimetria"
    : /^\/azienda\/sopralluoghi\/[^/]+\/firma\/?$/.test(props.pagina) ? "firma" : null;
  useEffect(() => {
    if (!sede) return;
    const aggiorna = () => impostaEditor(document.querySelector<HTMLElement>(`[data-silvio-editor="${sede}"]`));
    const osservatore = new MutationObserver(aggiorna);
    osservatore.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-silvio-editor"] });
    aggiorna();
    return () => osservatore.disconnect();
  }, [sede]);
  const contenuto = <ControlliVisivi {...props} confronto={sede === "confronto" && !!editor?.isConnected} />;
  return sede && editor?.isConnected && editor.dataset.silvioEditor === sede ? createPortal(contenuto, editor) : contenuto;
}

// La guida premuta in una pagina riparte in quella che si apre.
const CONTINUA = "silvio-continua";
function daContinuare() {
  const quando = Number(sessionStorage.getItem(CONTINUA));
  return quando > 0 && Date.now() - quando < 15000;
}

type PropsVisivo = { confronto?: boolean; testata?: HTMLElement | null; risorse?: ReactNode; navigazione?: string; guide?: ReactNode; pagina: string; ricerca?: string; avvio?: number; disponibile?: boolean };

function ControlliVisivi({ confronto, testata: sede, risorse, pagina, avvio, disponibile, ricerca, guide, navigazione }: PropsVisivo) {
  const spazioPiede = useSpazioPiede(!!disponibile && (pagina.startsWith("/azienda/") || pagina.startsWith("/admin/marketing/preventivi/")));
  const [locali, elenco] = useState<PassoVisivo[]>();
  const percorso = percorsoModulo(pagina, ricerca);
  const dedicati = confronto ? passiConfronto : passiGuidati(pagina, ricerca);
  const guidati = locali || confronto ? undefined : dedicati;
  const passi: readonly (readonly [string, string, (HTMLElement | "premi")?])[] | undefined = locali ?? dedicati;
  const [indice, imposta] = useState(() => (avvio && Math.abs(Date.now()-avvio)<10000) || (!confronto && dedicati && daContinuare()) ? 0 : -1);
  // «documenti/nuovo» è di passaggio: crea la bozza e si sposta subito al suo indirizzo, dove la guida deve ancora riprendere.
  useEffect(() => { if (!/\/documenti\/nuovo\/?$/.test(pagina)) sessionStorage.removeItem(CONTINUA); }, [pagina]);
  const [offerta, proponi] = useState(false);
  useEffect(() => {
    if (!passi || indice !== -1 || avvio || offerta) return;
    let ultimo = 0;
    const invalido = (e: Event) => {
      if (!(e.target instanceof HTMLElement) || !e.target.closest("[data-silvio-passo]")) return;
      const ora = Date.now();
      if (ora-ultimo < 1200) return;
      if (ora-ultimo < 60000) proponi(true);
      ultimo = ora;
    };
    document.addEventListener("invalid", invalido, true);
    return () => document.removeEventListener("invalid", invalido, true);
  }, [avvio, indice, passi, offerta]);
  const [box, misura] = useState<DOMRect>();
  const [ascolto, ascolta] = useState(false);
  const [errore, avvisa] = useState("");
  const passo = passi?.[indice];
  const premi = !!guidati && passo?.[2] === "premi";
  const [finestra, ospita] = useState<HTMLElement | null>(null);
  const browser = window as Window & { SpeechRecognition?: Voce; webkitSpeechRecognition?: Voce };
  const Riconosci = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  useEffect(() => {
    if (!passo) return;
    let attivo = true;
    let centrato = false;
    const aggiorna = () => {
      if (!attivo) return;
      const proprio = typeof passo[2] === "object" ? passo[2] : undefined;
      const el = proprio ? (utilizzabile(proprio) ? proprio : undefined) : bersaglio(passo[0]);
      // Con una finestra aperta il resto della pagina non si può premere: la guida ci entra.
      ospita(el?.closest<HTMLElement>('[role=dialog]') ?? document.querySelector<HTMLElement>('[role=dialog][data-state=open]'));
      if (el && !centrato) {
        centrato = true;
        el.scrollIntoView?.({ block: "center", behavior: "instant" });
      }
      const r = el?.getBoundingClientRect();
      misura(old => old?.x === r?.x && old?.y === r?.y && old?.width === r?.width && old?.height === r?.height ? old : r);
    };
    const esci = (e: KeyboardEvent) => { if (e.key === "Escape") vai(-2); };
    aggiorna();
    const timer = window.setInterval(aggiorna, 250);
    document.addEventListener("keydown", esci);
    document.addEventListener("scroll", aggiorna, true);
    return () => {
      attivo = false;
      window.clearInterval(timer);
      document.removeEventListener("keydown", esci);
      document.removeEventListener("scroll", aggiorna, true);
    };
  }, [passo]);
  useEffect(() => {
    if (!premi || !passo) return;
    const premuto = (e: Event) => {
      const el = bersaglio(passo[0]);
      if (!el || !(e.target instanceof Node) || !el.contains(e.target)) return;
      sessionStorage.setItem(CONTINUA, String(Date.now()));
      // Dopo il comando vero: se si resta qui si passa al passo successivo.
      window.setTimeout(() => imposta(i => passi?.[i + 1] ? i + 1 : -1), 0);
    };
    // pointerdown: i menu si aprono alla pressione, prima del clic.
    const evento = passo[0] === "nuovo-documento" ? "pointerdown" : "click";
    document.addEventListener(evento, premuto, true);
    return () => document.removeEventListener(evento, premuto, true);
  }, [premi, passo, passi]);
  // Dentro una finestra le coordinate dello schermo non valgono: si contorna il controllo.
  useEffect(() => {
    if (!finestra || !passo) return;
    const el = bersaglio(passo[0]);
    if (!el || !finestra.contains(el)) return;
    el.setAttribute("data-silvio-evidenziato", "");
    return () => el.removeAttribute("data-silvio-evidenziato");
  }, [finestra, passo, box]);
  function vai(numero: number) {
    ascolta(false);
    avvisa("");
    if (numero < 0) elenco(undefined);
    imposta(numero);
  }
  useEffect(() => {
    if (!ascolto || !passo || !Riconosci) return;
    let microfono: Ascolto;
    try { microfono = new Riconosci(); } catch {
      const t = setTimeout(() => { avvisa("Microfono non disponibile."); ascolta(false); },0);
      return () => clearTimeout(t);
    }
    let attivo = true;
    microfono.lang = "it-IT";
    microfono.onresult = e => {
      if (!attivo) return;
      const parola = e.results[0]?.[0]?.transcript.trim().toLowerCase().replace(/[.!?]$/, "");
      if (parola === "avanti" && passi?.[indice+1]) vai(indice+1);
      else if (parola === "indietro" && indice > 0) vai(indice-1);
      else if (parola === "chiudi") vai(-2);
      else avvisa("Comando non disponibile.");
      ascolta(false);
    };
    microfono.onend = () => { if (attivo) ascolta(false); };
    microfono.onerror = () => { if (attivo) { avvisa("Ascolto interrotto."); ascolta(false); } };
    try { microfono.start(); } catch { queueMicrotask(() => microfono.onerror()); }
    return () => { attivo = false; microfono.abort(); };
  }, [ascolto, passo, indice, passi, Riconosci]);
  function avvia() {
    const trovati = dedicati ? [] : controlliPagina(percorso, percorso && ordine[percorso.vista], riferimenti(pagina));
    misura(undefined);
    elenco(dedicati ? undefined : [...trovati]);
    vai(0);
  }
  if (disponibile && !passo && !(offerta && indice === -1)) {
    const testata = sede && !confronto && !/\/sopralluoghi\/[^/]+\/firma\/?$|\/planimetrie\/[^/]+\/modifica\/?$/.test(pagina)
      ? sede : null;
    const avvio = <div data-silvio-ui data-silvio-navigazione={navigazione}
      className={testata ? "relative hidden md:flex" : "hidden md:flex fixed top-16 right-3 z-30 rounded-full bg-background"}>
      <button type="button" data-silvio-avvio="" title={indice === 0 ? "Riprova" : "Mostrami dove"}
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
        onClick={avvia}>
        <MousePointer2 className="size-4" aria-hidden />
        <span className="sr-only">{indice === 0 ? "Riprova" : "Mostrami dove"}</span>
      </button>
      {indice === 0 && <div className="absolute right-0 top-full z-40 mt-1 w-56 rounded-lg border bg-background p-3 text-sm shadow">
        <p role="status">Nessun controllo disponibile in questa vista.</p>
        <button type="button" className="mt-2 underline" onClick={() => vai(-2)}>Chiudi</button>
      </div>}
    </div>;
    return testata ? createPortal(avvio, testata) : avvio;
  }
  if (offerta && indice === -1) return <aside className="hidden md:block fixed bottom-3 left-3 z-40 rounded-lg border bg-background p-3 shadow-lg">
    <button type="button" className="underline" onClick={() => vai(0)}>Serve aiuto con i campi?</button>
    <button type="button" className="ml-3" onClick={() => vai(-2)}>Ignora</button>
  </aside>;
  if (!passi || !passo) return null;
  const contenuto = <>
    {box && !finestra && <div aria-hidden className="pointer-events-none fixed z-[60] rounded-md ring-4 ring-blue-600" style={{
      top: box.top, left: box.left, width: box.width, height: box.height,
    }}><span className="absolute -top-5 left-2 text-xl text-blue-700">▼</span></div>}
    <aside data-silvio-ui aria-label="Silvio passo per passo" className={`${finestra ? "absolute right-3 z-50 max-h-[40%] w-[min(20rem,85%)]" : "fixed left-3 z-40 max-h-[45dvh] w-[min(22rem,92vw)]"} overflow-auto rounded-xl border bg-background p-3 text-sm shadow-lg`}
      style={box && box.top > innerHeight / 2 ? { top: finestra ? 56 : 12 } : { bottom: finestra ? 72 : Math.max(12, spazioPiede) }}>
      {percorso && <h2 className="mb-1 text-xs font-semibold text-muted-foreground">{percorso.titolo}</h2>}
      <p role="status">{indice+1}/{passi.length} · {box || guidati ? passo[1] : "Controllo non visibile o non disponibile."}</p>
      {guidati && !box && <p className="text-xs text-muted-foreground">Questo controllo ora non si vede: completa il passo precedente.</p>}
      <div className="flex flex-wrap gap-3 py-2 font-semibold">
        {guide && <span onClick={() => vai(-2)}>{guide}</span>}
        {locali && <button type="button" onClick={avvia}>Aggiorna</button>}
        {indice > 0 && <button type="button" onClick={() => vai(indice-1)}>Indietro</button>}
        {passi[indice+1] && <button type="button" onClick={() => vai(indice+1)}>Avanti</button>}
        {box && window.speechSynthesis && <button type="button" onClick={() => {
          const frase = new SpeechSynthesisUtterance(passo[1]);
          frase.lang = "it-IT";
          window.speechSynthesis.speak(frase);
        }}>Leggi</button>}
        <button type="button" onClick={() => vai(-2)}>Chiudi</button>
      </div>
      {Riconosci && <><p className="text-xs">Il browser può elaborare la voce online. Di’ solo avanti, indietro o chiudi.</p>
        <button type="button" className="py-2 underline" onClick={() => {
          avvisa("");
          ascolta(!ascolto);
        }}>{ascolto ? "Ferma ascolto" : "Ascolta un comando"}</button></>}
      <CorrezioniPagina />
      {risorse}
      <p role="status">{errore}</p>
    </aside>
  </>;
  return finestra?.isConnected ? createPortal(contenuto, finestra) : contenuto;
}

function CorrezioniPagina() {
  const [numero, aggiorna] = useState(0);
  useEffect(() => {
    const conta = () => aggiorna(campiDaCorreggere().length);
    const osservatore = new MutationObserver(conta);
    osservatore.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-invalid", "hidden", "disabled"] });
    document.addEventListener("change", conta, true);
    conta();
    return () => { osservatore.disconnect(); document.removeEventListener("change", conta, true); };
  }, []);
  if (!numero) return null;
  return <button type="button" className="my-2 block rounded border p-2 text-left font-medium" onClick={() => {
    const campo = campiDaCorreggere()[0];
    if (!campo) { aggiorna(0); return; }
    campo.scrollIntoView({ block: "center" });
    campo.focus({ preventScroll: true });
  }}>Vai al primo campo da correggere ({numero})</button>;
}
