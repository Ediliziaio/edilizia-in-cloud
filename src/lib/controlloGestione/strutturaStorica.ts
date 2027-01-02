import { cantiereChiuso, type StructureOrder } from "./strutturaCommessa";

type Cantiere = StructureOrder & { id: string; total_amount?: number | null };
export type RipartoAzienda = "uguali" | "valore";

// Se anche un solo importo manca, quel giorno torna uniforme per tutti:
// un contratto senza prezzo non può scaricare la propria quota sugli altri.
export function pesiGiorno(attivi: {peso:number}[], criterio: RipartoAzienda) {
  const ponderato = criterio === "valore" && attivi.length > 0 &&
    attivi.every(p => Number.isFinite(p.peso) && p.peso > 0);
  return {ponderato, divisore: ponderato ? attivi.reduce((s,p)=>s+p.peso,0) : attivi.length};
}
export type SpesaMensile = { id?: string; nome?: string | null; categoria?: string | null; importo: number; dal?: string | null; al?: string | null };
export type StoricoQuota = {
  periodo?: { dal: string; al: string };
  mesi: number;
  totale: number | null;
  voci?: Map<string, number>;
  spese?: Map<string, Map<string, { nome: string; quota: number }>>;
  /** `calcolataIl` c'è solo nei mesi chiusi: la quota viene dalla fotografia, non dal ricalcolo. */
  righe: { mese: string; giorni: number; min: number; max: number; quota: number; calcolataIl?: string }[];
};
export type QuadraturaMese = { mese: string; origine: number; attribuito: number; azienda: number; scarto: number;
  giorniScoperti: number; calcolataIl?: string };

/** Quota di una commessa in un mese, spesa per spesa. Importi in centesimi interi. */
export type FotoCommessa = { order_id: string; giorni: number; min: number; max: number; quota: number;
  spese: { categoria: string; id: string; nome: string; quota: number }[] };
export type FotoMese = { mese: string; origine: number; attribuito: number; azienda: number; giorni_scoperti: number;
  commesse: FotoCommessa[] };
/** Una fotografia salvata alla chiusura del mese. */
export type FotoSalvata = FotoMese & { calcolataIl: string; revisione: number };

const giorno = 86400000;
function data(s: string) {
  const ms = Date.parse(s);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s ? ms / giorno : NaN;
}

const inCent = (n: number) => Math.round(n * 100);

type Cella = { valore: number; cent: number };
/**
 * Porta le celle a interi rispettando insieme il totale di ogni riga e di ogni colonna.
 * I totali sono già interi e hanno la stessa somma; una cella vuota resta vuota finché è possibile.
 */
function arrotondaTabella(celle: Cella[][], righe: number[], colonne: number[]) {
  for (const riga of celle) for (const c of riga) c.cent = Math.floor(c.valore + 1e-7);
  const mancaRiga = celle.map((riga, i) => righe[i] - riga.reduce((s, c) => s + c.cent, 0));
  const mancaColonna = colonne.map((t, j) => t - celle.reduce((s, riga) => s + riga[j].cent, 0));
  const sposta = (i: number, j: number, di: number) => { celle[i][j].cent += di; mancaRiga[i] -= di; mancaColonna[j] -= di; };
  const piena = (i: number, j: number) => celle[i][j].valore > 0;
  const avanzo = (i: number, j: number) => celle[i][j].cent - celle[i][j].valore;
  for (let i = 0; i < righe.length; i++) while (mancaRiga[i] < 0) {
    const j = colonne.map((_, k) => k).filter(k => celle[i][k].cent > 0).sort((a, b) => avanzo(i, b) - avanzo(i, a) || a - b)[0];
    sposta(i, j, -1);
  }
  for (let j = 0; j < colonne.length; j++) while (mancaColonna[j] < 0) {
    const i = righe.map((_, k) => k).filter(k => celle[k][j].cent > 0).sort((a, b) => avanzo(b, j) - avanzo(a, j) || a - b)[0];
    sposta(i, j, -1);
  }
  for (let i = 0; i < righe.length; i++) while (mancaRiga[i] > 0) {
    const libere = colonne.map((_, k) => k).filter(k => mancaColonna[k] > 0).sort((a, b) => avanzo(i, a) - avanzo(i, b) || a - b);
    const diretta = libere.find(j => piena(i, j));
    if (diretta != null) { sposta(i, diretta, 1); continue; }
    // La spesa non tocca questa commessa: si passa da un'altra che le ha entrambe.
    let scambio: [number, number, number] | null = null;
    for (const j of libere) for (let k = 0; k < righe.length && !scambio; k++) if (piena(k, j))
      for (let l = 0; l < colonne.length && !scambio; l++) if (celle[k][l].cent > 0 && piena(i, l)) scambio = [j, k, l];
    if (scambio) {
      const [j, k, l] = scambio;
      sposta(k, j, 1); sposta(k, l, -1); sposta(i, l, 1);
    } else sposta(i, libere[0], 1);
  }
}

