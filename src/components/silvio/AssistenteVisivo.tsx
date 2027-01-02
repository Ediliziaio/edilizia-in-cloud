import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import { areaLuce, posizioneGuida } from "@/lib/silvio/posizioneGuida";
import { LuceGuida } from "./LuceGuida";
import { SceltaPercorso } from "./SceltaPercorso";
import { campiDaCorreggere } from "@/lib/silvio/contestoVisivo";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import { ordine, percorsoModulo, riferimenti } from "@/lib/silvio/percorsiModuli";
import { suggerimentoVista } from "@/lib/silvio/visteBrevi";
import { controlliPagina, utilizzabile, type PassoVisivo } from "@/lib/silvio/controlliPagina";
import { passiGuidati, type PassoGuidato } from "@/lib/silvio/passiGuidati";
import { bersaglio } from "@/lib/silvio/bersaglio";
import { useCallback, useEffect, useMemo, useState } from "react";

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
  const sede = /^\/campo\/lavoro\/[^/]+\/(rapportino|rapporto-fine-lavori)\/?$/.test(props.pagina) ? "rapportino"
    : /^\/azienda\/controllo-documento\/[^/]+\/?$/.test(props.pagina) ? "confronto"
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
  if (sede === "rapportino") return <ControlliVisivi {...props}
    testata={editor?.isConnected && editor.dataset.silvioEditor === sede ? editor : props.testata} />;
  const contenuto = <ControlliVisivi {...props} confronto={sede === "confronto" && !!editor?.isConnected} />;
  return sede && editor?.isConnected && editor.dataset.silvioEditor === sede ? createPortal(contenuto, editor) : contenuto;
}

// La guida premuta in una pagina riparte in quella che si apre.
const CONTINUA = "silvio-continua";
function daContinuare() {
  const quando = Number(sessionStorage.getItem(CONTINUA));
  return quando > 0 && Date.now() - quando < 15000;
}

type PropsVisivo = { daGuida?: boolean; confronto?: boolean; testata?: HTMLElement | null; risorse?: ReactNode; navigazione?: string; guide?: ReactNode; pagina: string; ricerca?: string; avvio?: number; disponibile?: boolean };

