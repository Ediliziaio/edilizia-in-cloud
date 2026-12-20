import { cantiereChiuso, type StructureOrder } from "./strutturaCommessa";

type Cantiere = StructureOrder & { id: string };
export type SpesaMensile = { categoria?: string | null; importo: number; dal?: string | null; al?: string | null };
export type StoricoQuota = {
  mesi: number;
  totale: number | null;
  voci?: Map<string, number>;
  righe: { mese: string; giorni: number; min: number; max: number; quota: number }[];
};

const giorno = 86400000;
function data(s: string) {
  const ms = Date.parse(s);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s ? ms / giorno : NaN;
}

// Intervalli inclusivi. Il costo dei giorni senza cantieri resta aziendale.
// Il riparto in centesimi usa i resti maggiori per quadrare ogni mese.
export function strutturaStorica(ordini: Cantiere[], spese: SpesaMensile[], oggi: string, chiusi: ReadonlySet<string>) {
  const perOrdine = new Map<string, StoricoQuota>();
  const fine = data(oggi);
  let esclusi = 0;
  const periodi = ordini.flatMap(o => {
    const dal = data(o.work_start_date ?? "");
    const chiuso = cantiereChiuso(o, oggi, chiusi);
    const al = o.work_end_date ? data(o.work_end_date) : fine;
    if (dal > fine) return [];
    if (!Number.isFinite(dal + al) || al < dal || (chiuso && (!o.work_end_date || al > fine))) {
      esclusi++;
      return [];
    }
    perOrdine.set(o.id, { mesi: 0, totale: null, righe: [] });
    return [{ id: o.id, dal, al: chiuso ? al : fine }];
  });
  const costi = spese.filter(s => s.importo > 0).map(s => ({
    dal: s.dal ? data(s.dal) : -Infinity, al: s.al ? data(s.al) : fine, importo: s.importo, categoria: s.categoria?.trim() || "Altre spese generali",
  }));
  const primo = periodi.reduce((n, p) => Math.min(n, p.dal), fine);
  const calendario = new Date(primo * giorno);
  calendario.setUTCDate(1);
  while (calendario.getTime() / giorno <= fine && periodi.length) {
    const mese = calendario.toISOString().slice(0, 7);
    const inizio = calendario.getTime() / giorno;
    calendario.setUTCMonth(calendario.getUTCMonth() + 1);
    const successivo = calendario.getTime() / giorno;
    const giorni = successivo - inizio;
    const fineMese = Math.min(fine, successivo - 1);
    const presenti = periodi.filter(p => p.dal <= fineMese && p.al >= inizio);
    if (!presenti.length) continue;
    const speseMese = costi.filter(s => s.dal <= fineMese && s.al >= inizio);
    const giornate = Array.from({ length: fineMese - inizio + 1 }, (_, i) => {
      const g = inizio + i;
      const n = presenti.filter(p => p.dal <= g && p.al >= g).length;
      const parti = new Map<string, number>();
      let importo = 0;
      if (n) for (const s of speseMese) {
        if (!(s.dal <= g && s.al >= g)) continue;
        importo += s.importo;
        parti.set(s.categoria, (parti.get(s.categoria) ?? 0) + s.importo * 100 / giorni / n);
      }
      return { n, cent: n ? importo * 100 / giorni / n : 0, parti };
    });
    const quote = presenti.map(p => {
      const date = giornate.slice(Math.max(0, p.dal - inizio), p.al - inizio + 1);
      const attivi = date.map(g => g.n);
      const cent = date.reduce((v, g) => v + g.cent, 0);
      const perCategoria = new Map<string, number>();
      for (const g of date) for (const [nome, v] of g.parti)
        perCategoria.set(nome, (perCategoria.get(nome) ?? 0) + v);
      return { id: p.id, perCategoria, cent, resto: cent - Math.floor(cent), giorni: date.length, min: Math.min(...attivi), max: Math.max(...attivi) };
    }).sort((a,b) => b.resto - a.resto || a.id.localeCompare(b.id));
    const residuo = Math.round(quote.reduce((v, q) => v + q.cent, 0)) - quote.reduce((v, q) => v + Math.floor(q.cent), 0);
    quote.forEach((q, i) => {
      const storico = perOrdine.get(q.id)!;
      const quota = (Math.floor(q.cent) + Number(i < residuo)) / 100;
      // Ripartiamo solo i centesimi già assegnati alla commessa, senza alterare la quota.
      const parti = Array.from(q.perCategoria, ([nome, v]) => ({ nome, interi: Math.floor(v), resto: v % 1 }))
        .sort((a, b) => b.resto - a.resto || a.nome.localeCompare(b.nome));
      const extra = Math.round(quota * 100) - parti.reduce((s, p) => s + p.interi, 0);
      const voci = storico.voci ??= new Map<string, number>();
      parti.forEach(({ nome, interi }, j) => {
        voci.set(nome, (Math.round((voci.get(nome) ?? 0) * 100) + interi + Number(j < extra)) / 100);
      });
      storico.mesi += q.giorni / giorni;
      storico.righe.push({ mese, giorni: q.giorni, min: q.min, max: q.max, quota });
      if (q.cent > 0) storico.totale = Math.round(((storico.totale ?? 0) + quota) * 100) / 100;
    });
  }
  return { perOrdine, esclusi };
}
