import { copertureFinitureLocali } from "./superficiFiniture.ts";
/**
 * Fabbisogno di materiali dalla pianta (23/11/2026): dai m² delle stanze a quanto
 * comprare — litri di pittura, scatole di pavimento, sacchi di colla e stucco,
 * pezzi di battiscopa — con confezioni e ipotesi scritte in chiaro.
 *
 * Parte da `calcolaQuantita` (pareti nette, soffitto, pavimento, rivestimento,
 * battiscopa per stanza) e dalle finiture della stanza (o dal pavimento comune del
 * progetto). Le rese sono quelle tipiche di cantiere e si possono cambiare: è una
 * lista della spesa da confermare, non un ordine.
 */
import { misuraDotazione } from "./accessoriParete.ts";
import { puntoNelPoligono } from "./geometria.ts";
import { calcolaQuantita, leggiChiave, NOMI_ACCESSORI } from "./quantita.ts";
import { battiscopaEffettivo, MATERIALI_BATTISCOPA, type ProfiloBattiscopa } from "./battiscopa.ts";
import { misuraPosaBattiscopa } from "./misureBattiscopa.ts";
import { statoConMateriali, materialiDelProgetto } from "./materialiProgetto.ts";
import type { Planimetria, StatoPianta } from "./modello.ts";

export interface IpotesiFabbisogno {
  /** Mani di pittura su pareti e soffitti. */
  maniPittura: number;
  /** m² per litro per mano (idropittura lavabile). */
  resaPitturaMqL: number;
  secchioPitturaL: number;
  /** Fissativo/fondo: una mano, m² per litro. */
  resaFissativoMqL: number;
  confezioneFissativoL: number;
  /** Sfrido del pavimento posato dritto e a spina/diagonale. */
  sfridoPavimento: number;
  sfridoPavimentoSpina: number;
  sfridoRivestimento: number;
  /** m² per scatola, se il formato non lo dice. */
  mqScatola: number;
  collaPiastrelleKgMq: number;
  /** A parete la colla è meno: piastrelle più sottili, spalmatura singola. */
  collaRivestimentoKgMq: number;
  saccoCollaKg: number;
  stuccoKgMq: number;
  saccoStuccoKg: number;
  collaParquetKgMq: number;
  secchioCollaParquetKg: number;
  pezzoBattiscopaM: number;
  sfridoBattiscopa: number;
  /** Pavimento radiante: rotolo di tubo, pannello isolante bugnato, massetto sopra i tubi. */
  rotoloTuboM: number;
  /** Massetto premiscelato: kg per m³ in opera. */
  massettoKgM3: number;
  /** Tramezzi in forati da 8 cm: pezzi a m², malta e intonaco. */
  foratiMq: number;
  maltaKgMq: number;
  intonacoKgMqCm: number;
  intonacoCm: number;
  pannelloRadianteMq: number;
  sfridoPannelli: number;
  massettoRadianteCm: number;
}

export const IPOTESI_FABBISOGNO: IpotesiFabbisogno = {
  maniPittura: 2, resaPitturaMqL: 10, secchioPitturaL: 14,
  resaFissativoMqL: 12, confezioneFissativoL: 5,
  sfridoPavimento: 0.1, sfridoPavimentoSpina: 0.15, sfridoRivestimento: 0.1,
  mqScatola: 1.44,
  collaPiastrelleKgMq: 4.5, collaRivestimentoKgMq: 3, saccoCollaKg: 25, stuccoKgMq: 0.4, saccoStuccoKg: 5,
  collaParquetKgMq: 1.2, secchioCollaParquetKg: 15,
  pezzoBattiscopaM: 2.4, sfridoBattiscopa: 0.1,
  rotoloTuboM: 200, massettoKgM3: 2000, foratiMq: 16, maltaKgMq: 18, intonacoKgMqCm: 13, intonacoCm: 1.5, pannelloRadianteMq: 1.12, sfridoPannelli: 0.05, massettoRadianteCm: 4.5,
};

export type TipoPavimento = "legno" | "flottante" | "piastrelle";

