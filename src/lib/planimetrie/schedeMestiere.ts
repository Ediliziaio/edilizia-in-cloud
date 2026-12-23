/**
 * Schede tecniche per mestiere: dalla pianta di progetto e dai prospetti interni, che cosa deve
 * sapere ciascuno (idraulico, elettricista, muratore, piastrellista, montatori), parete per parete.
 *
 * Qui ci sono solo i DATI (voci numerate ed elenchi): il disegno è in `disegnoProspettoInterno.ts`,
 * il PDF in `schedeMestierePdf.ts`. Le voci di una tavola hanno lo stesso numero sul disegno e
 * nell'elenco a lato. Una misura stimata è scritta con «~» davanti.
 */
import type { Locale, Muro, StatoPianta } from "../../../shared/planimetrie/modello.ts";
import { areaPoligono, distanzaPuntoSegmento, puntoNelPoligono } from "../../../shared/planimetrie/geometria.ts";
import { nomeZona, prospettiDelLocale, puntiFuoriParete, type OpzioniProspettoInterno, type ProspettoParete, type TipoPunto } from "./prospettoInterno";

export type Mestiere = "idraulico" | "elettricista" | "muratore" | "piastrellista" | "montatori";
export const MESTIERI: readonly Mestiere[] = ["idraulico", "elettricista", "muratore", "piastrellista", "montatori"];
export const NOMI_MESTIERE: Record<Mestiere, string> = {
  idraulico: "Idraulico", elettricista: "Elettricista", muratore: "Muratore", piastrellista: "Piastrellista", montatori: "Montatori",
};
/** Un colore per mestiere, lo stesso sul disegno, nel titolo e nell'elenco. */
export const COLORI_MESTIERE: Record<Mestiere, string> = {
  idraulico: "#0284c7", elettricista: "#15803d", muratore: "#dc2626", piastrellista: "#c026d3", montatori: "#7c3aed",
};

const ELETTRICI = new Set<TipoPunto>(["presa", "interruttore", "punto_luce", "aspiratore", "scatola_derivazione", "termostato", "quadro"]);
export const mestiereDelPunto = (tipo: TipoPunto): "idraulico" | "elettricista" => ELETTRICI.has(tipo) ? "elettricista" : "idraulico";

export interface VoceMestiere {
  /** Numero sulla tavola: riparte da 1 per ogni mestiere e parete (o pianta). */
  n: number;
  mestiere: Mestiere;
  /** Lettera della parete; assente per le voci della pianta (pavimento, soffitto, murature). */
  parete?: string;
  testo: string;
  stimata: boolean;
  /** Per chi monta: il pezzo c'è già, è nuovo o va tolto. */
  stato?: "esistente" | "nuovo" | "da_demolire";
  rif: { genere: "punto" | "elemento" | "muro" | "apertura" | "rivestimento" | "pavimento"; id: string };
}

export interface ZonaLocale { lettera: string; nome: string }

export interface SchedeLocale {
  locale: Locale;
  pareti: ProspettoParete[];
  /** Le pareti attrezzate, col nome che hanno sulle tavole. */
  zone: ZonaLocale[];
  voci: VoceMestiere[];
  /** Una riga per genere di punto: «3 attacchi acqua fredda: lavabo (A) a 62 da spigolo sx, H 55; …». */
  riepiloghi: Record<Mestiere, string[]>;
  pavimentoMq: number;
  rivestimentoNettoMq: number;
  /** Pareti nuove e da demolire che toccano il locale. */
  murature: Array<{ id: string; stato: Muro["stato"]; lunghezza: number; altezza: number; spessore: number }>;
}

/** Numero con la virgola, senza decimali inutili. */
export const cm = (v: number) => (Math.round(v * 10) / 10).toLocaleString("it-IT", { maximumFractionDigits: 1, useGrouping: false });
const mq = (v: number) => v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const circa = (v: number, stimata: boolean) => `${stimata ? "~" : ""}${cm(v)}`;

/** «62 da spigolo sx» oppure «48 da spigolo dx»: sempre dallo spigolo più vicino, come si misura col metro. */
export function daSpigolo(u: number, lunghezza: number, stimata = false): string {
  return u <= lunghezza / 2 ? `${circa(u, stimata)} da spigolo sx` : `${circa(lunghezza - u, stimata)} da spigolo dx`;
}

