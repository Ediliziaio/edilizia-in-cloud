/** Le opzioni della stanza: le usano il modulo delle scelte e il riepilogo. */
import { Bath, Bed, BookOpen, CookingPot, DoorOpen, HelpCircle, LayoutList, Sofa, UtensilsCrossed, Wine } from "lucide-react";
import type { IntensitaTrasformazione, TipoStanza } from "@/modules/render-stanza/lib/types";

export const TIPI_STANZA: { value: TipoStanza; label: string; icon: typeof Sofa }[] = [
  { value: "cucina", label: "Cucina", icon: CookingPot },
  { value: "soggiorno", label: "Soggiorno", icon: Sofa },
  { value: "camera_da_letto", label: "Camera da letto", icon: Bed },
  { value: "bagno", label: "Bagno", icon: Bath },
  { value: "studio", label: "Studio", icon: BookOpen },
  { value: "ingresso", label: "Ingresso", icon: DoorOpen },
  { value: "taverna", label: "Taverna", icon: Wine },
  { value: "sala_da_pranzo", label: "Sala da pranzo", icon: UtensilsCrossed },
  { value: "corridoio", label: "Corridoio", icon: LayoutList },
  { value: "altro", label: "Altro", icon: HelpCircle },
];

export const INTENSITA: { value: IntensitaTrasformazione; label: string; desc: string }[] = [
  { value: "leggero", label: "Leggero", desc: "Solo gli interventi selezionati, il resto resta identico" },
  { value: "medio", label: "Medio", desc: "Interventi + armonizzazione degli elementi circostanti" },
  { value: "radicale", label: "Radicale", desc: "Redesign completo mantenendo la struttura architettonica" },
];
