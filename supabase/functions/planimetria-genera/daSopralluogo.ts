// Ingresso «dal sopralluogo» (v1): dall'elenco delle stanze con mq e altezza
// esce una pianta a riquadri. Le superfici sono quelle rilevate; la forma e la
// disposizione sono inventate per avere qualcosa da correggere, e quindi
// «stimate». Il modulo Sopralluoghi non cambia: si leggono survey_areas
// (name, area_data con superficie in mq e altezza in m o cm: vedi CHIAVI_SUPERFICIE).

import type { PiantaGenerata } from "./generazione.ts";
import { costruisciPlanimetria } from "./costruisci.ts";
import { destinazioneDa, numero, type RispostaAI } from "./rispostaAI.ts";

/**
 * Le chiavi con cui i modelli di sopralluogo di serie salvano superficie e altezza di una stanza
 * (migrazioni 20260510131000 e 20260511120000): il bagno e la ristrutturazione usano «mq» e
 * «altezza_soffitto» in cm; tetto e facciata «superficie_mq». Con le sole «superficie»/«altezza»
 * da un sopralluogo bagno non usciva nessuna stanza.
 */
const CHIAVI_SUPERFICIE = ["superficie", "superficie_mq", "mq", "area_mq", "mq_calpestabili", "mq_utili", "pavimento_mq"] as const;
const CHIAVI_ALTEZZA = ["altezza", "altezza_m", "altezza_soffitto", "altezza_cm", "altezza_media_soffitti"] as const;

/**
 * Il «Rilievo del locale» compilato dal tecnico (modello bagno): pareti in cm, A è quella con la
 * porta e le altre seguono in senso orario; le distanze sono dallo spigolo sinistro di chi guarda
 * la parete da dentro. Con A e B il locale si disegna esatto, senza AI.
 */
export interface RilievoLocale {
  a_cm: number;
  b_cm: number;
  porta?: { larghezza_cm: number; altezza_cm: number | null; distanza_cm: number | null; verso: string | null; cerniere: string | null };
  finestra?: { parete: "A" | "B" | "C" | "D"; larghezza_cm: number; altezza_cm: number | null; davanzale_cm: number | null; distanza_cm: number | null; apertura: string | null };
  altezza_rivestimento_cm: number | null;
}

export interface StanzaSopralluogo {
  nome: string;
  superficie_mq: number | null;
  altezza_m: number | null;
  rilievo?: RilievoLocale;
}

export interface ElementoSopralluogo { area_id: string; element_type: string; values: Record<string, unknown> | null }

const cm = (v: unknown): number | null => { const n = numero(v ?? null); return n !== null && n > 0 ? n : null; };

/** Il davanzale può essere zero (una finestra a tutta altezza): è una misura, non un campo vuoto. */
const davanzale = (v: unknown): number | null => { const n = numero(v ?? null); return n !== null && n >= 0 ? n : null; };

/** Dai valori dell'elemento «rilievo_locale»; null se non è un rettangolo con A e B misurate. */
export function rilievoDaElementi(elementi: ElementoSopralluogo[]): RilievoLocale | null {
  const v = elementi.find((e) => e.element_type === "rilievo_locale")?.values ?? null;
  if (!v) return null;
  const a = cm(v.parete_a_lunghezza), b = cm(v.parete_b_lunghezza);
  const forma = typeof v.forma_locale === "string" ? v.forma_locale : "rettangolare";
  if (String(v.altre_pareti ?? "").trim() || !a || !b || forma !== "rettangolare" || a > 3000 || b > 3000) return null;
  // Una C o una D diversa da A o B per più di 3 cm vuol dire locale fuori squadra: non lo si disegna rettangolo.
  const c = cm(v.parete_c_lunghezza), d = cm(v.parete_d_lunghezza);
  if ((c && Math.abs(c - a) > 3) || (d && Math.abs(d - b) > 3)) return null;
  const lp = cm(v.porta_larghezza), lf = cm(v.fin_larghezza);
  const parete = ["A", "B", "C", "D"].includes(String(v.fin_parete)) ? String(v.fin_parete) as "A" | "B" | "C" | "D" : "C";
  const rivestimento = elementi.map((e) => cm(e.values?.rivestimento_altezza_attuale)).find((n) => n !== null) ?? null;
  return {
    a_cm: a, b_cm: b,
    ...(lp ? { porta: { larghezza_cm: lp, altezza_cm: cm(v.porta_altezza), distanza_cm: numero(v.porta_distanza_spigolo ?? null), verso: typeof v.porta_verso === "string" ? v.porta_verso : null, cerniere: typeof v.porta_cerniere === "string" ? v.porta_cerniere : null } } : {}),
    ...(lf && v.finestra_presente !== false ? { finestra: { parete, larghezza_cm: lf, altezza_cm: cm(v.fin_altezza), davanzale_cm: davanzale(v.fin_altezza_davanzale), distanza_cm: numero(v.fin_distanza_spigolo ?? null), apertura: typeof v.fin_apertura === "string" ? v.fin_apertura : null } } : {}),
    altezza_rivestimento_cm: rivestimento,
  };
}

