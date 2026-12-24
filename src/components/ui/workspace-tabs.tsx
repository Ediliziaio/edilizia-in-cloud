import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { LayoutGroup, MotionConfig, motion } from "framer-motion";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { seguiLuce } from "@/lib/luceVetro";
import "./fish-agent-pipeline.css";

/** `icon` resta nei dati (la usa il titolo della pagina), ma nella barra non si disegna: solo il nome (24/12/2026). */
type WorkspaceTab = { id: string; label: string; shortLabel?: string; icon?: LucideIcon; disabled?: boolean; title?: string; /** Un numero accanto al nome (es. da leggere). */ badge?: ReactNode };

/** Le schede che non stanno sulla riga, a gruppi, dietro un'ultima voce della barra. Se una è aperta, la voce ne prende il nome. */
export type MenuSchede = { etichetta: string; gruppi: readonly { titolo?: string; voci: readonly { id: string; label: string; disabled?: boolean; badge?: ReactNode }[] }[]; onCambia: (id: string) => void };

const SEGNO = { type: "spring", stiffness: 500, damping: 38, mass: 0.65 } as const;

/**
 * Telefono: quante schede ci stanno intere e quanto è larga ognuna. Le altre vanno dietro «Altro», che riserva lo
 * spazio del nome più lungo che può prendere: scegliendone una le prime non si spostano. Senza misure (prove, stampa)
 * si mostrano tutte.
 */
function useSchedeIntere(attivo: boolean, quante: number, conMenu: boolean, barra: RefObject<HTMLElement>, misura: RefObject<HTMLElement>) {
  const [stato, setStato] = useState<{ intere: number; larghe: number[]; altro: number }>({ intere: quante, larghe: [], altro: 0 });
  useLayoutEffect(() => {
    const riga = barra.current;
    const righello = misura.current;
    if (!attivo || !riga || !righello) return;
    const conta = () => {
      const stile = getComputedStyle(riga);
      const spazio = riga.clientWidth - parseFloat(stile.paddingLeft || "0") - parseFloat(stile.paddingRight || "0");
      const larghe = [...righello.children].map((c) => c.getBoundingClientRect().width);
      const altro = larghe.pop() ?? 0;
      const freccia = 18;
      const passo = parseFloat(stile.columnGap) || 0;
      const nomi = larghe.slice(0, quante);
      const extra = larghe.slice(quante);
      const somma = (n: number) => nomi.slice(0, n).reduce((s, w) => s + w + passo, 0);
      const ultimo = (n: number) => Math.max(altro, ...nomi.slice(n), ...extra) + freccia;
      let n = quante;
      if (spazio > 0 && (conMenu || somma(quante) - passo > spazio)) while (n > 1 && somma(n) + ultimo(n) > spazio) n--;
      const nuovo = { intere: n, larghe: spazio > 0 ? nomi : [], altro: spazio > 0 ? ultimo(n) : 0 };
      setStato((prima) => (JSON.stringify(prima) === JSON.stringify(nuovo) ? prima : nuovo));
    };
    conta();
    if (typeof ResizeObserver === "undefined") return;
    // Il righello cambia anche quando arrivano i caratteri o si cambia lingua.
    const osserva = new ResizeObserver(conta);
    osserva.observe(riga);
    osserva.observe(righello);
    return () => osserva.disconnect();
  }, [attivo, quante, conMenu, barra, misura]);
  return attivo ? { ...stato, intere: Math.min(stato.intere, quante) } : { intere: quante, larghe: [], altro: 0 };
}