const PLURALI: Record<TipoPunto, [string, string]> = {
  acqua_calda: ["attacco acqua calda", "attacchi acqua calda"], acqua_fredda: ["attacco acqua fredda", "attacchi acqua fredda"],
  acqua: ["attacco acqua", "attacchi acqua"], scarico: ["scarico", "scarichi"], colonna: ["colonna di scarico", "colonne di scarico"],
  saracinesca: ["saracinesca", "saracinesche"], riscaldamento: ["attacco termoarredo", "attacchi termoarredo"], collettore: ["collettore", "collettori"],
  presa: ["presa", "prese"], interruttore: ["interruttore", "interruttori"], punto_luce: ["punto luce", "punti luce"], aspiratore: ["aspiratore", "aspiratori"],
  scatola_derivazione: ["scatola di derivazione", "scatole di derivazione"], termostato: ["termostato", "termostati"], quadro: ["quadro elettrico", "quadri elettrici"],
};

export function versoDiPosa(gradi: number | undefined): string | undefined {
  if (gradi === undefined) return undefined;
  const g = ((gradi % 180) + 180) % 180;
  return g === 0 ? "posa orizzontale" : g === 90 ? "posa verticale" : `posa a ${cm(g)}°`;
}

const NOMI_POSA = { dritta: "posa dritta", traversa: "posa di traverso", diagonale: "posa in diagonale" } as const;

