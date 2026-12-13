import { supabase } from '@/integrations/supabase/client';
import { unitaTariffa } from '@/lib/listino/costoTariffa';
import { rankCatalogueReferences } from '../../../supabase/functions/_shared/quoteCatalogue';
import type { QuoteChatReference } from '../../../supabase/functions/_shared/quoteConversation';
import type { VoceEditor } from './editorNativo';
import { propostaAbbinamento } from './abbinaPrezzi';

/** RLS ordinaria, due letture limitate ai prezzi di vendita dell'azienda. */
export async function leggiPrezziAzienda(companyId: string, voce: VoceEditor, signal: AbortSignal): Promise<QuoteChatReference[]> {
  const parole = propostaAbbinamento(voce).title.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(p => p.length >= 3 && !/^(?:per|con|del|della|delle|dei|degli|una|uno|nuov[oaie]|esistent[ei])$/i.test(p)).slice(0, 2);
  if (!companyId || !parole.length) throw new Error('Descrizione o azienda mancante');
  const pattern = `%${parole.map(p => p.length >= 5 ? p.replace(/[aeio]$/i, '') : p).join('%')}%`;
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
  const [lavorazioni, tariffe] = await Promise.all([
    supabase.from('rst_listino_voci' as never).select('id,company_id,codice,descrizione,unita_misura,prezzo_unitario')
      .eq('company_id', companyId).ilike('descrizione', pattern).order('id').limit(40).abortSignal(deadline),
    supabase.from('tariffe_aziendali').select('id,company_id,codice,nome,descrizione,unita,unita_fatturazione,prezzo_vendita,attivo,attiva')
      .eq('company_id', companyId).or(`nome.ilike.${pattern},descrizione.ilike.${pattern}`).order('id').limit(40).abortSignal(deadline),
  ]);
  signal.throwIfAborted();
  if (lavorazioni.error || tariffe.error) throw new Error('Listino aziendale non disponibile');
  type Lavorazione = {id:string;company_id:string;codice:string|null;descrizione:string;unita_misura:string|null;prezzo_unitario:number|null};
  const refs: QuoteChatReference[] = ((lavorazioni.data ?? []) as unknown as Lavorazione[]).filter(r => r.company_id === companyId).map(r => ({
    id:r.id,sourceId:companyId,code:r.codice||r.id,description:r.descrizione,unit:r.unita_misura??'',price:r.prezzo_unitario,sourceName:'Il mio listino · Lavorazioni',edition:null as null,
  }));
  for (const r of tariffe.data ?? []) {
    if (r.company_id !== companyId || r.attivo === false || r.attiva === false) continue;
    const nome = r.nome?.trim() || r.descrizione?.trim();
    if (!nome) continue;
    refs.push({id:r.id,sourceId:companyId,code:r.codice||r.id,description:[nome,r.descrizione?.trim() !== nome ? r.descrizione?.trim() : ''].filter(Boolean).join(' — ').slice(0,6000),unit:unitaTariffa(r,''),price:r.prezzo_vendita,sourceName:'Il mio listino · Manodopera e servizi',edition:null as null});
  }
  return rankCatalogueReferences(refs.map(r => ({...r,price:r.price == null ? null : Number(r.price)})), [propostaAbbinamento(voce)]).slice(0, 6);
}
