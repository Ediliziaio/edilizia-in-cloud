// src/lib/orders/generali/condominio.ts
// Il condominio: proprietari, tabelle millesimali, riparto dei lavori comuni e versamenti.
// Solo conti e lettura, senza React né database. Le quote non si salvano: si rifanno da qui ogni volta.
import { calcolaQuoteIva, leggiIvaMista, lordoPattuitoConQuote } from "@/lib/orders/ivaMista";
import { leggiNumeroItaliano } from "@/lib/orders/generali/pianoExcel";
import { dividiAlCentesimo } from "@/lib/orders/generali/ripartoOperazione";

export interface Amministratore { id: string; nome: string; telefono: string | null; email: string | null }
export interface Proprieta { id: string; nome: string; unita: string | null }
export interface TabellaMillesimi { id: string; nome: string; valori: Record<string, number> }
export interface LavoroCondominio {
  id: string; clienteId: string | null; cliente: string | null;
  /** Al netto dell'IVA, varianti approvate comprese. */
  imponibile: number;
  /** Quello che il palazzo paga davvero. */
  conIva: number;
  tabellaId: string | null;
}
export interface Versamento { id: string; proprietaId: string; importo: number; data: string; nota: string | null }

export interface Condominio {
  importiVisibili: boolean;
  versione: number;
  quoteAttive: boolean;
  amministratore: Amministratore | null;
  proprieta: Proprieta[];
  tabelle: TabellaMillesimi[];
  lavori: LavoroCondominio[];
  versamenti: Versamento[];
}

type Grezzo = Record<string, unknown>;
const elenco = (v: unknown): Grezzo[] => (Array.isArray(v) ? v.filter((x): x is Grezzo => !!x && typeof x === "object") : []);
const testo = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const numero = (v: unknown): number => { const n = Number(v ?? 0); return Number.isFinite(n) ? n : 0; };
const centesimi = (v: number) => Math.round(v * 100);
const sommaEuro = (v: number[]) => v.reduce((s, x) => s + centesimi(x), 0) / 100;

/** L'IVA come nella scheda commessa: aliquota unica, o quote 10% e 22% se il contratto le ha. */
function conIva(l: Grezzo): number {
  const mista = leggiIvaMista(l.quote_iva);
  const quote = mista && calcolaQuoteIva(mista);
  return lordoPattuitoConQuote(numero(l.pattuito), l.aliquota == null ? 22 : numero(l.aliquota), quote && quote.net === numero(l.contratto) ? quote : null);
}

export function leggiCondominio(v: unknown): Condominio | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Grezzo;
  const a = d.amministratore as Grezzo | null | undefined;
  return {
    importiVisibili: d.importi_visibili === true,
    versione: numero(d.versione),
    quoteAttive: d.quote_attive === true,
    amministratore: a && testo(a.nome) ? { id: String(a.id), nome: String(a.nome), telefono: testo(a.telefono), email: testo(a.email) } : null,
    proprieta: elenco(d.proprieta).map((p) => ({ id: String(p.id), nome: String(p.nome), unita: testo(p.unita) })),
    tabelle: elenco(d.tabelle).map((t) => ({
      id: String(t.id), nome: String(t.nome),
      valori: Object.fromEntries(Object.entries((t.valori ?? {}) as Grezzo).map(([k, x]) => [k, numero(x)])),
    })),
    lavori: elenco(d.lavori).map((l) => ({ id: String(l.id), clienteId: testo(l.cliente), cliente: testo(l.cliente_nome), imponibile: numero(l.pattuito), conIva: conIva(l), tabellaId: testo(l.tabella) })),
    versamenti: elenco(d.versamenti).map((x) => ({ id: String(x.id), proprietaId: String(x.proprieta), importo: numero(x.importo), data: String(x.data), nota: testo(x.nota) })),
  };
}

/** I millesimi sommati, al decimillesimo: 1.000 giusti o quanto manca. */
export function totaleMillesimi(valori: (number | null | undefined)[]): number {
  return valori.reduce<number>((s, v) => s + Math.round((v ?? 0) * 10000), 0) / 10000;
}

/** Un lavoro è privato se il cliente è un altro: lo paga il proprietario, non il palazzo. */
export const lavoroPrivato = (clienteLavoro: string | null | undefined, clienteCondominio: string | null): boolean =>
  !!clienteLavoro && !!clienteCondominio && clienteLavoro !== clienteCondominio;

