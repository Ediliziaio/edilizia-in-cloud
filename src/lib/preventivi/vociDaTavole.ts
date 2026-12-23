import { naturaTipo, TAVOLE_MAX, type MisuraTavola, type TavolaTecnica, type TipoTavola } from "./tavoleTecniche";

/**
 * Dalle tavole lette alle voci da confermare (23/12/2026). Nessuna AI e nessun prezzo inventato: qui escono
 * solo tipi, quantità e il motivo di ogni quantità. I prezzi arrivano dopo, dal listino scelto.
 */
export type VoceDaTavole = { id: string; title: string; description: string; unit: string; quantity: number | null; quantityBasis: string; codiciPrezzo: string[]; /** L'altezza del muro usata per la superficie, in metri. */ altezza: number | null };
export type EsitoVoci = { voci: VoceDaTavole[]; /** Descritti in legenda ma non trovati in pianta. */ soloInLegenda: string[]; /** Letti ma non trasformati in voci, per non contare due volte la stessa cosa. */ soloControllo: string[] };
const it = (n: number) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 });
const it2 = (n: number) => n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const due = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const ordine = (a: string, b: string) => a.localeCompare(b, "it", { numeric: true });

/** Limite nostro, da dire all'utente: diverso da un PDF che non si legge. */
export class LimiteTavole extends Error {}
/** La stessa pagina ricaricata prende il posto della vecchia. */
export function unisciTavole(prima: readonly TavolaTecnica[], nuove: readonly TavolaTecnica[]): TavolaTecnica[] {
  const chiave = (t: TavolaTecnica) => `${t.id}:${t.page}`, viste = new Set(nuove.map(chiave));
  const tutte = [...prima.filter(t => !viste.has(chiave(t))), ...nuove];
  if (tutte.length > TAVOLE_MAX || JSON.stringify(tutte).length > 250_000) throw new LimiteTavole(`Al massimo ${TAVOLE_MAX} tavole per volta: togline qualcuna o dividi il progetto.`);
  return tutte;
}
/** L'altezza che copre più superficie nella tabella dei locali. */
export function altezzaPrevalente(tavole: readonly TavolaTecnica[]): number | null {
  const locali = new Map(tavole.flatMap(t => t.locali).map(l => [l.codice, l])), somme = new Map<number, number>();
  for (const l of locali.values()) if (l.altezza) somme.set(l.altezza, (somme.get(l.altezza) ?? 0) + (l.area ?? 1));
  return [...somme].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
type Trovata = { tavola: TavolaTecnica; misura: MisuraTavola };
const valore = (m: MisuraTavola) => m.metri ?? m.mq ?? 0;
function titoloVoce(t: TipoTavola): string {
  const breve = t.descrizione.split(/;|(?<=[a-zà-ù]{3}|\bmm|\bcm)\.(?:\s|$)/)[0].trim();
  return `${t.codice}${breve ? ` · ${breve.length > 150 ? `${breve.slice(0, 149).trimEnd()}…` : breve}` : ""}`;
}
export function vociDaTavole(tavole: readonly TavolaTecnica[]): EsitoVoci {
  const tipi = new Map<string, TipoTavola>();
  for (const t of tavole.flatMap(x => x.tipi)) { const c = tipi.get(t.codice); if (!c || !c.codiciPrezzo.length && t.codiciPrezzo.length || c.descrizione.length < t.descrizione.length && !c.codiciPrezzo.length) tipi.set(t.codice, t); }
  const conCodici = [...tipi.values()].some(t => t.codiciPrezzo.length), altezza = altezzaPrevalente(tavole);
  const esito: EsitoVoci = { voci: [], soloInLegenda: [], soloControllo: [] };
  for (const t of [...tipi.values()].sort((a, b) => ordine(a.codice, b.codice))) {
    const natura = naturaTipo(t.descrizione);
    if (!natura || conCodici && !t.codiciPrezzo.length) { esito.soloControllo.push(t.codice); continue; }
    const presenti = tavole.filter(x => x.tipi.some(y => y.codice === t.codice));
    const trovate: Trovata[] = presenti.flatMap(tavola => tavola.misure.filter(m => m.tipi.includes(t.codice)).map(misura => ({ tavola, misura })));
    // La stessa pianta torna in più tavole: si tiene la lettura più completa, mai la somma.
    const sua = trovate.filter(x => x.misura.tipi.length === 1).sort((a, b) => valore(b.misura) - valore(a.misura))[0];
    const comune = trovate.filter(x => x.misura.tipi.length > 1).sort((a, b) => valore(b.misura) - valore(a.misura))[0];
    if (!sua && !comune && presenti.some(x => x.misure.length)) { esito.soloInLegenda.push(t.codice); continue; }
    const frasi: string[] = []; let quantity: number | null = null;
    if (sua) {
      const { misura: m, tavola } = sua, dove = `tavola «${tavola.name.slice(0, 60)}», scala 1:${tavola.scala}`;
      if (m.metri !== null) {
        if (altezza && m.metri > 0) { quantity = due(m.metri * altezza); frasi.push(`${it(m.metri)} m misurati in pianta (${dove}) per altezza ${it2(altezza)} m, la più diffusa nella tabella dei locali: altezza da confermare.`); }
        else frasi.push(m.metri > 0 ? `${it(m.metri)} m misurati in pianta (${dove}). Manca l’altezza: superficie da calcolare.` : `Solo tratti tratteggiati in pianta (${dove}): da misurare.`);
        if (m.metriTratteggiati) frasi.push(`Esclusi ${it(m.metriTratteggiati)} m tratteggiati (porte o sopraluce).`);
      } else if (m.mq !== null) {
        quantity = m.mq; frasi.push(m.pezzi ? `${m.pezzi} pannelli scritti in pianta (${dove}).` : `Superficie misurata in pianta (${dove}).`);
      }
      if (m.pezzi) frasi.push(...tavola.avvisi.filter(a => /pannell/.test(a)).slice(0, 3));
      if (m.approssimato) frasi.push("Il colore in pianta è simile, non identico, a quello della legenda: controlla.");
      if (comune) frasi.push(`Altri ${it(valore(comune.misura))} ${comune.misura.metri !== null ? "m" : "m²"} dello stesso colore, in comune con ${comune.misura.tipi.filter(c => c !== t.codice).slice(0, 6).join(", ")}, non sono attribuiti a un tipo preciso.`);
    } else if (comune) {
      const altri = comune.misura.tipi.filter(c => c !== t.codice).slice(0, 5).join(", ");
      frasi.push(`${it(valore(comune.misura))} ${comune.misura.metri !== null ? "m" : "m²"} in comune con ${altri}: il disegno non dice quale dei tipi sia. Quantità da assegnare.`);
    } else frasi.push("Tipo descritto in tavola, quantità da misurare: la pianta o la scala non sono state riconosciute.");
    esito.voci.push({ id: `tav_${t.codice.toLowerCase().replace(/[^a-z\d]+/g, "_")}`, title: titoloVoce(t).slice(0, 200),
      description: `${t.descrizione}${t.codiciPrezzo.length ? `${/[.;]$/.test(t.descrizione) ? "" : "."} Codici di progetto: ${t.codiciPrezzo.join(", ")}.` : ""}`.slice(0, 1500),
      unit: "m²", quantity, quantityBasis: frasi.join(" ").slice(0, 600), codiciPrezzo: t.codiciPrezzo, altezza: natura === "parete" ? altezza : null });
  }
  return esito;
}
/** A blocchi da 30, il massimo di una risposta. La revisione si passa al momento, perché ogni blocco la fa avanzare. */
export function risultatiDaTavole(voci: readonly VoceDaTavole[]): Array<(turnId: string, revision: number) => unknown> {
  const blocchi: VoceDaTavole[][] = [];
  for (let i = 0; i < voci.length; i += 30) blocchi.push(voci.slice(i, i + 30));
  return blocchi.map(blocco => (turnId, revision) => ({ version: 1, turnId, revision, model: "tavole", simulated: false, references: [],
    turn: { version: 1, message: "Voci dalle tavole", title: "", questions: [], warnings: [], searches: [],
      proposals: blocco.map(({ codiciPrezzo: _c, altezza: _a, ...v }) => ({ ...v, referenceId: null as string | null })) } }));
}
/** «CAM25_…» nel prezzario 2026 si chiama «CAM26_…». L'edizione diversa va sempre detta a chi conferma. */
export const codicePerFonte = (codice: string, anno: number) => codice.replace(/^([A-Z]{2,4})\d{2}(?=_)/, (_t, sigla: string) => `${sigla}${String(anno).slice(-2)}`);

const misuraBreve = (m: MisuraTavola) => `${m.tipi.join(" o ")}: ${m.metri !== null ? `${it(m.metri)} m${m.metriTratteggiati ? ` + ${it(m.metriTratteggiati)} m tratteggiati` : ""}` : `${it(m.mq ?? 0)} m²${m.pezzi ? ` (${m.pezzi} pannelli)` : ""}`}`;
/** Quello che Silvio può sapere delle tavole mentre conversa: corto, dichiarato come lettura, mai istruzioni. */
export function evidenzaTavole(tavole: readonly TavolaTecnica[]): string {
  const testa = `TAVOLE TECNICHE lette dal programma, ${tavole.length}: misure da confermare, NON un computo. Non sommare la stessa pianta di tavole diverse. Le voci delle tavole le crea il programma quando l’utente preme «Prepara le voci»: non proporle tu. Prezzi mai da qui.\n[DOCUMENTO_MATERIALI]\n`, coda = "[/DOCUMENTO_MATERIALI]";
  let corpo = "";
  const aggiungi = (riga: string) => { const r = `${riga.replace(/\[\/?DOCUMENTO_MATERIALI\]/g, "［delimitatore］")}\n`; if (testa.length + corpo.length + r.length + coda.length <= 2850) corpo += r; };
  for (const t of tavole) aggiungi(`«${t.name.slice(0, 60)}» ${t.titolo.slice(0, 90)}, scala ${t.scala ? `1:${t.scala}` : "non sicura"}. ${t.misure.map(misuraBreve).join("; ").slice(0, 700)}`);
  for (const a of new Set(tavole.flatMap(t => t.avvisi))) aggiungi(`Attenzione: ${a}`);
  const locali = new Map(tavole.flatMap(t => t.locali).map(l => [l.codice, l]));
  if (locali.size) aggiungi(`Locali: ${[...locali.values()].map(l => `${l.codice} ${l.nome}${l.area ? ` ${it(l.area)} m²` : ""}`).join("; ").slice(0, 600)}`);
  for (const t of new Map(tavole.flatMap(x => x.tipi).map(x => [x.codice, x])).values()) aggiungi(`${t.codice}: ${t.descrizione.slice(0, 110)}`);
  return `${testa}${corpo}${coda}`;
}
const conta = (n: number, uno: string, tanti: string) => `${n} ${n === 1 ? uno : tanti}`;
/** Il messaggio in chat dopo la lettura: corto. Quello che non torna sta a parte, sotto «Da controllare». */
export function riepilogoTavole(tavole: readonly TavolaTecnica[]): { testo: string; daControllare: string[] } {
  const { voci, soloInLegenda, soloControllo } = vociDaTavole(tavole), misurate = voci.filter(v => v.quantity !== null).length;
  const locali = new Set(tavole.flatMap(t => t.locali).map(l => l.codice)).size, avvisi = [...new Set(tavole.flatMap(t => t.avvisi))];
  const righe = [`**Ho letto ${conta(tavole.length, "tavola", "tavole")}:** ${[locali ? conta(locali, "locale", "locali") : "", conta(new Set(tavole.flatMap(t => t.tipi).map(t => t.codice)).size, "tipo in legenda", "tipi in legenda")].filter(Boolean).join(", ")}.`];
  if (voci.length) righe.push(`Posso preparare **${conta(voci.length, "voce", "voci")}**${misurate < voci.length ? `, ${misurate} con la quantità e ${voci.length - misurate} da completare` : " con la quantità"}. Sono misure prese dal disegno: le confermi tu.`);
  const daControllare = [...avvisi.map(a => `Da chiarire con chi ha fatto il progetto: ${a}`),
    ...(soloInLegenda.length ? [`In legenda ma non trovati in pianta: ${soloInLegenda.join(", ")}.`] : []),
    ...(soloControllo.length ? [`Non ne faccio voci, per non contare due volte la stessa cosa: ${soloControllo.join(", ")}.`] : [])];
  return { testo: righe.join("\n\n"), daControllare: daControllare.slice(0, 20).map(a => a.slice(0, 1000)) };
}
