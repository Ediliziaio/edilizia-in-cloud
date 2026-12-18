import { origineMisura } from "../../../shared/planimetrie/modello.ts";
import type { QuotaOcrVano } from "../../../shared/planimetrie/quoteOcr.ts";
import type { VerificaLettura } from "../../../shared/planimetrie/letturaTipi.ts";
import type { PiantaGenerata } from "./generazione.ts";
import type { RispostaAI } from "./rispostaAI.ts";

type Estremo = [number, number];

function distanzaDalVano(q: QuotaOcrVano, da: Estremo, a: Estremo, sx: number, sy: number) {
  const dx = (a[0] - da[0]) * sx, dy = (a[1] - da[1]) * sy;
  const x = (q.x - da[0]) * sx, y = (q.y - da[1]) * sy;
  const lunghezza2 = dx * dx + dy * dy;
  if (!lunghezza2) return Infinity;
  const t = Math.max(0, Math.min(1, (dx * x + dy * y) / lunghezza2));
  return Math.hypot(x - t * dx, y - t * dy);
}

/** Confronta le scritte con le aperture sopravvissute alla verifica visiva.
 * La vicinanza serve a indirizzare il controllo e non modifica la geometria. */
export function controlliQuoteVani(g: PiantaGenerata, quote: QuotaOcrVano[], larghezza?: number | null, altezza?: number | null): VerificaLettura[] {
  if (!quote.length) return [];
  const sorgenti = new Map((g.generazione.aperture_sorgente ?? [])
    .filter(s => s.sistema === "immagine").map(s => [s.id, s]));
  const vani = g.planimetria.livelli.flatMap(l => l.fatto.aperture.flatMap(apertura => {
    const s = sorgenti.get(apertura.id);
    return s ? [{ apertura, livelloId: l.id, da: s.da, a: s.a }] : [];
  }));
  const lato = Math.min(larghezza ?? 0, altezza ?? 0);
  // Coordinate 0–1000 sui due assi. Il 3,5% del lato corto è il raggio massimo
  // per proporre un collegamento; nei vani affollati lasciamo la scelta al tecnico.
  const sx = (larghezza ?? 0) / lato, sy = (altezza ?? 0) / lato;
  const candidati = quote.map(q => lato > 0 ? vani.filter(v => distanzaDalVano(q, v.da, v.a, sx, sy) <= 35) : []);
  const controlli: VerificaLettura[] = [];
  for (const [i, q] of quote.entries()) {
    const id = `ocr-vano-${i + 1}`;
    const [w, h] = q.cm.split("/").map(Number);
    // La foto archiviata è la stessa immagine preparata inviata al modello.
    const zoneFoto = [{ x: Math.max(0, Math.min(0.96, q.x / 1000 - 0.02)),
      y: Math.max(0, Math.min(0.96, q.y / 1000 - 0.02)), larghezza: 0.04, altezza: 0.04 }];
    const zona = `${Math.round(q.x / 10)}% da sinistra, ${Math.round(q.y / 10)}% dall’alto`;
    const scritta = `Quota ${w} × ${h} cm sulla tavola (${zona}).`;
    const [v] = candidati[i];
    if (candidati[i].length !== 1 || candidati.some((c, j) => j !== i && c.includes(v))) {
      controlli.push({ id, tipo: "quota", zoneFoto, descrizione: `${scritta} Verifica a quale porta o finestra appartiene confrontando il disegno con l’originale.` });
      continue;
    }
    for (const [campo, cm] of [["larghezza", w], ["altezza", h]] as const) {
      const disegnata = v.apertura[campo];
      const concorde = Math.abs(disegnata - cm) <= 0.5;
      if (concorde && origineMisura(v.apertura, campo) === "da_documento") continue;
      controlli.push({ id: `${id}-${campo}`, tipo: "quota", zoneFoto, descrizione: `${scritta} Controlla la ${campo} del vano vicino: sul disegno è ${Number(disegnata.toFixed(1))} cm.`,
        riferimento: { livelloId: v.livelloId, oggettoId: v.apertura.id, tipo: "apertura", campo },
        valoriLettiCm: [cm], esitoQuota: concorde ? "compatibile" : "discordante" });
    }
  }
  return controlli;
}

// ── Catene di quote lungo una parete (schizzi a mano) ───────────────────────
//
// Sugli schizzi di cantiere la porta si quota così: «70 / 8 / 83 / 8 / 23».
// Gli 8 sono gli stipiti e stanno DENTRO l'83 (il vano nel muro): 70 + 83 + 23
// = 176 ≈ 175 di parete. Chi somma tutto ottiene 192 e conclude che la catena è
// sbagliata. Il conto si fa qui, a codice: il modello trascrive i numeri
// nell'ordine, senza interpretarli.

