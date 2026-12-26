import { LetturaAppunti } from "./LetturaAppunti";
import { evidenzia, useLetturaAppunti } from "./useLetturaAppunti";
import { ModelliAzienda } from "./ModelliAzienda";
import { useDroppable } from "@dnd-kit/core";
import { useImperativeHandle, type Ref } from "react";
import { InserisciNegliAppunti } from "./InserisciNegliAppunti";
import { Undo2, Redo2, Fullscreen, Shrink, CalendarMinus, ChevronDown, LockKeyhole, Mic, Users, Truck, HardHat, List, Copy, Maximize2, Minimize2, Check, NotebookPen, PanelsTopLeft } from "lucide-react";
import { ModelliNota } from "./ModelliNota";
import { RipetiNota, type OperazioniNota } from "./RipetiNota";
import { AnteprimaNota, Dettatura } from "./AnteprimaNota";
import { lazy, Suspense, useLayoutEffect, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { operativa } from "@/hooks/useModalitaProgrammazione";
import {
  spostaGiorno,
  type Giornata,
  type PersonaGiorno,
  type MezzoGiorno,
  type SquadraGiorno,
  type CommessaGiorno,
} from "@/lib/programmazione/giornata";
import { deltaNota } from "@/lib/programmazione/deltaNota";
const AliasNota = lazy(() => import("./AliasNota"));
const AudioNota = lazy(() => import("./AudioNota"));
type Nota = {
  testo: string;
  versione: number;
  conferma?: { nota: number; giornata: number; comando: boolean };
};
type Riga = { giorno: string; versione: number; estratto: string };
export interface Props {
  notte?:(i:Giornata["interventi"][number])=>void;
  inserimento?: Ref<(nome: string) => void>;
  oggi?: string;
  importaEccezioni?: () => void;
  richiesta?: { tipo: "scrivi" | "detta" };
  admin?: boolean;
  nascosti?: import("@/lib/programmazione/modalita").Pannello[];
  ripetizione?: OperazioniNota;
  fasi?: { id: string; orderId: string; nome: string }[];
  versioneGiornata?: number;
  ai?: boolean;
  alias?: string;
  abilitata?: boolean;
  company: string;
  utente: string;
  giornata: Giornata;
  modificabile: boolean;
  persone: PersonaGiorno[];
  mezzi: MezzoGiorno[];
  squadre: SquadraGiorno[];
  commesse: CommessaGiorno[];
  cambia: (
    fn: (g: Giornata) => Giornata,
    opzioni?: {
      conferma: { nota: number; comando: boolean; versione: number };
    },
  ) => void;
}
function nota<T = Nota>(
  company: string,
  giorno: string,
  params: Record<string, unknown> = {},
) {
  return operativa<T>("programmazione_nota", {
    p_company_id: company,
    p_giorno: giorno,
    ...params,
  });
}
const giornoLungo = (g: string) => new Date(`${g}T12:00:00`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

export default function BloccoNote(p: Props) {
  const {
    company,
    utente,
    giornata: { giorno },
  } = p;
  const key = ["appunti", company, utente, giorno];
  const q = useQuery({
    queryKey: key,
    queryFn: () => nota(company, giorno),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  if (q.isError && !q.data)
    return (
      <Button variant="outline" onClick={() => void q.refetch()}>
        Nota non disponibile · Riprova
      </Button>
    );
  if (!q.data) return <p role="status">Apro la nota…</p>;
  return (
    <Editor
      key={JSON.stringify(key)}
      {...p}
      abilitata={p.abilitata && !q.isError}
      iniziale={q.data}
      scope={JSON.stringify(key)}
    />
  );
}
function Editor(p: Props & { iniziale: Nota; scope: string }) {
  const {
    company,
    giornata: { giorno, interventi },
    modificabile,
    scope,
  } = p;
  const [testo, set] = useState(p.iniziale.testo);
  const [pendente, recupero] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(scope);
    } catch {
      return null;
    }
  });
  const ultimo = useRef(p.iniziale);
  const [versioneNota, versione] = useState(p.iniziale.versione);
  const valore = useRef(testo);
  const attivo = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [stato, status] = useState("Salvata");
  const [ricerca, cerca] = useState("");
  const [righe, mostra] = useState<Riga[]>([]);
  const [fonte, data] = useState(spostaGiorno(giorno, -1));
  const [audio, apriAudio] = useState(false);
  const [suggerisci, opzioni] = useState(true);
  const edit = useRef<HTMLTextAreaElement>(null);
  function evidenziaRiga(campo:HTMLTextAreaElement){
    const foglio=sfondo.current;
    if(!foglio)return;
    const misura=document.createElement("div");
    misura.className=foglio.className;
    misura.style.cssText="visibility:hidden;width:"+campo.clientWidth+"px";
    const segno=document.createElement("span");
    segno.textContent="\u200b";
    misura.append(campo.value.slice(0,campo.selectionStart),segno,campo.value.slice(campo.selectionStart));
    campo.parentElement?.append(misura);
    const y=12+28*Math.floor((segno.offsetTop-12)/28)-campo.scrollTop;
    misura.remove();
    foglio.style.background="linear-gradient(#fff7ed,#fff7ed) 0 "+y+"px / 100% 28px no-repeat";
  }
  const [cursore, posiziona] = useState<number | null>(null);
  const sfondo = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!edit.current || !sfondo.current) return;
    sfondo.current.scrollTop=edit.current.scrollTop;

  });
  useEffect(()=>{
    const campo=edit.current;
    if (!campo || typeof ResizeObserver==="undefined") return;
    const misura=new ResizeObserver(()=>{
      if(sfondo.current) sfondo.current.style.width=campo.clientWidth+"px";
    });
    misura.observe(campo);
    return ()=>misura.disconnect();
  },[]);
  const [pieno, schermo] = useState(false);
  const [copiando, copiaIeri] = useState(false);
  const {esito:lettura,inAttesa} = useLetturaAppunti(p.inserimento && !p.nascosti?.includes("suggerimenti") ? testo : "",p);
  const storia = useRef({prima:[] as string[], dopo:[] as string[], tempo:0});
  useEffect(()=>{
    if (!pieno) return;
    const prima=document.body.style.overflow;
    document.body.style.overflow="hidden";
    edit.current?.focus();
    return ()=>{document.body.style.overflow=prima;};
  },[pieno]);
  const [ampio, espandi] = useState(false);
  const [strumentiAperti, mostraStrumenti] = useState(false);
  const quaderno = useRef<HTMLDetailsElement>(null);
  const voce = useRef<HTMLDetailsElement>(null);
  const [voceAperta, mostraVoce] = useState(false);
  useEffect(() => {
    if (!p.richiesta) return;
    if (quaderno.current) quaderno.current.open = true;
    if (p.richiesta.tipo === "detta" && voce.current) {
      voce.current.open = true;
      voce.current.querySelector("summary")?.focus();
      voce.current.scrollIntoView?.({ block: "center" });
    } else {
      edit.current?.focus();
      edit.current?.scrollIntoView?.({ block: "center" });
    }
  }, [p.richiesta]);
  const salva = async () => {
    clearTimeout(timer.current);
    if (attivo.current || valore.current === ultimo.current.testo) return;
    attivo.current = true;
    status("Salvataggio…");
    try {
      const testo = valore.current;
      const delta = deltaNota(ultimo.current.testo, testo);
      ultimo.current = delta
        ? {
            ...(await operativa<Omit<Nota, "testo">>(
              "programmazione_delta_nota",
              {
                p_company_id: company,
                p_giorno: giorno,
                p_versione: ultimo.current.versione,
                ...delta,
              },
            )),
            testo,
          }
        : await nota(company, giorno, {
            p_testo: testo,
            p_versione: ultimo.current.versione,
          });
      versione(ultimo.current.versione);
      attivo.current = false;
      if (valore.current !== testo) {
        void salva();
        return;
      }
      try {
        if (sessionStorage.getItem(scope) === testo)
          sessionStorage.removeItem(scope);
      } catch {
        /* Storage non disponibile in questa sessione. */
      }
      status("Salvata");
    } catch (e) {
      attivo.current = false;
      status(
        (e as { code?: string }).code === "PT409"
          ? "Conflitto. Copia il testo e ricarica prima di unire le versioni."
          : "Salvataggio fallito. Riprova.",
      );
    }
  };
  const flush = useRef(salva);
  useEffect(() => {
    flush.current = salva;
  });
  useEffect(() => {
    const uscita = () => {
      void flush.current();
    };
    window.addEventListener("pagehide", uscita);
    window.addEventListener("online", uscita);
    return () => {
      window.removeEventListener("pagehide", uscita);
      window.removeEventListener("online", uscita);
      uscita();
    };
  }, []);
  function ripristina(avanti=false) {
    if (!modificabile) return;
    const h=storia.current;
    const t=(avanti?h.dopo:h.prima).pop();
    if(t===undefined) return;
    (avanti?h.prima:h.dopo).push(valore.current);
    h.tempo=0;
    scrivi(t,"storia");
    edit.current?.focus();
  }
  function scrivi(t: string, tipo:"storia"|"tasto"|"azione"="azione") {
    posiziona(null);
    if (!modificabile || t.length > 16000) {
      toast.error("Verifica i permessi e il limite di 16.000 caratteri.");
      return;
    }
    if (t===valore.current) return;
    const h=storia.current;
    if(tipo!=="storia") {
      const ora=Date.now();
      if(tipo!=="tasto" || ora-h.tempo>650) {
        h.prima.push(valore.current);
        if(h.prima.length>60) h.prima.shift();
      }
      h.tempo=tipo==="tasto"?ora:0;
      h.dopo=[];
    }
    set(t);
    valore.current = t;
    clearTimeout(timer.current);
    try {
      sessionStorage.setItem(scope, t);
    } catch {
      /* Storage non disponibile in questa sessione. */
    }
    if (!attivo.current && t === ultimo.current.testo) {
      status("Salvata");
      return;
    }
    status("Modifiche da salvare");
    timer.current = setTimeout(() => void salva(), 1100);
  }
  function inserisci(t: string) {
    const e = edit.current;
    if (!e) return;
    if (!modificabile || e.value.length - (e.selectionEnd - e.selectionStart) + t.length > 16000) {
      toast.error("La nota può contenere al massimo 16.000 caratteri.");
      return;
    }
    e.setRangeText(t, e.selectionStart, e.selectionEnd, "end");
    scrivi(e.value);
    e.focus();
    posiziona(null);
  }
  function continuaElenco(campo: HTMLTextAreaElement) {
    const pos = campo.selectionStart;
    if (pos !== campo.selectionEnd) return false;
    const inizio = testo.slice(0, pos).lastIndexOf("\n") + 1;
    const riga = testo.slice(inizio, pos);
    const prefisso = riga.match(/^[ \t]*[•*-] /)?.[0];
    if (!prefisso) return false;
    if (!riga.slice(prefisso.length).trim() && (!testo[pos] || testo[pos] === "\n")) {
      campo.setSelectionRange(inizio, pos);
      inserisci("");
    } else {
      inserisci("\n" + prefisso);
    }
    return true;
  }
  const {setNodeRef, isOver} = useDroppable({
    id: "appunti-giornata", disabled: !p.inserimento || !modificabile,
  });
  function inserisciNome(nome: string) {
    const campo = edit.current;
    if (!campo || !modificabile) return;
    if (quaderno.current) quaderno.current.open = true;
    const pos = campo.selectionEnd;
    const prima = pos && !/\s/.test(testo[pos - 1]) ? " " : "";
    const dopo = /\s/.test(testo[pos] ?? "") ? "" : " ";
    campo.setSelectionRange(pos, pos);
    inserisci(prima + nome + dopo);
  }
  useImperativeHandle(p.inserimento, () => inserisciNome);
  function elenco() {
    const campo = edit.current;
    if (!campo) return;
    const inizio = testo.slice(0, campo.selectionStart).lastIndexOf("\n") + 1;
    const fine = campo.selectionEnd;
    const righe = testo.slice(inizio, fine).split("\n");
    const togli = righe.every(r => r.startsWith("• "));
    const contenuto = righe.map(r => togli ? r.slice(2) : r.startsWith("• ") ? r : "• " + r).join("\n");
    campo.setSelectionRange(inizio, fine);
    inserisci(contenuto);
  }
  async function importa(g: string, v?: number) {
    try {
      const r = await nota(company, g, { p_versione: v });
      if (!r.testo) return toast.info("Nota vuota");
      scrivi([valore.current, r.testo].filter(Boolean).join("\n\n"));
    } catch {
      toast.error("Impossibile leggere la nota");
    }
  }
  const nomi = new Map([
    ...p.persone.map((x) => [x.id, x.nome + " " + x.cognome] as const),
    ...p.mezzi.map((x) => [x.id, x.nome] as const),
  ]);
  const riepilogo = [
    giorno,
    ...interventi.map((i) =>
      [
        i.titolo,
        [i.inizio, i.fine].filter(Boolean).join(" – "),
        [...i.persone, ...i.mezzi]
          .map((id) => nomi.get(id) ?? "Da verificare")
          .join(", "),
        i.note,
      ]
        .filter(Boolean)
        .join(" · "),
    ),
  ].join("\n");
  async function copia(t: string) {
    try {
      await navigator.clipboard.writeText(t);
      toast.success("Copiato");
    } catch {
      toast.error("Seleziona il testo e copialo manualmente");
    }
  }
  const idee = [
    ...nomi.values(),
    ...p.squadre.map((s) => s.nome),
    ...p.commesse.map((c) => c.cliente || c.codice || c.descrizione || ""),
  ].filter(Boolean);
  const parola = cursore !== null && !/[\p{L}\p{N}]/u.test(testo[cursore] ?? "")
    ? testo.slice(0, cursore).match(/(?:^|[\s(,;])(@[\p{L}\p{N}]*|[\p{L}]{2,})$/u)?.[1]
    : undefined;
  const filtro = parola?.replace(/^@/, "").toLocaleLowerCase("it") ?? "";
  const contesto = testo.slice(Math.max(0, (cursore ?? 0) - 200), cursore ?? 0).toLocaleLowerCase("it");
  const suggerimenti = parola && modificabile && (suggerisci || parola.startsWith("@")) ? Array.from(new Set(idee.filter(nome =>
    !contesto.endsWith(nome.toLocaleLowerCase("it")) &&
    nome.toLocaleLowerCase("it").split(/[\s-]+/).some(parte => parte.startsWith(filtro))
  ))).slice(0, 4) : [];
  const menu=useRef<HTMLDivElement>(null);
  const conIdee=suggerimenti.length>0;
  useLayoutEffect(()=>{
    const campo=edit.current, lista=menu.current;
    if(!campo || !lista || !conIdee || cursore===null) return;
    const misura=()=>{
      if(campo.clientWidth<480) {
        if(lista.parentElement) lista.parentElement.style.paddingBottom="";
        lista.style.cssText="";
        return;
      }
      const copia=document.createElement("div");
      copia.className="invisible pointer-events-none absolute left-0 top-0 overflow-hidden whitespace-pre-wrap break-words px-4 py-3 text-base leading-7 sm:px-5";
      copia.style.width=campo.clientWidth+"px";
      copia.style.height=campo.clientHeight+"px";
      const punto=document.createElement("span");
      punto.textContent="\u200b";
      copia.append(testo.slice(0,cursore),punto,testo.slice(cursore));
      lista.parentElement?.append(copia);
      const y=punto.offsetTop-campo.scrollTop;
      const x=punto.offsetLeft;
      copia.remove();
      lista.style.cssText="position:absolute;z-index:10;max-width:calc(100% - 16px);width:max-content";
      lista.style.left=Math.max(8,Math.min(x-8,campo.clientWidth-lista.offsetWidth-8))+"px";
      const inFondo=campo.scrollHeight-campo.scrollTop<=campo.clientHeight+1;
      const sopra=!inFondo && y+72>campo.clientHeight && y>=50;
      lista.style.top=(sopra?y-49:y+24)+"px";
      if(lista.parentElement) lista.parentElement.style.paddingBottom=(sopra?0:Math.max(0,y+72-campo.clientHeight))+"px";
      lista.style.visibility=y<0||y>campo.clientHeight?"hidden":"visible";
    };
    misura();
    const observer=typeof ResizeObserver==="undefined"?null:new ResizeObserver(misura);
    observer?.observe(campo);
    campo.addEventListener("scroll",misura);
    const contenitore=lista.parentElement;
    return ()=>{if(contenitore) contenitore.style.paddingBottom="";observer?.disconnect();campo.removeEventListener("scroll",misura);};
  },[conIdee,cursore,testo]);
  function completa(nome: string) {
    const campo = edit.current;
    if (!campo || !parola || cursore === null) return;
    const prima = nome.toLocaleLowerCase("it").lastIndexOf(filtro);
    const estensione = !parola.startsWith("@") && prima > 0 && contesto.endsWith(nome.slice(0, prima + filtro.length).toLocaleLowerCase("it")) ? prima : 0;
    campo.setSelectionRange(cursore - parola.length - estensione, cursore);
    inserisci(nome + (testo[cursore] ? "" : " "));
  }
  return (
    <section
      aria-label="Scrittura libera"
      className={(pieno ? "fixed inset-0 z-40 overflow-y-auto sm:px-[8vw] " : "rounded-2xl border border-slate-200 ") + "min-w-0 space-y-2 bg-background p-3 text-sm sm:py-4 max-sm:[&_button]:min-h-11"}
      onKeyDown={e=>{
        if(e.key==="Escape" && pieno && !e.defaultPrevented) {e.stopPropagation();schermo(false);}
      }}
    >
      <details ref={quaderno} open className="group/appunti" onToggle={e => {
        if (!e.currentTarget.open) {schermo(false);if(voce.current) voce.current.open = false;}
      }}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 rounded-md group-open/appunti:mb-3 [&::-webkit-details-marker]:hidden">

        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <span className="rounded-lg bg-orange-50 p-1.5 text-orange-700"><NotebookPen size={17} aria-hidden="true" /></span>
          Appunti privati
          <span className="border-l pl-2 text-xs font-normal text-slate-500">{new Date(giorno+"T12:00:00").toLocaleDateString("it-IT", {day:"numeric",month:"long"})}</span>
        </h2>
        <span className="flex items-center gap-2">
          {stato === "Salvata" && <Check size={15} className="text-emerald-600" aria-hidden="true" />}
          <span className={stato === "Salvata" || stato === "Modifiche da salvare" ? "text-xs text-slate-500" : "text-xs text-orange-800"} role="status">{stato}</span>
          <ChevronDown size={16} aria-hidden="true" className="text-slate-500 group-open/appunti:rotate-180" />
        </span>
      </summary>
      <div className="space-y-2">
      {pendente !== null && pendente !== p.iniziale.testo && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-orange-50 px-3 py-2 text-orange-900 dark:bg-orange-500/15 dark:text-orange-200">
          C’è una copia locale diversa.{" "}
          <Button
            disabled={!modificabile}
            onClick={() => {
              scrivi(pendente);
              recupero(null);
            }}
          >
            Recupera copia locale
          </Button>
        </div>
      )}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white focus-within:border-orange-300 focus-within:ring-2 focus-within:ring-orange-100">
        <div role="group" aria-label="Comandi degli appunti" className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50 px-2 py-1 text-slate-600">
          {modificabile && <>
            <button type="button" aria-label="Annulla modifica nota" title="Annulla" disabled={!storia.current.prima.length} className="rounded-md p-1.5 hover:bg-white disabled:opacity-40" onClick={()=>ripristina()}><Undo2 size={16}/></button>
            <button type="button" aria-label="Ripristina modifica nota" title="Ripristina" disabled={!storia.current.dopo.length} className="rounded-md p-1.5 hover:bg-white disabled:opacity-40" onClick={()=>ripristina(true)}><Redo2 size={16}/></button>
            <InserisciNegliAppunti titolo="Persone" icona={Users} inserisci={inserisciNome}
              voci={() => [
                ...p.squadre.map(s => ({id:"s"+s.id, nome:s.nome, dettaglio:"Squadra"})),
                ...p.persone.map(x => ({id:x.id, nome:[x.nome,x.cognome].filter(Boolean).join(" "), dettaglio:x.assenza || x.mansione})),
              ]} />
            <InserisciNegliAppunti titolo="Mezzi" icona={Truck} inserisci={inserisciNome}
              voci={() => p.mezzi.map(m => ({id:m.id, nome:m.nome, dettaglio:m.targa}))} />
            <InserisciNegliAppunti titolo="Cantieri" icona={HardHat} inserisci={inserisciNome}
              voci={() => p.commesse.map(c => ({id:c.id, nome:c.cliente || c.codice || c.descrizione || "", dettaglio:[c.codice,c.indirizzo].filter(Boolean).join(" · ")}))} />
            <span className="mx-1 h-4 border-l border-slate-300 max-sm:hidden" />
            <button type="button" title="Elenco puntato" aria-label="Elenco puntato" className="rounded-md p-2 hover:bg-white" onClick={elenco}><List size={16}/></button>
          </>}
          <button type="button" title="Copia appunti" aria-label="Copia appunti" disabled={!testo} className="rounded-md p-2 hover:bg-white disabled:opacity-40" onClick={() => void copia(testo)}><Copy size={15}/></button>
          {!pieno && <button type="button" className="ml-auto inline-flex items-center gap-1.5 rounded-md p-2 text-xs font-medium hover:bg-white" onClick={() => espandi(!ampio)} aria-label={ampio ? "Riduci foglio" : "Espandi foglio"}>
            {ampio ? <Minimize2 size={15}/> : <Maximize2 size={15}/>}
            <span className="max-sm:hidden">{ampio ? "Riduci" : "Espandi"}</span>
          </button>}
          <button type="button" className={(pieno?"ml-auto ":"")+"inline-flex items-center gap-1 rounded-md p-2 text-xs hover:bg-white"} title={pieno?"Esci da tutto schermo":"Tutto schermo"} aria-label={pieno?"Esci da tutto schermo":"Tutto schermo"} onClick={()=>schermo(!pieno)}>
            {pieno?<><Shrink size={16}/>Esci</>:<Fullscreen size={16}/>}
          </button>
        </div>
        <div className="relative" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) posiziona(null); }}>
        <div ref={setNodeRef} className={isOver ? "relative bg-orange-50" : "relative bg-white"}>
          <div aria-hidden="true" ref={sfondo} className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words px-4 py-3 text-base leading-7 text-transparent sm:px-5">
            {lettura && !inAttesa && evidenzia(testo,lettura.evidenze)}
          </div>
          <textarea
            ref={edit}
            onFocus={e=>evidenziaRiga(e.currentTarget)}
            onBlur={()=>{if(sfondo.current)sfondo.current.style.background=""}}
            onScroll={e=>{if(sfondo.current) sfondo.current.scrollTop=e.currentTarget.scrollTop;if(document.activeElement===e.currentTarget)evidenziaRiga(e.currentTarget)}}
            className="relative block w-full resize-y border-0 bg-transparent px-4 py-3 text-base leading-7 text-slate-900 outline-none placeholder:text-slate-400 [field-sizing:content] sm:px-5"
            rows={4} lang="it" spellCheck
            style={{maxHeight: pieno ? "68vh" : ampio ? "72vh" : "max(200px, 35vh)", minHeight: pieno ? "52vh" : ampio ? "min(56vh, 640px)" : "136px",backgroundImage:"repeating-linear-gradient(transparent 0 27px, #edf1f5 27px 28px)",backgroundPosition:"0 12px",backgroundAttachment:"local"}}
            aria-label="Nota della giornata"
            readOnly={!modificabile}
            maxLength={16000}
            placeholder={"Scrivi il programma della giornata…\nEs. Ore 8, via Verdi. Marco e Luca con il Daily."}
            value={testo}
            onKeyDown={e => {
              if (!modificabile || e.nativeEvent.isComposing) return;
              if ((e.ctrlKey || e.metaKey) && !e.altKey && ["z","y"].includes(e.key.toLowerCase())) {
                e.preventDefault();
                ripristina(e.shiftKey || e.key.toLowerCase()==="y");
                return;
              }
              if (e.key === "Escape" && suggerimenti.length) {
                e.stopPropagation();
                posiziona(null);
              }
              if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && continuaElenco(e.currentTarget)) {
                e.preventDefault();
              }
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                e.preventDefault();
                void salva();
              }
            }}
            onSelect={e => {
              evidenziaRiga(e.currentTarget);
              const campo = e.currentTarget;
              const pos = campo.selectionStart === campo.selectionEnd ? campo.selectionStart : null;
              posiziona(precedente => precedente === pos ? precedente : null);
            }}
            onChange={e => {
              scrivi(e.currentTarget.value, (e.nativeEvent as InputEvent).inputType==="insertText"?"tasto":"azione");
              if (!(e.nativeEvent as InputEvent).isComposing) posiziona(e.currentTarget.selectionStart);
            }}
          />
        </div>
        {suggerimenti.length > 0 ? (
          <div ref={menu} role="group" aria-label="Completa il testo" className="flex h-11 items-center gap-1.5 overflow-x-auto rounded-lg border border-orange-200 bg-orange-50 px-3 shadow-sm">
            <span className="text-xs font-medium text-orange-900">Inserisci</span>
            {suggerimenti.map(nome => (
              <button type="button" key={nome} onMouseDown={e => e.preventDefault()} onClick={() => completa(nome)}
                className="shrink-0 rounded-md border border-orange-200 bg-white px-2.5 py-1 text-sm font-medium text-orange-900 hover:bg-orange-100">{nome}</button>
            ))}
            <button type="button" className="ml-auto px-2 text-slate-600" aria-label="Chiudi suggerimenti" onClick={() => posiziona(null)}>×</button>
          </div>
        ) : (
        <div className="flex min-h-11 items-center justify-between gap-2 px-3 py-2 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5"><LockKeyhole className="shrink-0" size={13} aria-hidden="true" />
            {isOver ? "Rilascia per inserire il nome" : "Digita @ per inserire un nome senza assegnare il lavoro"}
          </span>
          <span className={testo.length >= 15000 ? "whitespace-nowrap text-orange-700" : "whitespace-nowrap tabular-nums"}>{testo.length.toLocaleString("it-IT")} / 16.000</span>
        </div>
        )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {modificabile && (!p.inserimento || !["Salvata", "Modifiche da salvare", "Salvataggio…"].includes(stato)) && (
          <Button
            className="h-9 px-3"
            variant="outline"
            onClick={() => void salva()}
          >
            Salva nota
          </Button>
        )}
        {modificabile && (
          <details
            ref={voce}
            onToggle={(evento) => {
              const aperta = evento.currentTarget.open;
              mostraVoce(aperta);
              if (!aperta) apriAudio(false);
            }}
            className="min-w-0 open:w-full [&[open]>summary]:mb-2"
          >
            <summary className="flex cursor-pointer items-center gap-1.5 h-9 rounded-md border bg-card px-2.5 text-xs font-medium hover:bg-muted">
              <Mic size={15} aria-hidden="true" /> Detta a voce
            </summary>
            {voceAperta &&
              modificabile &&
              p.ai &&
              (audio ? (
                <Suspense fallback={<p>Carico registratore…</p>}>
                  <AudioNota
                    company={company}
                    chiudi={() => apriAudio(false)}
                    aggiungi={(s) => {
                      const unito = [valore.current, s]
                        .filter(Boolean)
                        .join(" ");
                      if (unito.length > 16000) {
                        toast.error(
                          "Nota troppo lunga. Riduci la trascrizione.",
                        );
                        return false;
                      }
                      scrivi(unito);
                      return true;
                    }}
                  />
                </Suspense>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => apriAudio(true)}
                >
                  Registra e trascrivi con AI
                </Button>
              ))}
            {voceAperta && modificabile && !audio && (
              <Dettatura
                aggiungi={(t) =>
                  scrivi([valore.current, t].filter(Boolean).join(" "))
                }
              />
            )}
          </details>
        )}

      {p.inserimento && modificabile && !p.nascosti?.includes("storico") &&
        <button type="button" disabled={copiando} className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
          title="Aggiungi in fondo gli appunti del giorno precedente"
          onClick={async()=>{copiaIeri(true);try {await importa(spostaGiorno(giorno,-1));} finally {copiaIeri(false);}}}>
          <CalendarMinus size={15}/>Appunti del giorno prima
        </button>}
      {p.inserimento && <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-slate-600 hover:bg-slate-100" aria-expanded={strumentiAperti} onClick={() => mostraStrumenti(v => !v)}><PanelsTopLeft size={15} aria-hidden="true"/>Modelli e cronologia<ChevronDown size={13}/></button>}
      {modificabile && /\bripeti\b/i.test(testo) ? (
        <RipetiNota
          key={JSON.stringify([testo, versioneNota, p.versioneGiornata])}
          ops={p.ripetizione}
          nota={versioneNota}
          revisione={p.versioneGiornata ?? 0}
          testo={testo}
          pronta={!!p.abilitata && stato === "Salvata"}
        />
      ) : (
        modificabile && (
          <AnteprimaNota
            {...p}
            versioneNota={versioneNota}
            conferma={p.iniziale.conferma}
            testo={testo}
            pronta={!!p.abilitata && stato === "Salvata"}
          />
        )
      )}
      </div>
      {lettura && <LetturaAppunti esito={lettura} inAttesa={inAttesa}
        seleziona={r=>{
          const campo=edit.current;
          if (!campo || inAttesa || campo.value!==testo || r.da<0) return;
          campo.focus();
          campo.setSelectionRange(r.da,r.a);
          campo.scrollIntoView?.({block:"nearest"});
        }}
        aggiorna={modificabile ? (fascia,nuovo)=>{
          const campo=edit.current;
          if (!campo || inAttesa || campo.value!==testo) return;
          campo.setSelectionRange(fascia.da,fascia.a);
          inserisci(nuovo);
        } : undefined}/>}
      <div hidden={!!p.inserimento && !strumentiAperti} className="divide-y rounded-lg border bg-card px-3 [&>details>summary]:cursor-pointer [&>details>summary]:py-2.5 [&>details>summary]:font-medium [&>details[open]]:pb-3">
      {modificabile && !p.nascosti?.includes("modelli") &&
        <ModelliAzienda company={company} admin={p.admin} aggiungi={t=>scrivi([valore.current,t].filter(Boolean).join("\n\n"))}/>}
      <details>
        <summary className="cursor-pointer">
          Strumenti di scrittura
        </summary>
        <div className="flex flex-wrap gap-2">
          {modificabile && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => inserisci("\n# ")}
              >
                Titolo
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={elenco}
              >
                Elenco
              </Button>
              <Button
                size="sm"
                variant="outline"
                aria-pressed={suggerisci}
                onClick={() => opzioni(!suggerisci)}
              >
                Suggerimenti automatici {suggerisci ? "attivi" : "disattivati"}
              </Button>
            </>
          )}
          <Button size="sm" variant="outline" onClick={() => void copia(testo)}>
            Copia testo
          </Button>
        </div>
      </details>
      {modificabile && p.admin && (
        <Suspense fallback={null}>
          <AliasNota
            company={company}
            testo={testo}
            nomi={[...nomi.values(), ...p.squadre.map((s) => s.nome)]}
          />
        </Suspense>
      )}
      {modificabile && !p.nascosti?.includes("modelli") && (
        <ModelliNota
          company={company}
          giorno={giorno}
          versione={versioneNota}
          pronta={!!testo.trim() && stato === "Salvata" && versioneNota > 0}
          importa={importa}
        />
      )}
      {modificabile && (
        <details>
          <summary className="cursor-pointer">Esempi di comandi</summary>
          <p className="text-xs leading-5 text-slate-600">Per copiare più date scrivi “Ripeti giornata per 3 giorni” oppure
          “Ripeti giornata fino al 31/12/2026 feriali tranne venerdì”. Puoi
          anche scrivere più modifiche, una per riga.</p>
        </details>
      )}
      {!p.nascosti?.includes("storico") && (
        <details>
          <summary className="cursor-pointer">
            Cronologia e copia da un’altra data
          </summary>
          <div className="my-2 flex flex-wrap gap-2">
            <input
              className="h-9 min-w-0 rounded-md border bg-card px-2.5 text-sm"
              aria-label="Data da copiare"
              type="date"
              value={fonte}
              onChange={(e) => data(e.target.value)}
            />
            <Button
              variant="outline"
              className="h-9"
              disabled={!modificabile || !fonte}
              onClick={() => void importa(fonte)}
            >
              Aggiungi alla nota
            </Button>
            <input
              className="h-9 min-w-0 rounded-md border bg-card px-2.5 text-sm"
              aria-label="Cerca nello storico"
              placeholder="Parola nello storico"
              value={ricerca}
              onChange={(e) => cerca(e.target.value)}
            />
            <Button
              variant="outline"
              className="h-9"
              onClick={async () => {
                try {
                  const r = await nota<Riga[]>(company, giorno, {
                    p_ricerca: ricerca.trim(),
                  });
                  mostra(r);
                  if (!r.length) toast.info("Nessuna versione trovata");
                } catch {
                  toast.error("Cronologia non disponibile");
                }
              }}
            >
              {ricerca.trim() ? "Cerca" : "Versioni della giornata"}
            </Button>
          </div>
          {righe.map((r) => (
            <button
              key={r.giorno + r.versione}
              title="Aggiungi alla nota"
              className="block w-full truncate rounded border-b px-1 py-2 text-left hover:bg-muted/40"
              disabled={!modificabile}
              onClick={() => void importa(r.giorno, r.versione)}
            >
              <span className="font-medium">{giornoLungo(r.giorno)}</span> <span className="text-xs text-slate-500">versione {r.versione}</span> · {r.estratto}
            </button>
          ))}
        </details>
      )}
      {!p.nascosti?.includes("riepilogo") && (
        <div className="py-2.5">
          <strong className="font-medium">Programmazione corrente</strong>
          <pre className="my-2 max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-muted/40 p-2.5 font-sans text-[13px] leading-5">
            {riepilogo}
          </pre>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void copia(riepilogo)}
          >
            Copia riepilogo
          </Button>
        </div>
      )}
      </div>
      </div>
      </details>
    </section>
  );
}
