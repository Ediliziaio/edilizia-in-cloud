/**
 * La prima vista del Social (25/12/2026): cosa esce, cosa aspetta l'ok, cosa non è uscito e perché.
 * Funzioni pure; le frasi passano da `t()` di chi le mostra.
 */
import { chiaveGiorno, destinazioniPronte, haData, nomePiattaforma, piattaformeFallite, statoCalendario } from "./calendario";
import { motivoPiattaforma, spiegaMotivo, type StatoPubblicazioneSocial } from "./statoPubblicazione";
import type { SocialScheduledPost } from "./types";

const GIORNO = 86_400_000;
/** I problemi più vecchi non sono più «da fare adesso»: restano nel calendario del loro mese. */
export const PROBLEMI_RECENTI_MS = 30 * GIORNO;

const quando = (p: SocialScheduledPost) => Date.parse(p.scheduled_at);

export function riepilogoSocial(posts: SocialScheduledPost[], adesso: number) {
  const datati = posts.filter((p) => p.status !== "draft" && haData(p)).map((p) => ({ p, stato: statoCalendario(p, adesso) }));
  const inArrivo = datati.filter((x) => x.stato.stato === "programmato" || x.stato.stato === "in_pubblicazione").map((x) => x.p).sort((a, b) => quando(a) - quando(b));
  const oggi = chiaveGiorno(new Date(adesso));
  return {
    oggi: inArrivo.filter((p) => chiaveGiorno(new Date(p.scheduled_at)) === oggi),
    /** I prossimi sette giorni, oggi escluso: così le due cifre si sommano senza contare due volte. */
    prossimi: inArrivo.filter((p) => chiaveGiorno(new Date(p.scheduled_at)) !== oggi && quando(p) > adesso && quando(p) < adesso + 7 * GIORNO),
    daApprovare: posts.filter((p) => p.status === "review").sort((a, b) => (quando(a) || Infinity) - (quando(b) || Infinity)),
    nonUsciti: datati.filter((x) => x.stato.problema && quando(x.p) >= adesso - PROBLEMI_RECENTI_MS).map((x) => x.p).sort((a, b) => quando(b) - quando(a)),
    bozzeRimandate: posts.filter((p) => p.status === "draft" && !!p.reviewNote),
  };
}

export type Rimedio = "ricollega" | "modifica" | "riprova";
export interface PercheNonUscito { frase: string; piattaforme: string[]; rimedio: Rimedio; originale?: string }

const FRASI: [RegExp, string, Rimedio][] = [
  [/access token|session has expired|OAuth|token|ricollega|nessuna integrazione|non è più collegat|\b190\b/i, "Il collegamento con Facebook e Instagram è scaduto o manca.", "ricollega"],
  [/permission|not authorized|\(#10\)|\(#200\)|business non collegato/i, "Facebook non ti dà il permesso di pubblicare su questa pagina.", "ricollega"],
  [/richiede almeno un'immagine|un solo file/i, "Instagram vuole una foto o un video, uno solo se è una storia.", "modifica"],
  [/post facebook è vuoto/i, "Il post è vuoto: manca il testo o la foto.", "modifica"],
  [/storie facebook/i, "Le storie su Facebook da qui non si possono pubblicare: cambia formato o togli Facebook.", "modifica"],
  [/non supportata/i, "Da qui si pubblica solo su Facebook e Instagram.", "modifica"],
  [/carosello/i, "Le foto da sfogliare non vanno bene: ne servono da 2 a 10, e su Facebook niente video.", "modifica"],
  [/aspect ratio|proporzion|jpeg|png|image|immagine|non ha accettato il file|video|formato/i, "Il file non va bene per il social: prova un'altra foto o un altro video.", "modifica"],
  [/duplicate|identical/i, "Facebook dice che è uguale a un post già pubblicato: cambia il testo.", "modifica"],
  [/rate limit|too many|temporar|try again|troppi tentativi|limit reached/i, "Il social era occupato. Di solito al secondo tentativo esce.", "riprova"],
];

/** L'errore del social in parole semplici; se non lo riconosciamo, com'è arrivato. */
export const spiegaErroreSocial = (errore: string): string => FRASI.find(([r]) => r.test(errore))?.[1] ?? errore;

/** Perché il post non è uscito, in una frase, e cosa lo sistema. */
export function percheNonUscito(post: SocialScheduledPost, stato: StatoPubblicazioneSocial | null, adesso: number): PercheNonUscito {
  const info = statoCalendario(post, adesso);
  const fallite = piattaformeFallite(post);
  const piattaforme = fallite.length ? fallite : post.platforms;
  const originale = fallite.map((p) => post.publishResult?.[p]?.error).find(Boolean) ?? post.publishResult?._error?.error;
  // Prima guarda se adesso potrebbe uscire: se il collegamento è rotto, riprovare non serve.
  if (stato && "errore" in destinazioniPronte(post, stato, piattaforme)) {
    const bloccata = piattaforme.find((p) => motivoPiattaforma(stato, p));
    const spiegazione = bloccata ? spiegaMotivo(motivoPiattaforma(stato, bloccata)!) : null;
    if (spiegazione) return { frase: spiegazione.lungo, piattaforme, rimedio: spiegazione.azione === "ricollega" ? "ricollega" : "modifica", originale };
  }
  const nota = originale ? FRASI.find(([r]) => r.test(originale)) : undefined;
  if (nota) return { frase: nota[1], piattaforme, rimedio: nota[2], originale };
  if (originale) return { frase: originale, piattaforme, rimedio: "riprova" };
  return { frase: info.stato === "in_ritardo" ? "L'orario è passato e il post non è partito." : "Il social non ha detto perché.", piattaforme, rimedio: "riprova" };
}
export const FRASI_NON_USCITO = [...FRASI.map(([, f]) => f), "L'orario è passato e il post non è partito.", "Il social non ha detto perché."];

export const nomiPiattaforme = (ids: string[]) => ids.map(nomePiattaforma);

/** Si può spostare trascinandolo? Quello che è già uscito, o sta uscendo, no. */
export function siSposta(post: SocialScheduledPost, adesso: number): boolean {
  return haData(post) && ["programmato", "da_approvare", "in_ritardo", "fallito"].includes(statoCalendario(post, adesso).stato);
}

/**
 * Dove finisce un post trascinato su un giorno (stessa ora) o su un'ora della settimana (stessi minuti).
 * `null` = non cambia niente; `passato` = quel momento è già andato e il post uscirebbe subito.
 */
export function nuovoMomento(post: SocialScheduledPost, giorno: Date, ora: number | null, adesso: number): { quando: string } | "passato" | null {
  const da = new Date(post.scheduled_at);
  const a = new Date(giorno.getFullYear(), giorno.getMonth(), giorno.getDate(), ora ?? da.getHours(), da.getMinutes());
  if (a.getTime() === da.getTime()) return null;
  return a.getTime() < adesso + 10 * 60_000 ? "passato" : { quando: a.toISOString() };
}

/**
 * Si può tornare indietro? Solo se il momento di prima è ancora nel futuro, o se il post era fermo per un errore:
 * rimettere «programmato» con un'ora passata lo farebbe uscire subito, senza che nessuno l'abbia chiesto.
 */
export function siAnnullaSpostamento(prima: SocialScheduledPost, adesso: number): boolean {
  return prima.status === "failed" || prima.status === "review" || quando(prima) > adesso + 60_000;
}
