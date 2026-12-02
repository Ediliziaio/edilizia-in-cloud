import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MapPin, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useMieiCantieriProgrammati, visteMieiCantieri, type VistaMieiCantieri } from '@/hooks/campo/useMieiCantieriProgrammati';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { oggiRoma } from '@/hooks/useOperai';
import { agendaDaLink } from '@/lib/programmazione/linkCampo';

const labels:Record<VistaMieiCantieri,string>={oggi:'Oggi',domani:'Domani',prossimi:'Prossimi',assegnati:'Assegnati',attenzione:'Attenzione'};
export function MieiCantieriProgrammati({fallback=null}:{fallback?:ReactNode}) {
  const [parametri,setParametri]=useSearchParams();
  const {user,profile,effectiveCompany}=useAuth();
  const link=agendaDaLink(parametri,oggiRoma());
  const cambiaVista=(vista:VistaMieiCantieri)=>setParametri(prima=>{const prossimi=new URLSearchParams(prima);prossimi.set('cantieri',vista);prossimi.delete('programma');return prossimi;});
  return <ElencoMieiCantieri key={`${effectiveCompany?.id??profile?.company_id}:${user?.id}:${link.vista}:${link.giorno??''}`} fallback={fallback} vista={link.vista} giorno={link.giorno} onVista={cambiaVista}/>;
}
function ElencoMieiCantieri({fallback,vista,giorno,onVista}:{fallback:ReactNode;vista:VistaMieiCantieri;giorno?:string;onVista:(vista:VistaMieiCantieri)=>void}) {
  const [offset,setOffset]=useState(0);
  const q=useMieiCantieriProgrammati(vista,offset,giorno);
  if(q.data===null)return <>{fallback}</>;
  return <section className="rounded-2xl border bg-card p-4" aria-label="I miei cantieri" aria-busy={q.isFetching}>
    <h2 className="mb-3 text-base font-semibold">I miei cantieri</h2>
    <div role="group" aria-label="Periodo dei miei cantieri" className="mb-3 flex flex-wrap gap-1">{visteMieiCantieri.map(v=><button type="button" key={v} aria-pressed={vista===v} onClick={()=>onVista(v)} className={cn('rounded-lg px-2.5 py-2 text-xs font-medium',vista===v?'bg-primary text-primary-foreground':'bg-muted/50 text-muted-foreground hover:bg-muted')}>{labels[v]}{q.data&&<span className="ml-1 opacity-75">{q.data.conteggi[v]}</span>}</button>)}</div>
    {q.isPending&&<p role="status" className="py-3 text-sm text-muted-foreground">Caricamento dei tuoi incarichi…</p>}
    {q.isError&&<div role="alert" className="text-sm"><p>Non riesco a leggere gli incarichi. Riprova per vedere dati aggiornati.</p><Button variant="outline" size="sm" className="mt-2" onClick={()=>void q.refetch()}>Riprova</Button></div>}
    {q.data&&<>
      <p className="mb-3 text-xs text-muted-foreground">{giorno?`Programma del ${new Date(`${giorno}T12:00:00Z`).toLocaleDateString('it-IT',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})}. `:'Incarichi attivi e giornate pubblicate nei prossimi 31 giorni. '}Un incarico continuativo indica la responsabilità, senza registrare ore o presenze.</p>
      <ul className="divide-y">{q.data.cantieri.map(c=><li key={c.id} className="py-3"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-semibold">{c.codice} · {c.titolo}</p>{c.indirizzo&&<p className="mt-1 flex items-start gap-1 text-xs text-muted-foreground"><MapPin className="h-3 w-3 shrink-0"/>{c.indirizzo}</p>}<p className="mt-1 text-xs text-muted-foreground">{c.origini.includes('programma')?'Giornata pubblicata':'Incarico assegnato'}{c.giorni[0]&&` · dal ${new Date(`${c.giorni[0]}T12:00:00Z`).toLocaleDateString('it-IT',{day:'numeric',month:'short',timeZone:'UTC'})}`}</p></div>{c.accessibile_oggi?<Link className="inline-flex shrink-0 items-center text-xs font-semibold text-primary" to={`/campo/cantieri/${c.id}`}>Apri<ChevronRight className="h-4 w-4"/></Link>:<span className="max-w-28 text-right text-xs text-muted-foreground">Accesso operativo dalla data prevista</span>}</div>{(c.in_ritardo||c.sovrapposizione)&&<p className="mt-2 text-xs text-amber-700">{c.sovrapposizione?'Orari sovrapposti: chiedi una verifica all’ufficio.':'Data di fine prevista superata: verifica con l’ufficio.'}</p>}</li>)}</ul>
      {q.data.totale===0&&<p className="rounded-lg bg-muted/30 p-3 text-sm text-muted-foreground">{vista==='oggi'?'Nessun incarico per oggi. Puoi controllare Domani o Assegnati.':vista==='attenzione'?'Nessuna verifica segnalata sui tuoi incarichi.':'Nessun incarico in questa vista.'}</p>}
      {q.data.totale>50&&<div className="mt-3 flex items-center justify-between"><span className="text-xs text-muted-foreground">{offset+1}–{Math.min(offset+50,q.data.totale)} di {q.data.totale}</span><div className="flex gap-2"><Button size="sm" variant="outline" disabled={offset===0||q.isFetching} onClick={()=>setOffset(Math.max(0,offset-50))}>Indietro</Button><Button size="sm" variant="outline" disabled={offset+50>=q.data.totale||q.isFetching} onClick={()=>setOffset(offset+50)}>Avanti</Button></div></div>}
    </>}
  </section>;
}
