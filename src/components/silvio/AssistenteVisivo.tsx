import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import { posizioneGuida } from "@/lib/silvio/posizioneGuida";
import { SceltaPercorso } from "./SceltaPercorso";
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
  const [schermo, ridimensiona] = useState(() => ({width:innerWidth,height:innerHeight}));
  const [box, misura] = useState<DOMRect>();
  const [ascolto, ascolta] = useState(false);
  const [errore, avvisa] = useState("");
  const passo = passi?.[indice];
  const osservato = guidati && pagina === "/azienda/ordini/nuovo" ? passo?.[0] : undefined;
  useEffect(() => {
    if (osservato !== "cliente" && osservato !== "descrizione") return;
    const zona = bersaglio(osservato);
    if (!zona) return;
    const avanti = () => imposta(i => i === indice && passi?.[i+1] ? i+1 : i);
    if (osservato === "cliente") {
      const observer = new MutationObserver(records => {
        if (records.some(r => r.oldValue === "no") && zona.getAttribute("data-silvio-pronto") === "si") avanti();
      });
      observer.observe(zona, {attributeFilter: ["data-silvio-pronto"], attributeOldValue: true});
      return () => observer.disconnect();
    }
    const campo = zona.querySelector("textarea");
    if (!campo) return;
    const prima = campo.value;
    const verifica = (e: FocusEvent) => {
      if (e.relatedTarget instanceof Element && e.relatedTarget.closest("button")) return;
      if (campo.value !== prima && campo.value.trim() && campo.validity.valid) avanti();
    };
    campo.addEventListener("blur", verifica);
    return () => campo.removeEventListener("blur", verifica);
  }, [osservato, indice, passi]);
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
      ridimensiona(v => v.width === innerWidth && v.height === innerHeight ? v : {width:innerWidth,height:innerHeight});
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
    window.addEventListener("resize", aggiorna);
    document.addEventListener("scroll", aggiorna, true);
    return () => {
      attivo = false;
      window.clearInterval(timer);
      document.removeEventListener("keydown", esci);
      window.removeEventListener("resize", aggiorna);
      document.removeEventListener("scroll", aggiorna, true);
    };
  }, [passo]);
  useEffect(() => {
    if (passo?.[0] === "scheda" && typeof passo[2] === "object") {
      const el = passo[2];
      const osserva = new MutationObserver(() => {
        if (el.getAttribute("aria-selected") === "true") vai(-2);
      });
      osserva.observe(el, { attributes: true, attributeFilter: ["aria-selected"] });
      return () => osserva.disconnect();
    }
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
  function trova(): PassoVisivo[] {
    const schede = [
      ["costi", "Apri Costi e Fatture Fornitori per controllare le spese della commessa."],
      ["articoli", "Apri Articoli e Materiali per gestire prodotti e acquisti."],
      ["cantiere", "Apri Cantiere per verificare lavorazioni e squadra."],
      ["finanza", "Apri Economia, Pagamenti e SAL per controllare incassi e avanzamento."],
      ["panoramica", "Apri Panoramica per confrontare costi e margini."],
    ];
    const scelte: PassoVisivo[] = [];
    for (const [id, frase] of schede) {
      const el = document.querySelector<HTMLElement>(`[data-guida-scheda="${id}"]`);
      if (el && utilizzabile(el) && el.getAttribute("aria-selected") !== "true") scelte.push(["scheda", frase, el]);
    }
    if (scelte.length) return scelte;
    return controlliPagina(percorso, percorso && ordine[percorso.vista], riferimenti(pagina))
      .filter(([, , el]) => !el?.matches("h1,h2,[role=heading]"));
  }
  function avvia(trovati?: PassoVisivo[]) {
    misura(undefined);
    elenco(trovati);
    vai(0);
  }
  if (disponibile && !passo && !(offerta && indice === -1)) {
    const testata = sede && !confronto && !/\/sopralluoghi\/[^/]+\/firma\/?$|\/planimetrie\/[^/]+\/modifica\/?$/.test(pagina)
      ? sede : null;
    const avvio = <div data-silvio-ui data-silvio-navigazione={navigazione}
      className={testata ? "relative hidden md:flex" : "hidden md:flex fixed top-16 right-3 z-30 rounded-full bg-background"}>
      <SceltaPercorso titolo={percorso?.titolo} dedicato={dedicati?.[0]?.[0]} trova={trova}
        avvia={avvia} guide={guide} risorse={risorse} />
    </div>;
    return testata ? createPortal(avvio, testata) : avvio;
  }
  if (offerta && indice === -1) return <aside className="hidden md:block fixed bottom-3 left-3 z-40 rounded-lg border bg-background p-3 shadow-lg">
    <button type="button" className="underline" onClick={() => vai(0)}>Serve aiuto con i campi?</button>
    <button type="button" className="ml-3" onClick={() => vai(-2)}>Ignora</button>
  </aside>;
  if (!passi || !passo) return null;
  const {scheda,freccia} = posizioneGuida(box, schermo.width, schermo.height, spazioPiede);
  const evidenzia = box && !finestra && box.bottom > 0 && box.top < schermo.height && box.left < schermo.width && box.right > 0;
  const automatico = osservato === "cliente" || osservato === "descrizione" || premi;
  const contenuto = <>
    {evidenzia && <div aria-hidden data-silvio-luce className="pointer-events-none fixed z-[60] rounded-xl" style={{
      top: box.top-6, left: box.left-6, width: box.width+12, height: box.height+12,
      boxShadow: "0 0 0 3px #ff8529, 0 0 0 6px #ffffff90, 0 0 0 150vmax rgba(12,30,54,.40)",
    }} />}
    {freccia && !finestra && <span aria-hidden className="pointer-events-none fixed z-[72] size-4 rotate-45 bg-background" style={freccia} />}
    <aside data-silvio-ui aria-label="Silvio passo per passo" className={`${finestra ? "absolute right-3 z-50 max-h-[40%] w-[min(22rem,85%)]" : "fixed z-[71]"} overflow-auto rounded-2xl bg-background p-4 text-sm text-foreground shadow-2xl`}
      style={finestra ? (box && box.top > innerHeight / 2 ? { top: 56 } : { bottom: 72 }) : scheda}>
      <div className="flex items-center gap-2.5">
        <img alt="" src="/silvio-tondo.webp" className="size-10 shrink-0 rounded-full bg-orange-50 object-contain p-1" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-bold tracking-tight">{pagina === "/azienda/ordini/nuovo" ? "Nuova commessa" : percorso?.titolo || "Guida con Silvio"}</h2>
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><span>Silvio</span>·<span>Passo {indice+1} di {passi.length}</span></div>
        </div>
        <button type="button" aria-label="Chiudi" title="Chiudi la guida" className="grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-muted" onClick={()=>vai(-2)}><X aria-hidden className="size-5"/></button>
      </div>
      <div aria-hidden className="my-3 flex gap-1">{passi.map((_, n) =>
        <span key={n} className={`h-1 flex-1 rounded-full motion-safe:transition-colors ${n<=indice?"bg-orange-500":"bg-muted"}`} />)}</div>
      <p role="status" aria-live="polite" className="text-[15px] leading-relaxed"><span className="sr-only">{indice+1}/{passi.length} · </span>{box || guidati ? passo[1] : "Controllo non visibile o non disponibile."}</p>
      {box && automatico && <p className="mt-2 text-xs font-medium text-muted-foreground">
        {osservato==="cliente" ? "Dopo la scelta passo all’indirizzo." : osservato==="descrizione" ? "Quando esci dal campo passo agli importi." : "Premi il comando evidenziato per continuare."}
      </p>}
      {guidati && !box && <p className="text-xs text-muted-foreground">Questo controllo ora non si vede: completa il passo precedente.</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2 pb-3 font-semibold">
        {guide && <span onClick={() => vai(-2)}>{guide}</span>}
        {indice > 0 && <button type="button" className="flex min-h-10 items-center gap-1 rounded-lg px-2 hover:bg-muted" onClick={() => vai(indice-1)}><ArrowLeft aria-hidden className="size-4"/>Indietro</button>}
        <button type="button" className="ml-auto flex min-h-10 items-center gap-2 rounded-xl bg-[#183c65] px-4 py-2 text-white hover:bg-[#102d4f]" onClick={() => vai(passi[indice+1] ? indice+1 : -2)}>{passi[indice+1] ? <>Avanti<ArrowRight aria-hidden className="size-4" /></> : <>Fine<Check aria-hidden className="size-4" /></>}</button>
      </div>
      {(Riconosci || window.speechSynthesis) && <details className="border-t pt-2">
        <summary className="cursor-pointer text-xs text-muted-foreground">Lettura e comandi vocali</summary>
        {box && window.speechSynthesis && <button type="button" onClick={() => {
          const frase = new SpeechSynthesisUtterance(passo[1]);
          frase.lang = "it-IT";
          window.speechSynthesis.speak(frase);
        }}>Leggi</button>}
      {Riconosci && <><p className="text-xs">Il browser può elaborare la voce online. Di’ solo avanti, indietro o chiudi.</p>
        <button type="button" className="py-2 underline" onClick={() => {
          avvisa("");
          ascolta(!ascolto);
        }}>{ascolto ? "Ferma ascolto" : "Ascolta un comando"}</button></>}
      </details>}
      <CorrezioniPagina />
      <p role="status">{errore}</p>
    </aside>
  </>;
  return createPortal(contenuto, finestra?.isConnected ? finestra : document.body);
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