/** survey_areas → stanze; le aree senza superficie restano fuori (e lo si dice). */
export function stanzeDaAreeSopralluogo(aree: Array<{ id?: string; name: string; area_data: Record<string, unknown> | null }>, elementi: ElementoSopralluogo[] = []): StanzaSopralluogo[] {
  return aree.map((a) => {
    const rilievo = a.id ? rilievoDaElementi(elementi.filter((e) => e.area_id === a.id)) : null;
    const altezzaRilievo = a.id ? cm(elementi.find((e) => e.area_id === a.id && e.element_type === "rilievo_locale")?.values?.altezza_locale) : null;
    const dati = a.area_data ?? {};
    const primo = (chiavi: readonly string[]) => {
      for (const k of chiavi) {
        const n = numero(dati[k] ?? null);
        if (n !== null && n > 0) return { chiave: k, valore: n };
      }
      return null;
    };
    const altezza = primo(CHIAVI_ALTEZZA);
    return {
      nome: a.name,
      // Con le pareti misurate la superficie è la loro, non quella scritta a parte.
      superficie_mq: rilievo ? Math.round(rilievo.a_cm * rilievo.b_cm / 100) / 100 : primo(CHIAVI_SUPERFICIE)?.valore ?? null,
      ...(rilievo ? { rilievo } : {}),
      // «altezza_soffitto» dei modelli bagno e ristrutturazione è in centimetri (281), le altre in metri.
      altezza_m: altezzaRilievo ? altezzaRilievo / 100 : altezza ? Math.round((altezza.chiave.endsWith("_cm") || altezza.valore > 15 ? altezza.valore / 100 : altezza.valore) * 1000) / 1000 : null,
    };
  });
}

