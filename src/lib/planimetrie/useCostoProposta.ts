/**
 * Il costo della variante mentre si disegna: righe quotate e confronto con prima della modifica.
 * È lo stesso conto della scheda e del computo (listino, prezzario, prezzo indicativo; il prezzo a mano vince).
 */
import { useMemo } from "react";
import { usePermissions } from "@/hooks/usePermissions";
import { useFontiPrezzi } from "./fontiPrezzi";
import { costoDellaProposta } from "./costoProposta";
import { conPrezziProposti, tipiDaCercare } from "./prezziProposti";
import { studioVariante } from "./studioImmobiliare";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";

/** Null senza il permesso sui preventivi, fuori da una variante o finché nessuna voce ha un importo. */
export function useCostoProposta(documento: Planimetria, proposta: Planimetria, ambito: string, companyId: string) {
  const { canViewPreventivi } = usePermissions();
  const variante = ambito.startsWith("progetto:") ? ambito.slice("progetto:".length) : "";
  const grezze = useMemo(() => proposta.livelli.some((l) => l.proposte.some((p) => p.id === variante)) ? studioVariante(proposta, variante).righe : [], [proposta, variante]);
  const { fonti } = useFontiPrezzi(companyId, useMemo(() => tipiDaCercare(grezze), [grezze]), canViewPreventivi);
  const righe = useMemo(() => conPrezziProposti(grezze, fonti), [grezze, fonti]);
  const costo = useMemo(() => costoDellaProposta(documento, proposta, ambito, (r) => conPrezziProposti(r, fonti) as typeof r), [documento, proposta, ambito, fonti]);
  return canViewPreventivi && costo && costo.dopo !== null ? { costo: { ...costo, dopo: costo.dopo }, righe } : null;
}
