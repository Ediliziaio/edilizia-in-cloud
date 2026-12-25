import { useState } from 'react';
import { Check as Spunta, Download, FileUp, PackageCheck, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useWorkspace } from '../WorkspaceContext';
import { ActionForm, Check, EditorDialog, Field, Notice, Panel, SelectField, Status, TextField, value } from '../components';
import { downloadBlob } from '../api';
import { activeTenderDocuments } from '../tender-ux';
import type { FileActions } from '../pages/TenderDocuments';
import type { GareExport, Participation, SubmissionLot, Tender } from '../types';

const STATI: Record<SubmissionLot['state'], string> = { dichiarata: 'Manca la ricevuta', con_ricevuta: 'Ricevuta salvata', ritirata: 'Ritirata', sostituita: 'Sostituita' };
const quando = (data: string) => new Date(data).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' });
const adesso = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };

/** I tre passi della consegna, in ordine: controlli chiusi, pacchetto finale, invio registrato con la ricevuta. */
export function Consegna({ participation: p, tender, blockers, busy, run }: {
 participation: Participation; tender: Tender; blockers: { data?: string[]; isPending: boolean; isError: boolean }; busy: boolean; run: FileActions['run'];
}) {
 const { api, data, canEdit } = useWorkspace();
 const [registra, setRegistra] = useState(false), [lotto, setLotto] = useState<SubmissionLot | null>(null);
 const pacchetti = data.exports.filter(e => e.participation_id === p.id && !e.draft).sort((a, b) => b.created_at.localeCompare(a.created_at));
 const invii = (data.submissionLots || []).filter(s => s.participation_id === p.id).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
 const mancano = blockers.data?.length, controllata = blockers.data !== undefined && !blockers.isError && !mancano;
 const consegnata = ['presentata', 'esito'].includes(p.stage), chiusa = ['esito', 'ritirata', 'non_partecipare'].includes(p.stage);
 // Il pacchetto vale finché dentro ci sono i file di adesso: dopo una modifica va rifatto.
 const file = activeTenderDocuments(data.documents.filter(d => d.participation_id === p.id && !['fonte', 'ricevuta'].includes(d.category)));
 const dentro = new Set(pacchetti[0]?.manifest.documents.map(d => d.id)), guidata = !!data.journeys?.some(j => j.participation_id === p.id);
 const attuale = dentro.size > 0 && [...dentro].every(id => file.some(d => d.id === id)) && (guidata || file.every(d => dentro.has(d.id)));
 const pronto = attuale && (controllata || consegnata);
 const scarica = async (e: GareExport) => { const file = await api.exportBlob(e); downloadBlob(file.blob, file.name); };
 const prepara = () => run(async () => {
  if (p.stage !== 'pronta') await api.update('participations', p.id, { stage: 'pronta' }, p.revision);
  const file = await api.buildExport(p.id, false); downloadBlob(file.blob, file.name);
 }, 'Pacchetto finale pronto');
 const passi = [
  { titolo: 'Controlli', fatto: controllata || consegnata, testo: blockers.isPending ? 'Verifica in corso…' : blockers.isError ? 'Verifica non riuscita: ricarica i controlli.' : consegnata ? 'Chiusi prima della consegna.' : mancano ? `${mancano === 1 ? 'Resta 1 cosa' : `Restano ${mancano} cose`} da chiudere: ${mancano === 1 ? 'è' : 'sono'} in «Cosa manca».` : 'Tutto chiuso.' },
  { titolo: 'Pacchetto finale', fatto: pronto, testo: pronto ? `${pacchetti[0].manifest.documents.length} file, del ${quando(pacchetti[0].created_at)}.` : pacchetti.length ? 'La pratica è cambiata dopo l’ultimo pacchetto: va rifatto.' : 'Un file unico con i documenti approvati, divisi per busta.',
   azione: canEdit && !chiusa && !consegnata && (pronto ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => scarica(pacchetti[0]), 'Pacchetto scaricato')}><Download/>Scarica</Button> : <Button size="sm" variant={controllata ? 'default' : 'outline'} disabled={busy || !controllata} onClick={() => void prepara()}><PackageCheck/>Prepara il pacchetto</Button>) },
  { titolo: 'Invio sul portale', fatto: consegnata, testo: consegnata ? 'Registrato. L’esito lo segni nel passo successivo.' : 'Lo fai tu sul portale della gara; qui salvi data, protocollo e ricevuta.',
   azione: canEdit && !chiusa && <Button size="sm" variant={pronto && !consegnata ? 'default' : 'outline'} disabled={busy || !pronto} onClick={() => setRegistra(true)}><Send/>{consegnata ? 'Registra un altro invio' : 'Registra l’invio'}</Button> },
 ];
 return <Panel title="Consegna" contentClassName="!p-0">
  <ol aria-label="Passi della consegna">{passi.map((s, i) => <li key={s.titolo} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2.5 text-[13px] last:border-b-0">
   <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold ${s.fatto ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-muted text-muted-foreground'}`}>{s.fatto ? <Spunta size={14}/> : i + 1}</span>
   <p className="min-w-0 flex-1 basis-48"><strong>{s.titolo}</strong>{s.fatto && <span className="sr-only"> · fatto</span>}<span className="block text-xs text-muted-foreground">{s.testo}</span></p>{s.azione}
  </li>)}</ol>
  {!!invii.length && <div className="border-t" role="list" aria-label="Invii e ricevute">{invii.map(s => {
   const invio = data.submissions.find(x => x.id === s.submission_id), lot = data.lots.find(l => l.id === s.lot_id);
   return <div role="listitem" key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-[13px] last:border-b-0 [&>.ga-status]:self-center">
    <span className="min-w-0 flex-1 basis-48 truncate"><strong>{lot ? `Lotto ${lot.code}` : 'Lotto'}</strong><span className="text-xs text-muted-foreground">{invio && ` · ${quando(invio.submitted_at)}`} · {invio?.protocol ? `protocollo ${invio.protocol}` : 'protocollo da scrivere'}{s.reason && ` · ${s.reason}`}</span></span>
    <Status tone={s.state === 'con_ricevuta' ? 'success' : s.state === 'dichiarata' ? 'warning' : 'neutral'}>{STATI[s.state]}</Status>
    {canEdit && !chiusa && ['dichiarata', 'con_ricevuta'].includes(s.state) && <Button size="sm" variant="ghost" onClick={() => setLotto(s)}><FileUp/>Ricevuta o ritiro</Button>}
   </div>;
  })}</div>}
  {registra && <RegistraInvio p={p} tender={tender} pacchetti={pacchetti} onClose={() => setRegistra(false)}/>}
  {lotto && <AggiornaInvio p={p} lotto={lotto} onClose={() => setLotto(null)}/>}
 </Panel>;
}