export interface RigaRiparto {
  proprieta: Proprieta;
  /** Millesimi in ogni tabella, nell'ordine delle tabelle. */
  millesimi: (number | null)[];
  quota: number;
  versato: number;
  /** Positivo: deve ancora versare. Negativo: ha versato in più. */
  manca: number;
}
export interface Riparto {
  righe: RigaRiparto[];
  /** I lavori comuni divisi, con la tabella usata. */
  divisi: { lavoro: LavoroCondominio; tabella: TabellaMillesimi }[];
  /** Lavori con un importo che non si dividono: la tabella non ha millesimi. */
  nonDivisi: LavoroCondominio[];
  totale: number;
  versato: number;
  inRitardo: number;
}

/** Ogni lavoro si divide per conto suo, al centesimo: la somma delle quote è sempre il totale dei lavori. */
export function ripartoCondominio(c: Condominio, clienteId: string | null): Riparto {
  const comuni = c.lavori.filter((l) => !lavoroPrivato(l.clienteId, clienteId) && l.conIva > 0);
  const quote = c.proprieta.map(() => 0);
  const divisi: Riparto["divisi"] = [];
  const nonDivisi: LavoroCondominio[] = [];
  for (const lavoro of comuni) {
    const tabella = c.tabelle.find((t) => t.id === lavoro.tabellaId) ?? c.tabelle[0];
    const pesi = c.proprieta.map((p) => tabella?.valori[p.id] ?? 0);
    if (!tabella || !pesi.some((p) => p > 0)) { nonDivisi.push(lavoro); continue; }
    dividiAlCentesimo(lavoro.conIva, pesi).forEach((q, i) => { quote[i] += centesimi(q); });
    divisi.push({ lavoro, tabella });
  }
  const righe = c.proprieta.map((proprieta, i): RigaRiparto => {
    const quota = quote[i] / 100;
    const versato = sommaEuro(c.versamenti.filter((v) => v.proprietaId === proprieta.id).map((v) => v.importo));
    return { proprieta, millesimi: c.tabelle.map((t) => t.valori[proprieta.id] ?? null), quota, versato, manca: sommaEuro([quota, -versato]) };
  });
  return {
    righe, divisi, nonDivisi,
    totale: sommaEuro(righe.map((r) => r.quota)),
    versato: sommaEuro(righe.map((r) => r.versato)),
    inRitardo: righe.filter((r) => r.manca > 0).length,
  };
}

// ── L'elenco che si scrive o si incolla ──────────────────────────────

export interface RigaProprietario { id: string; nome: string; unita: string; valori: Record<string, string> }
export interface ElencoProprietari { tabelle: { id: string; nome: string }[]; righe: RigaProprietario[] }

export const millesimiInTesto = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));

/** Millesimi scritti da una persona. «41.667» e «41,667» sono la stessa cosa; solo «1.000» vuol dire mille. */
export function leggiMillesimi(v: string): number | null {
  const pulito = v.replace(/‰/g, "").trim();
  const n = /^\d{1,3}\.\d+$/.test(pulito) && !/^1\.0{3}$/.test(pulito) ? Number(pulito) : leggiNumeroItaliano(pulito);
  return n !== null && n >= 0 && n <= 1000 ? Math.round(n * 10000) / 10000 : null;
}

const uguale = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const TESTA_NOME = /^(nome|nominativo|cognome|proprietari|proprietario|condomino|condomini|intestatario|nome e cognome|cognome e nome|ditta|ragione sociale)\b/;
const TESTA_UNITA = /^(unita|interno|int|scala|sc|piano|appartamento|app|sub|n|num|numero|nr|immobile)\b/;
/** «Somma Giuseppe» è una persona: la riga del totale comincia con «Totale» o dice solo «Tot.» o «Somma». */
const TOTALE = /^(totale|totali)\b|^(tot|somma)( millesimi| generale)?$/;
/** Un titolo è fatto solo di parole da titolo: «Ditta Rossi» è un proprietario, «Nome e cognome» no. */
const PAROLE_TITOLO = new Set("nome nominativo cognome proprietario proprietari condomino condomini intestatario intestatari ditta ragione sociale inquilino e o del dei di".split(" "));
const titoloNome = (s: string) => TESTA_NOME.test(uguale(s)) && uguale(s).split(" ").every((x) => PAROLE_TITOLO.has(x));
/** Colonne di numeri che non sono millesimi. */
const ALTRI_NUMERI = /^(m|mq|m2|metri|superficie|sup|rendita|valore|consistenza|vani|euro|importo|spesa|rata|telefono|tel|cellulare|cell|cap|codice|cod|cf|partita|p iva|foglio|particella|mappale|categoria|cat|anno|data)\b/;
const TITOLO_MILLESIMI = /^(mill|tab|scale|ascens|general|riscald|acqua|cortile|tetto|facciat)/;

