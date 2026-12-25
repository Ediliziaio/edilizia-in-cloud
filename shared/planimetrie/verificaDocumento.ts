import { ambitiDi, scalaModelloDaVerificare, type Planimetria } from "./modello.ts";
import type { VerificaLettura } from "./letturaTipi.ts";
import { areaPoligono } from "./geometria.ts";
import { controllaPlanimetria } from "./controllo.ts";
import { controlliTecniciInterventoEdilizio } from "./interventiEdilizi.ts";

export type UsoPlanimetria = "3d" | "render" | "computo" | "pdf";
export const NOMI_USO_PIANTA: Record<UsoPlanimetria, string> = { "3d": "Vista 3D", render: "Render AI", computo: "Computo", pdf: "PDF e fascicolo" };

const BASE: VerificaLettura[] = [
  { id: "confronto-muri", tipo: "geometria", descrizione: "Ho confrontato stanze, misure e rientri con il documento o con il rilievo." },
  { id: "confronto-aperture", tipo: "aperture", descrizione: "Ho controllato presenza, posizione e tipo di porte e finestre, anche quelle non riconosciute dall’AI." },
  { id: "confronto-elementi", tipo: "elementi", descrizione: "Ho controllato sanitari e arredi, distinguendo gli elementi esistenti dai lavori futuri." },
];

export function verificheDelDocumento(doc: Planimetria): VerificaLettura[] {
  if (!doc.letturaDocumento) return [];
  const scritte = doc.letturaDocumento.verifiche ?? [];
  const base = BASE.filter((b) => !scritte.some((s) => s.id === b.id));
  const precedenti: VerificaLettura[] = !scritte.length && doc.letturaDocumento.avvisiIniziali.length ? [{ id: "quote-lettura-precedente", tipo: "nota", descrizione: "Ho verificato tutte le quote e le incongruenze nelle osservazioni della lettura iniziale, correggendo il disegno dove necessario." }] : [];
  const precedentiConSuperficie = scritte.map(v => {
    // Le prime letture salvavano il valore della legenda soltanto nella frase.
    if (v.superficieLegenda || !v.id.startsWith("legenda-area-") || v.riferimento?.campo !== "contorno") return v;
    const match = /^Legenda: .+, ([\d.]+(?:,\d+)?)((?: m²)|(?: \(unità di superficie da confermare sul foglio\)))\./.exec(v.descrizione);
    if (!match) return v;
    return { ...v, superficieLegenda: { mq: Number(match[1].replace(/\./g, "").replace(",", ".")), unitaIncerta: match[2] !== " m²" } };
  });
  const riscontri = doc.livelli.flatMap(l => l.fatto.locali.flatMap(c => {
    const mq = doc.letturaDocumento!.superficiScritteMq[c.id];
    if (!mq || Math.abs(areaPoligono(c.contorno) / 10000 - mq) <= Math.max(.1, mq * .05)
      || scritte.some(v => v.riferimento?.livelloId === l.id && v.riferimento.oggettoId === c.id && v.riferimento.campo === "contorno")) return [];
    const id = `area-${l.id}-${c.id}`;
    if (id.length > 100) return [];
    return [{ id, tipo: "nota", descrizione: `${c.nome} · superficie indicata ${mq.toLocaleString("it-IT")} m²`,
      riferimento: { livelloId: l.id, oggettoId: c.id, tipo: "locale", campo: "contorno" },
      superficieLegenda: { mq, unitaIncerta: false } } satisfies VerificaLettura];
  }));
  return [...precedentiConSuperficie, ...riscontri.slice(0, Math.max(0, 500 - scritte.length - precedenti.length - base.length)), ...precedenti, ...base];
}

/** Solo dati geometrici: cambiare titolo o materiali non annulla una verifica del rilievo. */
function geometria(doc: Planimetria, tipo: VerificaLettura["tipo"]): unknown {
  return doc.livelli.map((l) => ({ id: l.id, quota: l.quota, stati: [l.fatto, ...l.proposte].map((s) => ({
    muri: s.muri.map((m) => [m.id, m.p1, m.p2, m.spessore, m.altezza, m.stato]),
    locali: s.locali.map((c) => [c.id, c.contorno, c.altezza]),
    ...(tipo !== "geometria" ? { aperture: s.aperture.map((a) => [a.id, a.muroId, a.tipo, a.offset, a.larghezza, a.altezza, a.davanzale, a.ante, a.manovra, a.verso, a.stato]) } : {}),
    ...(tipo === "elementi" || tipo === "nota" ? { elementi: s.elementi.map((e) => [e.id, e.tipo, e.posizione, e.rotazione, e.larghezza, e.profondita, e.stato, ...(e.quotaDaPavimento !== undefined ? [e.quotaDaPavimento] : [])]) } : {}),
  })) }));
}

