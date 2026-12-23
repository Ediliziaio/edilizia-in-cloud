/**
 * «Cartella per la gara»: le carte scelte in uno ZIP solo, coi nomi in ordine e un indice.
 *
 * Il controllo si fa sul giorno della consegna, non su oggi: un DURC valido stamattina può
 * essere scaduto quando la busta arriva.
 *
 * Nello ZIP va solo quello che c'è. Cosa manca lo dice la finestra a chi prepara: l'indice lo
 * legge chi riceve, e non è a lui che si racconta quale carta non si è trovata.
 */
import { CATEGORIE_DOCUMENTO, type CategoriaDocumento, type DocumentoAzienda } from '@/types/documentiAzienda';
import { mancaScadenza } from '@/lib/documentiAzienda/regole';

export type StatoPerGara = 'pronta' | 'scaduta' | 'scade_prima' | 'senza_data' | 'senza_file';

/** Com'è messa una carta il giorno della consegna (`aaaa-mm-gg`). Il giorno della scadenza vale ancora. */
export function statoPerGara(
  d: Pick<DocumentoAzienda, 'file_path' | 'data_scadenza' | 'rinnovo_mesi'>, consegna: string, oggi: string,
): StatoPerGara {
  if (!d.file_path) return 'senza_file';
  if (d.data_scadenza && d.data_scadenza < oggi) return 'scaduta';
  if (d.data_scadenza && d.data_scadenza < consegna) return 'scade_prima';
  return mancaScadenza(d) ? 'senza_data' : 'pronta';
}

/** Queste partono spente: le bollette e le carte varie non si mandano in giro senza volerlo. */
const NON_DI_SOLITO: CategoriaDocumento[] = ['sedi_utenze', 'altro'];

/** Si parte dalle carte pronte: quelle con un problema entrano solo se le spunta una persona. */
export function sceltaDiPartenza(d: Pick<DocumentoAzienda, 'categoria'>, stato: StatoPerGara): boolean {
  return stato === 'pronta' && !NON_DI_SOLITO.includes(d.categoria);
}

/** Nell'ordine delle categorie, poi per titolo: lo stesso della pagina, e quello dei numeri nello ZIP. */
export function inOrdine<D extends Pick<DocumentoAzienda, 'categoria' | 'titolo'>>(documenti: D[]): D[] {
  const posto = (d: D) => CATEGORIE_DOCUMENTO.indexOf(d.categoria);
  return [...documenti].sort((a, b) => posto(a) - posto(b) || a.titolo.localeCompare(b.titolo, 'it'));
}

/** Solo lettere, numeri e trattini bassi: certi portali rifiutano accenti, spazi e parentesi. */
function pulito(testo: string, massimo: number): string {
  return testo.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_').slice(0, massimo).replace(/^_+|_+$/g, '');
}

type DaMettere = Pick<DocumentoAzienda,
  'titolo' | 'ente' | 'numero' | 'sede_nome' | 'data_documento' | 'data_scadenza' | 'file_path' | 'file_name'>;

/** `01_DURC_scade_2027-04-09.pdf`: il numero davanti tiene l'ordine e rende ogni nome diverso. */
export function nomeNelloZip(d: DaMettere, posizione: number): string {
  const estensione = /\.([A-Za-z0-9]{1,5})$/.exec(d.file_name ?? '') ?? /\.([A-Za-z0-9]{1,5})$/.exec(d.file_path ?? '');
  const nome = pulito([d.titolo, d.sede_nome].filter(Boolean).join(' '), 70) || 'Documento';
  const scade = d.data_scadenza ? `_scade_${d.data_scadenza}` : '';
  return `${String(posizione).padStart(2, '0')}_${nome}${scade}${estensione ? `.${estensione[1].toLowerCase()}` : ''}`;
}

export function nomeCartella(gara: string, consegna: string): string {
  return `${['Documenti', pulito(gara, 60), consegna].filter(Boolean).join('_')}.zip`;
}

const italiana = (iso: string) => iso.split('-').reverse().join('/');

/** L'indice, in italiano qualunque sia la lingua di chi lo prepara: lo legge chi riceve. */
export function indice(documenti: DaMettere[], gara: string): string {
  const righe = documenti.map((d, i) => {
    const dettagli = [
      d.ente, d.numero && `n. ${d.numero}`,
      d.data_documento && `del ${italiana(d.data_documento)}`,
      d.data_scadenza && `scade il ${italiana(d.data_scadenza)}`,
    ].filter(Boolean).join(' - ');
    return [
      `${String(i + 1).padStart(2, '0')}. ${[d.titolo, d.sede_nome].filter(Boolean).join(' - ')}`,
      ...(dettagli ? [`    ${dettagli}`] : []),
      `    ${nomeNelloZip(d, i + 1)}`,
    ].join('\r\n').replace(/[^\S\r\n]+$/gm, '');
  });
  const testata = ['INDICE DEI DOCUMENTI', ...(gara.trim() ? [gara.trim()] : [])];
  // Il segno iniziale (BOM) serve al Blocco note di Windows, che senza sbaglia gli accenti.
  return `\uFEFF${[...testata, '', ...righe].join('\r\n')}\r\n`;
}

/** Uno o più file non si sono scaricati: lo ZIP non si fa. Porta i titoli, da dire a chi aspetta. */
export class FileNonScaricati extends Error {
  constructor(readonly titoli: string[]) {
    super(`File non scaricati: ${titoli.join(', ')}`);
  }
}

/**
 * Lo ZIP con le carte, nell'ordine in cui arrivano.
 *
 * Tutto o niente: una cartella con una carta in meno, senza dirlo, la si scopre in sede di gara.
 */
export async function creaCartella(
  documenti: DaMettere[],
  gara: string,
  scarica: (path: string) => Promise<Blob>,
  onProgresso?: (fatti: number) => void,
): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const falliti: string[] = [];
  let fatti = 0;
  // Quattro alla volta: uno per uno è lento, tutti insieme riempiono la memoria di un telefono.
  for (let i = 0; i < documenti.length; i += 4) {
    await Promise.all(documenti.slice(i, i + 4).map(async (d, k) => {
      try {
        const file = await scarica(d.file_path ?? '');
        if (file.size === 0) throw new Error('File vuoto');
        zip.file(nomeNelloZip(d, i + k + 1), await file.arrayBuffer());
      } catch {
        falliti.push(d.titolo);
      }
      onProgresso?.(++fatti);
    }));
  }
  if (falliti.length > 0) throw new FileNonScaricati(falliti);
  zip.file('00_Indice.txt', indice(documenti, gara));
  // PDF e foto sono già compressi: ricomprimerli costa tempo e non toglie niente.
  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}