export interface RigaFabbisogno {
  id: string;
  materiale: string;
  /** Quantità da comprare, già con sfrido e mani. */
  quantita: number;
  unita: "l" | "m²" | "m" | "kg" | "m³" | "cad";
  /** Confezioni intere: «3 secchi da 14 l». */
  confezioni: { numero: number; nome: string } | null;
  /** Come è stato calcolato, in una riga. */
  come: string;
  stanze: Array<{ nome: string; valore: number }>;
  /** La fase di cantiere in cui si usa (vedi FASI_FABBISOGNO). */
  fase: FaseFabbisogno;
}

/**
 * Le fasi nell'ordine in cui si lavorano in cantiere, con la posa in breve: la lista
 * della spesa si legge come la legge un capocantiere (23/11/2026).
 */
export const FASI_FABBISOGNO = [
  { id: "murature", nome: "1 · Murature", posa: "Tramezzi nuovi in laterizio forato con malta; a muro asciutto intonaco sulle due facce (rinzaffo, arriccio, finitura). Prima di intonacare si passano le tracce degli impianti." },
  { id: "radiante", nome: "2 · Impianti a pavimento e massetto", posa: "Striscia perimetrale contro i muri, pannelli isolanti a giunti sfalsati, tubo dal collettore a serpentina senza giunzioni, prova di tenuta in pressione, massetto con i tubi in pressione. Stagionatura e primo avviamento graduale prima del pavimento (circa 4 settimane per il sabbia-cemento)." },
  { id: "pavimenti", nome: "3 · Pavimenti e rivestimenti", posa: "Su massetto asciutto e planare: piastrelle con colla a doppia spalmatura sui formati grandi, fughe dopo 24 ore; parquet incollato su massetto con umidità controllata (primer se serve), senza calpestio per 24–48 ore." },
  { id: "tinteggiatura", nome: "4 · Tinteggiatura", posa: "Stuccatura e carteggiatura dove serve, una mano di fissativo, poi due mani di pittura a distanza di 4–6 ore; prima i soffitti, poi le pareti." },
  { id: "finiture", nome: "5 · Finiture", posa: "Battiscopa per ultimo, a pittura asciutta: incollato o fissato, tagli a 45° negli angoli." },
] as const;
export type FaseFabbisogno = typeof FASI_FABBISOGNO[number]["id"];
/** Il lavoro, detto in una parola, per sceglierlo. */
export const NOME_LAVORO: Record<FaseFabbisogno, string> = {
  murature: "Tramezzi nuovi", radiante: "Pavimento radiante", pavimenti: "Pavimenti e rivestimenti", tinteggiatura: "Tinteggiatura", finiture: "Battiscopa",
};

const FASE_DI: Record<string, FaseFabbisogno> = {
  tramezzo_laterizio: "murature", tramezzo_malta: "murature", tramezzo_intonaco: "murature",
  radiante_striscia: "radiante", radiante_pannelli: "radiante", radiante_tubo: "radiante", radiante_massetto: "radiante",
  pavimento_piastrelle: "pavimenti", pavimento_legno: "pavimenti", pavimento_flottante: "pavimenti", colla_parquet: "pavimenti",
  rivestimento: "pavimenti", colla_piastrelle: "pavimenti", stucco: "pavimenti",
  fissativo: "tinteggiatura", pittura: "tinteggiatura",
  battiscopa: "finiture",
};

const arrotonda = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const fmt = (n: number, cifre = 1) => n.toLocaleString("it-IT", { maximumFractionDigits: cifre });

export function tipoPavimento(descrizione: string | undefined, destinazione: string): { tipo: TipoPavimento; spina: boolean; dedotto: boolean } {
  const d = (descrizione ?? "").toLowerCase();
  const spina = /spina|diagonal|ungherese/.test(d);
  if (/laminat|vinilic|spc\b|lvt|flottante/.test(d)) return { tipo: "flottante", spina, dedotto: false };
  if (/parquet|legno massello|listoni in legno|tavolato/.test(d) && !/gres|effetto legno/.test(d)) return { tipo: "legno", spina, dedotto: false };
  if (d) return { tipo: "piastrelle", spina, dedotto: false };
  // senza finitura scritta: dalla destinazione, come il 3D
  return { tipo: /bagno|lavanderia|cucina|balcon|terrazz|garage|cantina/.test(destinazione) ? "piastrelle" : "legno", spina: false, dedotto: true };
}

