import { copiaPreventivoAtomica } from './copiaPreventivoAtomica';

/** I moduli già dotati di un proprio flusso (classico, serramenti, FV e
 * ristrutturazioni) conservano il loro percorso. Gli altri usano la stessa
 * transazione atomica degli editor, senza copiare firme o scrivere sugli originali. */
const percorsi = {
  bagni: '/azienda/bagni/', tetti: '/azienda/tetti/',
  climatizzazione: '/azienda/climatizzazione/', elettrico: '/azienda/elettrico/',
  termoidraulico: '/azienda/termoidraulico/', pavimenti: '/azienda/pavimenti/',
  piscine: '/azienda/piscine/', computo: '/azienda/marketing/preventivi/computo?bozza=',
} as const;
type Tipo = keyof typeof percorsi;
export async function duplicaPreventivoDaElenco(tipo: Tipo, sourceId: string, companyId: string) {
  const copia = await copiaPreventivoAtomica({
    companyId, sourceId, tipo,
    opzioni: { mantieniCliente: tipo === 'computo', conAllegati: false },
  });
  return { ...copia, href: percorsi[tipo] + encodeURIComponent(copia.id) + (tipo === 'computo' ? '' : '/modifica') };
}
