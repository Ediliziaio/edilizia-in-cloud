import type { Archivio, DettaglioGuida, VoceArchivio } from "./archivio";
import { AZIONI, CONCETTI, VUOTE } from "./linguaggio";
import { normalizza, radice } from "./ricerca";

/**
 * Cerca dentro il testo delle guide, non solo nei titoli: passi, risposte, avvertenze, campi, errori.
 * «Ricerca» dice quale guida serve; qui si trova la frase precisa, e si apre la guida in quel punto.
 */
export type Dove = "risposta" | "requisiti" | "attenzione" | "verifica" | "altro" | `passo-${number}` | `domanda-${number}`;
export interface Passaggio { voce: VoceArchivio; dove: Dove; nome: string; domanda?: string; testo: string }
export interface Trovato extends Passaggio { voto: number }

/** I pezzi di una guida, ognuno col posto in cui si legge. */
export function passaggiDi(voce: VoceArchivio, d: DettaglioGuida): Passaggio[] {
  const uno = (dove: Dove, nome: string, testo?: string, domanda?: string): Passaggio[] => testo ? [{ voce, dove, nome, testo, domanda }] : [];
  return [
    ...uno("risposta", "In breve", d.risposta),
    ...d.passi.flatMap((p, i) => uno(`passo-${i}`, `Passo ${i + 1}`, p)),
    ...uno("requisiti", "Prima di iniziare", d.requisiti),
    ...uno("attenzione", "Attenzione", d.attenzione),
    ...uno("verifica", "Come sai che è riuscito", d.verifica),
    ...uno("altro", "Campi e scelte", d.campi), ...uno("altro", "Esempio", d.esempio), ...uno("altro", "Cosa cambia", d.effetti),
    ...uno("altro", "Come correggere", d.correzione), ...uno("altro", "E adesso", d.dopo),
    ...[...d.errori, ...d.faq].flatMap(([q, a], i) => uno(`domanda-${i}`, "Domanda", a, q)),
  ];
}

/** «Bolla» e «DDT», «operaio» e «dipendente»: le parole che vogliono dire la stessa cosa contano come una sola. */
const STESSA = new Map<string, string>();
for (const c of CONCETTI) if (!c.contorno && !c.fatto) for (const f of c.frasi) if (!f.includes(" ")) STESSA.set(radice(normalizza(f)), "#" + c.id);

for (const [parola, uguale] of [["mega", "mb"], ["megabyte", "mb"], ["cellulare", "telefono"], ["telefonino", "telefono"], ["soldi", "denaro"], ["bottone", "pulsante"], ["tasto", "pulsante"], ["excell", "excel"]]) STESSA.set(radice(parola), radice(uguale));
/** «Metto», «cambio», «quanti»: dicono poco di che cosa si cerca. */
const DEBOLI = new Set(Object.values(AZIONI).flat().map(v => radice(normalizza(v))));

const memoria = new Map<string, string>();
const vuote = new Set([...VUOTE].map(v => normalizza(v)));
/** «Salvare», «salvato» e «salva» sono la stessa parola. */
const senzaVerbo = (r: string) => r.length > 6 && /[ae]r$|at$/.test(r) ? r.slice(0, -2) : r.length > 5 && /[aei]r$/.test(r) ? r.slice(0, -2) : r;
const termine = (parola: string) => {
  let t = memoria.get(parola);
  if (t === undefined) { const r = senzaVerbo(radice(parola)); memoria.set(parola, t = vuote.has(parola) ? "" : STESSA.get(r) ?? r); }
  return t;
};
export const termini = (testo: string) => normalizza(testo).split(" ").map(termine).filter(Boolean);

