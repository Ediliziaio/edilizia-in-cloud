import { PostoStella, StellaAccantoAlTitolo } from "@/components/layouts/PostoStella";
/**
 * Testata unica delle schede di /azienda/ordini (piano 25/11/2026, docs/piano-testate-schede-commesse.md).
 *
 * Il modello è la testata di Commesse: titolo a sinistra (text-xl, niente sottotitolo da computer),
 * comandi a destra, tutti alti 32px. Prima ogni scheda aveva la sua: titolo da 24px con la frase
 * sotto, bottoni da 36 o 40px, «Nuovo» in cinque colori (anche blu), «Esporta» in cinque posti.
 *
 * - `azioni`: comandi secondari (outline, h-8) — usare BOTTONE_SECONDARIO.
 * - `altre`: voci del menu «⋯» (esportazioni, stampe, importazioni, impostazioni).
 * - `nuovo`: l'unica azione in evidenza, sempre arancio sfumato.
 * - `filtri`: ciò che deve restare in vista (periodo, anno, un conteggio): da telefono sta sotto la barra.
 *
 * Da telefono (sotto i 768px, 24/12/2026) la testata è quella di `TestataTelefono`: `azioni` e `altre` nel menu «⋯»,
 * `nuovo` diventa il «+» in fondo a destra. Vale per tutte le pagine senza che ognuna faccia niente.
 */
import { Fragment, isValidElement, useContext, useMemo, useState, type ElementType, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { MoreHorizontal, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AccantoPagina, BottonePrincipale, ComandiTelefono, PostoComandi, RigaTelefono, Voci, type DatiNuovo, type Indietro, type Posto, type VoceAltre } from "@/components/shared/TestataTelefono";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type { VoceAltre };

/** Bottone secondario della testata e della barra: outline, 32px, testo 12px. */
export const BOTTONE_SECONDARIO = "h-8 gap-1.5 px-2.5 text-xs [&_svg]:h-3.5 [&_svg]:w-3.5";

/** Barra dei filtri, uguale in tutte le schede (25/11/2026): la ricerca ha sempre 288px (prima si
 *  allargava fino in fondo in alcune schede e si fermava a 320 o 224 in altre), la tendina dello stato
 *  180px. Da telefono la ricerca prende la riga. */
export const RICERCA_BARRA = "relative w-72 max-w-full shrink-0 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1 max-sm:shrink";
export const TENDINA_STATO_BARRA = "h-8 w-[180px] max-w-full shrink-0 text-xs";

/** Il «Nuovo» di tutte le schede: lo stesso di «Nuova Commessa». */
export const BOTTONE_NUOVO = "h-8 gap-1 px-3 text-xs font-semibold bg-gradient-to-r from-orange-500 to-eic-amber-strong text-white shadow-sm shadow-orange-500/20 hover:from-orange-600 hover:to-amber-500 hover:shadow-md hover:shadow-orange-500/25";

const sonoDatiNuovo = (n: unknown): n is DatiNuovo => typeof n === "object" && n !== null && !isValidElement(n) && "etichetta" in n;

/** Icona e titolo, alla stessa altezza e nello stesso punto in tutte le schede (23/12/2026). Colore e misura
 *  dell'icona li dà `.testata-pagina` in area-azienda.css, come in Commesse. */
function TitoloScheda({ titolo, icona: Icona, soloComputer }: { titolo: ReactNode; icona?: ElementType; soloComputer?: boolean }) {
  const posto = useContext(PostoStella);
  const nome = <h1 className={cn("min-w-0 text-xl font-bold leading-tight tracking-tight text-slate-900", soloComputer ? "max-md:sr-only" : "max-sm:sr-only")}>{titolo}</h1>;
  return <>
    {Icona && <div aria-hidden="true" className={cn("hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-orange-500 to-eic-amber text-white md:flex", soloComputer && "icona-solo-computer")}><Icona className="h-4 w-4" /></div>}
    {posto ? <div className="flex min-w-0 items-center gap-1">{nome}<StellaAccantoAlTitolo /></div> : nome}
  </>;
}

/** Icona e titolo di una pagina a sé (`PaginaAzienda`): gli stessi di Cruscotto e Centralino, visibili anche da telefono. */
function TitoloPagina({ titolo, icona: Icona }: { titolo: ReactNode; icona?: ElementType }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      {Icona && <span className="eic-workspace-icon eic-icona-pagina"><Icona aria-hidden="true" className="size-5" /></span>}
      <h1 className="min-w-0 text-xl font-bold leading-tight tracking-tight max-sm:text-lg">{titolo}</h1>
      <StellaAccantoAlTitolo />
    </div>
  );
}

/**
 * Una scheda divisa in sezioni (Rapportini: Rapportini | Rendiconti | Giornale): titolo e selettore stanno qui e
 * non si muovono; la sezione aperta disegna come sempre la sua `TestataScheda`, che mette solo i comandi a destra.
 */