export function planimetriaDaSopralluogo(stanze: StanzaSopralluogo[], sorgente: string | null = null): PiantaGenerata {
  const presenti = stanze.filter((s) => s.superficie_mq && s.superficie_mq > 0.5 && s.superficie_mq < 500);
  // Assegna i nomi prima di separare misurate e stimate. Il costruttore
  // rinomina gli omonimi e al ritorno perderemmo il legame con la quota.
  const chiave = (nome: string) => nome.trim().toLocaleLowerCase("it");
  const riservati = new Set(presenti.map(s => chiave(s.nome)));
  const valide = presenti.map((s, i) => {
    if (!presenti.some((altra, j) => i !== j && chiave(altra.nome) === chiave(s.nome))) return s;
    let n = 1;
    while (riservati.has(chiave(`${s.nome} ${n}`))) n++;
    const nome = `${s.nome} ${n}`;
    riservati.add(chiave(nome));
    return { ...s, nome };
  });
  if (!valide.length) throw new Error("Nel sopralluogo non ci sono stanze con la superficie.");
  const misurate = valide.filter((s) => s.rilievo);
  const aStima = valide.filter((s) => !s.rilievo);
  const totale = aStima.reduce((s, x) => s + x.superficie_mq!, 0);
  // Righe di stanze affiancate, tutte larghe uguale: le aree restano esatte.
  const righe = Math.max(1, Math.round(Math.sqrt(valide.length / 1.5)));
  const larghezza = Math.sqrt(totale * 1.4);
  const perRiga = totale / righe;
  const gruppi: StanzaSopralluogo[][] = [[]];
  let accumulata = 0;
  for (const s of aStima) {
    const corrente = gruppi[gruppi.length - 1];
    if (corrente.length && accumulata + s.superficie_mq! / 2 > perRiga * gruppi.length && gruppi.length < righe) {
      gruppi.push([s]);
    } else {
      corrente.push(s);
    }
    accumulata += s.superficie_mq!;
  }
  const risposta: RispostaAI = {
    sistema: "metri",
    leggibile: true,
    motivo_non_leggibile: null,
    altezza_m: null,
    locali: [],
    aperture: [],
    quote: [],
  };
  // Fra due stanze c'è un tramezzo (10 cm): le righe sono tutte larghe uguale
  // fuori tutto e ogni stanza ha esattamente la sua superficie.
  const tramezzo = 0.1;
  let y = 0;
  // I locali col rilievo: rettangolo A × B, parete A (la porta) in basso sul foglio, poi in senso orario
  // B a sinistra, C in alto, D a destra. Lo spigolo sinistro di chi guarda da dentro: A a destra del
  // foglio, B in basso, C a sinistra, D in alto.
  let xMisurate = 0;
  for (const s of misurate) {
    const r = s.rilievo!, A = r.a_cm / 100, B = r.b_cm / 100, x0 = xMisurate;
    risposta.locali.push({
      nome: s.nome, destinazione: destinazioneDa(null, s.nome),
      contorno: [[x0, 0], [x0 + A, 0], [x0 + A, B], [x0, B]],
      superficie_scritta_mq: null, altezza_scritta_m: s.altezza_m, misure_lette: true,
      ...(r.altezza_rivestimento_cm ? { altezza_rivestimento_m: r.altezza_rivestimento_cm / 100 } : {}),
    });
    const tratto = (tipo: "porta" | "finestra", parete: "A" | "B" | "C" | "D", larghezzaCm: number, distanzaCm: number | null): { da: [number, number]; a: [number, number] } => {
      const latoCm = parete === "A" || parete === "C" ? r.a_cm : r.b_cm;
      const distanza = distanzaCm ?? (latoCm - larghezzaCm) / 2;
      if (distanza < 0 || distanza + larghezzaCm > latoCm + 1e-8) {
        const posizione = distanzaCm === null ? "" : `, distanza ${distanzaCm} cm`;
        throw new Error(`${s.nome}, ${tipo} sulla parete ${parete} di ${latoCm} cm. Correggi il rilievo (larghezza ${larghezzaCm} cm${posizione}).`);
      }
      const w = larghezzaCm / 100, d = distanza / 100;
      if (parete === "A") return { da: [x0 + A - d - w, B], a: [x0 + A - d, B] };
      if (parete === "B") return { da: [x0, B - d - w], a: [x0, B - d] };
      if (parete === "C") return { da: [x0 + d, 0], a: [x0 + d + w, 0] };
      return { da: [x0 + A, d], a: [x0 + A, d + w] };
    };
    if (r.porta) {
      const t = tratto("porta", "A", r.porta.larghezza_cm, r.porta.distanza_cm);
      risposta.aperture.push({
        tipo: "porta", ...t, altezza_m: r.porta.altezza_cm ? r.porta.altezza_cm / 100 : null, davanzale_m: null, ante: 1,
        sistema: r.porta.verso === "scorrevole" ? "scorrevole" : "battente", luce_netta_cm: r.porta.larghezza_cm,
        ...(r.porta.verso !== "scorrevole" ? { apertura_verso: r.porta.verso === "esterno" ? "basso" as const : "alto" as const } : {}),
        // «Guardando la porta dal bagno»: a sinistra di chi guarda la parete A c'è la destra del foglio, cioè `a`.
        ...(r.porta.cerniere === "sx" ? { cardine: "a" as const } : r.porta.cerniere === "dx" ? { cardine: "da" as const } : {}),
      });
    }
    if (r.finestra) {
      const f = r.finestra, t = tratto("finestra", f.parete, f.larghezza_cm, f.distanza_cm);
      const sistema = f.apertura === "vasistas" ? "vasistas" : f.apertura === "anta_ribalta" ? "anta_ribalta" : f.apertura === "scorrevole" ? "scorrevole" : f.apertura === "fissa" || f.apertura === "fisso" ? "fisso" as const : f.apertura?.startsWith("battente") || f.apertura === "due_ante" ? "battente" as const : undefined;
      risposta.aperture.push({
        tipo: "finestra", ...t, altezza_m: f.altezza_cm ? f.altezza_cm / 100 : null, davanzale_m: f.davanzale_cm !== null ? f.davanzale_cm / 100 : null,
        ...(f.apertura === "due_ante" ? { ante: 2 } : {}), ...(sistema ? { sistema } : {}),
      });
    }
    xMisurate += A + tramezzo + 0.2;
    y = Math.max(y, B + tramezzo + 0.2);
  }
  for (const g of gruppi) {
    if (!g.length) continue;
    const area = g.reduce((s, x) => s + x.superficie_mq!, 0);
    const netta = larghezza - tramezzo * (g.length - 1);
    const profondita = area / netta;
    let x = 0;
    for (const s of g) {
      const w = s.superficie_mq! / profondita;
      risposta.locali.push({
        nome: s.nome,
        destinazione: destinazioneDa(null, s.nome),
        contorno: [[x, y], [x + w, y], [x + w, y + profondita], [x, y + profondita]],
        superficie_scritta_mq: s.superficie_mq,
        altezza_scritta_m: s.altezza_m,
        misure_lette: false,
      });
      x += w + tramezzo;
    }
    y += profondita + tramezzo;
  }
  const g = costruisciPlanimetria(risposta, { ingresso: "sopralluogo", sorgentePath: sorgente });
  // Le altezze del sopralluogo le ha misurate una persona.
  const locali = g.planimetria.livelli[0].fatto.locali;
  for (const loc of locali) {
    const s = valide.find((v) => v.nome === loc.nome);
    if (s?.rilievo) {
      // Pareti misurate da una persona: il contorno non è una stima.
      loc.origine = "rilevata";
      loc.origineMisure = { ...(loc.origineMisure ?? {}), contorno: "rilevata" };
    }
    if (!s?.altezza_m) continue;
    loc.altezza = Math.round(s.altezza_m * 1000) / 10;
    loc.origineMisure = { ...(loc.origineMisure ?? {}), altezza: "rilevata" };
  }
  const senza = stanze.length - valide.length;
  const senzaDistanza = misurate.filter((s) => (s.rilievo!.porta && s.rilievo!.porta.distanza_cm === null) || (s.rilievo!.finestra && s.rilievo!.finestra.distanza_cm === null));
  g.generazione.avvisi = [
    ...(misurate.length ? [`${misurate.length === 1 ? `${misurate[0].nome}: disegnato` : `${misurate.length} locali disegnati`} dalle pareti misurate nel rilievo (parete A con la porta in basso, poi in senso orario).`] : []),
    ...(senzaDistanza.length ? ["Porta o finestra senza distanza dallo spigolo: sono al centro della parete, spostale dove sono davvero."] : []),
    ...(aStima.length ? ["Le superfici sono quelle del sopralluogo; forma e posizione delle stanze sono indicative: spostale come sono davvero."] : []),
    ...(senza ? [`${senza === 1 ? "Una stanza non aveva" : `${senza} stanze non avevano`} la superficie e non è nella pianta.`] : []),
    ...(locali.some((l) => (l.origineMisure?.altezza ?? l.origine) !== "rilevata") ? ["Altezza non indicata per alcune stanze: ho messo 2,70 m."] : []),
  ];
  return g;
}