function ControlliVisivi({ daGuida, confronto, testata: sede, risorse, pagina, avvio, disponibile, ricerca, guide, navigazione }: PropsVisivo) {
  const spazioPiede = useSpazioPiede(!!disponibile && (pagina.startsWith("/azienda/") || pagina.startsWith("/admin/marketing/preventivi/")));
  const [locali, elenco] = useState<PassoVisivo[]>();
  const percorso = useMemo(() => percorsoModulo(pagina, ricerca), [pagina, ricerca]);
  const dedicati = confronto ? passiConfronto : passiGuidati(pagina, ricerca);
  const guidati = locali || confronto ? undefined : dedicati;
  const passi: readonly (readonly [string, string, (HTMLElement | "premi")?])[] | undefined = locali ?? dedicati;
  const trova = useCallback((): PassoVisivo[] => {
    if (confronto) return [];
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
    const comandi = controlliPagina(percorso, percorso && ordine[percorso.vista], riferimenti(pagina), suggerimentoVista(pagina), pagina);
    if (scelte.length) return [...scelte, ...comandi.filter(([, , el]) => !el?.closest("[role=tablist],[data-guida-scheda]"))];
    return comandi;
  }, [pagina, percorso, confronto]);
  const [indice, imposta] = useState(() => (avvio && Math.abs(Date.now()-avvio)<10000) || (!confronto && dedicati && daContinuare()) ? 0 : -1);
  // «documenti/nuovo» è di passaggio: crea la bozza e si sposta subito al suo indirizzo, dove la guida deve ancora riprendere.
  useEffect(() => { if (!/\/documenti\/nuovo\/?$/.test(pagina)) sessionStorage.removeItem(CONTINUA); }, [pagina]);
  const [schermo, ridimensiona] = useState(() => ({width:innerWidth,height:innerHeight}));
  const [box, misura] = useState<DOMRect>();
  const [ascolto, ascolta] = useState(false);
  const [errore, avvisa] = useState("");
  const passo = passi?.[indice];
  const vai = useCallback((numero: number) => {
    if (numero === indice + 1 && passo?.[0] === "nuovo-documento" && !bersaglio("nuova-fattura")) return;
    if (numero < 0 && passo?.[0] === "nuova-fattura") sessionStorage.removeItem(CONTINUA);
    ascolta(false);
    avvisa("");
    if (numero < 0) elenco(undefined);
    imposta(numero);
  }, [indice, passo]);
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
  const [sceltaAperta, sospendi] = useState(false);
  const [finestra, ospita] = useState<HTMLElement | null>(null);
  const browser = window as Window & { SpeechRecognition?: Voce; webkitSpeechRecognition?: Voce };
  const Riconosci = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  useEffect(() => {
    if (!passo) return;
    let attivo = true;
    let centrato: HTMLElement | undefined;
    const aggiorna = () => {
      if (!attivo) return;
      ridimensiona(v => v.width === innerWidth && v.height === innerHeight ? v : {width:innerWidth,height:innerHeight});
      const proprio = typeof passo[2] === "object" ? passo[2] : undefined;
      const el = proprio ? (utilizzabile(proprio) ? proprio : undefined) : bersaglio(passo[0]);
      if (passo[0] === "nuova-fattura" && !el && !document.querySelector('[role=menu][data-state=open]')) {
        // Il menu può richiudersi senza scelta. Non lasciare la guida su una voce sparita.
        imposta(i => i === indice ? Math.max(0, i - 1) : i);
        return;
      }
      if (proprio && !el && !document.querySelector('[role=dialog][aria-modal=true]')) {
        const nuovi = trova();
        const sostituto = nuovi.find(([tipo, frase]) => tipo === passo[0] && frase === passo[1]);
        if (sostituto) {
          elenco(precedenti => precedenti?.map(p => p === passo ? sostituto : p));
          return;
        }
      }
      // Con una finestra aperta il resto della pagina non si può premere: la guida ci entra.
      ospita(el?.closest<HTMLElement>('[role=dialog]') ?? document.querySelector<HTMLElement>('[role=dialog][data-state=open]'));
      if (el && centrato !== el) {
        centrato = el;
        el.scrollIntoView?.({ block: el.getBoundingClientRect().height > innerHeight * 0.55 ? "start" : "center", behavior: "instant" });
      }
      const r = el && areaLuce(el.getBoundingClientRect(), innerWidth, innerHeight);
      misura(old => old?.x === r?.x && old?.y === r?.y && old?.width === r?.width && old?.height === r?.height ? old : r);
    };
    // Il menu del campo ha la precedenza, soprattutto quando occupa lo schermo del telefono.
    const menuAperto = () => {
      const campo = typeof passo[2] === "object" ? passo[2] : bersaglio(passo[0]);
      const selettore = '[role="combobox"][aria-expanded="true"]';
      return !!(campo?.matches(selettore) || campo?.querySelector(selettore) ||
        document.querySelector('[role="listbox"][data-state="open"]'));
    };
    const aggiornaMenu = () => sospendi(menuAperto());
    const menu = new MutationObserver(aggiornaMenu);
    menu.observe(document.body, {subtree:true, childList:true, attributes:true, attributeFilter:["aria-expanded","data-state"]});
    aggiornaMenu();
    const esci = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !menuAperto()) vai(-2); };
    aggiorna();
    const timer = window.setInterval(aggiorna, 250);
    document.addEventListener("keydown", esci);
    window.addEventListener("resize", aggiorna);
    document.addEventListener("scroll", aggiorna, true);
    return () => {
      attivo = false;
      menu.disconnect();
      window.clearInterval(timer);
      document.removeEventListener("keydown", esci);
      window.removeEventListener("resize", aggiorna);
      document.removeEventListener("scroll", aggiorna, true);
    };
  }, [passo, trova, indice, vai]);
  useEffect(() => {
    if (passo?.[0] === "scheda" && typeof passo[2] === "object") {
      const el = passo[2];
      const osserva = new MutationObserver(() => {
        if (el.getAttribute("aria-selected") === "true") vai(passi?.[indice+1] ? indice+1 : -2);
      });
      osserva.observe(el, { attributes: true, attributeFilter: ["aria-selected"] });
      return () => osserva.disconnect();
    }
    // I menu nativi emettono change quando la scelta è confermata. Non osserviamo i valori.
    const filtro = passo?.[2];
    if (filtro instanceof HTMLSelectElement && passi?.[indice+1]) {
      const conferma = () => {
        if (filtro.validity.valid && filtro.getAttribute("aria-invalid") !== "true") {
          imposta(i => i === indice ? i+1 : i);
        }
      };
      filtro.addEventListener("change", conferma);
      return () => filtro.removeEventListener("change", conferma);
    }
    if (!premi || !passo) return;
    if (passo[0] === "nuovo-documento") {
      // Aspetta la voce realmente visibile, anche se il menu viene aperto da tastiera.
      const sincronizza = () => {
        if (bersaglio("nuova-fattura")) imposta(i => i === indice ? i + 1 : i);
      };
      const menu = new MutationObserver(sincronizza);
      menu.observe(document.body, {childList:true,subtree:true,attributes:true,attributeFilter:["data-state","aria-expanded"]});
      sincronizza();
      return () => menu.disconnect();
    }
    const premuto = (e: Event) => {
      const el = bersaglio(passo[0]);
      if (!el || !(e.target instanceof Node) || !el.contains(e.target)) return;
      sessionStorage.setItem(CONTINUA, String(Date.now()));
      // Dopo il comando vero: se si resta qui si passa al passo successivo.
      window.setTimeout(() => imposta(i => passi?.[i + 1] ? i + 1 : -1), 0);
    };
    document.addEventListener("click", premuto, true);
    return () => document.removeEventListener("click", premuto, true);
  }, [premi, passo, passi, indice, vai]);
  // Dentro una finestra le coordinate dello schermo non valgono: si contorna il controllo.
  useEffect(() => {
    if (!finestra || !passo) return;
    const el = bersaglio(passo[0]);
    if (!el || !finestra.contains(el)) return;
    el.setAttribute("data-silvio-evidenziato", "");
    return () => el.removeAttribute("data-silvio-evidenziato");
  }, [finestra, passo, box]);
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
  }, [ascolto, passo, indice, passi, Riconosci, vai]);
  // Una richiesta esplicita dalla guida può precedere il montaggio dei dati della pagina.
  const [attesa, attendi] = useState(!!daGuida);
  useEffect(() => {
    if (!attesa) return;
    let tentativi = 0;
    const timer = window.setInterval(() => {
      if (pagina === "/azienda/ordini/nuovo" && bersaglio("cliente")) {
        window.clearInterval(timer);
        attendi(false);
        imposta(0);
        return;
      }
      const elementi = trova();
      if (++tentativi < 24 && !elementi.some(([, , el]) => !el?.matches("h1,h2,[role=heading]"))) return;
      window.clearInterval(timer);
      attendi(false);
      if (elementi.length) {
        elenco(elementi);
        imposta(0);
      }
      else avvisa("Questa vista non ha comandi disponibili per il tour.");
    }, 250);
    return () => window.clearInterval(timer);
  }, [attesa, trova, pagina]);
  function avvia(trovati?: PassoVisivo[]) {
    attendi(false);
    misura(undefined);
    elenco(trovati);
    vai(0);
  }
  if (disponibile && !passo) {
    if (attesa || errore) return <aside data-silvio-ui className="fixed bottom-4 left-4 z-50 max-w-[90vw] rounded-xl border bg-background p-3 text-sm shadow-lg">
      <span role="status">{attesa ? "Cerco i comandi della pagina…" : errore}</span>
      <button type="button" className="ml-3 underline" onClick={()=>{ attendi(false); avvisa(""); }}>Chiudi</button>
    </aside>;
    const testata = sede && !confronto && !/\/sopralluoghi\/[^/]+\/firma\/?$|\/planimetrie\/[^/]+\/modifica\/?$/.test(pagina)
      ? sede : null;
    const avvio = <div data-silvio-ui data-silvio-navigazione={navigazione}
      className={testata ? "relative flex" : "flex fixed right-3 z-40 rounded-full bg-background shadow-sm max-md:bottom-[calc(5rem+env(safe-area-inset-bottom))] md:top-16"}>
      <SceltaPercorso titolo={percorso?.titolo} dedicato={dedicati?.[0]?.[0]} trova={trova}
        avvia={avvia} guide={guide} risorse={risorse} />
    </div>;
    return testata ? createPortal(avvio, testata) : avvio;
  }
  if (!passi || !passo || sceltaAperta) return null;
  const {scheda,freccia} = posizioneGuida(box, schermo.width, schermo.height, spazioPiede);
  const automatico = osservato === "cliente" || osservato === "descrizione" || premi;
  const filtroAutomatico = passo[2] instanceof HTMLSelectElement && !!passi[indice+1];
  const contenuto = <>
    {box && !finestra && <LuceGuida box={box} freccia={freccia}/>}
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
      {osservato && <h3 className="mb-1 text-[15px] font-semibold">{({
        cliente:"Cliente", cantiere:"Indirizzo del cantiere", descrizione:"Descrizione del lavoro",
        importo:"Importo e IVA", "pagamento-commessa":"Modalità di pagamento", "crea-commessa":"Controllo finale"
      } as Record<string,string>)[osservato]}</h3>}
      <p role="status" aria-live="polite" className="text-[15px] leading-relaxed"><span className="sr-only">{indice+1}/{passi.length} · </span>{box || guidati ? passo[1] : "Controllo non visibile o non disponibile."}</p>
      {box && filtroAutomatico && <p className="mt-2 text-xs text-muted-foreground">Dopo la scelta la guida prosegue.</p>}
      {box && automatico && <p className="mt-2 text-xs font-medium text-muted-foreground">
        {osservato==="cliente" ? "Dopo la scelta passo all’indirizzo." : osservato==="descrizione" ? "Quando esci dal campo passo agli importi." : "Premi il comando evidenziato per continuare."}
      </p>}
      {locali && !box && <button type="button" className="mt-2 text-sm underline" onClick={() => {
        const nuovi = trova();
        if (nuovi.length) avvia(nuovi);
        else vai(-2);
      }}>Rileggi questa pagina</button>}
      {guidati && !box && <p className="text-xs text-muted-foreground">Questo controllo ora non si vede: completa il passo precedente.</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2 pb-3 font-semibold">
        {guide && <span onClick={() => vai(-2)}>{guide}</span>}
        {indice > 0 && <button type="button" className="flex min-h-10 items-center gap-1 rounded-lg px-2 hover:bg-muted" onClick={() => vai(indice-1)}><ArrowLeft aria-hidden className="size-4"/>Indietro</button>}
        {passo[0] !== "nuovo-documento" && <button type="button" className="ml-auto flex min-h-10 items-center gap-2 rounded-xl bg-[#183c65] px-4 py-2 text-white hover:bg-[#102d4f]" onClick={() => vai(passi[indice+1] ? indice+1 : -2)}>{passi[indice+1] ? <>Avanti<ArrowRight aria-hidden className="size-4" /></> : <>Fine<Check aria-hidden className="size-4" /></>}</button>}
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
  if (finestra?.isConnected) return createPortal(contenuto, finestra);
  return confronto || /\/(?:planimetrie|sopralluoghi)\//.test(pagina) ? contenuto : createPortal(contenuto, document.body);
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