/** Tutto quello che serve alle tavole di un locale. `stato` è lo stato di progetto (o di fatto) completo. */
export function schedeMestiere(locale: Locale, stato: StatoPianta, opzioni: OpzioniProspettoInterno = {}): SchedeLocale {
  const pareti = prospettiDelLocale(locale, stato, opzioni);
  const voci: VoceMestiere[] = [];
  const contatori = new Map<string, number>();
  const aggiungi = (mestiere: Mestiere, parete: string | undefined, testo: string, stimata: boolean, rif: VoceMestiere["rif"], statoVoce?: VoceMestiere["stato"]) => {
    const chiave = `${mestiere}:${parete ?? ""}`, n = (contatori.get(chiave) ?? 0) + 1;
    contatori.set(chiave, n);
    voci.push({ n, mestiere, ...(parete ? { parete } : {}), testo, stimata, ...(statoVoce ? { stato: statoVoce } : {}), rif });
  };
  const perTipo = new Map<TipoPunto, string[]>();

  for (const p of pareti) {
    const L = p.parete.lunghezza, lett = p.parete.lettera;
    for (const pt of p.punti) {
      const dove = `${daSpigolo(pt.u, L, pt.uStimata)}, ${pt.z <= 0.5 ? "a pavimento" : `H ${circa(pt.z, pt.zStimata)}`}`;
      const servizio = pt.servizio && !pt.nome.toLowerCase().includes(pt.servizio) ? ` ${pt.servizio}` : "";
      aggiungi(mestiereDelPunto(pt.tipo), lett, `${pt.nome}${servizio}: ${dove}`, pt.uStimata || pt.zStimata, { genere: "punto", id: pt.id });
      perTipo.set(pt.tipo, [...(perTipo.get(pt.tipo) ?? []), `${pt.servizio ?? "parete"} (${lett}) a ${dove}`]);
    }
    for (const e of p.elementi) {
      // Una vasca o una doccia ad angolo si vede su due pareti, ma il montatore la trova una volta sola.
      if (e.diProfilo || e.appoggiato === false) continue;
      const quota = e.z1 <= 0.5 ? "a pavimento" : `base a H ${circa(e.z1, e.quotaStimata)}`;
      aggiungi("montatori", lett, `${e.nome} ${cm(e.u2 - e.u1)}x${cm(e.z2 - e.z1)}: asse a ${daSpigolo(e.u, L, e.posizioneStimata)}, ${quota}, filo superiore H ${circa(e.z2, e.quotaStimata)}${e.stato === "nuovo" ? "" : " (già presente)"}`,
        e.quotaStimata || e.posizioneStimata, { genere: "elemento", id: e.id }, e.stato === "nuovo" ? "nuovo" : "esistente");
      if (e.tipo === "nicchia_doccia") aggiungi("muratore", lett, `Nicchia da ricavare ${cm(e.u2 - e.u1)}x${cm(e.z2 - e.z1)}: asse a ${daSpigolo(e.u, L, e.posizioneStimata)}, base a H ${circa(e.z1, e.quotaStimata)}`,
        e.quotaStimata || e.posizioneStimata, { genere: "elemento", id: e.id });
    }
    for (const m of p.muretti) {
      if (m.stato === "esistente") continue; // c'è già: lo disegna il prospetto, al muratore non chiede lavoro
      const cosa = m.stato === "da_demolire" ? "Da demolire" : m.altezza < p.parete.altezza - 1 ? "Muretto da costruire" : "Parete da costruire";
      aggiungi("muratore", lett, `${cosa}: ${m.u2 - m.u1 > m.spessore + 2 ? `lungo ${cm(m.lunghezza)}` : `in testa, lungo ${cm(m.lunghezza)}`}, H ${cm(m.altezza)}, spessore ${cm(m.spessore)}, a ${daSpigolo(m.u1, L)}`, false, { genere: "muro", id: m.id });
    }
    for (const ap of p.aperture) {
      if (ap.stato === "esistente") continue;
      aggiungi("muratore", lett, `Vano ${ap.tipo} da aprire ${cm(ap.u2 - ap.u1)}x${cm(ap.z2 - ap.z1)}: a ${daSpigolo(ap.u1, L, ap.stimata)}${ap.z1 > 0 ? `, davanzale H ${circa(ap.z1, ap.stimata)}` : ""}`, ap.stimata, { genere: "apertura", id: ap.id });
    }
    // Ciò che oggi c'è e il progetto toglie: senza queste righe nessuno sa del bidet da smontare o della finestra da chiudere.
    for (const e of p.daTogliere?.elementi ?? [])
      aggiungi("montatori", lett, `Da smontare: ${e.nome} ${cm(e.u2 - e.u1)}x${cm(e.z2 - e.z1)}, asse a ${daSpigolo(e.u, L, e.posizioneStimata)}`, e.posizioneStimata, { genere: "elemento", id: e.id }, "da_demolire");
    for (const pt of p.daTogliere?.punti ?? [])
      aggiungi(mestiereDelPunto(pt.tipo), lett, `Da eliminare: ${pt.nome}, ${daSpigolo(pt.u, L, pt.uStimata)}, ${pt.z <= 0.5 ? "a pavimento" : `H ${circa(pt.z, pt.zStimata)}`}`, pt.uStimata || pt.zStimata, { genere: "punto", id: pt.id }, "da_demolire");
    for (const ap of p.daTogliere?.aperture ?? [])
      aggiungi("muratore", lett, `${ap.sostituita ? `Vecchio vano ${ap.tipo} da togliere, sostituito` : `Vano ${ap.tipo} da chiudere`}: ${cm(ap.u2 - ap.u1)}x${cm(ap.z2 - ap.z1)}, a ${daSpigolo(ap.u1, L, ap.stimata)}${ap.z1 > 0 ? `, davanzale H ${circa(ap.z1, ap.stimata)}` : ""}`, ap.stimata, { genere: "apertura", id: ap.id }, "da_demolire");
    for (const r of p.rivestimento) {
      const dettagli = [r.materiale, r.formatoCm && `formato ${r.formatoCm.map(cm).join("x")} cm`, versoDiPosa(r.posaGradi), r.fugaMm !== undefined && `fuga ${cm(r.fugaMm)} mm`].filter(Boolean).join(", ");
      const dove = r.id === "fascia" ? `Rivestimento fino a H ${cm(r.z2)}` : `${r.nome}: da ${cm(r.u1)} a ${cm(r.u2)} da spigolo sx, da H ${cm(r.z1)} a H ${cm(r.z2)}`;
      aggiungi("piastrellista", lett, `${dove}: ${mq(r.mqNetti)} m² netti${r.mqNetti !== r.mqLordi ? ` (${mq(r.mqLordi)} lordi, tolte aperture e zone a parte)` : ""}${dettagli ? `. ${dettagli}` : ""}`, false, { genere: "rivestimento", id: r.id });
    }
  }

  // Voci della pianta: pavimento, punti a soffitto, pareti nuove e da demolire.
  const pavimentoMq = Math.round(areaPoligono(locale.contorno) / 100) / 100;
  const zonaPavimento = (stato.superficiFiniture ?? []).find(s => s.tipo === "pavimento" && s.localeId === locale.id);
  const posa = zonaPavimento ? versoDiPosa(zonaPavimento.posaGradi) : NOMI_POSA[locale.finiture?.posaPavimento ?? "dritta"];
  const dettagliPavimento = [zonaPavimento?.materiale ?? locale.finiture?.pavimento, zonaPavimento?.formatoCm && `formato ${zonaPavimento.formatoCm.map(cm).join("x")} cm`, posa,
    zonaPavimento?.fugaMm !== undefined && `fuga ${cm(zonaPavimento.fugaMm)} mm`].filter(Boolean).join(", ");
  aggiungi("piastrellista", undefined, `Pavimento: ${mq(pavimentoMq)} m²${dettagliPavimento ? `. ${dettagliPavimento[0].toUpperCase()}${dettagliPavimento.slice(1)}` : ""}`, false, { genere: "pavimento", id: locale.id });
  for (const pt of puntiFuoriParete(locale, stato)) {
    aggiungi(mestiereDelPunto(pt.tipo), undefined, `${pt.nome}: ${pt.z >= locale.altezza - 40 ? "a soffitto" : `H ${circa(pt.z, pt.zStimata)}`} (posizione in pianta)`, pt.zStimata, { genere: "punto", id: pt.id });
    perTipo.set(pt.tipo, [...(perTipo.get(pt.tipo) ?? []), pt.z >= locale.altezza - 40 ? "a soffitto" : `in pianta, H ${circa(pt.z, pt.zStimata)}`]);
  }
  const murature: SchedeLocale["murature"] = [];
  for (const m of stato.muri) {
    if (m.stato === "esistente") continue;
    const centro = { x: (m.p1.x + m.p2.x) / 2, y: (m.p1.y + m.p2.y) / 2 };
    const vicino = puntoNelPoligono(centro, locale.contorno) || locale.contorno.some((p, i) => distanzaPuntoSegmento(centro, p, locale.contorno[(i + 1) % locale.contorno.length]) <= m.spessore / 2 + 5);
    if (!vicino) continue;
    const lunghezza = Math.round(Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y) * 10) / 10;
    murature.push({ id: m.id, stato: m.stato, lunghezza, altezza: m.altezza, spessore: m.spessore });
    aggiungi("muratore", undefined, `${m.stato === "da_demolire" ? "Parete da demolire" : m.altezza < locale.altezza - 1 ? "Muretto da costruire" : "Parete da costruire"}: lunghezza ${cm(lunghezza)}, H ${cm(m.altezza)}, spessore ${cm(m.spessore)}`, false, { genere: "muro", id: m.id });
  }

  const riepiloghi: Record<Mestiere, string[]> = { idraulico: [], elettricista: [], muratore: [], piastrellista: [], montatori: [] };
  for (const [tipo, dove] of perTipo) riepiloghi[mestiereDelPunto(tipo)].push(`${dove.length} ${PLURALI[tipo][dove.length === 1 ? 0 : 1]}: ${dove.join("; ")}`);
  const rivestimentoNettoMq = Math.round(pareti.reduce((s, p) => s + p.rivestimento.reduce((t, r) => t + r.mqNetti, 0), 0) * 100) / 100;
  if (rivestimentoNettoMq > 0) riepiloghi.piastrellista.push(`Rivestimento: ${mq(rivestimentoNettoMq)} m² netti su ${pareti.filter(p => p.rivestimento.length > 0).length} pareti`);
  // Bagno o cucina senza altezza del rivestimento: lo si dice, invece di dare zero m² come se non ci fosse.
  if (!rivestimentoNettoMq && (locale.destinazione === "bagno" || locale.destinazione === "cucina") && !(opzioni.altezzaRivestimentoCm ?? locale.finiture?.rivestimento?.altezza))
    riepiloghi.piastrellista.push("Altezza del rivestimento non indicata: rivestimento delle pareti non calcolato");
  riepiloghi.piastrellista.push(`Pavimento: ${mq(pavimentoMq)} m²`);
  const quanti = (s: VoceMestiere["stato"]) => voci.filter(v => v.mestiere === "montatori" && v.stato === s).length;
  const daMontare = quanti("nuovo"), presenti = quanti("esistente"), daSmontare = quanti("da_demolire");
  if (daMontare) riepiloghi.montatori.push(`${daMontare} ${daMontare === 1 ? "elemento" : "elementi"} da montare`);
  if (daSmontare) riepiloghi.montatori.push(`${daSmontare} ${daSmontare === 1 ? "elemento" : "elementi"} da smontare`);
  if (presenti) riepiloghi.montatori.push(`${presenti} ${presenti === 1 ? "elemento già presente" : "elementi già presenti"}`);
  const vani = pareti.flatMap(p => p.daTogliere?.aperture ?? []).filter(a => !a.sostituita).length;
  if (vani) riepiloghi.muratore.push(`${vani} ${vani === 1 ? "vano" : "vani"} da chiudere`);
  const costruire = murature.filter(m => m.stato === "nuovo").length, demolire = murature.length - costruire;
  if (costruire) riepiloghi.muratore.push(`${costruire} ${costruire === 1 ? "parete o muretto" : "pareti o muretti"} da costruire`);
  if (demolire) riepiloghi.muratore.push(`${demolire} ${demolire === 1 ? "parete" : "pareti"} da demolire`);

  // Un risvolto corto (sotto i 30 cm) senza punti non è una zona: mostrerebbe solo il fianco della doccia.
  const nomi = pareti.flatMap(p => { const nome = p.parete.lunghezza < 30 && !p.punti.length ? null : nomeZona(p); return nome ? [{ lettera: p.parete.lettera, nome }] : []; });
  // Due pareti con lo stesso nome (la doccia ad angolo) si distinguono con la lettera.
  const zone = nomi.map(z => nomi.filter(x => x.nome === z.nome).length > 1 ? { ...z, nome: `${z.nome} (parete ${z.lettera})` } : z);
  return { locale, pareti, zone, voci, riepiloghi, pavimentoMq, rivestimentoNettoMq, murature };
}

