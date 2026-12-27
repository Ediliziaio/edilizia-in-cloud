/**
 * La testata da telefono, uguale in tutte le pagine dell'area azienda (24/12/2026). L'utente: «se cambio pagina, il
 * bottone, quello più a destra, cambia […] e in alcuni casi non funziona, quindi non c'è uniformità».
 *
 * Lo schema è quello di computer e tablet, su una riga alta 40px:
 *   icona e titolo · «⋯» con tutte le azioni secondarie · l'azione principale, sempre ultima a destra.
 * Il «+» ha un posto suo: se una scheda non ha un'azione principale il posto resta vuoto e «⋯» non si sposta.
 *
 * Non si usa da sola: la disegnano `PaginaAzienda` e `TestataScheda` sotto i 768px.
 */
import { createContext, Fragment, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ElementType, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { ArrowLeft, MoreHorizontal, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MenuPiatto } from "@/components/ui/menu-piatto";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface VoceAltre {
  etichetta: string;
  icona?: ElementType;
  onSelect?: () => void;
  disabled?: boolean;
  /** Titoletto che apre un gruppo nel menu (es. «Esporta»). */
  gruppo?: string;
  /** La voce porta a una pagina: è un collegamento, si apre anche in un'altra scheda. */
  href?: string;
  title?: string;
  /** Lavoro da scrivania (importazioni, esportazioni): da telefono non c'è. */
  soloComputer?: boolean;
  /** Classi della voce nel menu del computer, per quelle che lì si vedono solo sotto una certa larghezza. */
  classe?: string;
}

export type DatiNuovo = {
  guideId?: string;
  etichetta: string;
  /** Da tablet, accanto al titolo. */
  breve?: string;
  /** Da telefono: il segno sul bottone, se l'azione non crea niente (di serie è «+»). */
  icona?: ElementType;
  onClick: () => void;
  disabled?: boolean;
  /** Perché non si può premere: da telefono lo dice il tocco. */
  title?: string;
};

/** La freccia al posto dell'icona. */
export type Indietro = { etichetta: string; onClick: () => void; disabled?: boolean };

/** Dove una scheda manda i suoi comandi quando la testata la disegna già la pagina. Da telefono i posti sono due. */
export type Posto = { nodo: HTMLElement | null; menu?: HTMLElement | null; principale?: HTMLElement | null };
export const PostoComandi = createContext<Posto | null>(null);

/** Posto delle sotto-sezioni e dei filtri della pagina: accanto al titolo, da telefono e tablet sotto la barra. */
export const PostoAccanto = createContext<{ nodo: HTMLElement | null; conta: (n: 1 | -1) => void } | null>(null);

/**
 * Da telefono la freccia indietro è una sola: quella accanto al titolo, sempre nello stesso punto. La dà la cornice
 * dell'app quando si è dentro una scheda (commessa, cliente, modulo); la sua, accanto al logo, resta solo dove una
 * pagina non ha ancora la testata.
 */
export const IndietroApp = createContext<(() => void) | null>(null);

/** Un documento aperto in una finestra ha la testata sua: non prende la freccia né il posto dei comandi della pagina sotto. */
export function TestataAParte({ children }: { children: ReactNode }) {
  return <IndietroApp.Provider value={null}><PostoComandi.Provider value={null}><PostoAccanto.Provider value={null}>{children}</PostoAccanto.Provider></PostoComandi.Provider></IndietroApp.Provider>;
}

/** Le sotto-sezioni della scheda aperta (`VisteElenco`), accanto al titolo. Fuori da una `PaginaAzienda` restano dove sono. */
export function AccantoPagina({ children }: { children: ReactNode }) {
  const posto = useContext(PostoAccanto);
  const conta = posto?.conta;
  // Prima che si disegni: il posto compare insieme alla scheda, senza un salto.
  useLayoutEffect(() => {
    conta?.(1);
    return () => conta?.(-1);
  }, [conta]);
  if (!posto) return <>{children}</>;
  return posto.nodo ? createPortal(children, posto.nodo) : null;
}

/** Le voci di «⋯» da telefono: righe alte 44px, a gruppi come nel menu del computer. */
export function Voci({ voci }: { voci: VoceAltre[] }) {
  return <>
    {voci.filter((v) => !v.soloComputer).map((v, i, tutte) => {
      const Icona = v.icona;
      const dentro = <>{Icona && <Icona aria-hidden="true" />}<span>{v.etichetta}</span></>;
      return (
        <Fragment key={`${v.gruppo ?? ""}-${v.etichetta}`}>
          {v.gruppo && v.gruppo !== tutte[i - 1]?.gruppo && <p className="menu-telefono-gruppo">{v.gruppo}</p>}
          {v.href
            ? <Link role="menuitem" to={v.href} title={v.title}>{dentro}</Link>
            : <button type="button" role="menuitem" disabled={v.disabled} title={v.title} onClick={v.onSelect}>{dentro}</button>}
        </Fragment>
      );
    })}
  </>;
}

/** Il «+»: una forma e una misura sole. Se non si può premere, il tocco dice perché. */
export function BottonePrincipale({ dati }: { dati: DatiNuovo }) {
  const Icona = dati.icona ?? Plus;
  const spiega = dati.disabled && dati.title;
  return (
    <Button data-guide-id={dati.guideId} type="button" className="icona-propria" aria-label={dati.etichetta} title={dati.title} disabled={dati.disabled && !spiega}
      aria-disabled={dati.disabled || undefined} onClick={spiega ? () => toast({ title: dati.title }) : dati.onClick}>
      <Icona aria-hidden="true" />
    </Button>
  );
}

/** Ciò che una scheda porta nella testata da telefono: secondarie nel «⋯», principale al suo posto. */
export function ComandiTelefono({ posto, azioni, altre, principale }: { posto: Posto; azioni?: ReactNode; altre: VoceAltre[]; principale?: ReactNode }) {
  const t = useT();
  const generico = t("Altre azioni");
  const piatto = useMemo(() => ({ generico }), [generico]);
  return <>
    {posto.menu && createPortal(<><MenuPiatto.Provider value={piatto}>{azioni}</MenuPiatto.Provider>{altre.length > 0 && <Voci voci={altre} />}</>, posto.menu)}
    {posto.principale && principale ? createPortal(principale, posto.principale) : null}
  </>;
}

/** Una voce con la sola icona nel menu si legge col suo nome; se non c'è niente da mostrare, «⋯» sparisce. */
function preparaMenu(menu: HTMLElement): boolean {
  for (const b of menu.querySelectorAll<HTMLElement>("button, a")) {
    const nome = b.textContent?.trim() ? "" : b.getAttribute("aria-label") ?? b.title;
    if (nome && b.dataset.etichetta !== nome) b.dataset.etichetta = nome;
    else if (!nome && b.dataset.etichetta) delete b.dataset.etichetta;
  }
  // «Si vede» vuol dire che nessuno, da lì fino al menu, è nascosto: il menu chiuso non conta.
  return [...menu.querySelectorAll<HTMLElement>("button, a, input, select")].some((c) => {
    for (let n: HTMLElement | null = c; n && n !== menu; n = n.parentElement) if (getComputedStyle(n).display === "none") return false;
    return true;
  });
}

/**
 * «⋯» da telefono. Il riquadro resta sempre montato, anche da chiuso: le finestre che i comandi aprono vivono dentro
 * i comandi stessi, e smontandoli si chiuderebbero appena aperte.
 */
function MenuAzioni({ onNodo }: { onNodo: (n: HTMLElement | null) => void }) {
  const t = useT();
  const id = useId();
  const [aperto, setAperto] = useState(false);
  const [pieno, setPieno] = useState(false);
  const contenitore = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement | null>(null);
  const bottone = useRef<HTMLButtonElement>(null);

  const prendi = useCallback((n: HTMLDivElement | null) => { menu.current = n; onNodo(n); }, [onNodo]);

  useLayoutEffect(() => {
    const nodo = menu.current;
    if (!nodo) return;
    const guarda = () => setPieno(preparaMenu(nodo));
    // Ascolto diretto sul nodo: i comandi arrivano da un'altra parte della pagina e per React non sono figli del menu.
    // Una tendina o un riquadro aperti da qui si agganciano alla voce: il menu resta aperto. Ogni altra azione lo chiude.
    const scelto = (e: MouseEvent) => {
      const voce = (e.target as Element).closest("button, a, [role='menuitem']");
      if (voce && !voce.closest("[data-riquadro]") && !/^(menu|listbox|true)$/.test(voce.getAttribute("aria-haspopup") ?? "")) setAperto(false);
    };
    guarda();
    const osserva = new MutationObserver(guarda);
    osserva.observe(nodo, { childList: true, subtree: true, characterData: true });
    window.addEventListener("resize", guarda);
    nodo.addEventListener("click", scelto);
    return () => { osserva.disconnect(); window.removeEventListener("resize", guarda); nodo.removeEventListener("click", scelto); };
  }, []);

  useEffect(() => {
    if (!aperto) return;
    const fuori = (e: PointerEvent) => { if (!contenitore.current?.contains(e.target as Node) && !(e.target as Element).closest?.("[data-radix-popper-content-wrapper]")) setAperto(false); };
    const tasto = (e: KeyboardEvent) => { if (e.key === "Escape") { setAperto(false); bottone.current?.focus(); } };
    document.addEventListener("pointerdown", fuori);
    document.addEventListener("keydown", tasto);
    return () => { document.removeEventListener("pointerdown", fuori); document.removeEventListener("keydown", tasto); };
  }, [aperto]);

  return (
    <div ref={contenitore} className={cn("menu-telefono", !pieno && "hidden")}>
      <Button ref={bottone} type="button" variant="outline" aria-label={t("Altre azioni")} aria-haspopup="menu" aria-expanded={aperto} aria-controls={id}
        onClick={() => setAperto((a) => !a)}>
        <MoreHorizontal aria-hidden="true" />
      </Button>
      <div ref={prendi} id={id} role="menu" aria-label={t("Altre azioni")} hidden={!aperto} className="menu-telefono-voci eic-tinta" />
    </div>
  );
}

/** La riga: icona (o freccia indietro), titolo, «⋯», azione principale. */
export function RigaTelefono({ titolo, icona: Icona, classeIcona, indietro, onPosto, className }: {
  titolo: ReactNode;
  icona?: ElementType;
  classeIcona?: string;
  indietro?: Indietro;
  onPosto: (p: Posto) => void;
  className?: string;
}) {
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [principale, setPrincipale] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => onPosto({ nodo: null, menu, principale }), [menu, principale, onPosto]);
  const t = useT();
  const indietroApp = useContext(IndietroApp);
  const torna: Indietro | undefined = indietro ?? (indietroApp ? { etichetta: t("Torna indietro"), onClick: indietroApp } : undefined);
  return (
    <div className={cn("testata-telefono print:hidden", className)}>
      {torna
        ? <Button type="button" variant="ghost" className="testata-telefono-indietro" aria-label={torna.etichetta} disabled={torna.disabled} onClick={torna.onClick}><ArrowLeft aria-hidden="true" /></Button>
        : Icona && <span className={cn("eic-workspace-icon eic-icona-pagina", classeIcona)}><Icona aria-hidden="true" /></span>}
      <h1>{titolo}</h1>
      <MenuAzioni onNodo={setMenu} />
      <div ref={setPrincipale} className="posto-principale" data-azione-principale="" />
    </div>
  );
}