export function TestataConSezioni({ titolo, icona, sezioni, pagina, indietro, inFondo, children }: {
  titolo: ReactNode; icona?: ElementType; sezioni?: ReactNode;
  /** Testata di una pagina a sé: si usa da `PaginaAzienda`. */
  pagina?: boolean;
  /** Da telefono: la freccia al posto dell'icona. */
  indietro?: Indietro;
  /** Da computer e tablet, dopo i comandi: ciò che sta sempre all'estrema destra (la ricerca delle Impostazioni). */
  inFondo?: ReactNode;
  children: ReactNode;
}) {
  const [nodo, setNodo] = useState<HTMLElement | null>(null);
  const posto = useMemo(() => ({ nodo }), [nodo]);
  const telefono = useIsMobile();
  const esterno = useContext(PostoComandi);
  const [postoTelefono, setPostoTelefono] = useState<Posto>({ nodo: null });
  // Da telefono dentro una pagina che ha già la sua testata: qui restano solo le sezioni, sotto la barra.
  // La stessa `key` in tutti i rami: girando il telefono o aprendo un pieghevole si passa da un ramo all'altro, e senza
  // la chiave la pagina sotto si rifaceva da capo, perdendo ciò che si stava scrivendo (01/01/2027).
  if (telefono && esterno && !pagina) return <>{sezioni && <AccantoPagina>{sezioni}</AccantoPagina>}<PostoComandi.Provider key="pagina" value={esterno}>{children}</PostoComandi.Provider></>;
  if (telefono) return <>
    <RigaTelefono titolo={titolo} icona={icona} indietro={indietro} onPosto={setPostoTelefono} />
    {sezioni}
    <PostoComandi.Provider key="pagina" value={postoTelefono}>{children}</PostoComandi.Provider>
  </>;
  if (pagina) return <>
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 print:hidden">
      <TitoloPagina titolo={titolo} icona={icona} />
      {sezioni && <div className="min-w-0 max-w-full max-sm:order-last max-sm:w-full">{sezioni}</div>}
      {inFondo ? (
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5">
          <div ref={setNodo} className="contents" />
          {inFondo}
        </div>
      ) : <div ref={setNodo} className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5 empty:hidden" />}
    </header>
    <PostoComandi.Provider key="pagina" value={posto}>{children}</PostoComandi.Provider>
  </>;
  return <>
    {/* `testata-sezioni`: i comandi si accorciano quando la riga è stretta (cornice-azienda.css), così non vanno
        mai a capo e la pagina sotto resta alla stessa altezza in tutte le sezioni (24/12/2026). */}
    <div className="testata-pagina testata-sezioni"><div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
      <TitoloScheda titolo={titolo} icona={icona} soloComputer />
      {sezioni}
      <div ref={setNodo} className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5 empty:hidden max-sm:ml-0 max-sm:w-full max-sm:justify-start" />
    </div></div>
    <PostoComandi.Provider key="pagina" value={posto}>{children}</PostoComandi.Provider>
  </>;
}

/** Le voci di «⋯» su computer e tablet. */
function VociTendina({ voci }: { voci: VoceAltre[] }) {
  return <>
    {voci.map((v, i) => {
      const Icona = v.icona;
      const nuovoGruppo = v.gruppo && v.gruppo !== voci[i - 1]?.gruppo;
      const dentro = <>{Icona && <Icona className="mr-2 h-4 w-4" />}{v.etichetta}</>;
      return (
        <Fragment key={`${v.gruppo ?? ""}-${v.etichetta}`}>
          {nuovoGruppo && i > 0 && <DropdownMenuSeparator />}
          {nuovoGruppo && <DropdownMenuLabel className="text-xs text-muted-foreground">{v.gruppo}</DropdownMenuLabel>}
          {v.href
            ? <DropdownMenuItem asChild className={v.classe}><Link to={v.href} title={v.title}>{dentro}</Link></DropdownMenuItem>
            : <DropdownMenuItem disabled={v.disabled} title={v.title} className={v.classe} onSelect={v.onSelect}>{dentro}</DropdownMenuItem>}
        </Fragment>
      );
    })}
  </>;
}

/**
 * Un menu «⋯» che la pagina mette da sé fra i comandi, con cose sue in fondo (`children`: sottomenu, esportazioni).
 * Da telefono le stesse voci entrano nel «⋯» della testata, senza un menu dentro il menu, e `children` non c'è.
 */
export function MenuAltre({ etichetta, voci, larghezza = "w-56", bottoneRef, classeBottone, children }: {
  etichetta: string; voci: (VoceAltre | false | null | undefined)[]; larghezza?: string; bottoneRef?: Ref<HTMLButtonElement>; classeBottone?: string; children?: ReactNode;
}) {
  const telefono = useIsMobile();
  const vere = voci.filter((v): v is VoceAltre => !!v);
  if (telefono) return <Voci voci={vere} />;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button ref={bottoneRef} variant="outline" size="icon" className={cn("h-8 w-8", classeBottone)} aria-label={etichetta}><MoreHorizontal className="h-4 w-4" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={larghezza}><VociTendina voci={vere} />{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Un «Nuovo…» che da computer e tablet sta dentro il suo pannello: da telefono sale in testata, al posto di tutti gli
 * altri. `dati` vuoto = chi guarda non può creare. Fuori da una pagina con la testata resta dov'è.
 */
export function NuovoInTestata({ dati, azioni, altre, sempre, children }: {
  dati?: DatiNuovo | false | null; azioni?: ReactNode; altre?: VoceAltre[];
  /** Anche da computer e tablet: `children` serve solo dove la testata non c'è. */
  sempre?: boolean;
  children?: ReactNode;
}) {
  const ospite = useContext(PostoComandi);
  const telefono = useIsMobile();
  if (!ospite || (!telefono && !sempre)) return <>{children}</>;
  return <TestataScheda nuovo={dati || undefined} azioni={azioni} altre={altre} />;
}

export function TestataScheda({ titolo, icona, classeIcona, azioni, altre, nuovo, filtri, indietro, sotto, className, comandiNellePillole }: {
  /** Può mancare solo dentro una testata già disegnata dalla pagina (`PaginaAzienda`). */
  titolo?: ReactNode;
  /** L'icona della scheda, la stessa della barra in alto. */
  icona?: ElementType;
  /** Da telefono: l'icona che ha un colore suo (WhatsApp). */
  classeIcona?: string;
  azioni?: ReactNode;
  altre?: VoceAltre[];
  /** L'azione in evidenza: i dati per il bottone standard, oppure un bottone già fatto (con BOTTONE_NUOVO)
   *  quando apre una finestra propria, come «Scrivi rapportini». */
  nuovo?: DatiNuovo | ReactNode;
  /** Prima dei comandi; da telefono sotto la testata, sempre in vista. */
  filtri?: ReactNode;
  /** Da telefono, nelle pagine che si aprono da un elenco: la freccia al posto dell'icona. */
  indietro?: Indietro;
  /** Da telefono: numero, stato e date del documento, in piccolo sotto il titolo. */
  sotto?: ReactNode;
  className?: string;
  /** La scheda mette già «+»/«⋯» nelle pillole sotto i 1024px: qui i comandi solo da computer. */
  comandiNellePillole?: boolean;
}) {
  const t = useT();
  const ospite = useContext(PostoComandi);
  const telefono = useIsMobile();
  const [postoTelefono, setPostoTelefono] = useState<Posto>({ nodo: null });
  const voci = (altre ?? []).filter(Boolean);
  if (telefono) {
    const comandiTelefono = <>
      <ComandiTelefono posto={ospite ?? postoTelefono} azioni={azioni} altre={voci} principale={sonoDatiNuovo(nuovo) ? <BottonePrincipale dati={nuovo} /> : nuovo} />
      {filtri && <AccantoPagina>{filtri}</AccantoPagina>}
    </>;
    if (ospite) return comandiTelefono;
    return <><RigaTelefono titolo={titolo} icona={icona} classeIcona={classeIcona} indietro={indietro} onPosto={setPostoTelefono} />{sotto && <div className="testata-telefono-sotto">{sotto}</div>}{comandiTelefono}</>;
  }
  const comandi = (
    <>
        {filtri}
        {azioni}
        {voci.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" className="h-8 w-8" aria-label={t("Altre azioni")}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <VociTendina voci={voci} />
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {sonoDatiNuovo(nuovo) ? (
          <Button data-guide-id={nuovo.guideId} size="sm" className={BOTTONE_NUOVO} disabled={nuovo.disabled} title={nuovo.title} aria-label={nuovo.breve ? nuovo.etichetta : undefined} onClick={nuovo.onClick}>
            <Plus className="h-3.5 w-3.5" />
            {nuovo.breve ? <><span className="sm:hidden">{nuovo.breve}</span><span className="max-sm:hidden">{nuovo.etichetta}</span></> : nuovo.etichetta}
          </Button>
        ) : (nuovo as ReactNode)}
    </>
  );
  if (ospite) return ospite.nodo ? createPortal(comandi, ospite.nodo) : null;
  return (
    <div className={cn("testata-pagina flex flex-wrap items-center justify-between gap-x-4 gap-y-2", className)}>
      {icona ? <div className="flex min-w-0 items-center gap-2.5"><TitoloScheda titolo={titolo} icona={icona} /></div> : titolo && <TitoloScheda titolo={titolo} />}
      <div className={cn("flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5 max-sm:w-full max-sm:justify-start", comandiNellePillole && "max-lg:hidden")}>
        {comandi}
      </div>
    </div>
  );
}
