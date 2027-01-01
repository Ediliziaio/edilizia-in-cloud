/**
 * La barra di vetro delle Impostazioni (25/12/2026): schede a sinistra, stato e «Salva» a destra, sempre nello stesso
 * punto e sempre in vista mentre si scorre. Prima ogni pagina aveva la sua: tre stili di schede e «Salva» in cinque posti.
 *
 * Le pagine di un gruppo (Listino, Modelli preventivi e contratti) hanno già la barra, disegnata da `SettingsLayout` con
 * le pagine sorelle: lì stato e «Salva» salgono in quella barra e le schede proprie restano sottoschede.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { Loader2, Save } from "lucide-react";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { IndiceSezioni, VOCE_BARRA, type VoceIndice } from "@/components/impostazioni/SezioneImpostazione";
import { StatoSalvataggio } from "@/components/impostazioni/StatoSalvataggio";
import { Button } from "@/components/ui/button";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WorkspaceTabs, type MenuSchede } from "@/components/ui/workspace-tabs";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { seguiLuce } from "@/lib/luceVetro";
import { cn } from "@/lib/utils";
import "@/components/ui/fish-agent-pipeline.css";

export interface VoceScheda { id: string; label: string; disabled?: boolean; title?: string; badge?: ReactNode }
export interface SchedeImpostazioni { label: string; voci: readonly VoceScheda[]; scelta: string; onCambia: (id: string) => void; /** Le schede meno usate, dietro «Altro». */ menu?: MenuSchede }

interface SezioniImpostazioni { label?: string; voci: VoceIndice[]; onVai: (id: string) => void; scelta?: string }

/** Presente solo nelle pagine di un gruppo: il posto dei comandi nella barra del layout. */
const PostoBarra = createContext<{ nodo: HTMLElement | null } | null>(null);

/** Presente solo dove la barra la dichiara un riquadro più in basso ma il suo posto è in cima alla pagina. */
const PostoInCima = createContext<{ nodo: HTMLElement | null } | null>(null);

/** Tiene il posto della barra in cima: chi sta dentro la dichiara dov'è, e lei compare qui. */
export function BarraInCima({ children }: { children: ReactNode }) {
  const [nodo, setNodo] = useState<HTMLElement | null>(null);
  const posto = useMemo(() => ({ nodo }), [nodo]);
  return <PostoInCima.Provider value={posto}><div ref={setNodo} className="contents" />{children}</PostoInCima.Provider>;
}

/** La barra vuota mentre la pagina si carica: il resto non scende quando arrivano le schede. */
export function BarraInArrivo() {
  const cima = useContext(PostoInCima);
  return cima?.nodo ? createPortal(<Vetro comandi={<div className="h-8" aria-hidden="true" />} />, cima.nodo) : null;
}

function Vetro({ schede, comandi }: { schede?: ReactNode; comandi?: ReactNode }) {
  const barra = useRef<HTMLDivElement>(null);
  useEffect(() => seguiLuce(barra.current?.closest<HTMLElement>(".eic-workspace") ?? null), []);
  return (
    <div className="eic-barra-fissa print:hidden">
      <div ref={barra} className="eic-workspace-tabs barra-impostazioni">
        {schede && <div className="barra-impostazioni-schede">{schede}</div>}
        {comandi}
      </div>
    </div>
  );
}

/** La barra delle pagine sorelle di un gruppo: sono collegamenti, ognuna ha il suo indirizzo. */
export function BarraGruppo({ label, voci, nascosta, children }: { label: string; voci: readonly { to: string; label: string; attiva: boolean }[];
  /** Da telefono la barra non c'è, ma la pagina sotto resta la stessa (girando il telefono non si rifà da capo). */
  nascosta?: boolean; children: ReactNode }) {
  const [nodo, setNodo] = useState<HTMLElement | null>(null);
  const posto = useMemo(() => ({ nodo }), [nodo]);
  return (
    <PostoBarra.Provider value={nascosta ? null : posto}>
      {!nascosta && <Vetro
        schede={
          <nav aria-label={label} className="flex min-w-0 max-w-full flex-wrap items-center gap-1">
            {voci.map((v) => (
              <Link key={v.to} to={v.to} aria-current={v.attiva ? "page" : undefined} data-state={v.attiva ? "active" : "inactive"}
                className={VOCE_BARRA}>
                {v.attiva && <span aria-hidden="true" className="eic-workspace-tab-marker" />}
                <span className="eic-scheda-testo" data-testo={v.label}>{v.label}</span>
              </Link>
            ))}
          </nav>
        }
        comandi={<div ref={setNodo} className="barra-impostazioni-comandi empty:hidden" />}
      />}
      {children}
    </PostoBarra.Provider>
  );
}