/** Interi con somma fissata: i centesimi mancanti vanno ai resti maggiori. */
function restiMaggiori(valori: number[], totale: number) {
  const cent = valori.map(v => Math.max(0, Math.floor(v + 1e-7)));
  const ordine = valori.map((v, i) => i).sort((a, b) => (valori[b] - cent[b]) - (valori[a] - cent[a]) || a - b);
  let manca = totale - cent.reduce((s, v) => s + v, 0);
  while (manca > 0) for (const i of ordine) { if (manca <= 0) break; cent[i]++; manca--; }
  while (manca < 0) for (const i of [...ordine].reverse()) { if (manca >= 0) break; if (cent[i] > 0) { cent[i]--; manca++; } }
  return cent;
}

/** La fotografia di un mese già calcolato: è quello che si vede a schermo, al centesimo. */
export function fotografaMese(storico: ReturnType<typeof strutturaStorica>, mese: string): FotoMese | null {
  const q = storico.quadrature.find(x => x.mese === mese);
  if (!q) return null;
  const commesse = Array.from(storico.perOrdine, ([order_id, s]) => {
    const r = s.righe.find(x => x.mese === mese);
    return r ? { order_id, giorni: r.giorni, min: r.min, max: r.max, quota: inCent(r.quota),
      spese: storico.dettagli.get(mese)?.get(order_id) ?? [] } : null;
  }).filter((r): r is FotoCommessa => !!r).sort((a, b) => a.order_id.localeCompare(b.order_id));
  return { mese, origine: inCent(q.origine), attribuito: inCent(q.attribuito), azienda: inCent(q.azienda),
    giorni_scoperti: q.giorniScoperti, commesse };
}

