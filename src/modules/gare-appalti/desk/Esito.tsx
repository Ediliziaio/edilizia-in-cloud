import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Hammer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useWorkspace } from '../WorkspaceContext';
import { ActionForm, Field, Panel, SelectField, TextField, value } from '../components';
import { numeroScritto } from '@/lib/parseDecimalIT';
import { money } from '../domain';
import { esitoLabels, stageLabels, type EsitoGara, type Participation } from '../types';
import { messaggioErrore } from '@/lib/messaggioErrore';

const SCELTE: { id: EsitoGara | 'ritirata'; nome: string; dopoInvio?: boolean }[] = [
 { id: 'vinta', nome: 'Vinta', dopoInvio: true }, { id: 'persa', nome: 'Persa', dopoInvio: true }, { id: 'annullata', nome: 'Annullata dall’ente' }, { id: 'ritirata', nome: 'Ci siamo ritirati' },
];

/** Com'è finita la gara; se è vinta, da qui nasce la commessa. */
export function Esito({ participation: p }: { participation: Participation }) {
 const { api, data, canEdit } = useWorkspace();
 const [scelta, setScelta] = useState<EsitoGara | 'ritirata' | ''>('');
 if (['esito', 'ritirata', 'non_partecipare'].includes(p.stage)) return <Panel title={p.esito_tipo ? `Gara ${esitoLabels[p.esito_tipo].toLowerCase()}` : stageLabels[p.stage]}>
  {p.importo_aggiudicato != null && <p className="text-sm">Aggiudicata a <strong>{money(p.importo_aggiudicato)}</strong></p>}
  {(p.outcome || p.decision_reason) && <p className="whitespace-pre-wrap text-sm">{p.outcome || p.decision_reason}</p>}
  {p.esito_tipo === 'vinta' && <Commessa p={p} modifica={canEdit}/>}
 </Panel>;
 if (!canEdit) return null;
 const fonti = data.documents.filter(d => d.tender_id === p.tender_id && d.category === 'fonte' && !d.archived);
 const guidata = !!data.journeys?.some(j => j.participation_id === p.id), inviata = p.stage === 'presentata';
 return <Panel title="Com’è finita?">
  <div className="flex flex-wrap gap-2" role="group" aria-label="Com’è finita la gara">{SCELTE.map(s => <Button key={s.id} type="button" size="sm" variant="outline" aria-pressed={scelta === s.id} disabled={s.dopoInvio && !inviata} onClick={() => setScelta(s.id)}>{s.nome}</Button>)}</div>
  {!inviata && <p className="mt-2 text-xs text-muted-foreground">«Vinta» e «Persa» si aprono dopo aver registrato l’invio nel passo «Consegna».</p>}
  {scelta && <div className="mt-4"><ActionForm key={scelta} label={scelta === 'ritirata' ? 'Registra il ritiro' : 'Registra l’esito'} onSave={async f => {
   const scritto = value(f, 'importo'), importo = scritto ? numeroScritto(scritto) : null;
   if (scritto && (importo === null || importo <= 0)) throw new Error('Scrivi l’importo in euro, per esempio 412.000,00.');
   const { error } = await api.client.rpc('gare_registra_esito', { pid: p.id, tipo: scelta, source_id: value(f, 'fonte') || null, note: value(f, 'nota'), importo, expected_revision: p.revision });
   if (error) throw error;
  }}>
   {scelta === 'vinta' && <div className="sm:max-w-xs"><Field name="importo" label="Importo aggiudicato (€)" help="Come scritto nella comunicazione dell’ente, per esempio 412.000,00."/></div>}
   <TextField name="nota" label={scelta === 'persa' ? 'Com’è andata: chi ha vinto, il ribasso, cosa migliorare' : 'Due parole su com’è andata'} minLength={5} required/>
   {(!!fonti.length || guidata) && scelta !== 'ritirata' && <SelectField name="fonte" label="Comunicazione dell’ente" required={guidata} options={[{ value: '', label: guidata ? 'Scegli il documento' : 'Nessun documento' }, ...fonti.map(d => ({ value: d.id, label: d.name }))]}/>}
  </ActionForm></div>}
 </Panel>;
}

function Commessa({ p, modifica }: { p: Participation; modifica: boolean }) {
 const { api } = useWorkspace(), [collega, setCollega] = useState(false);
 const commesse = useQuery({ queryKey: ['gare', api.companyId, 'commesse-da-collegare'], enabled: collega, queryFn: async () => {
  const { data, error } = await api.client.from('orders').select('id,order_code,description').eq('company_id', api.companyId).is('deleted_at', null).order('created_at', { ascending: false }).limit(100);
  if (error) throw error; return data as { id: string; order_code: string | null; description: string | null }[];
 } });
 if (p.order_id) return <Button className="mt-3" size="sm" asChild><Link to={`/azienda/ordini/${p.order_id}`}><Hammer/>Apri la commessa</Link></Button>;
 if (!modifica) return <p className="mt-2 text-xs text-muted-foreground">La commessa non è ancora stata creata.</p>;
 return <div className="mt-3 space-y-3"><div className="flex flex-wrap gap-2"><Button size="sm" asChild><Link to={`/azienda/ordini/nuovo?gara=${p.id}`}><Hammer/>Crea la commessa</Link></Button><Button size="sm" variant="ghost" aria-expanded={collega} onClick={() => setCollega(!collega)}>C’è già: collegala</Button></div>
  {collega && (commesse.isPending ? <p role="status" className="text-xs">Leggo le commesse…</p> : commesse.isError ? <p role="alert" className="text-xs text-destructive">{messaggioErrore(commesse.error)} <button type="button" className="underline" onClick={() => void commesse.refetch()}>Riprova</button></p>
   : <ActionForm label="Collega" onSave={async f => { const { error } = await api.client.rpc('gare_collega_commessa', { pid: p.id, commessa: value(f, 'commessa') }); if (error) throw error; }}>
    <SelectField name="commessa" label="Commessa" required options={[{ value: '', label: 'Scegli tra le ultime 100' }, ...commesse.data.map(o => ({ value: o.id, label: [o.order_code, o.description].filter(Boolean).join(' · ') || 'Senza nome' }))]}/></ActionForm>)}
 </div>;
}