function useRicevuta(p: Participation) {
 const { api, data } = useWorkspace();
 const salvate = data.documents.filter(d => d.participation_id === p.id && d.category === 'ricevuta' && !d.archived);
 /** Il file scelto adesso, oppure una ricevuta già salvata. */
 const id = async (f: FormData, lotId: string | null = null) => {
  const file = f.get('ricevuta');
  if (file instanceof File && file.name) return (await api.upload(file, { tender_id: p.tender_id, participation_id: p.id, category: 'ricevuta', document_kind: 'allegato', lot_id: lotId, mandatory: false, signature_required: false, signature_declared: false, previous_id: null, version: 1 }) as { id: string }).id;
  return value(f, 'ricevuta_salvata') || null;
 };
 const campi = <><Field name="ricevuta" type="file" label="Ricevuta del portale" help="Se non ce l’hai ancora, la aggiungi dopo."/>
  {!!salvate.length && <SelectField name="ricevuta_salvata" label="Oppure una già salvata" options={[{ value: '', label: 'Nessuna' }, ...salvate.map(d => ({ value: d.id, label: d.name }))]}/>}</>;
 return { id, campi };
}

function RegistraInvio({ p, tender, pacchetti, onClose }: { p: Participation; tender: Tender; pacchetti: GareExport[]; onClose: () => void }) {
 const { api, data } = useWorkspace(), ricevuta = useRicevuta(p);
 const lotti = data.lots.filter(l => data.participationLots.some(x => x.participation_id === p.id && x.lot_id === l.id));
 async function salva(f: FormData) {
  const scelti = f.getAll('lots').map(String);
  if (!scelti.length) throw new Error('Scegli almeno un lotto.');
  let revision = p.revision;
  const receipt = await ricevuta.id(f);
  if (receipt) {
   // Salvare la ricevuta può far avanzare la pratica: si rilegge la versione prima di registrare.
   const { data: ora, error } = await api.client.from('gare_participations').select('revision').eq('id', p.id).single();
   if (error) throw error; revision = ora.revision;
  }
  const { error } = await api.client.rpc('gare_record_lot_submission', { pid: p.id, package_id: value(f, 'pacchetto'), lot_ids: scelti, receipt, submitted: new Date(value(f, 'data')).toISOString(), reference: value(f, 'protocollo'), expected_revision: revision });
  if (error) throw error;
 }
 return <EditorDialog title="Registra l’invio" description={tender.title} onClose={onClose}><ActionForm label="Registra l’invio" afterSave={onClose} onSave={salva}>
  <div className="grid gap-3 sm:grid-cols-2"><Field name="data" label="Inviato il" type="datetime-local" defaultValue={adesso()} required/><Field name="protocollo" label="Protocollo del portale"/></div>
  {lotti.length > 1 ? <fieldset className="space-y-2"><legend className="mb-1 text-sm font-medium">Lotti inviati</legend>{lotti.map(l => <Check key={l.id} name="lots" value={l.id} defaultChecked label={`Lotto ${l.code} · ${l.title}`}/>)}</fieldset> : lotti.map(l => <input key={l.id} type="hidden" name="lots" value={l.id}/>)}
  {pacchetti.length > 1 ? <SelectField name="pacchetto" label="Pacchetto inviato" options={pacchetti.map((e, i) => ({ value: e.id, label: `${quando(e.created_at)}${i ? '' : ' · ultimo'}` }))}/> : <input type="hidden" name="pacchetto" value={pacchetti[0]?.id}/>}
  {ricevuta.campi}
  <Check name="fatto" required label="Ho già inviato l’offerta sul portale della gara. Qui la registro soltanto."/>
 </ActionForm></EditorDialog>;
}

