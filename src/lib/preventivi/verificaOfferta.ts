export type DocumentoLeggibile = {
  numPages: number;
  getPage: (
    i: number,
  ) => Promise<{
    getTextContent?: () => Promise<{ items: readonly unknown[] }>;
  }>;
};
export type EsitoPagina = { pagina: number; note: string[] };
export function verificaPagina(testo: string) {
  const note: string[] = [];
  if (testo.replace(/\s/g, "").length < 25)
    note.push("Poco testo, controlla il contenuto visivo");
  if (
    /\b(?:NaN|undefined|Infinity)\b|\[object Object\]|\{\{[^}]+\}\}/i.test(
      testo,
    )
  )
    note.push("Valore da correggere");
  if (
    /immagin[ei] (?:puramente )?(?:illustrativ[ae]|di esempio)|foto (?:di repertorio|illustrativa)/i.test(
      testo,
    )
  )
    note.push("Immagine illustrativa");
  if (
    /(?:iva|validità|prezzo|tempi)\s*[:·]?\s*da (?:definire|confermare|concordare)/i.test(
      testo,
    )
  )
    note.push("Dato da confermare");
  if (
    /(?:voce senza descrizione|descrizione mancante|senza descrizione)/i.test(
      testo,
    )
  )
    note.push("Descrizione mancante");
  if (/\b(?:cliente (?:demo|dimostrativo)|impresa esempio|testo segnaposto|esempio per l[’']anteprima|example\.invalid)\b/i.test(testo))
    note.push("Testo dimostrativo da sostituire");
  if (/\b(?:foto|immagine) (?:mancante|non (?:fornita|disponibile|caricata))\b/i.test(testo))
    note.push("Controlla la foto mancante");
  if (/\bprezzo (?:mancante|non inserito|non disponibile)\b/i.test(testo))
    note.push("Prezzo mancante");
  return note;
}
export async function verificaPagine(
  doc: DocumentoLeggibile,
  attivo = () => true,
) {
  const pagine: EsitoPagina[] = [];
  for (let i = 1; i <= doc.numPages && attivo(); i++) {
    const pagina = await doc.getPage(i);
    if (!pagina.getTextContent) throw Error("Testo non disponibile");
    const { items } = await pagina.getTextContent();
    const testo = items
      .map((x) =>
        typeof x === "object" && x && "str" in x ? String(x.str) : "",
      )
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    const note = verificaPagina(testo);
    if (note.length) pagine.push({ pagina: i, note });
  }
  return pagine;
}
export function verificaInvio(
  p: {
    clientName: string;
    subtotal: number;
    vatAmount: number;
    total: number;
    validityDays?: number;
  },
  email: string,
) {
  const note: string[] = [];
  if (!p.clientName.trim()) note.push("Inserisci il nome del cliente");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
    note.push("Verifica l’indirizzo email");
  if (
    ![p.total, p.subtotal, p.vatAmount].every(Number.isFinite) ||
    p.total <= 0 ||
    Math.abs(p.subtotal + p.vatAmount - p.total) > 0.03
  )
    note.push("Verifica imponibile, IVA e totale");
  if (!Number.isInteger(p.validityDays ?? 30) || (p.validityDays ?? 30) <= 0)
    note.push("Verifica i giorni di validità");
  return note;
}