/** Le voci di una tavola: di quei mestieri, su quella parete (o sulla pianta se `parete` manca). */
export function vociDellaTavola(s: Pick<SchedeLocale, "voci">, mestieri: readonly Mestiere[], parete?: string): VoceMestiere[] {
  return s.voci.filter(v => mestieri.includes(v.mestiere) && v.parete === parete);
}

export interface TavolaMestiere { mestieri: Mestiere[]; parete?: string; titolo: string }

/**
 * L'indice delle tavole di mestiere: per ogni gruppo di mestieri la pianta (se ha voci) e poi le
 * pareti che hanno qualcosa da dire a quel mestiere. `accorpa` mette più mestieri sulla stessa
 * tavola, ognuno col suo colore (es. [["idraulico", "elettricista"]]).
 */
export function tavoleMestiere(s: SchedeLocale, accorpa: readonly Mestiere[][] = []): TavolaMestiere[] {
  const gruppi: Mestiere[][] = [...accorpa.map(g => [...g]), ...MESTIERI.filter(m => !accorpa.some(g => g.includes(m))).map(m => [m])]
    .sort((a, b) => MESTIERI.indexOf(a[0]) - MESTIERI.indexOf(b[0]));
  const esito: TavolaMestiere[] = [];
  for (const mestieri of gruppi) {
    const nomi = mestieri.map(m => NOMI_MESTIERE[m]).join(" e ");
    if (vociDellaTavola(s, mestieri).length) esito.push({ mestieri, titolo: `Pianta - ${nomi}` });
    for (const p of s.pareti) {
      if (!vociDellaTavola(s, mestieri, p.parete.lettera).length) continue;
      // Il piastrellista ha una tavola per parete attrezzata; le pareti nude stanno nell'elenco della pianta.
      const zona = s.zone.find(z => z.lettera === p.parete.lettera)?.nome;
      if (mestieri.length === 1 && mestieri[0] === "piastrellista" && !zona && !p.rivestimento.some(r => r.id !== "fascia")) continue;
      esito.push({ mestieri, parete: p.parete.lettera, titolo: `${zona ?? `Parete ${p.parete.lettera}`} - ${nomi}` });
    }
  }
  return esito;
}