/** I m² di una scatola dal formato scritto nella finitura («60×60 cm», «20x120»). */
export function mqScatolaDa(descrizione: string | undefined, predefinito: number): number {
  const m = (descrizione ?? "").match(/(\d{2,3})\s*[x×]\s*(\d{2,3})/i);
  if (!m) return predefinito;
  const a = Number(m[1]) / 100, b = Number(m[2]) / 100;
  // scatole tipiche: 60×60 → 1,44 m² (4 pezzi); 20×120 → 1,44 m² (6); 30×30 → 0,99 m² (11)
  const pezzi = Math.max(1, Math.round(1.44 / (a * b)));
  return arrotonda(pezzi * a * b, 2);
}

type Stanza = { copertoMq?: number; sfridoLocale?: number; id: string; nome: string; destinazione: string; pavimento?: string; rivestimento?: string; metriBattiscopa: number; profilo: ProfiloBattiscopa | null; profiloScelto: boolean;
  m: { pareti: number; soffitto: number; pavimento: number; rivestimento: number; perimetro: number; radianteMq: number; tuboRadianteM: number } };

function stanzeDellAmbito(p: Planimetria, ambito: string): Stanza[] {
  const q = calcolaQuantita(p);
  const materiali = materialiDelProgetto(p, ambito);
  const propostaId = ambito.startsWith("progetto:") ? ambito.slice("progetto:".length) : null;
  const locali = new Map<string, Omit<Stanza, "id" | "m">>();
  for (const livello of p.livelli) {
    const proposta = livello.proposte.find(x => x.id === propostaId);
    if (propostaId && !proposta) continue;
    const stato: StatoPianta = proposta ?? livello.fatto;
    const coperto = new Map(copertureFinitureLocali(stato.superficiFiniture ?? [], stato).map(c=>[c.localeId,c.pavimentoMq]));
    for (const l of statoConMateriali(stato, materiali).locali) {
      const scelta = proposta?.forniturePavimenti?.[l.id];
      const pacchetto = proposta?.pacchettiLocali?.[l.id];
      const scarto = pacchetto?.voci?.includes("fornitura") ? pacchetto.sfrido / 100 : undefined;
      locali.set(l.id, { copertoMq: scelta || scarto !== undefined ? coperto.get(l.id) : undefined, sfridoLocale: scelta && scelta.materiale === l.finiture?.pavimento ? scelta.sfrido / 100 : scarto, nome: l.nome, destinazione: l.destinazione, pavimento: l.finiture?.pavimento, rivestimento: l.finiture?.rivestimento?.materiale,
        metriBattiscopa: misuraPosaBattiscopa(l, stato).metri, profilo: battiscopaEffettivo(l), profiloScelto: !!l.finiture?.battiscopa });
    }
  }
  const occorrenze = new Map<string,number>();
  for (const locale of locali.values()) occorrenze.set(locale.nome,(occorrenze.get(locale.nome)??0)+1);
  const progressivo = new Map<string,number>();
  for (const livello of p.livelli) {
    const stato = propostaId ? livello.proposte.find(x => x.id === propostaId) : livello.fatto;
    if (!stato) continue;
    for (const l of stato.locali) {
      const info = locali.get(l.id);
      if (!info || (occorrenze.get(l.nome)??0)<2) continue;
      const base = [livello.nome,l.nome,l.unita].filter(Boolean).join(" · ");
      const n = (progressivo.get(base)??0)+1;
      progressivo.set(base,n);
      info.nome = base+(n>1 ? " ("+n+")" : "");
    }
  }
  const per = new Map<string, Stanza>();
  for (const v of Object.values(q)) {
    const k = leggiChiave(v.chiave);
    if (!k || v.ambito !== ambito || !k.soggetto.startsWith("locale:")) continue;
    const id = k.soggetto.slice("locale:".length);
    const info = locali.get(id);
    if (!info) continue;
    const s = per.get(id) ?? { id, ...info, m: { pareti: 0, soffitto: 0, pavimento: 0, rivestimento: 0, perimetro: 0, radianteMq: 0, tuboRadianteM: 0 } };
    if (k.misura === "pareti_nette_mq") s.m.pareti = v.valore;
    else if (k.misura === "soffitto_mq") s.m.soffitto = v.valore;
    else if (k.misura === "pavimento_mq") s.m.pavimento = Math.max(0, v.valore - (s.copertoMq ?? 0));
    else if (k.misura === "rivestimento_mq") s.m.rivestimento = v.valore;
    else if (k.misura === "perimetro_ml") s.m.perimetro = v.valore;
    else if (k.misura === "radiante_mq") s.m.radianteMq = v.valore;
    // il tubo della zona: lo sviluppo dei circuiti se tracciati (con mandata e ritorno), altrimenti la stima
    else if (k.misura === "radiante_tubo_ml") s.m.tuboRadianteM = v.valore;
    per.set(id, s);
  }
  return [...per.values()].filter((s) => !/balcon|terrazz|giardino/.test(s.destinazione));
}

