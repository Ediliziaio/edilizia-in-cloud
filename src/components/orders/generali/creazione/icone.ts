// src/components/orders/generali/creazione/icone.ts
// Un disegno per ogni tipo di commessa generale: lo stesso nella scelta del tipo e nella creazione.
import { Building, Building2, Hammer, Layers, Wrench, type LucideIcon } from "lucide-react";
import type { ModelloGenerale } from "@/lib/orders/commesseGenerali";

export const ICONE_GENERALE: Record<ModelloGenerale, LucideIcon> = {
  appalto: Layers, sviluppo: Building2, compravendita: Hammer, manutenzione: Wrench, condominio: Building,
};
