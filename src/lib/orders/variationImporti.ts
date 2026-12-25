import type { VariationContext } from "./variationDocumentContext";
import type { VariationDraft } from "./variationDraft";

/**
 * Gli importi di una variante li vede chi ha «Venduto e importi» (24/12/2026). Nel registro li toglie il database (vista
 * `ordini_variazione_visibili`); della bozza e del documento risponde solo la funzione `variante-commessa`, con i filtri di
 * questo file. La bozza però la scrive chiunque modifichi la commessa: chi non vede gli importi la riceve senza, e quando
 * salva il server rimette quelli che c'erano, come per i costi (variationCosti.ts). Non li ha ricevuti, quindi non può
 * averli cancellati.
 */

/** Quello che si legge al posto di un importo che non arriva. */
export const TRATTO = "—";

const CIFRA = String.raw`[-−]?[0-9]+(?:[.,'’\u00a0\u202f][0-9]+| [0-9]{3}(?![0-9]))*`;
const SPAZI = String.raw`[ \u00a0\u202f]*`;
const IMPORTO = String.raw`${CIFRA}(?:[.,][-–]{1,2})?${SPAZI}(?:(?:mila|mln|milion[ei](?: di)?|k)${SPAZI})?(?:€|euro?\b)(?:${SPAZI}${CIFRA})?|(?:€|\beuro?)(?:/[a-z0-9²³]{1,6})?[ \u00a0\u202f:]*${CIFRA}`;
const IMPORTI = new RegExp(IMPORTO, "gi");
const IMPORTI_E_TRATTI = new RegExp(`${IMPORTO}|${TRATTO}`, "gi");

/**
 * «2 pz x 85,00 € = 170,00 €» → «2 pz x — = —». Riconosce la cifra col simbolo o la parola euro, prima o dopo; una cifra
 * senza «euro» accanto non si distingue da una misura e resta. È la stessa regola di `private.testo_senza_importi` nel
 * database: si cambiano insieme, le confronta src/test/security/variantiImportiProtetti.test.ts.
 */
export const testoSenzaImporti = (testo: string): string => testo.replace(IMPORTI, TRATTO);

/** I testi della bozza che finiscono nella descrizione della variante, più le note interne. */
const TESTI = ["description", "documentIntro", "additionalTerms", "paymentTerms", "contractReference", "internalNotes"] as const;

/** Il contratto e la sua aliquota IVA: anche nella commessa (`orders_visibili`) li riceve solo chi vede gli importi. */
function senzaContratto(contesto: VariationContext | null | undefined): VariationContext {
  const { currentNet: _contratto, vatRate: _iva, ...resto } = contesto ?? {};
  return resto;
}

/** La bozza per chi non vede gli importi: prezzi e contratto vuoti, e niente cifre in euro nei testi. */
export function senzaImporti<T extends { content: VariationDraft; context?: VariationContext } | null>(bozza: T): T {
  if (!bozza?.content) return bozza;
  const { lines } = bozza.content;
  const content: VariationDraft = { ...bozza.content, amount: "",
    lines: Array.isArray(lines) ? lines.map(voce => ({ ...voce, description: testoSenzaImporti(voce.description ?? ""), price: "" })) : lines };
  for (const campo of TESTI) if (typeof content[campo] === "string") content[campo] = testoSenzaImporti(content[campo]);
  return { ...bozza, content, context: senzaContratto(bozza.context) };
}

/** La riga della variante per chi non vede gli importi: come la dà la vista del database. Il link apre il documento col prezzo. */
export function varianteSenzaImporti<T extends object | null>(riga: T): T {
  if (!riga) return riga;
  const { descrizione } = riga as { descrizione?: string | null };
  return { ...riga, impatto_economico: null, descrizione: typeof descrizione === "string" ? testoSenzaImporti(descrizione) : descrizione, firma_token: null };
}

/** Il documento per chi non vede gli importi: resta quello che serve a riconoscerlo e a caricarne la copia firmata. */
export function documentoSenzaImporti<T extends object | null>(documento: T): T {
  if (!documento) return documento;
  const { public_terms, context } = documento as { public_terms?: object | null; context?: VariationContext | null };
  return { ...documento, public_terms: public_terms ? varianteSenzaImporti(public_terms) : public_terms, context: senzaContratto(context) };
}

