import type { CantiereOperativo } from "@/lib/programmazione/assegnazioni";

export const selectClass = "h-9 min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const etichetta = (c: CantiereOperativo) => c.cliente || c.descrizione || c.codice || "Cantiere";
export const dataIt = (s: string | null) => s ? new Date(`${s.slice(0, 10)}T12:00:00Z`).toLocaleDateString("it-IT", { timeZone: "UTC" }) : "Non indicata";