function AggiornaInvio({ p, lotto, onClose }: { p: Participation; lotto: SubmissionLot; onClose: () => void }) {
 const { api } = useWorkspace(), ricevuta = useRicevuta(p);
 const [ritiro, setRitiro] = useState(false);
 return <EditorDialog title={ritiro ? 'Offerta ritirata' : 'Aggiungi la ricevuta'} description="L’invio già registrato resta nello storico." onClose={onClose}>
  <div className="flex flex-wrap gap-2" role="group" aria-label="Cosa è successo"><Button type="button" size="sm" variant="outline" aria-pressed={!ritiro} onClick={() => setRitiro(false)}>È arrivata la ricevuta</Button><Button type="button" size="sm" variant="outline" aria-pressed={ritiro} onClick={() => setRitiro(true)}>L’ho ritirata dal portale</Button></div>
  <ActionForm key={String(ritiro)} label={ritiro ? 'Registra il ritiro' : 'Salva la ricevuta'} afterSave={onClose} onSave={async f => {
   if (ritiro) return api.update('submissionLots', lotto.id, { state: 'ritirata', reason: value(f, 'motivo') }, lotto.revision);
   const receipt_id = await ricevuta.id(f, lotto.lot_id);
   if (!receipt_id) throw new Error('Scegli il file della ricevuta.');
   return api.update('submissionLots', lotto.id, { state: 'con_ricevuta', receipt_id }, lotto.revision);
  }}>{ritiro ? <><TextField name="motivo" label="Perché l’hai ritirata" minLength={5} required/><Notice>La pratica torna in revisione: puoi correggerla e inviarla di nuovo.</Notice></> : ricevuta.campi}</ActionForm>
 </EditorDialog>;
}
