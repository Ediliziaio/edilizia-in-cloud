import { catalogueUnit } from "../../../supabase/functions/_shared/quoteCatalogue";
import type { QuoteChatReference } from "../../../supabase/functions/_shared/quoteConversation";

/**
 * Il prezzo di una parete a secco quando il progetto usa un codice suo (23/12/2026). Il prezzario regionale non ha
 * quella parete precisa, ma ha i suoi pezzi: la parete a doppia lastra, la stessa con lastre speciali, il piombo.
 * Qui si sommano, sempre col conto scritto: è una proposta da confermare, mai un prezzo del prezzario.
 * Se manca un pezzo, o se due voci vanno bene allo stesso modo, non si propone niente.
 */
export type Parete = { controparete: boolean; /** Lastre speciali in tutto, sui due lati. */ umidi: number; fuoco: number; piombo: { mm: number; altezza: number | null } | null };
export type PrezzoParete = { prezzo: number; codici: string[]; conto: string; parete: Parete };
const piatto = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
const numero = (s: string) => Number(s.replace(",", "."));
const due = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const euro = (n: number) => n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const UMIDI = /umid|idrorepell|idrofug|basso grado di assorbimento/, FUOCO = /antincendio|ignifug|\brei ?\d|resistent\w* al fuoco|classe a1/;

/** «doppia lastra su un lato e lastra standard accoppiata a lastra antincendio sull'altro»: due lastre per lato, o non si legge. */
export function leggiParete(descrizione: string): Parete | null {
  const testo = piatto(descrizione), controparete = testo.startsWith("controparete");
  if (!/cartongesso/.test(testo) || !controparete && !/^parete divisoria/.test(testo)) return null;
  const strati = testo.split(/ e schermatura|, schermatura|[;,.] ?spessore/)[0];
  const lati = controparete ? [strati] : /su amb[oi] i lati/.test(strati) ? [strati, strati] : strati.split(/ su un lato e /);
  if (!controparete && lati.length !== 2) return null;
  const parete: Parete = { controparete, umidi: 0, fuoco: 0, piombo: null };
  for (const lato of lati) {
    const accoppiata = /accoppiata a lastra di cartongesso (.*)/.exec(lato)?.[1], lastre = accoppiata ? 1 : /doppia lastra|due lastre/.test(lato) ? 2 : 0;
    const speciale = accoppiata ?? lato.replace(/\(e\.?i\.? ?\d+\)/, "");
    if (!lastre || accoppiata && !UMIDI.test(accoppiata) && !FUOCO.test(accoppiata)) return null;
    if (UMIDI.test(speciale)) parete.umidi += lastre; else if (FUOCO.test(speciale)) parete.fuoco += lastre;
  }
  if (/piombo/.test(testo)) {
    const mm = /piombo[^.;]*?(\d+(?:[.,]\d+)?) ?mm/.exec(testo), altezza = /altezza (\d{2,3}) ?cm/.exec(testo);
    if (!mm) return null;
    parete.piombo = { mm: numero(mm[1]), altezza: altezza ? Number(altezza[1]) / 100 : null };
  }
  return parete;
}

