import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MapPin, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useMieiCantieriProgrammati, visteMieiCantieri, type VistaMieiCantieri } from '@/hooks/campo/useMieiCantieriProgrammati';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { oggiRoma } from '@/hooks/useOperai';
import { intlCampo, useT } from '@/lib/campo/lingua/LinguaCampo';
import { agendaDaLink } from '@/lib/programmazione/linkCampo';

const labels:Record<VistaMieiCantieri,string>={oggi:'Oggi',domani:'Domani',prossimi:'Prossimi',assegnati:'Assegnati',attenzione:'Da verificare'};
export function MieiCantieriProgrammati({fallback=null}:{fallback?:ReactNode}) {
  const [parametri,setParametri]=useSearchParams();
  const telefono=useIsMobile();
  const {user,profile,effectiveCompany}=useAuth();
  const link=agendaDaLink(parametri,oggiRoma());
  const cambiaVista=(vista:VistaMieiCantieri)=>setParametri(prima=>{const prossimi=new URLSearchParams(prima);prossimi.set('cantieri',vista);prossimi.delete('programma');return prossimi;});
  const Elenco=telefono?ElencoTelefono:ElencoLargo;
  return <Elenco key={`${effectiveCompany?.id??profile?.company_id}:${user?.id}:${link.vista}:${link.giorno??''}`} fallback={fallback} vista={link.vista} giorno={link.giorno} onVista={cambiaVista}/>;
}
/** Quanti si vedono subito: il lavoro di oggi sta già sopra, qui c'è il resto. */
const SUBITO = 3;
const data = (g: string, o: Intl.DateTimeFormatOptions) => new Date(`${g}T12:00:00Z`).toLocaleDateString(intlCampo(), { ...o, timeZone: 'UTC' });

