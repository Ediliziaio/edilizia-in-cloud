/**
 * Da telefono i comandi di una pagina stanno tutti nel «⋯» della testata. Un menu a tendina messo fra quei comandi
 * sarebbe un menu dentro il menu: qui dentro le sue voci si leggono in fila con le altre, col nome del menu sopra.
 * Lo accende `ComandiTelefono`; finestre e riquadri aperti da lì tornano ai menu normali.
 */
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { Check } from "lucide-react";

/** `generico`: il nome che non aggiunge niente («Altre azioni») e quindi non si ripete sopra le voci. */
export const MenuPiatto = React.createContext<{ generico: string } | null>(null);
const Scelta = React.createContext<{ valore?: string; cambia?: (v: string) => void }>({});

export const SenzaMenuPiatto = ({ children }: { children: React.ReactNode }) => <MenuPiatto.Provider value={null}>{children}</MenuPiatto.Provider>;

type Figli = { children?: React.ReactNode; "aria-label"?: string; disabled?: boolean };
const testoDi = (n: React.ReactNode): string =>
  typeof n === "string" || typeof n === "number" ? String(n)
    : Array.isArray(n) ? n.map(testoDi).join("")
      : React.isValidElement<Figli>(n) ? testoDi(n.props.children) : "";

/** Il nome del menu: quello del suo bottone. */
export function TitoloPiatto({ children, "aria-label": nome }: Figli) {
  const generico = React.useContext(MenuPiatto)?.generico;
  const bottone = React.isValidElement<Figli>(children) ? children.props : undefined;
  const testo = (nome ?? bottone?.["aria-label"] ?? testoDi(children)).trim();
  return !testo || (!!generico && testo.startsWith(generico)) || /^(altro|azioni)$/i.test(testo) ? null : <p className="menu-telefono-gruppo">{testo}</p>;
}

/** Il bottone del menu spento (un'azione in corso) spegne tutte le voci. */
export function CorpoPiatto({ children, trigger }: { children?: React.ReactNode; trigger: React.ElementType }) {
  const spento = React.Children.toArray(children).some((c) => {
    if (!React.isValidElement<Figli>(c) || c.type !== trigger) return false;
    return !!c.props.disabled || (React.isValidElement<Figli>(c.props.children) && !!c.props.children.props.disabled);
  });
  return <fieldset disabled={spento} className="contents">{children}</fieldset>;
}

type VoceProps = {
  asChild?: boolean; children?: React.ReactNode; className?: string; disabled?: boolean; title?: string;
  onClick?: (e: never) => void; onSelect?: (e: Event) => void; ruolo?: string; acceso?: boolean; "aria-label"?: string;
};
export const VocePiatta = React.forwardRef<HTMLElement, VoceProps>(({ asChild, children, className, disabled, onClick, onSelect, ruolo = "menuitem", acceso, title, "aria-label": nome }, ref) => {
  const premi = (e: React.MouseEvent) => {
    if (disabled) { e.preventDefault(); return; }
    (onClick as ((e: React.MouseEvent) => void) | undefined)?.(e);
    onSelect?.(new Event("menu.itemSelect", { cancelable: true }));
  };
  const comuni = { role: ruolo, className, title, "aria-label": nome, onClick: premi, "aria-checked": acceso };
  if (asChild) return <Slot ref={ref} {...comuni} aria-disabled={disabled || undefined}>{children}</Slot>;
  return <button type="button" ref={ref as React.Ref<HTMLButtonElement>} {...comuni} disabled={disabled}>
    {children}{acceso && <Check aria-hidden="true" className="ml-auto" />}
  </button>;
});
VocePiatta.displayName = "VocePiatta";

export function GruppoScelta({ value, onValueChange, children }: { value?: string; onValueChange?: (v: string) => void; children?: React.ReactNode }) {
  return <Scelta.Provider value={{ valore: value, cambia: onValueChange }}>{children}</Scelta.Provider>;
}
export function VoceScelta({ value, ...resto }: VoceProps & { value: string }) {
  const { valore, cambia } = React.useContext(Scelta);
  return <VocePiatta {...resto} ruolo="menuitemradio" acceso={valore === value} onSelect={() => cambia?.(value)} />;
}
