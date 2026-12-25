/** La storia di una persona, dal fatto più recente: si ricava da ciò che è già registrato, non si scrive a mano. */
import type { HrProfilo } from "@/types/hr";
import type { HrDocumento } from "@/types/hrDocumenti";

export type TipoFatto = "contratto" | "costo" | "documento" | "dpi" | "cantiere" | "squadra";
export interface Fatto { id: string; data: string; tipo: TipoFatto; testo: string; valori?: Record<string, string> }
export interface FontiStoria {
  persona: Pick<HrProfilo, "data_assunzione" | "data_cessazione">;
  oggi: string;
  documenti?: Pick<HrDocumento, "id" | "titolo" | "categoria" | "created_at">[];
  costi?: { id: string; valido_dal: string; costo_orario: number | null }[];
  dpi?: { id: string; dpi_type: string; consegna_date: string; return_date: string | null }[];
  cantieri?: { id: string; nome: string; dal: string | null }[];
  squadra?: { nome: string; dal: string } | null;
}
const giorno = (v: string) => v.slice(0, 10);
const giornoRoma = (v: string) => new Date(v).toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
export const nomeDpi = (tipo: string) => { const x = tipo.replace(/_/g, " "); return x.charAt(0).toUpperCase() + x.slice(1); };

export function storiaPersona(f: FontiStoria, euro: (n: number) => string, categoria: (c: string) => string): Fatto[] {
  const fatti: Fatto[] = [];
  const { data_assunzione: dal, data_cessazione: al } = f.persona;
  if (dal) fatti.push({ id: "assunzione", data: giorno(dal), tipo: "contratto", testo: "Assunzione" });
  if (al && al <= f.oggi) fatti.push({ id: "fine", data: giorno(al), tipo: "contratto", testo: "Fine del rapporto" });
  // La prima riga («-infinity») è il costo di prima della storia: serve solo a dire da quanto si partiva.
  const costi = [...(f.costi ?? [])].sort((a, b) => (/^\d/.test(a.valido_dal) ? a.valido_dal : "").localeCompare(/^\d/.test(b.valido_dal) ? b.valido_dal : ""));
  costi.forEach((c, i) => {
    if (!/^\d/.test(c.valido_dal) || c.costo_orario == null) return;
    const prima = costi[i - 1]?.costo_orario;
    fatti.push({ id: `costo-${c.id}`, data: giorno(c.valido_dal), tipo: "costo", ...(prima != null && Number(prima) > 0
      ? { testo: "Costo orario da {prima} a {dopo}", valori: { prima: euro(Number(prima)), dopo: euro(Number(c.costo_orario)) } }
      : { testo: "Costo orario: {dopo}", valori: { dopo: euro(Number(c.costo_orario)) } }) });
  });
  for (const d of f.documenti ?? []) if (d.created_at) fatti.push({ id: `doc-${d.id}`, data: giornoRoma(d.created_at), tipo: "documento", testo: "Documento aggiunto: {nome}", valori: { nome: d.titolo || categoria(d.categoria) } });
  for (const d of f.dpi ?? []) {
    fatti.push({ id: `dpi-${d.id}`, data: giorno(d.consegna_date), tipo: "dpi", testo: "DPI consegnato: {nome}", valori: { nome: nomeDpi(d.dpi_type) } });
    if (d.return_date) fatti.push({ id: `dpi-reso-${d.id}`, data: giorno(d.return_date), tipo: "dpi", testo: "DPI restituito: {nome}", valori: { nome: nomeDpi(d.dpi_type) } });
  }
  for (const c of f.cantieri ?? []) if (c.dal && c.dal <= f.oggi) fatti.push({ id: `cantiere-${c.id}-${c.dal}`, data: giorno(c.dal), tipo: "cantiere", testo: "In cantiere: {nome}", valori: { nome: c.nome } });
  if (f.squadra) fatti.push({ id: "squadra", data: giornoRoma(f.squadra.dal), tipo: "squadra", testo: "Entra in squadra: {nome}", valori: { nome: f.squadra.nome } });
  return fatti.sort((a, b) => b.data.localeCompare(a.data));
}
