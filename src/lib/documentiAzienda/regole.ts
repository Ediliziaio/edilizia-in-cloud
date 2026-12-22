/**
 * Le regole dei documenti della ditta che non dipendono dallo schermo: quando scade una carta
 * rinnovata, quando le manca la data, quali file si possono caricare.
 */
import type { CartaDaLeggere, DocumentoAzienda } from '@/types/documentiAzienda';

/**
 * Una data in `aaaa-mm-gg`, secondo l'orologio di chi guarda.
 *
 * `toISOString()` passa per UTC: in Italia, dalla mezzanotte all'una (alle due d'estate)
 * restituisce il giorno prima. Qui si leggono i pezzi della data locale e basta.
 */
export function dataISO(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const gg = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${gg}`;
}

/** Il rinnovo del DURC: in tabella sono 4 mesi, ma la validità si conta in giorni. */
export const MESI_DURC = 4;
export const GIORNI_DURC = 120;

/**
 * La scadenza che viene fuori dalla data del documento più il rinnovo.
 *
 * Il DURC vale 120 giorni, non quattro mesi: dal 10 settembre, quattro mesi danno il
 * 10 gennaio, due giorni dopo la scadenza vera. In quei due giorni la pagina diceva «valido».
 *
 * Si lavora sui pezzi della data, senza fuso: prima si passava da `toISOString()` e ogni
 * scadenza calcolata cadeva un giorno prima (02/11 + un anno dava 01/11/2027).
 */
export function scadenzaDaRinnovo(dataDocumento: string, mesi: number | null): string {
  if (!mesi) return '';
  const [a, m, g] = dataDocumento.split('-').map(Number);
  // Mentre si batte l'anno il campo passa da 0002, 0020, 0202: non sono ancora date.
  if (!a || a < 1900 || !m || !g) return '';
  if (mesi === MESI_DURC) return dataISO(new Date(a, m - 1, g + GIORNI_DURC));
  const meseRinnovo = new Date(a, m - 1 + mesi, 1);
  if (Number.isNaN(meseRinnovo.getTime())) return '';
  const ultimoGiorno = new Date(meseRinnovo.getFullYear(), meseRinnovo.getMonth() + 1, 0).getDate();
  meseRinnovo.setDate(Math.min(g, ultimoGiorno));
  return dataISO(meseRinnovo);
}

/**
 * La carta si rinnova, ma nessuno ha scritto quando scade.
 *
 * Per il database è «senza scadenza» come uno statuto, ma è il contrario: scade eccome, e
 * finché la data manca non parte nessun avviso. Il 22/12/2026 erano 47 carte su 112, quasi
 * tutte nate dall'elenco di partenza, e la pagina le contava fra quelle «a posto».
 */
export function mancaScadenza(d: Pick<DocumentoAzienda, 'data_scadenza' | 'rinnovo_mesi'>): boolean {
  return !d.data_scadenza && !!d.rinnovo_mesi;
}

/** Le manca la data, o il file: finché è così l'avviso non parte, o in gara non c'è niente da dare. */
export function daCompletare(d: Pick<DocumentoAzienda, 'data_scadenza' | 'rinnovo_mesi' | 'file_path'>): boolean {
  return mancaScadenza(d) || !d.file_path;
}

/** Una data finita di scrivere: mentre si batte l'anno il campo passa da 0002, 0020, 0202. */
export function dataFinita(iso: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && Number(iso.slice(0, 4)) >= 1900;
}

/** Rinnovandola serve una data nuova? No per una carta che non è mai scaduta (visura, organigramma). */
export function serveScadenza(d: Pick<DocumentoAzienda, 'data_scadenza' | 'rinnovo_mesi'>): boolean {
  return !!d.data_scadenza || !!d.rinnovo_mesi;
}

/** Il file nuovo di una carta scaduta, o che sta per scadere, quasi sempre è il rinnovo. */
export function sembraUnRinnovo(d: Pick<DocumentoAzienda, 'stato'>): boolean {
  return d.stato === 'scaduto' || d.stato === 'in_scadenza';
}

/**
 * Cosa fare di un file caricato come rinnovo, vista la data confermata.
 *
 * Se la data non va oltre quella che la carta ha già, il file non è il rinnovo: è la carta di
 * adesso. Se la carta era senza file glielo si attacca; se ne ha uno, non si tocca niente.
 */
export function esitoRinnovo(
  rinnovo: NonNullable<CartaDaLeggere['rinnovo']>, scadenza: string,
): 'rinnova' | 'allega' | 'manca_data' | 'stessa_data' {
  if (!scadenza) return rinnovo.serveScadenza ? 'manca_data' : 'rinnova';
  if (rinnovo.scadenzaAttuale && scadenza <= rinnovo.scadenzaAttuale) return rinnovo.fileAttuale ? 'stessa_data' : 'allega';
  return 'rinnova';
}

/** Oltre questo non si carica: un PDF da quaranta mega è una scansione fatta male. */
export const MASSIMO_MB = 40;

export const TIPI_AMMESSI = '.pdf,.jpg,.jpeg,.png,.heic,.doc,.docx';

/** Perché un file non si può caricare, oppure null. `accept` non vale per i file trascinati. */
export function motivoRifiuto(file: Pick<File, 'name' | 'size'>): 'tipo' | 'peso' | null {
  const nome = file.name.toLowerCase();
  if (!TIPI_AMMESSI.split(',').some((estensione) => nome.endsWith(estensione))) return 'tipo';
  return file.size > MASSIMO_MB * 1024 * 1024 ? 'peso' : null;
}

/** I file che il computer mette da sé nelle cartelle (`.DS_Store`, `Thumbs.db`): non sono di nessuno. */
export function fileDiSistema(nome: string): boolean {
  return nome.startsWith('.') || /^(thumbs\.db|desktop\.ini)$/i.test(nome);
}

/**
 * Il database ha detto no, per certo: il file caricato prima del salvataggio si può togliere.
 *
 * Una risposta persa per strada (rete caduta, gateway in ritardo) non ha codice e non dice niente:
 * il salvataggio può essere riuscito, e togliere il file cancellerebbe quello che la carta mostra
 * adesso. Nel dubbio si tiene: un file in più non fa danni, uno in meno sì.
 */
export function salvataggioRifiutato(errore: unknown): boolean {
  const codice = (errore as { code?: unknown } | null)?.code;
  return typeof codice === 'string' && codice !== '';
}

/** Nessuna riga toccata: un collega l'ha cambiato o rinnovato mentre la finestra era aperta. */
export function documentoCambiato(): Error {
  return Object.assign(new Error('Il documento è cambiato o è stato rinnovato. Ricarica la pagina e riprova.'), { code: 'documento_cambiato' });
}