/** Le celle incollate da Excel, dal foglio dell'amministratore: riconosce nome, unità e una o più colonne di millesimi. */
export function leggiElencoIncollato(incollato: string, prima: ElencoProprietari, nuovoId: () => string): ElencoProprietari | null {
  const linee = incollato.replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim());
  if (linee.length === 0) return null;
  const divisore = linee.some((l) => l.includes("\t")) ? "\t" : linee.some((l) => l.includes(";")) ? ";" : null;
  if (!divisore) return null;
  const tabella = linee.map((l) => l.split(divisore).map((x) => x.trim().replace(/^"(.*)"$/, "$1").trim()));
  const colonne = Math.max(...tabella.map((r) => r.length));
  const cella = (r: string[], i: number) => r[i] ?? "";
  // I titoli stanno in cima (sopra ci può essere il nome del palazzo), senza numeri.
  const testa = tabella.slice(0, 6).findIndex((r) => r.some((x) => titoloNome(x) || /^mill/.test(uguale(x))) && !r.some((x) => leggiMillesimi(x) !== null));
  const titoli = testa >= 0 ? tabella[testa] : null;
  const dati = tabella.slice(testa + 1).filter((r) => !r.some((x) => TOTALE.test(uguale(x))));
  if (dati.length === 0) return null;

  const valoriDi = (i: number) => dati.map((r) => cella(r, i)).filter(Boolean);
  const numerica = (i: number) => { if (titoli && /^(mill|tab)/.test(uguale(cella(titoli, i)))) return true; const v = valoriDi(i); return v.length > 0 && v.filter((x) => leggiMillesimi(x) !== null).length >= v.length * 0.8; };
  const progressiva = (i: number) => { const v = valoriDi(i); return v.length > 1 && v.every((x, k) => Number(x) === k + 1); };
  const indici = Array.from({ length: colonne }, (_, i) => i).filter((i) => valoriDi(i).length > 0);

  let nomi = titoli ? indici.filter((i) => TESTA_NOME.test(uguale(cella(titoli, i))) && !numerica(i)) : [];
  let unita = titoli ? indici.filter((i) => TESTA_UNITA.test(uguale(cella(titoli, i)))) : indici.filter(progressiva);
  let millesimi = indici.filter((i) => numerica(i) && !unita.includes(i) && !(titoli && ALTRI_NUMERI.test(uguale(cella(titoli, i)))));
  // Se il foglio dice quali sono i millesimi, un'altra colonna conta solo se ne ha il titolo o fa mille.
  if (titoli && millesimi.some((i) => /^mill/.test(uguale(cella(titoli, i))))) {
    millesimi = millesimi.filter((i) => TITOLO_MILLESIMI.test(uguale(cella(titoli, i))) || Math.abs(totaleMillesimi(valoriDi(i).map(leggiMillesimi)) - 1000) <= 5);
  }
  // Senza titoli: se una colonna fa mille, un'altra di numeri piccoli e interi è l'interno, non una tabella.
  if (!titoli && millesimi.length > 1) {
    const somma = (i: number) => totaleMillesimi(valoriDi(i).map(leggiMillesimi));
    const interni = millesimi.filter((i) => Math.abs(somma(i) - 1000) > 5 && valoriDi(i).every((x) => /^\d{1,3}$/.test(x)));
    if (interni.length < millesimi.length) { unita = [...unita, ...interni]; millesimi = millesimi.filter((i) => !interni.includes(i)); }
  }
  // «Interno» da solo e nessun'altra colonna di numeri: erano quelli i millesimi.
  if (millesimi.length === 0) { millesimi = unita.filter((i) => numerica(i) && !progressiva(i)); unita = unita.filter((i) => !millesimi.includes(i)); }
  const parole = indici.filter((i) => !numerica(i) && !unita.includes(i) && !nomi.includes(i));
  if (nomi.length === 0) {
    // Senza titoli il nome è la colonna di testo più lunga; «A/3» e «int. 5» sono unità.
    const lunga = [...parole].sort((a, b) => valoriDi(b).join("").length - valoriDi(a).join("").length)[0];
    if (lunga === undefined) return null;
    nomi = [lunga];
  }
  if (!titoli) unita = [...unita, ...parole.filter((i) => !nomi.includes(i))].sort((a, b) => a - b);

  const giaTabella = new Set<string>();
  const tabelle = (millesimi.length ? millesimi : [null]).map((i, k) => {
    const titolo = (titoli && i !== null ? cella(titoli, i) : "").replace(/^(millesimi|mill\.?|tabella|tab\.?)\s*/i, "").trim();
    const nome = titolo || (k === 0 ? "Generale" : `Tabella ${k + 1}`);
    const stessa = prima.tabelle.find((t) => uguale(t.nome) === uguale(nome) && !giaTabella.has(t.id));
    const id = stessa?.id ?? nuovoId();
    giaTabella.add(id);
    return { id, nome: nome.charAt(0).toUpperCase() + nome.slice(1), colonna: i };
  });

  // Chi c'era già tiene il suo posto: i versamenti restano attaccati a lui.
  const usati = new Set<string>();
  const cerca = (nome: string, u: string) => {
    const liberi = prima.righe.filter((r) => !usati.has(r.id) && uguale(r.nome) === uguale(nome));
    return liberi.find((r) => uguale(r.unita) === uguale(u)) ?? (liberi.length === 1 ? liberi[0] : undefined);
  };
  const righe = dati.map((r): RigaProprietario | null => {
    const nome = nomi.map((i) => cella(r, i)).filter(Boolean).join(" ");
    if (!nome) return null;
    const u = unita.map((i) => {
      const x = cella(r, i);
      const titolo = titoli ? cella(titoli, i) : "";
      return x && unita.length > 1 && /^\d+$|^[a-z]$/i.test(x) && titolo ? `${titolo} ${x}` : x;
    }).filter(Boolean).join(", ");
    const id = cerca(nome, u)?.id ?? nuovoId();
    usati.add(id);
    return { id, nome, unita: u, valori: Object.fromEntries(tabelle.map((t) => [t.id, t.colonna === null ? "" : cella(r, t.colonna)])) };
  }).filter((r): r is RigaProprietario => !!r);
  if (!righe.length) return null;
  // Il foglio può avere una tabella sola: le altre già scritte restano, coi loro numeri.
  const restano = prima.tabelle.filter((t) => !giaTabella.has(t.id) && prima.righe.some((r) => r.valori[t.id]?.trim()));
  for (const r of righe) {
    const vecchia = prima.righe.find((x) => x.id === r.id);
    for (const t of restano) r.valori[t.id] = vecchia?.valori[t.id] ?? "";
  }
  const lette = tabelle.map(({ id, nome }) => ({ id, nome }));
  const posto = (id: string) => { const i = prima.tabelle.findIndex((t) => t.id === id); return i < 0 ? prima.tabelle.length : i; };
  return { tabelle: [...restano, ...lette].sort((a, b) => posto(a.id) - posto(b.id)), righe };
}

