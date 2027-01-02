/**
 * Il periodo «dal … al …» dei filtri delle fatture (18/12/2026).
 *
 * Un campo data del browser, mentre si scrive l'anno una cifra alla volta, dichiara date
 * vere ma assurde: «0002-01-01», «0020-01-01»… Scriverle nel filtro faceva ricaricare
 * l'elenco a ogni cifra. Si accettano solo date plausibili, o il campo vuoto.
 */
export function dataFiltroPlausibile(valore: string): boolean {
  if (valore === "") return true;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valore);
  if (!m) return false;
  const anno = Number(m[1]);
  if (anno < 1990 || anno > 2100) return false;
  const d = new Date(`${valore}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === valore;
}

export const nelPeriodo = (data: string | null | undefined, dal: string, al: string): boolean =>
  !!data && (!dal || data.slice(0, 10) >= dal) && (!al || data.slice(0, 10) <= al);

/** L'anno da leggere per un periodo: quello solo se dal e al cadono nello stesso anno, se no tutti. */
export function annoDelPeriodo(dal: string, al: string): string {
  return dal && al && dal.slice(0, 4) === al.slice(0, 4) ? dal.slice(0, 4) : "all";
}

/** «01/01/2026 – 30/11/2027»; con un capo solo «01/01/2026 →» o «→ 30/11/2027» (senza parole: vale in ogni lingua). */
export function etichettaPeriodo(dal: string, al: string): string {
  const it = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  if (dal && al) return `${it(dal)} – ${it(al)}`;
  return dal ? `${it(dal)} →` : al ? `→ ${it(al)}` : "";
}

/** I vecchi collegamenti salvavano il mese YYYY-MM senza l'anno della striscia. */
export function periodoElencoFatture(
  filtri: { anno: string; mese: string; dal: string; al: string },
  corrente: string,
) {
  const { anno, mese, dal, al } = filtri;
  const meseAttivo = !dal && !al && /^\d{4}-(0[1-9]|1[0-2])$/.test(mese) ? mese : null;
  const annoBase = meseAttivo?.slice(0, 4) ?? (/^[1-9]\d{3}$/.test(anno) ? anno : corrente);
  const data = dal || al;
  return {
    meseAttivo,
    annoEmesse: Number(data && dataFiltroPlausibile(data) ? data.slice(0, 4) : annoBase),
    annoRicevute: !meseAttivo && anno === "all" ? "all" : annoBase,
  };
}

export function anniRicevute(estremi: { da: string | null; a: string | null } | undefined, corrente: string, scelto: string) {
  const anni = new Set([corrente]);
  if (scelto !== "all") anni.add(scelto);
  if (estremi?.da && estremi.a) {
    for (let anno = Number(estremi.da); anno <= Number(estremi.a); anno++) anni.add(String(anno));
  }
  return [...anni].sort((a, b) => Number(b) - Number(a));
}