/** Firma di revisione, per rilevare modifiche accidentali; non è un controllo di autorizzazione. */
export function firmaVerifica(doc: Planimetria, v: VerificaLettura): string {
  const r = v.riferimento;
  const l = r ? doc.livelli.find((p) => p.id === r.livelloId) : undefined;
  const oggetto = r?.tipo === "locale" ? l?.fatto.locali.find((c) => c.id === r.oggettoId) : l?.fatto.aperture.find((a) => a.id === r?.oggettoId);
  const muro = l?.fatto.muri.find((m) => m.id === (oggetto && "muroId" in oggetto ? oggetto.muroId : ""));
  // La risposta a «cosa c'è qui?» riguarda la scritta del foglio: spostare una parete non la annulla.
  const dati = v.sigla ? { scritta: v.sigla.scritta } : r && oggetto ? r.tipo === "locale"
    ? { id: oggetto.id, contorno: "contorno" in oggetto ? oggetto.contorno : undefined, altezza: oggetto.altezza }
    : { ...oggetto, origine: undefined, origineMisure: undefined, muro: muro ? [muro.id, muro.p1, muro.p2, muro.spessore, muro.altezza, muro.stato] : null }
    : geometria(doc, v.tipo);
  const s = JSON.stringify({ descrizione: v.descrizione, riferimento: r, valori: v.valoriLettiCm, dati });
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `v1:${s.length}:${(h >>> 0).toString(16)}`;
}