export function creaRicercaPassaggi() {
  const passaggi: Passaggio[] = [], lunghezze: number[] = [], titoli = new Map<string, Set<string>>();
  const indice = new Map<string, Map<number, number>>();
  let parole = 0;

  function aggiungi(voce: VoceArchivio, d: DettaglioGuida) {
    titoli.set(voce.id, new Set(termini(voce.titolo)));
    for (const p of passaggiDi(voce, d)) {
      const n = passaggi.push(p) - 1;
      const dentro = [...termini(p.testo), ...(p.domanda ? termini(p.domanda) : [])];
      lunghezze.push(dentro.length); parole += dentro.length;
      for (const t of dentro) {
        let dove = indice.get(t);
        if (!dove) indice.set(t, dove = new Map());
        dove.set(n, (dove.get(n) ?? 0) + 1);
      }
    }
  }

  function cerca(domanda: string, quanti = 8): Trovato[] {
    const cercati = [...new Set(termini(domanda))];
    if (!cercati.length || !passaggi.length) return [];
    const media = parole / passaggi.length;
    // Mentre si scrive, l'ultima parola può essere a metà: «ritenu» vale «ritenuta».
    const scritta = normalizza(domanda).split(" ").pop()!, ultima = termine(scritta);
    const gruppi = cercati.map(t => {
      const uguali = [t];
      if (t === ultima && scritta.length >= 5) for (const [parola, k] of memoria) if (k !== t && parola.startsWith(scritta) && indice.has(k) && !uguali.includes(k)) uguali.push(k);
      const righe = new Map<number, number>();
      for (const u of uguali) for (const [n, volte] of indice.get(u) ?? []) righe.set(n, (righe.get(n) ?? 0) + volte);
      return { t, righe, peso: Math.log(1 + (passaggi.length - righe.size + 0.5) / (righe.size + 0.5)) * (DEBOLI.has(t) ? 0.35 : righe.size ? 1 : 0.45) };
    });
    const totale = gruppi.reduce((s, g) => s + g.peso, 0);
    const voti = new Map<number, { voto: number; coperto: number }>();
    for (const g of gruppi) for (const [n, volte] of g.righe) {
      const v = voti.get(n) ?? { voto: 0, coperto: 0 };
      v.voto += g.peso * (volte * 2.2) / (volte + 1.2 * (0.4 + 0.6 * lunghezze[n] / media));
      v.coperto += g.peso;
      voti.set(n, v);
    }
    const trovati: Trovato[] = [];
    for (const [n, v] of voti) {
      const p = passaggi[n], titolo = titoli.get(p.voce.id)!;
      // Le parole che mancano nella frase possono stare nel titolo della guida: la frase le dà per sapute.
      let { voto, coperto } = v;
      for (const g of gruppi) if (!g.righe.has(n) && titolo.has(g.t)) { voto += g.peso * 0.5; coperto += g.peso * 0.8; }
      if (coperto / totale < 0.6) continue;
      trovati.push({ ...p, voto: voto * (coperto / totale) * (p.voce.principale ? 1.15 : 1) * (p.dove === "altro" ? 0.9 : 1) });
    }
    trovati.sort((a, b) => b.voto - a.voto);
    // Una guida sola non riempie l'elenco: due passaggi al massimo.
    const contate = new Map<string, number>();
    // Lo stesso testo può stare in più guide: si mostra una volta.
    const testi = new Set<string>();
    return trovati.filter(t => {
      if (testi.has(t.testo)) return false;
      testi.add(t.testo);
      const c = contate.get(t.voce.id) ?? 0;
      contate.set(t.voce.id, c + 1);
      return c < 2;
    }).slice(0, quanti);
  }
  return { aggiungi, cerca, quanti: () => passaggi.length };
}

/** Scarica i testi e li mette nell'indice, un file alla volta: chi scrive non sente scatti. */
export async function preparaPassaggi(archivio: Archivio, guide: VoceArchivio[], vivo: () => boolean) {
  const motore = creaRicercaPassaggi();
  const perBlocco = new Map<number, VoceArchivio[]>();
  for (const g of guide) perBlocco.set(g.blocco, [...(perBlocco.get(g.blocco) ?? []), g]);
  // Le guide di tutti i giorni stanno negli ultimi file: si parte da lì.
  const gruppi = [...perBlocco].sort((a, b) => b[0] - a[0]).map(([, voci]) => voci);
  let falliti = 0;
  for (let i = 0; i < gruppi.length && vivo(); i += 4) {
    const letti = await Promise.allSettled(gruppi.slice(i, i + 4).map(voci => Promise.all(voci.map(async v => [v, await archivio.dettaglio(v)] as const))));
    for (const l of letti) {
      if (l.status === "rejected") { falliti++; continue; }
      for (const [v, d] of l.value) motore.aggiungi(v, d);
      await new Promise(r => setTimeout(r));
    }
  }
  return { ...motore, completo: falliti === 0 };
}

/** Divide un testo nelle parti da evidenziare. Un testo lungo si accorcia attorno alla prima parola trovata. */
export function evidenzia(testo: string, domanda: string, massimo = 220): { testo: string; trovata: boolean }[] {
  const cercati = new Set(termini(domanda)), scritta = normalizza(domanda).split(" ").pop()!;
  const giusta = (parola: string) => termini(parola).some(t => cercati.has(t)) || (scritta.length >= 5 && normalizza(parola).startsWith(scritta));
  const pezzi = testo.split(/([\p{L}\p{N}]+)/u).map((p, i) => ({ testo: p, trovata: i % 2 === 1 && giusta(p) }));
  if (testo.length > massimo) {
    let prima = pezzi.findIndex(p => p.trovata), quanto = 0;
    if (prima < 0) prima = 0;
    let da = prima;
    while (da > 0 && quanto < massimo / 3) quanto += pezzi[--da].testo.length;
    let a = da; quanto = 0;
    while (a < pezzi.length && quanto < massimo) quanto += pezzi[a++].testo.length;
    const scelti = pezzi.slice(da, a);
    if (da > 0) scelti.unshift({ testo: "… ", trovata: false });
    if (a < pezzi.length) scelti.push({ testo: "…", trovata: false });
    return unisci(scelti);
  }
  return unisci(pezzi);
}
function unisci(pezzi: { testo: string; trovata: boolean }[]) {
  const out: typeof pezzi = [];
  for (const p of pezzi) { const u = out[out.length - 1]; if (u && u.trovata === p.trovata) u.testo += p.testo; else if (p.testo) out.push({ ...p }); }
  return out;
}