/** I tramezzi nuovi (fino a 15 cm) della variante, con i m² di parete. */
function tramezziNuovi(p: Planimetria, ambito: string): Array<{ nome: string; mq: number }> {
  if (!ambito.startsWith("progetto:")) return [];
  const id = ambito.slice("progetto:".length);
  return p.livelli.flatMap((l) => (l.proposte.find((x) => x.id === id)?.muri ?? [])
    .filter((m) => m.stato === "nuovo" && m.spessore <= 15)
    .map((m, i) => ({ nome: `${l.nome} · tramezzo ${i + 1}`, mq: Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y) * (m.altezza ?? 270) / 10_000 })));
}

/** Quali lavori e in quali stanze: senza scelta, tutti i lavori in tutte le stanze. */
export type MisurePavimenti = ReadonlyMap<string,{posa?:number;fornitura?:number}>;
export interface SceltaFabbisogno { misurePavimenti?: MisurePavimenti; fasi?: readonly FaseFabbisogno[]; stanze?: readonly string[] }

/** Le stanze dell'ambito, per sceglierle; `toccata` = nuova o cambiata rispetto allo stato di fatto. */
export function stanzeFabbisogno(p: Planimetria, ambito: string): Array<{ id: string; nome: string; toccata: boolean }> {
  const fatto = new Map(p.livelli.flatMap((l) => l.fatto.locali).map((l) => [l.id, l]));
  const propostaId = ambito.startsWith("progetto:") ? ambito.slice("progetto:".length) : null;
  const progetto = new Map(propostaId ? p.livelli.flatMap((l) => l.proposte.find((x) => x.id === propostaId)?.locali ?? []).map((l) => [l.id, l]) : []);
  return stanzeDellAmbito(p, ambito).map((s) => {
    const prima = fatto.get(s.id), dopo = progetto.get(s.id);
    const toccata = !!propostaId && !!dopo && (p.livelli.some(l=>l.proposte.find(v=>v.id===propostaId)?.pacchettiLocali?.[s.id]?.voci?.length) || !prima || JSON.stringify(prima.contorno) !== JSON.stringify(dopo.contorno)
      || JSON.stringify(prima.finiture ?? null) !== JSON.stringify(dopo.finiture ?? null) || prima.destinazione !== dopo.destinazione);
    return { id: s.id, nome: s.nome, toccata };
  });
}