const CITA_DAVANZALE = /davanzal|parapett|\bsotto\s*(?:l['’]|all['’]|alla\s|la\s)?\s*(?:finestra|fin\b|dav\b|anta)|^(?=.*finestra).*\bdal?\s+(?:terra|pavimento)\b/i;
/** Il davanzale è l'argomento: viene prima di numeri e citazioni, e la frase non parla dell'altezza della finestra. */
const SUL_DAVANZALE = /^(?![^.;«»"\d]{0,60}\baltezza\s+(?:della\s+|del\s+|dell['’]\s*)?(?:finestra|portafinestra|porta|vano|foro|luce|anta|infisso|serramento|apertura)\b)[^.;«»"\d]{0,60}(?:davanzal|parapett|sotto\s*(?:alla\s|la\s)?\s*fin(?:estra)?\b)/i;

/**
 * Quale misura dell'apertura riguarda la domanda. La lettura non ha un campo per il davanzale: lo chiama «altezza»
 * e lo dice solo la frase. Senza questo, rispondere 80 cm accorciava la finestra invece del davanzale (23/12/2026).
 * Se la frase cita il davanzale ma parla d'altro non si sceglie: la risposta resta un'annotazione.
 */
export function misuraApertura(v: VerificaLettura): "larghezza" | "altezza" | "davanzale" | null {
  const r = v.riferimento;
  if (r?.tipo !== "apertura") return null;
  if (r.campo !== "altezza") return r.campo === "larghezza" ? "larghezza" : null;
  return !CITA_DAVANZALE.test(v.descrizione) ? "altezza" : SUL_DAVANZALE.test(v.descrizione) ? "davanzale" : null;
}

export function valoreSulDisegno(doc: Planimetria, v: VerificaLettura): number | null {
  const r = v.riferimento;
  if (!r) return null;
  const l = doc.livelli.find((p) => p.id === r.livelloId);
  if (r.tipo === "apertura") {
    const a = l?.fatto.aperture.find((x) => x.id === r.oggettoId), misura = misuraApertura(v);
    return a && misura ? a[misura] : null;
  }
  const c = l?.fatto.locali.find((x) => x.id === r.oggettoId);
  if (!c) return null;
  if (r.campo === "altezza") return c.altezza;
  if (!["larghezza", "profondita"].includes(r.campo)) return null;
  const valori = c.contorno.map((p) => r.campo === "larghezza" ? p.x : p.y);
  return Math.max(...valori) - Math.min(...valori);
}

/** Meno di metà o più del doppio della misura intera: di solito è un tratto. Non si propone e non si applica. */
export function quotaLontana(doc: Planimetria, v: VerificaLettura, cm: number): boolean {
  const attuale = valoreSulDisegno(doc, v);
  return attuale !== null && misuraApertura(v) !== "davanzale" && (cm < attuale * 0.5 || cm > attuale * 2);
}

export function verificaConfermata(doc: Planimetria, v: VerificaLettura): boolean {
  if (!v.conferma || v.conferma.firma !== firmaVerifica(doc, v)) return false;
  const attuale = valoreSulDisegno(doc, v);
  if (v.conferma.valoreCm !== undefined && (attuale === null || Math.abs(attuale - v.conferma.valoreCm) > 0.05)) return false;
  return true;
}

export function confermaVerifica(doc: Planimetria, id: string, dati: { nota?: string; valoreCm?: number }, quando = new Date().toISOString()): Planimetria {
  if (!doc.letturaDocumento) throw new Error("Questa pianta non ha una lettura del documento.");
  const verifiche = verificheDelDocumento(doc);
  const v = verifiche.find((x) => x.id === id);
  if (!v) throw new Error("Controllo non trovato.");
  // Un «Conferma» generico non dice cosa c'è nel riquadro: la risposta passa da chiarisciSigla.
  if (v.sigla && !dati.nota?.trim()) throw new Error("Scegli cosa c'è in quel riquadro.");
  if (v.riferimento?.tipo === "apertura" && v.riferimento.campo === "verso") {
    const a = doc.livelli.find((l) => l.id === v.riferimento!.livelloId)?.fatto.aperture.find((x) => x.id === v.riferimento!.oggettoId);
    if (a && !a.verso) throw new Error("Imposta il verso dell'apertura sul disegno dopo averlo verificato.");
  }
  if (dati.valoreCm !== undefined) {
    const attuale = valoreSulDisegno(doc, v);
    if (!Number.isFinite(dati.valoreCm) || dati.valoreCm <= 0 || attuale === null || Math.abs(attuale - dati.valoreCm) > 0.05) throw new Error("La quota confermata deve corrispondere al disegno: applicala prima di confermarla.");
  } else if (v.tipo === "quota" && valoreSulDisegno(doc, v) !== null) throw new Error("Indica la misura verificata prima di confermare la quota.");
  if ((v.tipo === "nota" || (v.tipo === "quota" && valoreSulDisegno(doc, v) === null)) && !dati.nota?.trim()) throw new Error("Descrivi cosa hai verificato o corretto sul disegno.");
  const aggiornate = verifiche.map((x) => x.id === id ? { ...x, conferma: { firma: firmaVerifica(doc, x), quando, ...(dati.nota?.trim() ? { nota: dati.nota.trim().slice(0, 1000) } : {}), ...(dati.valoreCm !== undefined ? { valoreCm: dati.valoreCm } : {}) } } : x);
  return { ...doc, letturaDocumento: { ...doc.letturaDocumento, verifiche: aggiornate } };
}

export function revocaVerifica(doc: Planimetria, id: string): Planimetria {
  if (!doc.letturaDocumento) return doc;
  return { ...doc, letturaDocumento: { ...doc.letturaDocumento, verifiche: verificheDelDocumento(doc).map((v) => v.id === id ? { ...v, conferma: undefined } : v) } };
}

interface CorrezioneDisegno {
  descrizione: string;
  livelloId?: string;
  ambito?: string;
  muroId?: string;
  scala?: true;
}

export function controlloPrimaDellUso(doc: Planimetria, uso: UsoPlanimetria) {
  const correzioni: CorrezioneDisegno[] = controllaPlanimetria(doc).filter(p => p.gravita === "errore").map(p => {
    const piano = doc.livelli.find(l => l.id === p.livelloId);
    const ambito = ambitiDi(doc).find(a => a.chiave === p.ambito);
    return { descrizione:[piano?.nome,ambito?.nome,p.messaggio].filter(Boolean).join(" · "),
      livelloId:p.livelloId, ambito:p.ambito, muroId:p.codice.startsWith("paret") ? p.oggettoId : undefined };

  });
  for (const livello of doc.livelli) {
    if ((livello.fatto.muri.length || livello.fatto.locali.length || livello.proposte.length) && scalaModelloDaVerificare(livello)) {
      correzioni.push({descrizione:`${livello.nome} · riscontra la scala del modello nell’editor.`, livelloId:livello.id, scala:true});
    }
  }
  const daVerificare = verificheDelDocumento(doc).filter((v) => !verificaConfermata(doc, v));
  const prontoPerRender = !correzioni.length && !daVerificare.length;
  if (uso === "pdf" || uso === "computo") {
    for (const livello of doc.livelli) for (const proposta of livello.proposte) for (const intervento of proposta.interventiEdilizi ?? []) {
      const controlli = controlliTecniciInterventoEdilizio(intervento, proposta);
      for (const controllo of controlli) correzioni.push({
        descrizione: `${livello.nome} · ${proposta.nome} · ${intervento.titolo} · ${controllo}`,
        livelloId: livello.id, ambito: `progetto:${proposta.id}`,
      });
    }
  }
  const problemi = correzioni.map(c=>c.descrizione);
  return { ok: !problemi.length && !daVerificare.length, uso, problemi, correzioni, daVerificare, prontoPerRender };
}

export function esigiVerificaDocumento(doc: Planimetria, uso: UsoPlanimetria): void {
  const c = controlloPrimaDellUso(doc, uso);
  if (!c.ok) throw new Error(`Prima di ${NOMI_USO_PIANTA[uso]} verifica la pianta: ${[...c.problemi, ...c.daVerificare.map((v) => v.descrizione)].slice(0, 4).join(" ")}`);
}
