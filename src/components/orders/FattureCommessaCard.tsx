import { scartoDocumenti } from "@/lib/orders/consuntivoCommessa";
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Download, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { OfficeSelect } from './OfficeSelect';
import { BarraSezione, CercaSezione, FiltriSezione, NumeriSezione, TestataSezione } from './SezioneCommessa';
import { TabellaCommessa } from './TabellaCommessa';
import { formatCurrency } from '@/lib/formatters';
import { incassoQuotaCommessa } from '@/lib/fatturazione/incassoQuotaCommessa';
import { documentoDellaRata } from '@/lib/orders/documentoRata';
import { documentoAnnullato, documentoConIncassi, importoFatturaCommessa, riepilogoFattureCommessa, statoIncassoDocumento, type FatturaCommessa } from '@/lib/orders/fattureCommessa';
import { isDocumentoScartatoSdi, isNotaCredito, isTipoVendita } from '@/lib/fatturazione/registroVendite';
import type { Installment } from '@/lib/orderUtils';
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const tipi: Record<string,string> = { fattura:'Fattura',fattura_pa:'Fattura PA',parcella:'Parcella',fattura_accompagnatoria:'Fattura accompagnatoria',acconto_fattura:'Fattura di acconto',acconto_parcella:'Acconto parcella',fattura_differita_b:'Fattura differita',fattura_riepilogativa:'Fattura riepilogativa',nota_credito:'Nota di credito',nota_debito:'Nota di debito',ddt:'Bolla',proforma:'Proforma',preventivo:'Preventivo',invoice:'Fattura',credit_note:'Nota di credito' };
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
  return <section aria-label={t("Fatture e documenti del cliente")} className="space-y-3 rounded-2xl border bg-card p-3 sm:px-4 sm:pb-4">
    <TestataSezione livello="h3" icona={<FileText />} titolo={t("Fatture e documenti")} conteggio={loading || error ? undefined : documents.length}
      sotto={t("Documenti esistenti di questa commessa, con rate e incassi collegati.")} azioni={!pianoIncerto && actions} />
    {error ? <div role="alert" className="rounded-lg border p-3 text-sm">{t("Documenti non disponibili: i totali non sono stati calcolati.")}<Button variant="outline" size="sm" onClick={onRetry}>{t("Riprova fatture")}</Button></div> : loading ? <Skeleton className="h-40" /> : <>
      {soloNative ? <p role="status" className="text-sm text-muted-foreground">{t("Sono visibili solo i documenti del gestionale. I totali delle fatture della commessa non sono disponibili con questo accesso.")}</p> : quoteIncerte ? !avvisoSopra && <p role="alert" className="text-sm font-semibold text-orange-800 dark:text-orange-300">{t(pianoIncerto ? "Il piano rate è da verificare: gli importi non coincidono con le fatture collegate oppure non è stato possibile verificarli." : "Le quote di alcune fatture sono da verificare. Apri i documenti per ripartire gli importi tra le commesse.")}</p> : <NumeriSezione etichetta={t("Riepilogo fatture della commessa")} voci={[
        { nome: t("Fatturato emesso"), valore: stats.fatturato == null ? t("Da verificare") : formatCurrency(stats.fatturato), spiega: t("IVA inclusa · al netto delle note di credito") },
        { nome: t("Incassato sulle fatture"), valore: stats.incassato == null ? t("Da verificare") : formatCurrency(stats.incassato), spiega: t("Già registrato sui documenti") },
        { nome: t("Da incassare sulle fatture"), valore: stats.residuo == null ? t("Da verificare") : formatCurrency(stats.residuo), daFare: stats.residuo != null && stats.residuo > 0, spiega: t("Escluse bozze e annullate") },
      ]} />}
      {!soloNative && !quoteIncerte && !loading && !error && !!scarto && (
        <p role="alert" className="text-sm font-semibold text-orange-800 dark:text-orange-300">
          {t("Incassi registrati più residui e fatturato al netto delle note di credito differiscono di {importo}. Verifica storni, rimborsi e movimenti bancari.", {importo:formatCurrency(scarto)})}
        </p>
      )}
      <BarraSezione>
        <CercaSezione valore={search} onCambia={setSearch} etichetta={t("Cerca fattura della commessa")} suggerimento={t("Cerca numero, data o rata…")} svuota={t("Cancella ricerca fatture")} />
        {!soloNative && !pianoIncerto && <FiltriSezione etichetta={t("Filtra fatture per stato")} scelto={filter} onScegli={setFilter}
          voci={([['attive','Attive'],['aperte','Da incassare'],['incassate','Incassate'],['bozze','Bozze'],['annullate','Annullate e stornate'],['tutti','Tutte']] as const)
            .filter(([k])=>k==='attive' || k==='tutti' || k===filter || counts[k]>0).map(([k,label])=>({ valore: k, nome: t(label), n: counts[k], daFare: k==='aperte' }))} />}
        <OfficeSelect label={t("Tipo documento cliente")} value={kind} onValueChange={setKind} className="income-document-kind sm:ml-auto" options={[{value:'tutti',label:t("Tutti i documenti")},{value:'fatture',label:t("Fatture e parcelle")},{value:'credito',label:t("Note di credito")},{value:'altri',label:t("Proforma, bolle e altri")}]} />
      </BarraSezione>
      <p role="status" className="text-xs text-muted-foreground">{t("{n} di {totale} documenti", { n: rows.length, totale: documents.length })}{copies>0 ? ` · ${t("{n} copie importate riunite al documento corrispondente", { n: copies })}` : ''}</p>
      {rows.length ? <div><TabellaCommessa nome="fatture_cliente" ordinamentoIniziale={{chiave:'data',crescente:false}} etichetta={t("Fatture e documenti collegati alla commessa")} righe={rows} chiave={f=>`${f.origine ?? 'nativa'}:${f.id}`}
        colonne={[
          { titolo: t("Data"), chiave: 'data', valore: f=>f.data_emissione?.slice(0,10) ?? null, cella: f=><span className="whitespace-nowrap tabular-nums">{dataIt(f.data_emissione)}</span> },
          { titolo: t("Documento"), chiave: 'documento', principale: true, valore: f=>f.numero, cella: f=><><Link className="font-medium text-primary hover:underline" to={url(f)}>{f.numero || t("Senza numero")}</Link><span className="mt-0.5 block text-xs text-muted-foreground">{tipi[f.tipo] ? t(tipi[f.tipo]) : f.tipo}{f.origine==='importata' ? ` · ${t("importata")}` : ''}</span>{!!f.copie_importate?.length && <details className="mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer">{f.copie_da_verificare ? t("Copie con dati diversi · verifica") : t("Copia importata ({n})", { n: f.copie_importate.length })}</summary>{f.copie_da_verificare && <p className="my-1 text-orange-800 dark:text-orange-300">{t("Stato o incassi diversi tra le copie. I totali usano il documento nativo: verifica i due originali prima di registrare altri incassi.")}</p>}{f.copie_importate.map(copy=><Link className="mt-1 block text-primary hover:underline" key={copy.id} to={`/azienda/documenti/importata/${copy.id}`}>{t("Apri {numero}", { numero: copy.numero })}</Link>)}</details>}</> },
          { titolo: t("Stato"), chiave: 'stato', valore: f=>statoVisibile(f), cella: f=><span className="income-document-status mt-0" data-state={statoVisibile(f)}>{t(statoVisibile(f))}</span> },
          { titolo: t("Rata collegata"), chiave: 'rata', valore: f=>rateCollegate(f).map(r=>r.label).join(', ') || null, cella: f=>{ const rates = rateCollegate(f); return rates.length ? rates.map(r=><span className="block" key={r.id}>{r.label}</span>) : <span className="text-xs text-muted-foreground">{isTipoVendita(f.tipo) && !isNotaCredito(f.tipo) ? t("Nessuna rata collegata") : '—'}</span>; } },
          { titolo: t("Importo commessa"), chiave: 'importo', destra: true, valore: f=>{ const v = importoFatturaCommessa(f); return v == null ? null : isNotaCredito(f.tipo) ? -Math.abs(v) : v; }, cella: f=>{ const value = importoFatturaCommessa(f); return <>{value == null ? t("Da verificare") : formatCurrency(isNotaCredito(f.tipo) ? -Math.abs(value) : value)}{!f.quota_da_verificare && f.importo_associato!=null && <small className="block text-xs text-muted-foreground">{t("Quota della commessa")}</small>}</>; } },
          { titolo: t("Incassato"), chiave: 'incassato', destra: true, valore: f=>incassiDi(f).incassato, cella: f=>{ const x = incassiDi(f).incassato; return x == null ? '—' : formatCurrency(x); } },
          { titolo: t("Residuo"), chiave: 'residuo', destra: true, valore: f=>incassiDi(f).residuo, cella: f=>{ const x = incassiDi(f).residuo; return <span className={x != null && x > 0 ? 'font-medium text-orange-800 dark:text-orange-300' : undefined}>{x == null ? '—' : formatCurrency(x)}</span>; } },
          { titolo: t("Azioni"), chiave: 'azioni', inFondo: true, destra: true, senzaEtichetta: true, cella: f=><div className="flex justify-end gap-1"><Button variant="outline" size="sm" asChild><Link to={url(f)}>{t("Apri")}</Link></Button>{f.origine!=='importata' && <Button type="button" variant="ghost" size="icon" aria-label={`PDF ${f.numero}`} onClick={()=>onDownload(f)}><Download className="h-4 w-4" aria-hidden /></Button>}</div> },
        ]} /></div> : <div className="commessa-empty flex flex-wrap items-center justify-between gap-2 text-muted-foreground"><p>{documents.length ? t("Nessun documento corrisponde ai filtri.") : t("Nessun documento fiscale collegato a questa commessa.")}</p>{documents.length>0 && <Button variant="link" size="sm" onClick={()=>{setFilter('tutti');setKind('tutti');setSearch('');}}>{t("Mostra tutti i documenti")}</Button>}</div>}
      {!soloNative && <p className="income-documents-footnote">{!quoteIncerte && arrotondamento && <>{t("Il piano rate include {importo} di arrotondamento rispetto agli incassi effettivi sulle fatture.", { importo: formatCurrency(Math.abs(deltaPiano)) })} </>}{t("I totali leggono i documenti, indipendentemente dai filtri. Gli incassi sulle fatture e quelli del piano rate rappresentano gli stessi pagamenti e non si sommano.")}</p>}
    </>}
  </section>;
}