export function WorkspaceTabs({ items: tutte, selected, label, className, menu: menuPagina, onCambia }: {
  items: readonly WorkspaceTab[];
  selected: string;
  label: string;
  className?: string;
  menu?: MenuSchede;
  /** Serve da telefono, dove le schede che non ci stanno si scelgono da «Altro». */
  onCambia?: (id: string) => void;
}) {
  const t = useT();
  const group = useId();
  const barra = useRef<HTMLDivElement>(null);
  const misura = useRef<HTMLDivElement>(null);
  const telefono = useIsMobile() && !!onCambia;
  const vociMenu = menuPagina?.gruppi.flatMap((g) => g.voci) ?? [];
  const { intere, larghe, altro } = useSchedeIntere(telefono, tutte.length, vociMenu.length > 0, barra, misura);
  const items = tutte.slice(0, intere);
  const nascoste = tutte.slice(intere);
  const menu: MenuSchede | undefined = nascoste.length === 0 ? menuPagina : {
    etichetta: menuPagina?.etichetta ?? t("Altro"),
    gruppi: [{ voci: nascoste }, ...(menuPagina?.gruppi ?? [])],
    onCambia: (id) => (nascoste.some((v) => v.id === id) ? onCambia : menuPagina?.onCambia)?.(id),
  };
  const scheda = nascoste.find((v) => v.id === selected);
  const nelMenu = scheda ? { label: scheda.shortLabel ?? scheda.label } : vociMenu.find((v) => v.id === selected);
  useEffect(() => seguiLuce(barra.current?.closest<HTMLElement>(".eic-workspace") ?? null), []);
  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup id={group}>
        <TabsList ref={barra} aria-label={label} className={cn("eic-workspace-tabs flex h-auto w-full flex-wrap justify-start max-sm:flex-nowrap", className)}>
          {items.map(({ id, label, shortLabel, disabled, title, badge }, i) => (
            <TabsTrigger key={id} value={id} disabled={disabled} title={title} style={larghe[i] ? { flexBasis: larghe[i] } : undefined} className="eic-workspace-tab relative isolate shrink-0 gap-1.5 px-3 sm:px-3.5 sm:py-2">
              {selected === id && (
                <motion.span aria-hidden="true" className="eic-workspace-tab-marker" layoutId="current-tab"
                  transition={SEGNO} />
              )}
              <span className={shortLabel ? "relative hidden xl:inline" : "relative"}><span className="eic-scheda-testo" data-testo={label}>{label}</span></span>
              {shortLabel && <span className="relative xl:hidden"><span className="eic-scheda-testo" data-testo={shortLabel}>{shortLabel}</span></span>}
              {badge && <span className="relative inline-flex empty:hidden">{badge}</span>}
            </TabsTrigger>
          ))}
          {menu && menu.gruppi.some((g) => g.voci.length > 0) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" data-state-scheda={nelMenu ? "active" : "inactive"} style={altro ? { flexBasis: altro } : undefined}
                  className="eic-workspace-tab eic-scheda-altro relative isolate inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3.5 sm:py-2">
                  {nelMenu && <motion.span aria-hidden="true" className="eic-workspace-tab-marker" layoutId="current-tab" transition={SEGNO} />}
                  <span className="relative">{nelMenu?.label ?? menu.etichetta}</span>
                  <ChevronDown aria-hidden="true" className="relative size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-52">
                {menu.gruppi.filter((g) => g.voci.length > 0).map((g, i) => (
                  <DropdownMenuGroup key={g.titolo ?? i}>
                    {g.titolo && <DropdownMenuLabel className="text-xs text-muted-foreground">{g.titolo}</DropdownMenuLabel>}
                    {g.voci.map((v) => (
                      <DropdownMenuItem key={v.id} className={cn(v.id === selected && "font-semibold text-foreground")} disabled={v.disabled} onSelect={() => menu.onCambia(v.id)}>{v.label}{v.badge && <span className="ml-auto inline-flex pl-3 empty:hidden">{v.badge}</span>}</DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </TabsList>
        {telefono && (
          <div ref={misura} aria-hidden="true" className="eic-schede-misura">
            {tutte.map((v) => <span key={v.id} className="eic-workspace-tab">{v.shortLabel ?? v.label}{v.badge && <span className="ml-1.5 inline-flex empty:hidden">{v.badge}</span>}</span>)}
            {vociMenu.map((v) => <span key={v.id} className="eic-workspace-tab">{v.label}</span>)}
            <span className="eic-workspace-tab">{menuPagina?.etichetta ?? t("Altro")}</span>
          </div>
        )}
      </LayoutGroup>
    </MotionConfig>
  );
}