// Intervalli inclusivi. Il costo dei giorni senza cantieri resta aziendale.
// Il riparto in centesimi usa i resti maggiori per quadrare ogni mese.
// Un mese con la sua fotografia non si ricalcola: né una commessa nuova né una spesa cambiata lo toccano.
export function strutturaStorica(ordini: Cantiere[], spese: SpesaMensile[], oggi: string, chiusi: ReadonlySet<string>,
  fotografie: readonly FotoSalvata[] = [], dalMese = oggi.slice(0, 7), criterio: RipartoAzienda = "uguali") {
  const perOrdine = new Map<string, StoricoQuota>();
  const quadrature: QuadraturaMese[] = [];
  const dettagli = new Map<string, Map<string, FotoCommessa["spese"]>>();
  const congelati = new Map(fotografie.map(f => [f.mese, f]));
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
    perOrdine.set(o.id, { periodo: { dal: o.work_start_date!, al: chiuso ? o.work_end_date! : oggi }, mesi: 0, totale: null, righe: [] });
    return [{ id: o.id, peso:Number(o.total_amount ?? 0), dal, al: chiuso ? al : fine }];
  });
  const costi = spese.filter(s => s.importo > 0).map(s => ({
    id: s.id, nome: s.nome?.trim(),
    dal: s.dal ? data(s.dal) : -Infinity, al: s.al ? data(s.al) : fine, importo: s.importo, categoria: s.categoria?.trim() || "Altre spese generali",
  }));
  // Il riepilogo include i mesi scoperti dall'inizio dell'anno, anche senza cantieri.
  const primo = [...periodi.map(p => p.dal), ...fotografie.map(f => data(f.mese + "-01")), data(dalMese + "-01")]
    .reduce((n, d) => Math.min(n, d), data(oggi.slice(0,4)+"-01-01"));
  // Differenza fra il valore esatto e i centesimi già assegnati a ogni spesa nei mesi precedenti.
  const riporti = new Map<string, number>();
  const aggiungiSpese = (storico: StoricoQuota, righe: FotoCommessa["spese"]) => {
    for (const s of righe) {
      const voci = storico.voci ??= new Map();
      voci.set(s.categoria, (inCent(voci.get(s.categoria) ?? 0) + s.quota) / 100);
      const elenco = storico.spese ??= new Map();
      const gruppo = elenco.get(s.categoria) ?? new Map<string, { nome: string; quota: number }>();
      gruppo.set(s.id, { nome: s.nome, quota: (inCent(gruppo.get(s.id)?.quota ?? 0) + s.quota) / 100 });
      elenco.set(s.categoria, gruppo);
    }
  };
  const calendario = new Date(primo * giorno);
  calendario.setUTCDate(1);
  while (calendario.getTime() / giorno <= fine) {
    const mese = calendario.toISOString().slice(0, 7);
    const inizio = calendario.getTime() / giorno;
    calendario.setUTCMonth(calendario.getUTCMonth() + 1);
    const successivo = calendario.getTime() / giorno;
    const giorni = successivo - inizio;
    const foto = congelati.get(mese);
    if (foto) {
      const { calcolataIl } = foto;
      quadrature.push({ mese, origine: foto.origine / 100, attribuito: foto.attribuito / 100, azienda: foto.azienda / 100,
        scarto: (foto.origine - foto.attribuito - foto.azienda) / 100, giorniScoperti: foto.giorni_scoperti, calcolataIl });
      dettagli.set(mese, new Map(foto.commesse.map(c => [c.order_id, c.spese])));
      for (const c of foto.commesse) {
        let storico = perOrdine.get(c.order_id);
        if (!storico) perOrdine.set(c.order_id, storico = { mesi: 0, totale: null, righe: [] });
        aggiungiSpese(storico, c.spese);
        storico.mesi += c.giorni / giorni;
        storico.righe.push({ mese, giorni: c.giorni, min: c.min, max: c.max, quota: c.quota / 100, calcolataIl });
        if (c.quota > 0 || c.spese.length) storico.totale = (inCent(storico.totale ?? 0) + c.quota) / 100;
      }
      continue;
    }
    const fineMese = Math.min(fine, successivo - 1);
    const presenti = periodi.filter(p => p.dal <= fineMese && p.al >= inizio);

    const speseMese = costi.filter(s => s.dal <= fineMese && s.al >= inizio);
    const giornate = Array.from({ length: fineMese - inizio + 1 }, (_, i) => {
      const g = inizio + i;
      const attivi = presenti.filter(p => p.dal <= g && p.al >= g);
      const n = attivi.length;
      const {ponderato, divisore} = pesiGiorno(attivi, criterio);
      const parti = new Map<string, number>();
      let importo = 0;
      for (const s of speseMese) {
        if (!(s.dal <= g && s.al >= g)) continue;
        importo += s.importo;
        if (n) parti.set(s.categoria, (parti.get(s.categoria) ?? 0) + s.importo * 100 / giorni / divisore);
      }
      return { n, ponderato, divisore, costo: importo * 100 / giorni, cent: n ? importo * 100 / giorni / divisore : 0, parti };
    });
    // Peso cumulato dei giorni del mese. Ogni spesa vale solo per i giorni
    // in cui erano attivi sia la spesa che il cantiere.
    const uniformi = [0], ponderati = [0];
    for (const g of giornate) {
      uniformi.push(uniformi[uniformi.length-1]+(g.n && !g.ponderato ? 1 / giorni / g.n : 0));
      ponderati.push(ponderati[ponderati.length-1]+(g.ponderato ? 1 / giorni / g.divisore : 0));
    }
    const quote = presenti.map(p => {
      const date = giornate.slice(Math.max(0, p.dal - inizio), p.al - inizio + 1);
      const attivi = date.map(g => g.n);
      const cent = date.reduce((v, g) => v + g.cent * (g.ponderato ? p.peso : 1), 0);
      const perCategoria = new Map<string, number>();
      for (const g of date) for (const [nome, v] of g.parti)
        perCategoria.set(nome, (perCategoria.get(nome) ?? 0) + v * (g.ponderato ? p.peso : 1));
      const perSpesa = new Map<string, Map<string, { nome: string; valore: number }>>();
      for (const s of speseMese) {
        const dal = Math.max(inizio, p.dal, s.dal);
        const al = Math.min(fineMese, p.al, s.al);
        if (al < dal) continue;
        const intervallo = (pesi:number[]) => pesi[al - inizio + 1] - pesi[dal - inizio];
        const valore = s.importo * 100 * (intervallo(uniformi) + (p.peso>0 ? p.peso*intervallo(ponderati) : 0));
        // I costi del personale restano aggregati, senza nominativi né cedolini.
        const id = s.id ?? "aggregato";
        const gruppo = perSpesa.get(s.categoria) ?? new Map<string, { nome: string; valore: number }>();
        gruppo.set(id, { nome: s.nome || s.categoria, valore: (gruppo.get(id)?.valore ?? 0) + valore });
        perSpesa.set(s.categoria, gruppo);
      }
      return { id: p.id, perSpesa, perCategoria, cent, resto: cent - Math.floor(cent), giorni: date.length, min: Math.min(...attivi), max: Math.max(...attivi) };
    }).sort((a,b) => b.resto - a.resto || a.id.localeCompare(b.id));
    const residuo = Math.round(quote.reduce((v, q) => v + q.cent, 0)) - quote.reduce((v, q) => v + Math.floor(q.cent), 0);
    const scoperte = giornate.filter(g=>!g.n);

    const attribuito = quote.reduce((s,q,i)=>s+Math.floor(q.cent)+Number(i<residuo),0);
    // Senza giorni scoperti tutto il mese è dei cantieri: una seconda somma potrebbe scostarsi di un
    // centesimo per la sola aritmetica binaria.
    const origine = scoperte.length ? Math.max(attribuito, Math.round(giornate.reduce((s,g)=>s+g.costo,0))) : attribuito;
    // Il centesimo residuo dei giorni scoperti rimane in azienda.
    const azienda = scoperte.length ? origine-attribuito : 0;
    quadrature.push({mese,origine:origine/100,attribuito:attribuito/100,azienda:azienda/100,
      scarto:(origine-azienda-attribuito)/100,giorniScoperti:scoperte.length});

    // Prima le categorie: la quota di ogni commessa resta quella, cambiano solo i centesimi fra le voci.
    // Il riporto dei mesi precedenti evita che lo scarto di una voce si accumuli nel tempo.
    const arrotonda = (valori: number[][], righe: number[], chiavi: string[]) => {
      const celle = valori.map(riga => riga.map(valore => ({ valore, cent: 0 })));
      const attesi = chiavi.map((k, j) => valori.reduce((v, riga) => v + riga[j], riporti.get(k) ?? 0));
      const totali = restiMaggiori(attesi, righe.reduce((v, n) => v + n, 0));
      chiavi.forEach((k, j) => riporti.set(k, attesi[j] - totali[j]));
      arrotondaTabella(celle, righe, totali);
      return celle;
    };
    const categorie = [...new Set(quote.flatMap(q => [...q.perCategoria.keys()]))].sort((x, y) => x.localeCompare(y));
    const perVoce = arrotonda(quote.map(q => categorie.map(c => q.perCategoria.get(c) ?? 0)),
      quote.map((q, i) => Math.floor(q.cent) + Number(i < residuo)), categorie);
    // Dentro ogni categoria quadrano insieme la parte di ogni commessa e il totale di ogni spesa.
    const assegnate = quote.map(() => [] as FotoCommessa["spese"]);
    categorie.forEach((categoria, c) => {
      const nomi = new Map<string, string>();
      for (const q of quote) for (const [id, v] of q.perSpesa.get(categoria) ?? []) nomi.set(id, v.nome);
      const ids = [...nomi.keys()].sort((x, y) => x.localeCompare(y));
      arrotonda(quote.map(q => ids.map(id => q.perSpesa.get(categoria)?.get(id)?.valore ?? 0)),
        perVoce.map(riga => riga[c].cent), ids.map(id => JSON.stringify([categoria, id])))
        .forEach((riga, i) => riga.forEach((v, j) => {
          if (v.valore > 0 || v.cent > 0) assegnate[i].push({ categoria, id: ids[j], nome: nomi.get(ids[j])!, quota: v.cent });
        }));
    });
    dettagli.set(mese, new Map(quote.map((q, i) => [q.id, assegnate[i]])));
    quote.forEach((q, i) => {
      const storico = perOrdine.get(q.id)!;
      const quota = (Math.floor(q.cent) + Number(i < residuo)) / 100;
      aggiungiSpese(storico, assegnate[i]);
      storico.mesi += q.giorni / giorni;
      storico.righe.push({ mese, giorni: q.giorni, min: q.min, max: q.max, quota });
      if (q.cent > 0) storico.totale = Math.round(((storico.totale ?? 0) + quota) * 100) / 100;
    });
  }
  return { perOrdine, esclusi, quadrature, dettagli };
}
