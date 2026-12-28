import { supabase } from '@/integrations/supabase/client';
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
/** Se si può copiare l'analisi costi lo dice il database, con la stessa regola che applica la copia. */
async function puoCopiareCosti(companyId: string, tipo: Tipo, sourceId: string): Promise<boolean> {
  const rpc = supabase.rpc.bind(supabase) as unknown as (nome: string, args: Record<string, string>) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
  const { data, error } = await rpc('puo_leggere_analisi_preventivo', { p_azienda: companyId, p_tipo: tipo, p_id: sourceId });
  if (error) throw new Error('Non riesco a verificare i costi da copiare. Riprova.');
  return data === true;
}
export async function duplicaPreventivoDaElenco(tipo: Tipo, sourceId: string, companyId: string) {
  const conAnalisiCosti = await puoCopiareCosti(companyId, tipo, sourceId);
  const copia = await copiaPreventivoAtomica({
    companyId, sourceId, tipo,
    opzioni: { mantieniCliente: tipo === 'computo', conAllegati: false, conAnalisiCosti },
  });
  return { ...copia, conAnalisiCosti, href: percorsi[tipo] + encodeURIComponent(copia.id) + (tipo === 'computo' ? '' : '/modifica') };
}