export interface ControlloElenco { totali: { id: string; nome: string; totale: number; giusto: boolean }[]; sbagliate: Set<string>; senzaNome: number }

/** Che cosa non torna: totali diversi da 1.000, numeri illeggibili (`riga|tabella`), righe senza nome. */
export function controllaElenco(e: ElencoProprietari): ControlloElenco {
  const sbagliate = new Set<string>();
  const totali = e.tabelle.map((t) => {
    const totale = totaleMillesimi(e.righe.map((r) => {
      const v = (r.valori[t.id] ?? "").trim();
      const n = v ? leggiMillesimi(v) : null;
      if (v && n === null) sbagliate.add(`${r.id}|${t.id}`);
      return n;
    }));
    return { id: t.id, nome: t.nome, totale, giusto: totale === 1000 };
  });
  return { totali, sbagliate, senzaNome: e.righe.filter((r) => !r.nome.trim()).length };
}

export function elencoDa(c: Pick<Condominio, "tabelle" | "proprieta">): ElencoProprietari {
  return {
    tabelle: c.tabelle.map(({ id, nome }) => ({ id, nome })),
    righe: c.proprieta.map((p) => ({ id: p.id, nome: p.nome, unita: p.unita ?? "", valori: Object.fromEntries(c.tabelle.map((t) => [t.id, millesimiInTesto(t.valori[p.id])])) })),
  };
}

/** Quello che vuole condominio_proprietari_salva. */
export function elencoDaSalvare(e: ElencoProprietari) {
  return {
    p_tabelle: e.tabelle.map((t, i) => ({ id: t.id, nome: t.nome.trim() || (i === 0 ? "Generale" : `Tabella ${i + 1}`) })),
    p_proprieta: e.righe.map((r) => ({
      id: r.id, nome: r.nome.trim(), unita: r.unita.trim() || null,
      valori: Object.fromEntries(e.tabelle.map((t) => [t.id, leggiMillesimi(r.valori[t.id] ?? "")]).filter(([, n]) => n !== null)),
    })),
  };
}
