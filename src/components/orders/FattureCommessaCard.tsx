import { scartoDocumenti } from "@/lib/orders/consuntivoCommessa";
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileText, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { OfficeSelect } from './OfficeSelect';
import { TabellaCommessa } from './TabellaCommessa';
import { formatCurrency } from '@/lib/formatters';
import { incassoQuotaCommessa } from '@/lib/fatturazione/incassoQuotaCommessa';
import { documentoDellaRata } from '@/lib/orders/documentoRata';
import { documentoAnnullato, documentoConIncassi, importoFatturaCommessa, riepilogoFattureCommessa, statoIncassoDocumento, type FatturaCommessa } from '@/lib/orders/fattureCommessa';
import { isDocumentoScartatoSdi, isNotaCredito, isTipoVendita } from '@/lib/fatturazione/registroVendite';
import type { Installment } from '@/lib/orderUtils';
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const tipi: Record<string,string> = { fattura:'Fattura',fattura_pa:'Fattura PA',parcella:'Parcella',fattura_accompagnatoria:'Fattura accompagnatoria',acconto_fattura:'Fattura di acconto',acconto_parcella:'Acconto parcella',fattura_differita_b:'Fattura differita',fattura_riepilogativa:'Fattura riepilogativa',nota_credito:'Nota di credito',nota_debito:'Nota di debito',ddt:'DDT',proforma:'Proforma',preventivo:'Preventivo',invoice:'Fattura',credit_note:'Nota di credito' };
const dataIt = (v: string) => /^\d{4}-\d{2}-\d{2}/.test(v ?? '') ? v.slice(0,10).split('-').reverse().join('/') : '—';
export function FattureCommessaCard({ documents, installments, loading, error, onRetry, onDownload, actions, incassatoPiano, pianoIncerto = false, soloNative = false, avvisoSopra = false }: {
  documents: FatturaCommessa[]; installments: Installment[]; loading?: boolean; error?: boolean;
  incassatoPiano?: number; pianoIncerto?: boolean; soloNative?: boolean;
  /** La pagina dice già, sopra il riquadro, cosa c'è da verificare: qui non si ripete. */
  avvisoSopra?: boolean;
  onRetry: () => void; onDownload: (f: FatturaCommessa) => void; actions?: ReactNode;
}) {
  const t = useT();
  const [search,setSearch] = useState('');
  const [filter,setFilter] = useState('attive');
  const [kind,setKind] = useState('tutti');
  const stats = riepilogoFattureCommessa(documents);
  const quoteIncerte = pianoIncerto || documents.some(f => f.quota_da_verificare);
  const scarto = scartoDocumenti(stats);
  const deltaPiano = incassatoPiano == null || stats.incassato == null ? 0 : Math.round((incassatoPiano - stats.incassato) * 100) / 100;
  const arrotondamento = Math.abs(deltaPiano) === 0.01 && installments.length > 0 && installments.every(i => i.is_paid && i.documento_fiscale_id);
  const copies = documents.reduce((n,f)=>n+(f.copie_importate?.length ?? 0),0);
  const rateCollegate = (f: FatturaCommessa) => installments.filter(i => documentoDellaRata(i, documents) === f);
  const statoVisibile = (f: FatturaCommessa) => {
    if (isDocumentoScartatoSdi(f.sdi_stato)) return statoIncassoDocumento(f);
    if (soloNative && documentoConIncassi(f) && !f.quota_da_verificare) return 'Emessa';
    if (!soloNative && pianoIncerto && isTipoVendita(f.tipo)) return 'Da verificare';
    return statoIncassoDocumento(f);
  };
  const counts = {
    attive: documents.filter(f=>!documentoAnnullato(f) && f.stato!=='stornata').length,
    aperte: documents.filter(f=>['Da incassare','Parziale'].includes(statoIncassoDocumento(f))).length,
    incassate: documents.filter(f=>statoIncassoDocumento(f)==='Incassata').length,
    bozze: documents.filter(f=>['bozza','draft'].includes(f.stato)).length,
    annullate: documents.filter(f=>documentoAnnullato(f) || f.stato==='stornata').length,
    tutti: documents.length,
  };
  const rows = [...documents].filter(f=>{
    const state = statoVisibile(f);
    const match = soloNative || pianoIncerto || filter==='tutti' || filter==='attive' && !documentoAnnullato(f) && f.stato!=='stornata' || filter==='aperte' && ['Da incassare','Parziale'].includes(state) || filter==='incassate' && state==='Incassata' || filter==='bozze' && state==='Bozza' || filter==='annullate' && (documentoAnnullato(f) || f.stato==='stornata');
    const typeMatch = kind==='tutti' || kind==='fatture' && isTipoVendita(f.tipo) && !isNotaCredito(f.tipo) || kind==='credito' && isNotaCredito(f.tipo) || kind==='altri' && !isTipoVendita(f.tipo);
    const rate = rateCollegate(f).map(i=>i.label).join(' ');
    return match && typeMatch && `${f.numero} ${dataIt(f.data_emissione)} ${f.data_emissione} ${tipi[f.tipo] ?? f.tipo} ${state} ${rate}`.toLocaleLowerCase('it').includes(search.trim().toLocaleLowerCase('it'));
  }).sort((a,b)=>(b.data_emissione ?? '').localeCompare(a.data_emissione ?? '') || a.numero.localeCompare(b.numero, 'it', {numeric:true}) || a.id.localeCompare(b.id));
  // Quanto è entrato e quanto resta sulla quota della commessa: solo dove gli incassi si leggono.
  const incassiDi = (f: FatturaCommessa) => {
    const scartata = isDocumentoScartatoSdi(f.sdi_stato);
    const cash = documentoConIncassi(f) && !soloNative && (!pianoIncerto || scartata) && !f.quota_da_verificare;
    const quota = incassoQuotaCommessa(f);
    return { incassato: cash ? quota.incassato : null, residuo: cash && !scartata ? quota.residuo : null };
  };
  const url = (f: FatturaCommessa) => f.origine==='importata' ? `/azienda/documenti/importata/${f.id}` : `/azienda/documenti/${f.id}/dettaglio`;
  return <section aria-label={t("Fatture e documenti del cliente")} className="income-documents-card rounded-xl border bg-background">
    <div className="income-documents-header"><div><h3 className="flex items-center gap-2 font-semibold"><FileText className="h-4 w-4 text-primary" aria-hidden />{t("Fatture e documenti")} <span className="rounded-full border px-2 text-xs font-normal">{loading || error ? '—' : documents.length}</span></h3><p className="mt-1 text-xs text-muted-foreground">{t("Documenti esistenti di questa commessa, con rate e incassi collegati.")}</p></div>{actions && !pianoIncerto && <div className="income-document-actions">{actions}</div>}</div>
    {error ? <div role="alert" className="m-4 rounded-lg border border-amber-300 p-3 text-sm">{t("Documenti non disponibili: i totali non sono stati calcolati.")}<Button variant="outline" size="sm" onClick={onRetry}>{t("Riprova fatture")}</Button></div> : loading ? <Skeleton className="m-4 h-40" /> : <>
      {soloNative ? <p role="status" className="m-4 text-sm text-muted-foreground">{t("Sono visibili solo i documenti del gestionale. I totali delle fatture della commessa non sono disponibili con questo accesso.")}</p> : quoteIncerte ? !avvisoSopra && <p role="alert" className="m-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">{t(pianoIncerto ? "Il piano rate è da verificare: gli importi non coincidono con le fatture collegate oppure non è stato possibile verificarli." : "Le quote di alcune fatture sono da verificare. Apri i documenti per ripartire gli importi tra le commesse.")}</p> : <dl aria-label={t("Riepilogo fatture della commessa")} className="income-documents-totals">
        <div><dt>{t("Fatturato emesso")}</dt><dd>{stats.fatturato == null ? t("Da verificare") : formatCurrency(stats.fatturato)}</dd><small>{t("IVA inclusa · al netto delle note di credito")}</small></div>
        <div><dt>{t("Incassato sulle fatture")}</dt><dd>{stats.incassato == null ? t("Da verificare") : formatCurrency(stats.incassato)}</dd><small>{t("Già registrato sui documenti")}</small></div>
        <div><dt>{t("Da incassare sulle fatture")}</dt><dd data-due={stats.residuo != null && stats.residuo > 0}>{stats.residuo == null ? t("Da verificare") : formatCurrency(stats.residuo)}</dd><small>{t("Escluse bozze e annullate")}</small></div>
      </dl>}
      {!soloNative && !quoteIncerte && !loading && !error && !!scarto && (
        <p role="alert" className="mx-4 my-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          {t("Incassi registrati più residui e fatturato al netto delle note di credito differiscono di {importo}. Verifica storni, rimborsi e movimenti bancari.", {importo:formatCurrency(scarto)})}
        </p>
      )}
      <div className="income-documents-filters">
        {!soloNative && !pianoIncerto && <div className="income-document-tabs" role="group" aria-label={t("Filtra fatture per stato")}>{([
          ['attive','Attive'],['aperte','Da incassare'],['incassate','Incassate'],['bozze','Bozze'],['annullate','Annullate e stornate'],['tutti','Tutte'],
        ] as const).map(([key,label])=><button type="button" key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)}>{t(label)}<span>{counts[key]}</span></button>)}</div>}
        <div className="flex flex-wrap gap-2"><div className="relative min-w-0 flex-1 basis-64"><Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden /><Input aria-label={t("Cerca fattura della commessa")} value={search} onChange={e=>setSearch(e.target.value)} placeholder={t("Cerca numero, data o rata…")} className="pl-9 pr-8" />{search && <button type="button" className="absolute right-2 top-2 p-1" aria-label={t("Cancella ricerca fatture")} onClick={()=>setSearch('')}><X className="h-4 w-4" aria-hidden /></button>}</div><OfficeSelect label={t("Tipo documento cliente")} value={kind} onValueChange={setKind} className="income-document-kind" options={[{value:'tutti',label:t("Tutti i documenti")},{value:'fatture',label:t("Fatture e parcelle")},{value:'credito',label:t("Note di credito")},{value:'altri',label:t("Proforma, DDT e altri")}]} /></div>
        <p role="status" className="text-xs text-muted-foreground">{t("{n} di {totale} documenti", { n: rows.length, totale: documents.length })}{copies>0 ? ` · ${t("{n} copie importate riunite al documento corrispondente", { n: copies })}` : ''}</p>
      </div>
      {rows.length ? <div className="px-4"><TabellaCommessa nome="fatture_cliente" ordinamentoIniziale={{chiave:'data',crescente:false}} etichetta={t("Fatture e documenti collegati alla commessa")} righe={rows} chiave={f=>`${f.origine ?? 'nativa'}:${f.id}`}
        colonne={[
          { titolo: t("Data"), chiave: 'data', valore: f=>f.data_emissione?.slice(0,10) ?? null, cella: f=><span className="whitespace-nowrap tabular-nums">{dataIt(f.data_emissione)}</span> },
          { titolo: t("Documento"), chiave: 'documento', principale: true, valore: f=>f.numero, cella: f=><><Link className="font-medium text-primary hover:underline" to={url(f)}>{f.numero || t("Senza numero")}</Link><span className="mt-0.5 block text-xs text-muted-foreground">{tipi[f.tipo] ? t(tipi[f.tipo]) : f.tipo}{f.origine==='importata' ? ` · ${t("importata")}` : ''}</span>{!!f.copie_importate?.length && <details className="mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer">{f.copie_da_verificare ? t("Copie con dati diversi · verifica") : t("Copia importata ({n})", { n: f.copie_importate.length })}</summary>{f.copie_da_verificare && <p className="my-1 text-amber-800">{t("Stato o incassi diversi tra le copie. I totali usano il documento nativo: verifica i due originali prima di registrare altri incassi.")}</p>}{f.copie_importate.map(copy=><Link className="mt-1 block text-primary hover:underline" key={copy.id} to={`/azienda/documenti/importata/${copy.id}`}>{t("Apri {numero}", { numero: copy.numero })}</Link>)}</details>}</> },
          { titolo: t("Stato"), chiave: 'stato', valore: f=>statoVisibile(f), cella: f=><span className="income-document-status mt-0" data-state={statoVisibile(f)}>{t(statoVisibile(f))}</span> },
          { titolo: t("Rata collegata"), chiave: 'rata', valore: f=>rateCollegate(f).map(r=>r.label).join(', ') || null, cella: f=>{ const rates = rateCollegate(f); return rates.length ? rates.map(r=><span className="block" key={r.id}>{r.label}</span>) : <span className="text-xs text-muted-foreground">{isTipoVendita(f.tipo) && !isNotaCredito(f.tipo) ? t("Nessuna rata collegata") : '—'}</span>; } },
          { titolo: t("Importo commessa"), chiave: 'importo', destra: true, valore: f=>{ const v = importoFatturaCommessa(f); return v == null ? null : isNotaCredito(f.tipo) ? -Math.abs(v) : v; }, cella: f=>{ const value = importoFatturaCommessa(f); return <>{value == null ? t("Da verificare") : formatCurrency(isNotaCredito(f.tipo) ? -Math.abs(value) : value)}{!f.quota_da_verificare && f.importo_associato!=null && <small className="block text-xs text-muted-foreground">{t("Quota della commessa")}</small>}</>; } },
          { titolo: t("Incassato"), chiave: 'incassato', destra: true, valore: f=>incassiDi(f).incassato, cella: f=>{ const x = incassiDi(f).incassato; return x == null ? '—' : formatCurrency(x); } },
          { titolo: t("Residuo"), chiave: 'residuo', destra: true, valore: f=>incassiDi(f).residuo, cella: f=>{ const x = incassiDi(f).residuo; return <span className={x != null && x > 0 ? 'font-medium text-amber-800' : undefined}>{x == null ? '—' : formatCurrency(x)}</span>; } },
          { titolo: t("Azioni"), chiave: 'azioni', inFondo: true, destra: true, senzaEtichetta: true, cella: f=><div className="flex justify-end gap-1"><Button variant="outline" size="sm" asChild><Link to={url(f)}>{t("Apri")}</Link></Button>{f.origine!=='importata' && <Button type="button" variant="ghost" size="icon" aria-label={`PDF ${f.numero}`} onClick={()=>onDownload(f)}><Download className="h-4 w-4" aria-hidden /></Button>}</div> },
        ]} /></div> : <div className="m-4 rounded-lg border border-dashed p-5 text-center text-sm"><p>{documents.length ? t("Nessun documento corrisponde ai filtri.") : t("Nessun documento fiscale collegato a questa commessa.")}</p>{documents.length>0 && <Button variant="link" size="sm" onClick={()=>{setFilter('tutti');setKind('tutti');setSearch('');}}>{t("Mostra tutti i documenti")}</Button>}</div>}
      {!soloNative && <p className="income-documents-footnote">{!quoteIncerte && arrotondamento && <>{t("Il piano rate include {importo} di arrotondamento rispetto agli incassi effettivi sulle fatture.", { importo: formatCurrency(Math.abs(deltaPiano)) })} </>}{t("I totali leggono i documenti, indipendentemente dai filtri. Gli incassi sulle fatture e quelli del piano rate rappresentano gli stessi pagamenti e non si sommano.")}</p>}
    </>}
  </section>;
}