export interface LetturaCatena {
  /** piana: tutti i tratti in fila. stipiti_nel_vano: le quote piccole accanto al vano gli stanno dentro. */
  lettura: "piana" | "stipiti_nel_vano";
  /** I tratti che in fila fanno la parete. */
  tratti: number[];
  somma: number;
  /** La somma di tutti i numeri scritti, stipiti compresi. */
  sommaPiana: number;
  /** Solo con gli stipiti nel vano: dove comincia il vano, quanto è largo nel muro e quanto resta di luce. */
  vano?: { inizio_cm: number; lordo_cm: number; netto_cm: number; stipiti_cm: number[] };
}

const STIPITE_MASSIMO_CM = 15;
const VANO_MINIMO_CM = 40;
const cent = (n: number) => Math.round(n * 10) / 10;

/** Quanto può scostarsi una catena misurata a mano dalla parete: 1,5 cm o l'1%. */
export const tolleranzaCatena = (lunghezzaParete: number) => Math.max(1.5, lunghezzaParete * 0.01);

export function riscontraCatena(valori: number[], lunghezzaParete: number): LetturaCatena | null {
  if (valori.length < 2 || !(lunghezzaParete > 0)) return null;
  const tol = tolleranzaCatena(lunghezzaParete);
  const sommaPiana = cent(valori.reduce((s, v) => s + v, 0));
  if (Math.abs(sommaPiana - lunghezzaParete) <= tol) return { lettura: "piana", tratti: [...valori], somma: sommaPiana, sommaPiana };
  let migliore: LetturaCatena | null = null;
  for (let k = 0; k < valori.length; k++) {
    if (valori[k] < VANO_MINIMO_CM) continue;
    const dentro = [k - 1, k + 1].filter((i) => i >= 0 && i < valori.length && valori[i] <= STIPITE_MASSIMO_CM && valori[i] * 3 < valori[k]);
    if (!dentro.length) continue;
    const stipiti = dentro.map((i) => valori[i]);
    const netto = cent(valori[k] - stipiti.reduce((s, v) => s + v, 0));
    const tratti = valori.filter((_, i) => !dentro.includes(i));
    const somma = cent(tratti.reduce((s, v) => s + v, 0));
    if (netto < 30 || Math.abs(somma - lunghezzaParete) > tol) continue;
    const inizio = cent(valori.slice(0, k).reduce((s, v, i) => s + (dentro.includes(i) ? 0 : v), 0));
    const candidata: LetturaCatena = { lettura: "stipiti_nel_vano", tratti, somma, sommaPiana, vano: { inizio_cm: inizio, lordo_cm: valori[k], netto_cm: netto, stipiti_cm: stipiti } };
    if (!migliore || stipiti.length > (migliore.vano?.stipiti_cm.length ?? 0)) migliore = candidata;
  }
  return migliore;
}

const scrivi = (n: number) => String(cent(n)).replace(".", ",");
const numeroNelTesto = (testo: string, n: number) => new RegExp(`(^|[^\\d,.])${String(cent(n)).replace(".", "[.,]")}(?![\\d]|[.,]\\d)`).test(testo);
const DISCORDANZA = /non\s+(?:è\s+)?concili|incoeren|non\s+(?:è\s+)?coeren|non\s+torn|discord|incompatibil|provvisori/i;

/**
 * Riscontra le catene trascritte dal modello con la parete del locale. Dove gli stipiti
 * stanno nel vano, il vano prende posizione e larghezza dalla catena, la porta la sua luce
 * netta, e l'avviso di «catena incoerente» nato dalla somma di tutto viene tolto.
 * Dove una catena non torna in nessuno dei due modi, lo dice.
 */
