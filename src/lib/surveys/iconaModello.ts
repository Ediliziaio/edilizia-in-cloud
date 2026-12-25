import { createElement } from "react";
import {
  AppWindow, Bath, ClipboardList, CookingPot, DoorOpen, Grid2x2, Hammer, Home, Layers, Snowflake, Sun, Umbrella, Waves, Zap, type LucideIcon,
} from "lucide-react";

/** Un'icona per categoria di modello, nello stesso tratto del resto dell'app (prima erano faccine del telefono). */
const ICONE: Record<string, LucideIcon> = {
  infissi: AppWindow, bagno: Bath, fotovoltaico: Sun, ristrutturazione: Hammer, cucina: CookingPot, cappotto: Layers, tetto: Home,
  impianti: Zap, pavimentazioni: Grid2x2, porte_interne: DoorOpen, climatizzazione: Snowflake, pergole: Umbrella, piscine: Waves,
};
export const IconaModello = ({ categoria, className }: { categoria: string; className?: string }) =>
  createElement(ICONE[categoria] ?? ClipboardList, { className, "aria-hidden": true });