type Pezzo = { tipo: "parete" | "controparete"; speciale: "umidi" | "fuoco" | null } | { tipo: "piombo"; mm: number };
/** Solo le voci intere e finite, al metro quadro: niente sovrapprezzi, demolizioni, cappotti o lastre di altro materiale. */
function pezzo(v: QuoteChatReference): Pezzo | null {
  const t = piatto(v.description);
  if (!v.price || catalogueUnit(v.unit) !== "m2" || /sov?r+ap+rezz|demolizion|rimozion|isolamento termico|cappotto|preaccoppiat|gesso fibra|fibrogesso|fibre di cellulosa|cemento rinforzato/.test(t)) return null;
  if (/lastr[ae] di piombo/.test(t)) {
    const fascia = /s ?(?:≤|<=|<) ?(\d+) ?mm/.exec(t) ?? /spessore[^.;]*?(\d+) ?mm\.?$/.exec(t);
    return fascia ? { tipo: "piombo", mm: Number(fascia[1]) } : null;
  }
  if (!/cartongesso/.test(t) || !/paret|tramezz/.test(t) || !/(?:due|doppia) lastr/.test(t)) return null;
  const speciale = UMIDI.test(t) ? "umidi" as const : FUOCO.test(t) ? "fuoco" as const : null;
  if (/placcaggio|controparet/.test(t)) return { tipo: "controparete", speciale };
  return /(?:entrambi|ambedue|ambo|ambi) i lati/.test(t) ? { tipo: "parete", speciale } : null;
}
/** Meno lastre possibile che sommate facciano lo spessore; a parità, le meno care. */
function lastrePiombo(mm: number, voci: Map<number, QuoteChatReference>): number[] | null {
  const spessori = [...voci.keys()].sort((a, b) => a - b), una = spessori.find(s => s >= mm); if (una) return [una];
  if (!Number.isInteger(mm) || mm > 30) return null;
  const costo = (l: number[]) => l.reduce((n, s) => n + voci.get(s)!.price!, 0), migliori: Array<number[] | null> = [[]];
  for (let n = 1; n <= mm; n++) migliori[n] = spessori.flatMap(s => { const p = s <= n ? migliori[n - s] : null; return p ? [[...p, s]] : []; }).sort((a, b) => a.length - b.length || costo(a) - costo(b))[0] ?? null;
  return migliori[mm]?.sort((a, b) => b - a) ?? null;
}
/** `altezza`: quella con cui è stata calcolata la superficie del muro. Il piombo spesso non arriva fin lassù. */
export function calcolaParete(descrizione: string, altezza: number | null, voci: readonly QuoteChatReference[]): PrezzoParete | null {
  const parete = leggiParete(descrizione); if (!parete) return null;
  const pezzi = voci.flatMap(v => { const p = pezzo(v); return p ? [{ v, p }] : []; });
  const unica = (controparete: boolean, speciale: "umidi" | "fuoco" | null) => {
    const uguali = pezzi.filter(x => x.p.tipo === (controparete ? "controparete" : "parete") && x.p.speciale === speciale);
    return uguali.length === 1 ? uguali[0].v : null;
  };
  const base = unica(parete.controparete, null); if (!base) return null;
  const codici = [base.code], conto = [`${parete.controparete ? "controparete" : "parete"} a doppia lastra ${euro(base.price!)}`]; let totale = base.price!;
  for (const [speciale, n, nome] of [["umidi", parete.umidi, "per ambienti umidi"], ["fuoco", parete.fuoco, "antincendio"]] as const) {
    if (!n) continue;
    // La differenza fra la voce con le lastre speciali e quella standard, divisa per il numero di lastre.
    const sua = parete.controparete ? unica(true, speciale) : null, altra = sua ?? unica(false, speciale), confronto = sua ? base : unica(false, null);
    if (!altra || !confronto) return null;
    const una = (altra.price! - confronto.price!) / (sua ? 2 : 4); if (una < 0) return null;
    totale += una * n; codici.push(altra.code); conto.push(`${n === 1 ? "1 lastra" : `${n} lastre`} ${nome} +${euro(una * n)}`);
  }
  if (parete.piombo) {
    const { mm, altezza: suo } = parete.piombo, fogli = new Map<number, QuoteChatReference>();
    for (const x of pezzi) if (x.p.tipo === "piombo") { if (fogli.has(x.p.mm)) return null; fogli.set(x.p.mm, x.v); }
    const usati = lastrePiombo(mm, fogli); if (!usati || !altezza) return null;
    const pieno = usati.reduce((n, s) => n + fogli.get(s)!.price!, 0), quota = suo ? Math.min(1, suo / altezza) : 1;
    totale += pieno * quota; codici.push(...new Set(usati.map(s => fogli.get(s)!.code)));
    conto.push(`piombo ${mm.toLocaleString("it-IT")} mm${usati.length > 1 ? ` in ${usati.length} lastre` : ""} ${euro(pieno)}${quota < 1 ? ` × ${euro(suo!)}/${euro(altezza)} m di altezza` : ""}`);
  }
  return { prezzo: due(totale), codici, conto: `${conto.join(" + ")} = ${euro(totale)} €/m²`, parete };
}
