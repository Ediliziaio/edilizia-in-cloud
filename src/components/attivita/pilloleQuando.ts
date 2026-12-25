import type { DashboardTaskFilter } from "@/lib/attivita/dashboardTasks";
import type { Pillola } from "./BarraAttivita";

/** Le pillole «Quando» con i loro numeri, nello stesso ordine ovunque; senza numeri (dati non ancora letti) restano solo i nomi. */
export const pilloleQuando = (conta?: Record<DashboardTaskFilter, number>): Pillola<DashboardTaskFilter>[] => ([
  ["tutte", "Aperte"], ["scadute", "Scadute"], ["oggi", "Oggi"], ["settimana", "7 giorni"], ["revisione", "In revisione"],
  ["attesa", "In attesa"], ["senza-data", "Senza data"], ["completate", "Completate"],
] as const).map(([chiave, etichetta]) => ({ chiave, etichetta, numero: conta?.[chiave], allarme: chiave === "scadute" }));
