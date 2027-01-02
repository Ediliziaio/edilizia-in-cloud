import { useEffect, useState } from "react";
import { posizioneGuida } from "@/lib/silvio/posizioneGuida";
import { LuceGuida } from "./LuceGuida";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { ChevronRight, Film, ListOrdered } from "lucide-react";
import { useGuideAmmesse } from "@/components/guide/useGuideAmmesse";
import { guideDellaPagina } from "@/components/guide/dellaPagina";
import { schedaDelPasso } from "@/lib/guide/schedeInterattive";
import type { DettaglioGuida } from "@/lib/guide/archivio";

type Props = { pagina: string; scelta?: string; scegli: (id?: string) => void };

export default function RisorsePagina({ pagina, scelta, scegli }: Props) {
  const { guide, archivio } = useGuideAmmesse();
  const [cerca, cercaPer] = useState("");
  const [partenza] = useState(pagina);
  const [indice, vai] = useState(0);
  const [d, mostra] = useState<DettaglioGuida | null>();
  const [ridotta, riduci] = useState(false);
  const [dialogo, ospita] = useState<HTMLElement | null>(null);
  const verificate = guide.filter(g => g.verificata);
  const voce = verificate.find(g => g.id === scelta);
  useEffect(() => {
    if (!voce || !archivio) return;
    let attivo = true;
    archivio.dettaglio(voce).then(d => {
      if (!attivo) return;
      if (/^\/azienda\/ordini\/(?!nuovo(?:[/?]|$))[^/?]+/.test(partenza) &&
          document.querySelector("[data-order-navigation]") &&
          d.passi.length > 1 && d.passi[0] === "Apri «Commesse» e poi la commessa.") vai(1);
      mostra(d);
    }, () => attivo && mostra(null));
    return () => { attivo = false; };
  }, [archivio, voce, partenza]);
  useEffect(() => {
    if (!scelta) return;
    const sincronizza = () => ospita(Array.from(document.querySelectorAll<HTMLElement>('[role=dialog][data-state=open],dialog[open]')).pop() ?? null);
    sincronizza();
    const observer = new MutationObserver(sincronizza);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-state","open"] });
    const esci = (e: KeyboardEvent) => { if (e.key === "Escape" && !dialogo) scegli(); };
    window.addEventListener("keydown", esci);
    return () => { observer.disconnect(); window.removeEventListener("keydown", esci); };
  }, [scelta, scegli, dialogo]);

  const [luce, misura] = useState<{box:DOMRect; indice:number; width:number; height:number}>();
  const istruzione = voce ? d?.passi[indice] : undefined;
  useEffect(() => {
    if (!istruzione || ridotta || dialogo) return;
    let attuale: HTMLElement | undefined;
    let selezionata = false;
    const controlla = () => {
      const risultato = schedaDelPasso(istruzione);
      const el = risultato?.el;
      if (attuale !== el) {
        attuale?.removeAttribute("data-silvio-evidenziato");
        attuale = el;
        selezionata = el?.getAttribute("aria-selected") === "true";
        if (el && !selezionata) {
          el.setAttribute("data-silvio-evidenziato", "");
          el.scrollIntoView?.({ block: "center", inline: "nearest" });
        }
      }
      const box = el && el.getAttribute("aria-selected") !== "true" ? el.getBoundingClientRect() : undefined;
      misura(prima => {
        if (!box) return undefined;
        if (prima && prima.indice === indice && prima.width === innerWidth && prima.height === innerHeight &&
          prima.box.left === box.left && prima.box.top === box.top && prima.box.width === box.width && prima.box.height === box.height) return prima;
        return { box, indice, width:innerWidth, height:innerHeight };
      });
      if (!el || selezionata || el.getAttribute("aria-selected") !== "true") return;
      selezionata = true;
      el.removeAttribute("data-silvio-evidenziato");
      if (risultato?.singolo && d?.passi[indice+1]) vai(indice+1);
    };
    controlla();
    const timer = window.setInterval(controlla, 300);
    return () => { window.clearInterval(timer); attuale?.removeAttribute("data-silvio-evidenziato"); };
  }, [istruzione, ridotta, dialogo, indice, d]);
  if (scelta) {
    const passi = d?.passi ?? [];
    const ultimo = indice === passi.length - 1;
    const attiva = !ridotta && !dialogo && luce?.indice === indice && istruzione ? luce : undefined;
    const pos = attiva && posizioneGuida(attiva.box,attiva.width,attiva.height,0);
    return createPortal(<>
      {attiva && <LuceGuida box={attiva.box} freccia={pos?.freccia}/>}
      <aside data-silvio-ui aria-label="Guida passo passo" style={pos?.scheda}
      className={`${dialogo ? "absolute right-2 bottom-2" : pos ? "fixed" : "fixed bottom-5 left-5"} z-[71] max-h-[42dvh] w-[min(23rem,90vw)] space-y-3 overflow-auto rounded-2xl border bg-background p-4 text-sm shadow-xl`}>
      <div className="flex items-center justify-between gap-3 text-xs font-medium">
        <button type="button" className="text-primary underline" onClick={() => riduci(!ridotta)}>{ridotta ? "Riprendi guida" : "Riduci"}</button>
        <button type="button" onClick={() => scegli()}>Chiudi</button>
      </div>
      {!ridotta && <>
        <h2 className="flex items-center gap-2 font-semibold"><img alt="" className="size-8" src="/silvio-tondo.webp"/>{voce?.titolo ?? "Guida passo passo"}</h2>
        {!!passi.length && <div aria-hidden className="h-1 overflow-hidden rounded-full bg-muted"><div className="h-full bg-orange-500" style={{width:100*(indice+1)/passi.length+"%"}}/></div>}
        {!voce || !passi.length ? <p role="status">{archivio === null || (archivio && !voce) || d !== undefined ? "Passaggi non disponibili." : "Apro la guida…"}</p> :
          <>
            <p role="status"><strong className="mr-2 text-primary">{indice+1}/{passi.length}</strong>{passi[indice]}</p>
            {ultimo && d?.verifica && <p className="rounded-lg bg-muted p-2">{d.verifica}</p>}
            <div className="flex items-center justify-between gap-2">
              <button type="button" disabled={!indice} className="disabled:opacity-40" onClick={() => vai(indice-1)}>Indietro</button>
              <button type="button" className="rounded-lg bg-primary px-4 py-2 text-primary-foreground" onClick={() => ultimo ? scegli() : vai(indice+1)}>{ultimo ? "Fine" : "Avanti"}</button>
            </div>
          </>}
        {voce && <Link className="block text-xs underline" target="_blank" rel="noopener noreferrer" to={"/azienda/guide?guida="+encodeURIComponent(scelta)}>Apri guida completa{voce.video && " e video"} ↗</Link>}
      </>}
    </aside></>, dialogo ?? document.body);
  }

  const parole = cerca.trim().toLowerCase().split(/\s+/);
  const risultati = cerca.trim() ? verificate.filter(g => parole.every(p => g.titolo.toLowerCase().includes(p))).slice(0,12)
    : guideDellaPagina(verificate, pagina, 6);
  return <section className="space-y-2">
    <input type="search" aria-label="Cerca una guida" placeholder="Cerca una guida per titolo…" value={cerca}
      onChange={e => cercaPer(e.target.value)} className="h-10 w-full rounded-lg border bg-background px-3" />
    {!cerca.trim() && risultati.length > 0 && <p className="px-2 pt-2 text-xs font-medium text-muted-foreground">In questa sezione</p>}
    {risultati.map(g => <button key={g.id} type="button" onClick={() => scegli(g.id)}
      className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-muted">
      {g.video ? <Film className="size-4 shrink-0 text-primary" aria-label="Con video" /> : <ListOrdered className="size-4 shrink-0" />}
      <span className="flex-1">{g.titolo}</span><ChevronRight className="size-4 shrink-0" />
    </button>)}
    {!risultati.length && <p role="status" className="text-xs text-muted-foreground">{archivio === null ? "Archivio non disponibile." : !archivio ? "Cerco le guide…" : cerca.trim() ? "Nessun titolo trovato. Prova con meno parole." : "Cerca un’attività in tutte le guide."}</p>}
  </section>;
}
