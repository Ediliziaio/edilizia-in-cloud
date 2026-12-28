import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { copiaPreventivoAtomica } from './copiaPreventivoAtomica';

/** I moduli già dotati di un proprio flusso (classico, serramenti, FV e
 * ristrutturazioni) conservano il loro percorso. Gli altri usano la stessa
 * transazione atomica degli editor, senza copiare firme o scrivere sugli originali. */
const percorsi = {
  ristrutturazione: '/azienda/ristrutturazione/',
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
type Costi = { costi: Json } | null;
/** I costi scritti nelle voci del computo. Chi non ha il permesso riceve zero righe, senza errore. */
async function costiDelComputo(companyId: string, id: string): Promise<Costi> {
  const { data, error } = await supabase.from('computo_preventivo_costi').select('costi').eq('company_id', companyId).eq('draft_id', id).maybeSingle();
  if (error) throw new Error('Non riesco a leggere i costi da copiare. Riprova.');
  return data;
}
/**
 * `costiNonCopiati`: l'originale aveva costi leggibili e la copia è nata senza.
 * La copia sul server porta i costi solo dove è accesa la funzione «analisi costi» (28/12/2026: quasi nessuna
 * azienda). Senza, quelli scritti nelle voci del computo si riportano qui, con i permessi di chi duplica.
 */
export async function duplicaPreventivoDaElenco(tipo: Tipo, sourceId: string, companyId: string, { nuovaVersione = false } = {}) {
  const conAnalisiCosti = await puoCopiareCosti(companyId, tipo, sourceId);
  const costi = tipo === 'computo' && !conAnalisiCosti ? await costiDelComputo(companyId, sourceId) : null;
  const copia = await copiaPreventivoAtomica({
    companyId, sourceId, tipo, ...(nuovaVersione ? { nuovaVersione } : {}),
    opzioni: { mantieniCliente: nuovaVersione || tipo === 'computo', conAllegati: false, conAnalisiCosti },
  });
  let costiNonCopiati = false;
  if (costi) {
    const { error } = await supabase.from('computo_preventivo_costi').insert({ company_id: companyId, draft_id: copia.id, costi: costi.costi });
    // Una richiesta ripetuta ritrova la stessa copia, coi suoi costi già scritti.
    costiNonCopiati = !!error && error.code !== '23505';
  }
  return { ...copia, costiNonCopiati, href: percorsi[tipo] + encodeURIComponent(copia.id) + (tipo === 'computo' ? '' : '/modifica') };
}