function ElencoTelefono({ fallback, vista, giorno, onVista }: { fallback: ReactNode; vista: VistaMieiCantieri; giorno?: string; onVista: (vista: VistaMieiCantieri) => void }) {
  const t = useT();
  const [offset, setOffset] = useState(0);
  const [tutti, setTutti] = useState(false);
  const q = useMieiCantieriProgrammati(vista, offset, giorno);
  if (q.data === null) return <>{fallback}</>;
  const cantieri = q.data?.cantieri ?? [], mostrati = tutti ? cantieri : cantieri.slice(0, SUBITO);
  return <section className="rounded-2xl border bg-card p-4" aria-label={t('I miei cantieri')} aria-busy={q.isFetching}>
    <h2 className="mb-3 text-base font-semibold">{t('I miei cantieri')}</h2>
    <div role="group" aria-label={t('Periodo dei miei cantieri')} className="-mx-4 mb-2 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
      {visteMieiCantieri.map((v) => <button type="button" key={v} aria-pressed={vista === v} onClick={() => onVista(v)} className={cn('h-11 shrink-0 rounded-full border px-4 text-[15px] font-medium', vista === v ? 'border-primary bg-primary text-primary-foreground' : 'bg-background text-foreground')}>{t(labels[v])}{q.data && <span className="ms-1.5 tabular-nums opacity-75">{q.data.conteggi[v]}</span>}</button>)}
    </div>
    {q.isPending && <p role="status" className="py-3 text-sm text-muted-foreground">{t('Caricamento dei tuoi incarichi…')}</p>}
    {q.isError && <div role="alert" className="text-sm"><p>{t('Non riesco a leggere i tuoi cantieri. Riprova.')}</p><Button variant="outline" className="mt-2 h-11" onClick={() => void q.refetch()}>{t('Riprova')}</Button></div>}
    {q.data && <>
      {giorno && <p className="py-1 text-[13px] text-muted-foreground">{t('Programma del {data}', { data: data(giorno, { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>}
      <ul className="divide-y">{mostrati.map((c) => {
        const dentro = <>
          <span className="min-w-0 flex-1">
            <span dir="auto" className="block text-[15px] font-semibold leading-snug">{c.titolo}</span>
            {c.indirizzo && <span className="mt-0.5 flex items-start gap-1 text-[13px] text-muted-foreground"><MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /><span dir="auto">{c.indirizzo}</span></span>}
            <span className="mt-0.5 block text-[13px] text-muted-foreground">{c.codice}{c.giorni[0] && ` · ${t('dal {data}', { data: data(c.giorni[0], { day: 'numeric', month: 'short' }) })}`}{!c.accessibile_oggi && ` · ${vista === 'oggi' ? t("l'ufficio non l'ha ancora aperto") : t('si apre il giorno del lavoro')}`}</span>
            {(c.in_ritardo || c.sovrapposizione) && <span className="mt-1 block text-[13px] text-orange-800 dark:text-orange-300">{c.sovrapposizione ? t("Due lavori alla stessa ora: senti l'ufficio.") : t("Doveva essere già finito: senti l'ufficio.")}</span>}
          </span>
          {c.accessibile_oggi && <ChevronRight className="mt-1 size-5 shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden="true" />}
        </>;
        const classe = 'flex min-h-14 w-full items-start gap-3 py-3 text-start';
        return <li key={c.id}>{c.accessibile_oggi
          ? <Link className={cn(classe, 'rounded-lg active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')} to={`/campo/cantieri/${c.id}`}>{dentro}</Link>
          : <div className={classe}>{dentro}</div>}</li>;
      })}</ul>
      {cantieri.length > SUBITO && <Button type="button" variant="outline" className="mt-1 h-11 w-full text-[15px]" aria-expanded={tutti} onClick={() => setTutti(!tutti)}>{tutti ? t('Mostra meno') : t('Vedi altri {n}', { n: cantieri.length - SUBITO })}</Button>}
      {q.data.totale === 0 && <p className="py-3 text-sm text-muted-foreground">{vista === 'oggi' ? t('Nessun cantiere per oggi. Guarda Domani o Assegnati.') : vista === 'attenzione' ? t('Niente da verificare.') : t('Nessun cantiere qui.')}</p>}
      {q.data.totale > 50 && (tutti || offset > 0) && <div className="mt-3 flex items-center justify-between gap-2"><span className="text-[13px] tabular-nums text-muted-foreground">{offset + 1}–{Math.min(offset + 50, q.data.totale)} / {q.data.totale}</span><div className="flex gap-2"><Button variant="outline" className="h-11" disabled={offset === 0 || q.isFetching} onClick={() => setOffset(Math.max(0, offset - 50))}>{t('Indietro')}</Button><Button variant="outline" className="h-11" disabled={offset + 50 >= q.data.totale || q.isFetching} onClick={() => setOffset(offset + 50)}>{t('Avanti')}</Button></div></div>}
    </>}
  </section>;
}

/** Da 768 px in su: l'elenco di sempre. */
function ElencoLargo({fallback,vista,giorno,onVista}:{fallback:ReactNode;vista:VistaMieiCantieri;giorno?:string;onVista:(vista:VistaMieiCantieri)=>void}) {
  const [offset,setOffset]=useState(0);
  const q=useMieiCantieriProgrammati(vista,offset,giorno);
  if(q.data===null)return <>{fallback}</>;
  return <section className="rounded-2xl border bg-card p-4" aria-label="I miei cantieri" aria-busy={q.isFetching}>
    <h2 className="mb-3 text-base font-semibold">I miei cantieri</h2>
    <div role="group" aria-label="Periodo dei miei cantieri" className="mb-3 flex flex-wrap gap-1">{visteMieiCantieri.map(v=><button type="button" key={v} aria-pressed={vista===v} onClick={()=>onVista(v)} className={cn('rounded-lg px-2.5 py-2 text-xs font-medium',vista===v?'bg-primary text-primary-foreground':'bg-muted/50 text-muted-foreground hover:bg-muted')}>{v==='attenzione'?'Attenzione':labels[v]}{q.data&&<span className="ml-1 opacity-75">{q.data.conteggi[v]}</span>}</button>)}</div>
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
