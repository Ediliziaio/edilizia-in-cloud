// Più imprese insieme (docs/piano-nuovi-tipi-di-commessa.md, tappa 7): chi altro fa l'appalto e con che quota.
// Sta in dati.appalto.altre_imprese come testo, una riga per impresa («Rossi srl: 30%»): il database accetta solo valori semplici.

export interface Impresa { nome: string; quota: number | null }

const numero = (v: string): number | null => {
  const n = Number(v.trim().replace("%", "").trim().replace(",", "."));
  return v.trim() && Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
};
export const quotaIt = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 3 });

export function leggiImprese(testo: unknown): Impresa[] {
  if (typeof testo !== "string") return [];
  return testo.split("\n").map((x) => x.trim()).filter(Boolean).map((riga) => {
    const m = /^(.*?):\s*([\d.,]+)\s*%$/.exec(riga);
    return m && numero(m[2]) !== null ? { nome: m[1].trim(), quota: numero(m[2]) } : { nome: riga, quota: null };
  });
}

/** Le righe del modulo, coi numeri ancora come si scrivono. */
export interface RigaImpresa { nome: string; quota: string }
export const righeImprese = (testo: string): RigaImpresa[] => (testo ? testo.split("\n") : []).map((riga) => {
  const m = /^(.*):\s*([^:]*?)\s*%$/.exec(riga);
  return m ? { nome: m[1], quota: m[2] } : { nome: riga, quota: "" };
});
export const testoImprese = (righe: readonly RigaImpresa[]): string =>
  righe.length === 1 && !righe[0].nome && !righe[0].quota.trim() ? " " // una riga vuota resta una riga, mentre si riscrive il nome
    : righe.map((r) => { const nome = r.nome.replace(/\n/g, " "); return r.quota.trim() ? `${nome}: ${r.quota.trim()}%` : nome; }).join("\n");
/** Prima di salvare: via le righe vuote. null se una quota non si legge o manca un nome. */
export function impreseDaSalvare(testo: string): string | null {
  const righe = righeImprese(testo).filter((r) => r.nome.trim() || r.quota.trim());
  if (righe.some((r) => !r.nome.trim() || (r.quota.trim() && numero(r.quota) === null))) return null;
  return testoImprese(righe.map((r) => ({ nome: r.nome.trim(), quota: r.quota })));
}

/** La nostra quota più quelle delle altre; null se ne manca una. */
export function totaleQuote(nostra: number | null, altre: readonly Impresa[]): number | null {
  if (nostra === null || altre.length === 0 || altre.some((i) => i.quota === null)) return null;
  return Math.round((nostra + altre.reduce((s, i) => s + (i.quota ?? 0), 0)) * 1000) / 1000;
}