export function applicaCateneQuote(r: RispostaAI): { risposta: RispostaAI; note: string[] } {
  const catene = r.catene_quote ?? [];
  if (r.sistema !== "metri" || !catene.length) return { risposta: r, note: [] };
  const aperture = r.aperture.map((a) => ({ ...a }));
  let avvisi = [...(r.avvisi ?? [])];
  let verifiche = [...(r.verifiche_documento ?? [])];
  const note: string[] = [];
  for (const c of catene) {
    const locale = r.locali.find((l) => c.locale_nome && l.nome.toLowerCase() === c.locale_nome.toLowerCase()) ?? (r.locali.length === 1 ? r.locali[0] : null);
    if (!locale || locale.contorno.length < 3) continue;
    const orizzontale = c.parete === "alto" || c.parete === "basso";
    // I lati del contorno paralleli alla catena, dal più esterno sul lato indicato.
    const lati = locale.contorno.map((p, i) => [p, locale.contorno[(i + 1) % locale.contorno.length]] as const)
      .filter(([p, q]) => (orizzontale ? Math.abs(q[1] - p[1]) <= 0.02 && Math.abs(q[0] - p[0]) > 0.2 : Math.abs(q[0] - p[0]) <= 0.02 && Math.abs(q[1] - p[1]) > 0.2))
      .map(([p, q]) => ({
        fisso: orizzontale ? (p[1] + q[1]) / 2 : (p[0] + q[0]) / 2,
        da: orizzontale ? Math.min(p[0], q[0]) : Math.min(p[1], q[1]),
        a: orizzontale ? Math.max(p[0], q[0]) : Math.max(p[1], q[1]),
      }))
      .sort((x, y) => (c.parete === "alto" || c.parete === "sinistra" ? x.fisso - y.fisso : y.fisso - x.fisso));
    if (!lati.length) continue;
    const riscontri = lati.map((lato) => ({ lato, lettura: riscontraCatena(c.valori_cm, cent((lato.a - lato.da) * 100)) }));
    const buono = riscontri.find((x) => x.lettura);
    if (!buono?.lettura) {
      const somma = cent(c.valori_cm.reduce((s, v) => s + v, 0));
      // il lato a cui la catena somiglia di più
      const parete = cent(lati.map((l) => (l.a - l.da) * 100).reduce((m, L) => (Math.abs(L - somma) < Math.abs(m - somma) ? L : m)));
      // Una catena lontanissima dalla lunghezza del lato non riguarda quel lato (in un bagno a L corre
      // lungo più tratti allineati): non è un errore di misura, e dirlo confonderebbe.
      const stipiti = c.valori_cm.filter((v, i) => v <= 15 && i > 0 && i < c.valori_cm.length - 1).reduce((s, v) => s + v, 0);
      if (Math.min(...lati.map((l) => { const L = (l.a - l.da) * 100; return Math.min(Math.abs(somma - L), Math.abs(somma - stipiti - L)) - Math.max(20, L * 0.15); })) > 0) continue;
      note.push(`La catena di quote ${c.valori_cm.map(scrivi).join(" / ")} non torna con la parete di ${scrivi(parete)} cm, né sommando tutto (${scrivi(somma)} cm) né contando gli stipiti dentro il vano: va rimisurata.`);
      continue;
    }
    const { lato, lettura } = buono;
    if (lettura.lettura !== "stipiti_nel_vano" || !lettura.vano) continue;
    const sulLato = (a: typeof aperture[number]) => {
      const mx = (a.da[0] + a.a[0]) / 2, my = (a.da[1] + a.a[1]) / 2;
      const lungo = orizzontale ? mx : my, traverso = orizzontale ? my : mx;
      return Math.abs(traverso - lato.fisso) <= 0.06 && lungo >= lato.da - 0.02 && lungo <= lato.a + 0.02;
    };
    const candidati = c.apertura_indice && aperture[c.apertura_indice - 1] ? [aperture[c.apertura_indice - 1]] : aperture.filter(sulLato);
    const dentroIlVano = candidati.filter((a) => {
      const m = orizzontale ? (a.da[0] + a.a[0]) / 2 : (a.da[1] + a.a[1]) / 2;
      const inizio = lato.da + lettura.vano!.inizio_cm / 100;
      return m >= inizio - 0.1 && m <= inizio + lettura.vano!.lordo_cm / 100 + 0.1;
    });
    const scelti = dentroIlVano.length ? dentroIlVano : candidati;
    const v = lettura.vano;
    const frase = `Catena ${c.valori_cm.map(scrivi).join(" / ")}: gli stipiti da ${v.stipiti_cm.map(scrivi).join(" e ")} cm stanno dentro il vano da ${scrivi(v.lordo_cm)} cm (${lettura.tratti.map(scrivi).join(" + ")} = ${scrivi(lettura.somma)} cm su una parete di ${scrivi((lato.a - lato.da) * 100)} cm). Vano nel muro ${scrivi(v.lordo_cm)} cm, luce netta ${scrivi(v.netto_cm)} cm.`;
    if (scelti.length === 1) {
      const ap = scelti[0];
      const p0 = Math.round((lato.da + v.inizio_cm / 100) * 10000) / 10000;
      const p1 = Math.round((lato.da + (v.inizio_cm + v.lordo_cm) / 100) * 10000) / 10000;
      const k = orizzontale ? 0 : 1;
      const invertita = ap.da[k] > ap.a[k];
      const estremo = (p: number): [number, number] => (orizzontale ? [p, lato.fisso] : [lato.fisso, p]);
      ap.da = estremo(invertita ? p1 : p0);
      ap.a = estremo(invertita ? p0 : p1);
      ap.larghezza_da_catena = true;
      if (ap.tipo === "porta") ap.luce_netta_cm = v.netto_cm;
      note.push(frase);
    } else {
      note.push(`${frase} Non ho capito a quale apertura si riferisce: controllane posizione e larghezza.`);
    }
    // L'incoerenza segnalata dal modello veniva dalla somma di tutti i numeri: non c'è più.
    avvisi = avvisi.filter((a) => !(numeroNelTesto(a, lettura.sommaPiana) && DISCORDANZA.test(a)));
    verifiche = verifiche.filter((x) => !x.valori_cm.some((n) => Math.abs(n - lettura.sommaPiana) < 0.05));
  }
  return { risposta: { ...r, aperture, avvisi, verifiche_documento: verifiche }, note };
}