export function fabbisognoMateriali(p: Planimetria, ambito: string, ipotesi: Partial<IpotesiFabbisogno> = {}, scelta: SceltaFabbisogno = {}): RigaFabbisogno[] {
  const h = { ...IPOTESI_FABBISOGNO, ...ipotesi };
  const stanze = stanzeDellAmbito(p, ambito).filter((s) => !scelta.stanze || scelta.stanze.includes(s.id));
  for (const stanza of stanze) {
    const posa = scelta.misurePavimenti?.get(stanza.id)?.posa;
    if (posa !== undefined) stanza.m.pavimento = posa;
  }
  const righe: RigaFabbisogno[] = [];
  const riga = (r: Omit<RigaFabbisogno, "quantita" | "stanze" | "fase"> & { stanze: Array<{ nome: string; valore: number }> }, decimali = 1) => {
    const quantita = arrotonda(r.stanze.reduce((t, s) => t + s.valore, 0), decimali);
    if (quantita > 0) righe.push({ ...r, fase: FASE_DI[r.id.split(":")[0]] ?? "finiture", quantita, stanze: r.stanze.filter((s) => s.valore > 0).map((s) => ({ ...s, valore: arrotonda(s.valore, decimali) })) });
  };
  const confezioni = (q: number, misura: number, nome: (n: number) => string) => {
    const numero = Math.ceil(q / misura - 1e-9);
    return numero > 0 ? { numero, nome: nome(numero) } : null;
  };

  // Tramezzi nuovi della variante: laterizio forato, malta, intonaco sulle due facce.
  const nuovi = tramezziNuovi(p, ambito);
  if (nuovi.length) {
    const mq = nuovi.reduce((t, m) => t + m.mq, 0);
    riga({ id: "tramezzo_laterizio", materiale: "Laterizio forato da 8 cm (tramezzi nuovi)", unita: "m²",
      confezioni: { numero: Math.ceil(mq * h.foratiMq * 1.05), nome: `${Math.ceil(mq * h.foratiMq * 1.05)} forati 8×25×25 (con 5% di rotture)` },
      come: `${fmt(mq)} m² di tramezzo × ${h.foratiMq} pezzi/m²`,
      stanze: nuovi.map((m) => ({ nome: m.nome, valore: m.mq })) });
    riga({ id: "tramezzo_malta", materiale: "Malta per murature", unita: "kg",
      confezioni: confezioni(mq * h.maltaKgMq, 25, (n) => `${n} ${n === 1 ? "sacco" : "sacchi"} da 25 kg`),
      come: `${fmt(h.maltaKgMq)} kg/m² di tramezzo`,
      stanze: nuovi.map((m) => ({ nome: m.nome, valore: m.mq * h.maltaKgMq })) });
    riga({ id: "tramezzo_intonaco", materiale: "Intonaco premiscelato (due facce)", unita: "kg",
      confezioni: confezioni(mq * 2 * h.intonacoKgMqCm * h.intonacoCm, 25, (n) => `${n} ${n === 1 ? "sacco" : "sacchi"} da 25 kg`),
      come: `2 facce × ${fmt(h.intonacoCm)} cm × ${fmt(h.intonacoKgMqCm)} kg/m² per cm`,
      stanze: nuovi.map((m) => ({ nome: m.nome, valore: m.mq * 2 * h.intonacoKgMqCm * h.intonacoCm })) });
  }

  // Pittura: pareti (senza la parte piastrellata) e soffitti, per le mani previste.
  const daPitturare = stanze.map((s) => ({ nome: s.nome, mq: Math.max(0, s.m.pareti - s.m.rivestimento) + s.m.soffitto }));
  const mqPittura = daPitturare.reduce((t, s) => t + s.mq, 0);
  const litriPittura = (mq: number) => mq * h.maniPittura / h.resaPitturaMqL;
  riga({ id: "pittura", materiale: "Idropittura lavabile (pareti e soffitti)", unita: "l",
    confezioni: confezioni(litriPittura(mqPittura), h.secchioPitturaL, (n) => `${n} ${n === 1 ? "secchio" : "secchi"} da ${h.secchioPitturaL} l`),
    come: `${fmt(mqPittura)} m² × ${h.maniPittura} mani ÷ ${fmt(h.resaPitturaMqL)} m²/l per mano`,
    stanze: daPitturare.map((s) => ({ nome: s.nome, valore: litriPittura(s.mq) })) });
  riga({ id: "fissativo", materiale: "Fissativo / fondo (una mano)", unita: "l",
    confezioni: confezioni(mqPittura / h.resaFissativoMqL, h.confezioneFissativoL, (n) => `${n} ${n === 1 ? "latta" : "latte"} da ${h.confezioneFissativoL} l`),
    come: `${fmt(mqPittura)} m² ÷ ${fmt(h.resaFissativoMqL)} m²/l`,
    stanze: daPitturare.map((s) => ({ nome: s.nome, valore: s.mq / h.resaFissativoMqL })) });

  // Pavimenti, divisi per tipo: ogni tipo ha la sua posa e i suoi collanti.
  const conTipo = stanze.map((s) => ({ s, ...tipoPavimento(s.pavimento, s.destinazione) }));
  const piastrelle = conTipo.filter((x) => x.tipo === "piastrelle");
  const legno = conTipo.filter((x) => x.tipo === "legno");
  const flottante = conTipo.filter((x) => x.tipo === "flottante");
  const notaSfridi = (xs: typeof conTipo) => xs.some(x => scelta.misurePavimenti?.has(x.s.id))
    ? "Quantità dal computo con riscontri manuali. Verifica le misure e lo sfrido di ciascuna stanza."
    : xs.some(x => x.s.sfridoLocale !== undefined)
    ? "Sfrido per ambiente · " + xs.map(x => x.s.nome + " " + fmt(100 * (x.s.sfridoLocale ?? (x.spina ? h.sfridoPavimentoSpina : h.sfridoPavimento)), 2) + "%").join(", ")
    : null;
  const conSfrido = (x: (typeof conTipo)[number]) => scelta.misurePavimenti?.get(x.s.id)?.fornitura ?? x.s.m.pavimento * (1 + (x.s.sfridoLocale ?? (x.spina ? h.sfridoPavimentoSpina : h.sfridoPavimento)));
  const mqScatola = (xs: typeof conTipo) => mqScatolaDa(xs.find((x) => x.s.pavimento)?.s.pavimento, h.mqScatola);
  const dedotti = (xs: typeof conTipo) => xs.some((x) => x.dedotto) ? " Tipo dedotto dalla stanza dove la finitura non è scritta." : "";

  // Una confezione può coprire più locali soltanto a parità di finitura.
  function gruppi<T>(xs: T[], materiale: (x:T)=>string|undefined) {
    const perFinitura = new Map<string,T[]>();
    for (const x of xs) {
      const chiave = materiale(x)?.trim() ?? "";
      const gruppo = perFinitura.get(chiave) ?? [];
      gruppo.push(x);
      perFinitura.set(chiave,gruppo);
    }
    return [...perFinitura];
  }
  const vociPavimento = [
    [piastrelle, "pavimento_piastrelle", "Pavimento in piastrelle (gres, marmo, cotto…)"],
    [legno, "pavimento_legno", "Parquet"],
    [flottante, "pavimento_flottante", "Pavimento flottante (laminato, vinilico)"],
  ] as const;
  for (const [famiglia, codice, generico] of vociPavimento) {
    const perFinitura=gruppi(famiglia,x=>x.s.pavimento);
    for(const [finitura,xs] of perFinitura) {
      const mq=xs.reduce((t,x)=>t+conSfrido(x),0);
      const scatola=mqScatola(xs);
      const unita=codice==="pavimento_piastrelle"?["scatola","scatole"]:["pacco","pacchi"];
      riga({
        id:perFinitura.length===1 ? codice : codice+":"+finitura,
        materiale:finitura || generico, unita:"m²",
        confezioni:confezioni(mq,scatola,n=>n+" "+unita[n===1?0:1]+" da "+fmt(scatola,2)+" m²"),
        come:(notaSfridi(xs) ?? `m² posati + ${fmt(100*h.sfridoPavimento,2)}% di sfrido (${fmt(100*h.sfridoPavimentoSpina,2)}% a spina o in diagonale).${dedotti(xs)}`)
          +(codice==="pavimento_flottante"?" Aggiungi il materassino per gli stessi m².":""),
        stanze:xs.map(x=>({nome:x.s.nome,valore:conSfrido(x)})),
      },2);
    }
  }
  if (legno.length) {
    const kg = legno.reduce((t, x) => t + x.s.m.pavimento * h.collaParquetKgMq, 0);
    riga({ id: "colla_parquet", materiale: "Colla per parquet", unita: "kg",
      confezioni: confezioni(kg, h.secchioCollaParquetKg, (n) => `${n} ${n === 1 ? "secchio" : "secchi"} da ${h.secchioCollaParquetKg} kg`),
      come: `${fmt(h.collaParquetKgMq)} kg/m² sui m² posati`,
      stanze: legno.map((x) => ({ nome: x.s.nome, valore: x.s.m.pavimento * h.collaParquetKgMq })) });
  }

  const conRiv = stanze.filter(s=>s.m.rivestimento>0);
  const rivestimenti = gruppi(conRiv,s=>s.rivestimento);
  for (const [materiale,locali] of rivestimenti) {
    const scatola=mqScatolaDa(materiale,h.mqScatola);
    const misure=locali.map(s=>({nome:s.nome,valore:s.m.rivestimento*(1+h.sfridoRivestimento)}));
    riga({id:rivestimenti.length===1?"rivestimento":"rivestimento:"+materiale,
      materiale:materiale?"Rivestimento · "+materiale:"Rivestimento in piastrelle",unita:"m²",
      confezioni:confezioni(misure.reduce((t,s)=>t+s.valore,0),scatola,n=>`${n} ${n===1?"scatola":"scatole"} da ${fmt(scatola,2)} m²`),
      come:`m² di parete piastrellata + ${Math.round(h.sfridoRivestimento*100)}% di sfrido`,stanze:misure},2);
  }

  // Colla e stucco per tutto quello che è piastrellato (pavimenti e rivestimenti).
  const posa = [...piastrelle.map((x) => ({ nome: x.s.nome, mq: x.s.m.pavimento, kg: h.collaPiastrelleKgMq })),
    ...conRiv.map((s) => ({ nome: `${s.nome} (rivestimento)`, mq: s.m.rivestimento, kg: h.collaRivestimentoKgMq }))];
  if (posa.length) {
    const mq = posa.reduce((t, x) => t + x.mq, 0);
    const kgColla = posa.reduce((t, x) => t + x.mq * x.kg, 0);
    riga({ id: "colla_piastrelle", materiale: "Colla cementizia per piastrelle", unita: "kg",
      confezioni: confezioni(kgColla, h.saccoCollaKg, (n) => `${n} ${n === 1 ? "sacco" : "sacchi"} da ${h.saccoCollaKg} kg`),
      come: `${fmt(h.collaPiastrelleKgMq)} kg/m² a pavimento, ${fmt(h.collaRivestimentoKgMq)} kg/m² a parete`,
      stanze: posa.map((x) => ({ nome: x.nome, valore: x.mq * x.kg })) });
    riga({ id: "stucco", materiale: "Stucco per fughe", unita: "kg",
      confezioni: confezioni(mq * h.stuccoKgMq, h.saccoStuccoKg, (n) => `${n} ${n === 1 ? "sacco" : "sacchi"} da ${h.saccoStuccoKg} kg`),
      come: `${fmt(mq)} m² × ${fmt(h.stuccoKgMq)} kg/m² (fuga 2–3 mm)`,
      stanze: posa.map((x) => ({ nome: x.nome, valore: x.mq * h.stuccoKgMq })) });
  }

  // I profili di materiali o sezioni diversi richiedono confezioni distinte.
  const conBattiscopa = stanze.filter(s => s.metriBattiscopa > 0 && s.profilo);
  const haProfiliScelti = conBattiscopa.some(s => s.profiloScelto);
  const perProfilo = new Map<string, Stanza[]>();
  for (const stanza of conBattiscopa) {
    const { materiale, altezza, spessore } = stanza.profilo!;
    const id = haProfiliScelti ? `battiscopa-${materiale}-${altezza}-${spessore}${stanza.profilo?.posa === "filomuro" ? "-filomuro" : ""}` : "battiscopa";
    const gruppo = perProfilo.get(id) ?? [];
    gruppo.push(stanza);
    perProfilo.set(id, gruppo);
  }
  for (const [id, gruppo] of perProfilo) {
    const { materiale, altezza, spessore } = gruppo[0].profilo!;
    const misure = gruppo.map(s => ({ nome: s.nome, valore: s.metriBattiscopa * (1 + h.sfridoBattiscopa) }));
    const m = misure.reduce((totale, s) => totale + s.valore, 0);
    riga({ id, materiale: haProfiliScelti ? `Battiscopa${gruppo[0].profilo?.posa === "filomuro" ? " a filo muro" : ""} · ${MATERIALI_BATTISCOPA[materiale].nome}, ${fmt(altezza)} × ${fmt(spessore)} cm` : "Battiscopa", unita: "m",
      confezioni: confezioni(m, h.pezzoBattiscopaM, (n) => `${n} ${n === 1 ? "pezzo" : "pezzi"} da ${fmt(h.pezzoBattiscopaM)} m`),
      come: `metri netti di battiscopa + ${Math.round(h.sfridoBattiscopa * 100)}% per tagli e angoli`, stanze: misure });
  }

  // Pavimento radiante: gli stessi metri dei circuiti che vede il computo.
  const radiante = stanze.filter((s) => s.m.radianteMq > 0);
  if (radiante.length) {
    const tubo = radiante.reduce((t, s) => t + s.m.tuboRadianteM, 0);
    riga({ id: "radiante_tubo", materiale: "Tubo per pavimento radiante (PE-Xa 17×2)", unita: "m",
      confezioni: confezioni(tubo, h.rotoloTuboM, (n) => `${n} ${n === 1 ? "rotolo" : "rotoli"} da ${h.rotoloTuboM} m`),
      come: "sviluppo dei circuiti con andata e ritorno al collettore (la stima a passo se i circuiti non ci sono)",
      stanze: radiante.map((s) => ({ nome: s.nome, valore: s.m.tuboRadianteM })) });
    const pannelli = radiante.reduce((t, s) => t + s.m.radianteMq * (1 + h.sfridoPannelli), 0);
    riga({ id: "radiante_pannelli", materiale: "Pannello isolante bugnato per radiante", unita: "m²",
      confezioni: confezioni(pannelli, h.pannelloRadianteMq, (n) => `${n} ${n === 1 ? "pannello" : "pannelli"} da ${fmt(h.pannelloRadianteMq, 2)} m²`),
      come: `area riscaldata + ${Math.round(h.sfridoPannelli * 100)}% di sfrido`,
      stanze: radiante.map((s) => ({ nome: s.nome, valore: s.m.radianteMq * (1 + h.sfridoPannelli) })) });
    riga({ id: "radiante_striscia", materiale: "Striscia isolante perimetrale", unita: "m",
      confezioni: confezioni(radiante.reduce((t, s) => t + s.m.perimetro, 0), 50, (n) => `${n} ${n === 1 ? "rotolo" : "rotoli"} da 50 m`),
      come: "perimetro delle stanze con radiante",
      stanze: radiante.map((s) => ({ nome: s.nome, valore: s.m.perimetro })) });
    const m3 = radiante.reduce((t, s) => t + s.m.radianteMq * h.massettoRadianteCm / 100, 0);
    riga({ id: "radiante_massetto", materiale: "Massetto sopra i tubi (sabbia e cemento)", unita: "m³",
      confezioni: confezioni(m3 * h.massettoKgM3, 25, (n) => `${n} ${n === 1 ? "sacco" : "sacchi"} da 25 kg di premiscelato`),
      come: `${fmt(h.massettoRadianteCm)} cm sopra i tubi sull'area riscaldata (premiscelato ~${fmt(h.massettoKgM3 / 1000, 1)} t/m³)`,
      stanze: radiante.map((s) => ({ nome: s.nome, valore: s.m.radianteMq * h.massettoRadianteCm / 100 })) });
  }

  if (ambito.startsWith("progetto:")) {
    const voci = new Map<keyof typeof NOMI_ACCESSORI, { nome: string; valore: number }[]>();
    for (const livello of p.livelli) {
      const variante = livello.proposte.find(v => v.id === ambito.slice("progetto:".length));
      if (!variante) continue;
      for (const e of variante.elementi) {
        if (e.stato !== "nuovo" || !Object.hasOwn(NOMI_ACCESSORI,e.tipo)) continue;
        const l = variante.locali.find(l => l.id===e.localeId) ?? variante.locali.find(l=>puntoNelPoligono(e.posizione,l.contorno));
        if (scelta.stanze && (!l || !scelta.stanze.includes(l.id))) continue;
        const tipo = e.tipo as keyof typeof NOMI_ACCESSORI, righeLocale = voci.get(tipo) ?? [];
        const nome = l?.nome ?? livello.nome, valore = misuraDotazione(e).quantita;
        const precedente = righeLocale.find(r=>r.nome===nome);
        if (precedente) precedente.valore+=valore;
        else righeLocale.push({nome,valore});
        voci.set(tipo,righeLocale);
      }
    }
    for (const [tipo, stanze] of voci) {
      const misura=misuraDotazione({tipo,larghezza:0,profondita:0});
      riga({id:"accessorio-"+tipo, materiale:NOMI_ACCESSORI[tipo], unita:misura.unita, confezioni:null, come:misura.criterio,stanze}, 2);
    }
  }
  const ordine = FASI_FABBISOGNO.map((f) => f.id);
  return righe.filter((r) => !scelta.fasi || scelta.fasi.includes(r.fase)).sort((a, b) => ordine.indexOf(a.fase) - ordine.indexOf(b.fase));
}