/** Schede di una pagina i cui pannelli hanno ognuno il suo «Salva»: lo dichiarano con `BarraImpostazioni` e sale qui. */
export function BarraConComandi({ schede, children }: { schede: SchedeImpostazioni; children: ReactNode }) {
  const [nodo, setNodo] = useState<HTMLElement | null>(null);
  const posto = useMemo(() => ({ nodo }), [nodo]);
  return (
    <PostoBarra.Provider value={posto}>
      <Vetro
        schede={<WorkspaceTabs label={schede.label} items={schede.voci} selected={schede.scelta} onCambia={schede.onCambia} menu={schede.menu} />}
        comandi={<div ref={setNodo} className="barra-impostazioni-comandi empty:hidden" />}
      />
      {children}
    </PostoBarra.Provider>
  );
}

/**
 * La barra di una pagina. Con le schede va messa dentro il suo `<Tabs>`; `children` sono i comandi a destra
 * (di solito `<SalvaImpostazioni>`). Una scheda sola non si disegna.
 */
export function BarraImpostazioni({ schede, sezioni, children }: {
  schede?: SchedeImpostazioni;
  /** Al posto delle schede: collegamenti alle sezioni della pagina, che segue lo scorrimento. */
  sezioni?: SezioniImpostazioni;
  children?: ReactNode;
}) {
  const gruppo = useContext(PostoBarra);
  const cima = useContext(PostoInCima);
  const piu = !!schede && schede.voci.length > 1;
  const indice = sezioni && sezioni.voci.length > 1 && <IndiceSezioni {...sezioni} />;
  if (gruppo) return <>
    {children && gruppo.nodo && createPortal(children, gruppo.nodo)}
    {piu && <SottoSchede label={schede.label} voci={schede.voci} />}
    {indice && <div className="barra-impostazioni-sotto">{indice}</div>}
  </>;
  if (!piu && !indice && !children) return null;
  const barra = (
    <Vetro
      schede={piu ? <WorkspaceTabs label={schede.label} items={schede.voci} selected={schede.scelta} onCambia={schede.onCambia} menu={schede.menu} /> : indice}
      comandi={children && <div className="barra-impostazioni-comandi">{children}</div>}
    />
  );
  if (!cima) return barra;
  return cima.nodo ? createPortal(barra, cima.nodo) : null;
}

/** Le schede dentro una scheda: uno stile solo in tutte le Impostazioni. */
export function SottoSchede({ label, voci, className }: { label: string; voci: readonly VoceScheda[]; className?: string }) {
  return (
    <TabsList aria-label={label} className={cn("h-auto w-fit max-w-full flex-wrap justify-start", className)}>
      {voci.map((v) => <TabsTrigger key={v.id} value={v.id} disabled={v.disabled} title={v.title} className="gap-1.5">{v.label}{v.badge}</TabsTrigger>)}
    </TabsList>
  );
}

/** Stato e «Salva», uguali in ogni pagina: prima lo stato, poi «Annulla» se c'è, per ultimo il salvataggio. */
export function SalvaImpostazioni({ modificato, inCorso, onSalva, onAnnulla, etichetta, annulla, descrizione, avviso, disabled, title, form, prima, guideId }: {
  guideId?: string;
  modificato: boolean;
  inCorso: boolean;
  onSalva?: () => void;
  onAnnulla?: () => void;
  /** Il nome del bottone, se non è «Salva modifiche». */
  etichetta?: string;
  annulla?: string;
  /** Al posto di «Nessuna modifica da salvare». */
  descrizione?: string;
  /** Al posto di «Modifiche non salvate»: quante sono, o perché «Salva» è spento. */
  avviso?: string;
  /** Di serie si salva solo se c'è una modifica. */
  disabled?: boolean;
  title?: string;
  /** Id del modulo da inviare, quando il bottone sta fuori dal `<form>`. */
  form?: string;
  /** Altri comandi della pagina, prima dello stato. */
  prima?: ReactNode;
}) {
  const t = useT();
  return <>
    {prima}
    <StatoSalvataggio modificato={modificato} inCorso={inCorso} descrizione={descrizione} avviso={avviso} />
    {onAnnulla && <Button type="button" variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-md:disabled:hidden")} disabled={!modificato || inCorso} onClick={onAnnulla}>{annulla ?? t("Annulla")}</Button>}
    <Button data-guide-id={guideId} type={form ? "submit" : "button"} form={form} size="sm" className={BOTTONE_NUOVO} title={title} disabled={disabled ?? (!modificato || inCorso)} onClick={onSalva}>
      {inCorso ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Save className="h-3.5 w-3.5" aria-hidden="true" />}
      {etichetta ?? t("Salva modifiche")}
    </Button>
  </>;
}