/** La dice il server a chi, senza vedere gli importi, ha tolto, aggiunto o spostato un trattino. */
export const TRATTINI_DA_LASCIARE = "In un testo ci sono importi che non puoi vedere, al posto dei trattini «—». Lascia i trattini dove sono, oppure chiedi la modifica a chi vede gli importi di vendita.";

/** Per ogni importo, la parola che dice di che cosa è: l'ultima di almeno quattro lettere prima di lui. */
const paroleVicine = (testo: string): string[] => testo.split(IMPORTI_E_TRATTI).map(pezzo => {
  const parole = pezzo.toLowerCase().match(/\p{L}{4,}/gu);
  return parole ? parole[parole.length - 1] : "";
});

/** Le stesse parole in un altro ordine: ha spostato le frasi, e gli importi che non vede non le seguono. */
function frasiSpostate(salvato: string, inviato: string): boolean {
  const prima = paroleVicine(salvato), ora = paroleVicine(inviato);
  // Con un importo solo non c'è niente da scambiare (un importo divide il testo in due pezzi).
  if (prima.length < 3) return false;
  const unaVolta = (parola: string, elenco: string[]) => elenco.includes(parola) && elenco.indexOf(parola) === elenco.lastIndexOf(parola);
  const posti = prima.filter(parola => parola && unaVolta(parola, prima) && unaVolta(parola, ora)).map(parola => ora.indexOf(parola));
  return posti.some((posto, i) => i > 0 && posto < posti[i - 1]);
}

/** Il testo inviato, con gli importi già salvati al posto dei trattini. Se i trattini non tornano ci si ferma: tirare a indovinare vuol dire perdere un prezzo. */
function testoConImporti(inviato: string, salvato: string | undefined): string {
  if (!salvato) return inviato;
  const mostrato = testoSenzaImporti(salvato);
  if (mostrato === salvato) return inviato;
  if (mostrato === inviato) return salvato;
  const prima = salvato.match(IMPORTI_E_TRATTI) ?? [], ora = inviato.match(IMPORTI_E_TRATTI) ?? [];
  if (prima.length !== ora.length || frasiSpostate(salvato, inviato)) throw new Error(TRATTINI_DA_LASCIARE);
  let posto = 0;
  const rimesso = inviato.replace(IMPORTI_E_TRATTI, pezzo => {
    const salvatoQui = prima[posto++];
    return pezzo === TRATTO ? salvatoQui : pezzo;
  });
  // «850 euro» rimesso in «—x» diventa «850 eurox»: non si riconosce più come importo, e chi non deve vederlo lo leggerebbe.
  if (testoSenzaImporti(rimesso) !== testoSenzaImporti(inviato)) throw new Error(TRATTINI_DA_LASCIARE);
  return rimesso;
}

/** La bozza inviata da chi non vede gli importi, con quelli già salvati rimessi al loro posto. Le voci nuove restano come le ha scritte. */
export function conImportiSalvati(content: VariationDraft, salvata: VariationDraft | undefined): VariationDraft {
  if (!salvata) return content;
  const voci = new Map((salvata.lines ?? []).map(voce => [voce.id, voce]));
  // Una voce col solo prezzo gli arriva vuota, e la finestra la toglie come una riga mai scritta: non l'ha tolta lui.
  const arrivate = new Set(content.lines.map(voce => voce.id));
  const soloPrezzo = (salvata.lines ?? []).filter(voce => !arrivate.has(voce.id) && !voce.description?.trim() && voce.price?.trim());
  const unita: VariationDraft = { ...content, amount: salvata.amount || content.amount,
    lines: [...content.lines.map(voce => {
      const prima = voci.get(voce.id);
      return prima ? { ...voce, description: testoConImporti(voce.description, prima.description), price: prima.price || voce.price } : voce;
    }), ...soloPrezzo] };
  for (const campo of TESTI) unita[campo] = testoConImporti(content[campo] ?? "", salvata[campo]);
  return unita;
}
