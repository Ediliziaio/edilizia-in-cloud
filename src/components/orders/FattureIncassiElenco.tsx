import { pianoQuadrato, scartoDocumenti } from "@/lib/orders/consuntivoCommessa";
import { useState, type ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Link } from 'react-router-dom';
import { CircleHelp, FileText, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { OfficeSelect } from './OfficeSelect';
import { BarraSezione, CercaSezione, FiltriSezione, NumeriSezione, TestataSezione } from './SezioneCommessa';
import type { ContestoIncassiUnificati } from './FinancialSummary';
import { documentoConIncassi, importoFatturaCommessa, riepilogoFattureCommessa, type FatturaCommessa } from '@/lib/orders/fattureCommessa';
import { incassoQuotaCommessa } from '@/lib/fatturazione/incassoQuotaCommessa';
import { ripartoIncassiScadenze } from '@/lib/fatturazione/scadenzeFattura';
import { isDocumentoScartatoSdi, isNotaCredito, isTipoVendita } from '@/lib/fatturazione/registroVendite';
import { vociIncassi, statoVoceIncasso, voceAttiva, type VoceIncasso } from '@/lib/orders/elencoIncassi';
import { formatCurrency } from '@/lib/formatters';
import type { Installment } from '@/lib/orderUtils';
import { useT } from '@/lib/campo/lingua/LinguaCampo';
import { TabellaIncassi } from './TabellaIncassi';
import { EmptyRow } from './EmptyRow';

const CHIAVE_VISTA = 'eic:incassi-vista';
const leggiVista = (): 'tabella' | 'schede' => { try { return localStorage.getItem(CHIAVE_VISTA) === 'schede' ? 'schede' : 'tabella'; } catch { return 'tabella'; } };

export interface FattureIncassiDati {
  documents: FatturaCommessa[]; loading?: boolean; error?: boolean;
  documentUrl?: (f: FatturaCommessa) => string; canDownload?: boolean;
  onRetry: () => void; onDownload: (f: FatturaCommessa) => void;
  /** I comandi della testata; come funzione ricevono le voci da mettere nel loro menu «Altro». */
  actions?: ReactNode | ((altre?: ReactNode) => ReactNode);
  /** «Crea fattura» sulla rata che non ne ha una. */
  onCreaFattura?: (rata: Installment) => void;
}
const tipiDocumento: Record<string,string> = {fattura:'Fattura',fattura_pa:'Fattura PA',parcella:'Parcella',fattura_accompagnatoria:'Fattura accompagnatoria',acconto_fattura:'Fattura di acconto',acconto_parcella:'Acconto parcella',fattura_differita_b:'Fattura differita',fattura_riepilogativa:'Fattura riepilogativa',nota_credito:'Nota di credito',nota_debito:'Nota di debito',ddt:'Bolla',proforma:'Proforma',preventivo:'Preventivo',invoice:'Fattura',credit_note:'Nota di credito'};
const dataIt = (v?: string | null) => v ? v.slice(0,10).split('-').reverse().join('/') : '—';
const urlDocumentoIncasso = (d: FatturaCommessa) => d.origine === 'importata' ? `/azienda/documenti/importata/${d.id}` : `/azienda/documenti/${d.id}/dettaglio`;

export function DettaglioFatturaIncasso({ documento: d, onDownload, rataIncassata, documentUrl, canDownload = true }: {documentUrl?: (f: FatturaCommessa) => string; canDownload?: boolean; rataIncassata?: boolean; documento: FatturaCommessa; onDownload: (d:FatturaCommessa)=>void}) {
  const t = useT();
  const href = documentUrl?.(d) ?? urlDocumentoIncasso(d);
  const scartata = isDocumentoScartatoSdi(d.sdi_stato);
  const cash = documentoConIncassi(d) && !d.quota_da_verificare;
  const quota = incassoQuotaCommessa(d);
  const residuo = cash && !scartata ? quota.residuo : null;
  const importo = importoFatturaCommessa(d);
  const scadenze = Array.isArray(d.scadenze_pagamento) ? d.scadenze_pagamento.filter(Boolean) : [];
  const mostraScadenze = !scartata && scadenze.length > 1 && isTipoVendita(d.tipo) && !isNotaCredito(d.tipo);
  // Ogni scadenza è della fattura intera, anche quando la commessa ne mostra solo una quota.
  const saldoIntero = incassoQuotaCommessa({
    totale_da_pagare: d.totale_da_pagare, importo_pagato: d.importo_pagato, stornato: d.stornato,
  });
  const incassiPerScadenza = mostraScadenze && cash && saldoIntero.incassato != null && saldoIntero.residuo != null
    ? ripartoIncassiScadenze(scadenze, { incassato: saldoIntero.incassato, residuo: saldoIntero.residuo }) : null;
  return <div className="income-linked-document">
    <div className="income-linked-document-info"><Link to={href} className="inline-flex items-center gap-1 font-medium text-primary hover:underline"><FileText className="h-3.5 w-3.5" aria-hidden />{tipiDocumento[d.tipo] ? t(tipiDocumento[d.tipo]) : d.tipo} {d.numero || t("senza numero")}</Link><span className="text-xs text-muted-foreground">{dataIt(d.data_emissione)}{rataIncassata === undefined || statoVoceIncasso({key:d.id,documento:d}) !== (rataIncassata ? 'Incassata' : 'Da incassare') ? ` · ${t(statoVoceIncasso({key:d.id,documento:d}))}` : ''}</span>
      {!!d.copie_importate?.length && <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">{d.copie_da_verificare ? t("Copie da verificare") : t("Altra copia del documento")}</summary>{d.copie_da_verificare && <p className="text-amber-800">{t("Numero, stato o incassi diversi: verifica gli originali. I totali leggono il documento nativo.")}</p>}{d.copie_importate.map(c=><Link className="block text-primary hover:underline" key={c.id} to={`/azienda/documenti/importata/${c.id}`}>{t("Apri copia importata {numero}", { numero: c.numero })}</Link>)}</details>}
    </div>
    <dl aria-label={t("Incassi fattura {numero}", { numero: d.numero })} className="income-linked-document-money" data-saldata={residuo != null && residuo <= 0 ? "" : undefined}><div><dt>{t("Importo fattura")}</dt><dd>{importo == null ? t("Da verificare") : formatCurrency(isNotaCredito(d.tipo) ? -Math.abs(importo) : importo)}</dd></div><div><dt>{t("Incassato")}</dt><dd>{cash && quota.incassato != null ? formatCurrency(quota.incassato) : '—'}</dd></div><div><dt>{t("Residuo")}</dt><dd data-due={residuo != null && residuo > 0}>{residuo == null ? '—' : formatCurrency(residuo)}</dd></div></dl>
    <div className="income-linked-document-actions"><Button variant="outline" size="sm" asChild><Link to={href}>{residuo == null ? t("Apri") : residuo > 0 ? t("Registra incasso") : t("Vedi incassi")}</Link></Button>{canDownload && d.origine!=='importata' && <Button type="button" variant="ghost" size="icon" aria-label={`PDF ${d.numero}`} onClick={()=>onDownload(d)}><Download className="h-4 w-4" aria-hidden /></Button>}</div>
    {mostraScadenze && (
      <div className="income-invoice-schedule">
        <span className="text-muted-foreground">{t("Scadenze della fattura")}</span>
        <ul aria-label={t("Scadenze fattura {numero}", { numero: d.numero })} className="flex flex-wrap gap-1.5">
          {scadenze.map((scadenza, indice) => {
            const incasso = incassiPerScadenza?.get(indice);
            const residuo = incasso ? incasso.esigibile - incasso.incassato : 0;
            const stato = !incasso ? null : incasso.esigibile === 0 ? 'Stornata'
              : residuo === 0 ? 'Pagata' : incasso.incassato > 0 ? 'Parziale' : 'Da incassare';
            const importoScadenza = incasso && incasso.esigibile > 0 ? incasso.esigibile / 100 : scadenza.importo;
            return (
              <li key={indice} className="rounded border px-2 py-0.5 tabular-nums">
                <span className="text-muted-foreground">{dataIt(scadenza.data_scadenza)}</span>{' · '}
                <span className="font-medium">{formatCurrency(importoScadenza)}</span>
                {stato && <span className="income-invoice-due-status" data-status={stato}>
                  {t(stato)}{stato === 'Parziale' && ` · ${t("Restano {importo}", { importo: formatCurrency(residuo / 100) })}`}
                </span>}
              </li>
            );
          })}
        </ul>
      </div>
    )}
  </div>;
}
/** La guida ai collegamenti: serve la prima volta, quindi sta dietro un pulsante e non in fondo alla pagina. */
function ComeCollegare() {
  const t = useT();
  return <Dialog>
    <DialogTrigger asChild><Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-muted-foreground" title={t("Come collegare fatture, rate e SAL")}><CircleHelp className="h-3.5 w-3.5" aria-hidden />{t("Come funziona")}</Button></DialogTrigger>
    <DialogContent className="max-w-2xl">
      <DialogHeader><DialogTitle>{t("Come collegare fatture, rate e SAL")}</DialogTitle><DialogDescription className="sr-only">{t("Rate, fatture anche senza rata e tutti i relativi incassi. Importi IVA inclusa.")}</DialogDescription></DialogHeader>
      <div className="space-y-3 text-sm text-muted-foreground">
          <p><strong className="text-foreground">{t("Commessa:")}</strong> {t("collega la fattura al lavoro a cui si riferisce. Il collegamento non registra un pagamento.")}</p>
          <p><strong className="text-foreground">{t("Rata senza fattura:")}</strong> {t("resta nel piano previsto. «Collega fattura» abbina un documento già esistente della commessa; non ne crea uno nuovo.")}</p>
          <p><strong className="text-foreground">{t("Incassi parziali:")}</strong> {t("apri «Registra incasso» e indica ogni versamento sulla stessa fattura. Ad esempio, su 1.000 €: 300 € + 400 € incassati, 300 € ancora da incassare. Se il movimento è già registrato, abbina il bonifico a quello senza aggiungere un altro incasso.")}</p>
          <p><strong className="text-foreground">{t("Fattura unica:")}</strong> {t("può ricevere più versamenti. Usa «Ripartisci fattura su più rate»: scegli il documento e le rate che ne coprono il totale. Gli incassi coprono le quote nell’ordine del piano, senza creare altre fatture o pagamenti.")}</p>
          <p><strong className="text-foreground">SAL:</strong> {t("da «Crea fattura» scegli un verbale emesso. Si prepara una bozza per la quota nuova rispetto al SAL precedente, oppure per il netto del certificato di pagamento. Controlla la bozza prima dell’emissione; un SAL già fatturato non va fatturato nuovamente.")}</p>
      </div>
    </DialogContent>
  </Dialog>;
}

export function FattureIncassiElenco({ documents, loading, error, onRetry, onDownload, actions, piano, documentUrl, canDownload, vistaIniziale, onCreaFattura }: FattureIncassiDati & {piano: ContestoIncassiUnificati;
  /** Tabella (di serie, 07/12/2026) o schede; senza, vale l'ultima scelta di chi guarda. */
  vistaIniziale?: 'tabella' | 'schede'}) {
  const t = useT();
  const [vista,setVistaStato] = useState<'tabella'|'schede'>(() => vistaIniziale ?? leggiVista());
  const setVista = (v: 'tabella'|'schede') => { setVistaStato(v); try { localStorage.setItem(CHIAVE_VISTA, v); } catch { /* senza memoria resta per questa pagina */ } };
  const scheda = (v: VoceIncasso) => v.rata ? piano.renderRata(v.rata,v.documento ? <DettaglioFatturaIncasso documentUrl={documentUrl} canDownload={canDownload} documento={v.documento} onDownload={onDownload} rataIncassata={v.rata.is_paid}/> : undefined) : <li key={v.key} className="income-unlinked-row"><p className="mb-2 text-xs text-muted-foreground">{t("Documento senza rata collegata")}</p><DettaglioFatturaIncasso documentUrl={documentUrl} canDownload={canDownload} documento={v.documento!} onDownload={onDownload}/></li>;
  const [search,setSearch] = useState('');
  const [filter,setFilter] = useState('attive');
  const [kind,setKind] = useState('tutti');
  const all = vociIncassi(piano.rate,documents);
  const stats = riepilogoFattureCommessa(documents);
  const incassatoEffettivo = stats.incassato == null ? null : piano.incassatoEffettivo ?? piano.incassatoPiano;
  const scarto = scartoDocumenti(stats);
  const suRate = incassatoEffettivo != null && pianoQuadrato(stats, incassatoEffettivo);
  const residuoPiano = piano.daIncassareEffettivo ?? piano.daIncassarePiano;
  const residuoVisibile = stats.residuo == null ? null : Math.max(residuoPiano, stats.residuo);
  const residuoContratto = incassatoEffettivo == null ? null : Math.max(0, Math.round((piano.totalePiano-incassatoEffettivo)*100)/100);
  const fattureOltrePiano = stats.residuo != null && residuoContratto != null && stats.residuo > residuoContratto + 0.005;
  const fatturatoOltreContratto = stats.fatturato == null ? 0 : Math.max(0, Math.round((stats.fatturato-piano.totalePiano)*100)/100);
  const incassatoOltreContratto = incassatoEffettivo == null ? 0 : Math.max(0, Math.round((incassatoEffettivo-piano.totalePiano)*100)/100);
  const importoVisibile = (v: number | null) => v == null ? t("Da verificare") : formatCurrency(v);
  const matchState = (v:VoceIncasso,key:string) => key==='tutte' || key==='attive' && voceAttiva(v) || key==='aperte' && ['Da incassare','Parziale'].includes(statoVoceIncasso(v)) || key==='incassate' && statoVoceIncasso(v)==='Incassata' || key==='annullate' && !voceAttiva(v);
  const counts = Object.fromEntries(['attive','aperte','incassate','annullate','tutte'].map(k=>[k,all.filter(v=>matchState(v,k)).length]));
  const shown = all.filter(v=>{
    const d=v.documento;
    const matchKind=kind==='tutti' || kind==='senza_fattura' && !!v.rata && !v.rata.documento_fiscale_id && !d || kind==='senza_rata' && !v.rata && !!d && isTipoVendita(d.tipo) && !isNotaCredito(d.tipo) || kind==='fatture' && ((!!d && isTipoVendita(d.tipo) && !isNotaCredito(d.tipo)) || !!v.rata?.documento_fiscale_id) || kind==='altri' && !!d && (!isTipoVendita(d.tipo) || isNotaCredito(d.tipo));
    return matchState(v,filter) && matchKind && `${v.rata?.label ?? ''} ${d?.numero ?? v.rata?.fattura?.numero ?? ''} ${dataIt(d?.data_emissione)} ${d?.data_emissione ?? ''} ${statoVoceIncasso(v)}`.toLocaleLowerCase('it').includes(search.trim().toLocaleLowerCase('it'));
  });
  const rounding=stats.incassato == null ? 0 : Math.round((piano.incassatoPiano-stats.incassato)*100)/100;
  const arrotondamento = Math.abs(rounding)===0.01 && piano.rate.every(r=>r.is_paid && r.documento_fiscale_id);
  // Con un filtro acceso l'elenco è più corto dei totali: solo allora serve dirlo.
  const filtrato = shown.length < counts.attive || filter==='aperte' || filter==='incassate';
  const conteggio = <p role="status" className="text-xs text-muted-foreground">{t("{n} di {totale} voci · ogni fattura è mostrata una sola volta", { n: shown.length, totale: all.length })}</p>;
  // In tabella i comandi stanno sulla riga di «Colonne»: una riga sola.
  // «Attive» e «Tutte» uguali sono lo stesso filtro scritto due volte: resta «Tutte».
  const attiveUguali = counts.attive === counts.tutte;
  const scelto = attiveUguali && filter === 'attive' ? 'tutte' : filter;
  const comandi = <>
    <CercaSezione valore={search} onCambia={setSearch} etichetta={t("Cerca rata o fattura")} suggerimento={t("Cerca rata, numero fattura o data…")} svuota={t("Cancella ricerca incassi")} />
    <FiltriSezione etichetta={t("Filtra rate e fatture")} scelto={scelto} onScegli={setFilter}
      voci={([['tutte','Tutte'],['attive','Attive'],['aperte','Da incassare'],['incassate','Incassate'],['annullate','Annullate e stornate']] as const)
        .filter(([k])=>k==='attive' ? !attiveUguali : k==='tutte' || k===scelto || counts[k]>0).map(([k,label])=>({ valore: k, nome: t(label), n: counts[k], daFare: k==='aperte' }))} />
    <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
      <OfficeSelect label={t("Mostra rate e documenti")} value={kind} onValueChange={setKind} className="income-document-kind" options={[{value:'tutti',label:t("Rate e documenti")},{value:'senza_fattura',label:t("Rate senza fattura")},{value:'senza_rata',label:t("Fatture senza rata")},{value:'fatture',label:t("Con fattura")},{value:'altri',label:t("Altri documenti e note di credito")}]}/>
      <FiltriSezione modi etichetta={t("Come mostrare rate e fatture")} scelto={vista} onScegli={setVista} voci={[{ valore: 'tabella', nome: t("Tabella") },{ valore: 'schede', nome: t("Schede") }]} />
    </div>
  </>;
  return <section aria-label={t("Fatture e incassi della commessa")} className="income-unified space-y-3 rounded-2xl border bg-card p-3 sm:px-4 sm:pb-4">
    <TestataSezione dettoSopra icona={<FileText />} titolo={t("Fatture e incassi")}
      azioni={<><ComeCollegare />{piano.comandiBanca}{typeof actions === 'function' ? actions() : actions}</>} />
    <p className="sr-only">{t("Rate, fatture anche senza rata e tutti i relativi incassi. Importi IVA inclusa.")}</p>
    {loading ? <Skeleton className="h-40" /> : error ? <div role="alert" className="rounded-lg border p-3 text-sm">{t("Fatture e incassi non disponibili: riprova prima di gestire i collegamenti.")}<Button variant="outline" size="sm" onClick={onRetry}>{t("Riprova fatture")}</Button></div> : <>
      <NumeriSezione etichetta={t("Riepilogo fatture e incassi")} voci={[
        { nome: t("Contratto"), valore: formatCurrency(piano.totalePiano), nota: piano.composizioneContratto, spiega: piano.composizioneContratto ? undefined : t("Totale del piano cliente") },
        { nome: t("Fatturato emesso"), valore: importoVisibile(stats.fatturato), spiega: t("Al netto delle note di credito") },
        { nome: suRate ? t("Incassato da piano rate") : t("Incassato"), valore: importoVisibile(incassatoEffettivo),
          ...(incassatoEffettivo !== stats.incassato ? { nota: t("Sulle fatture: {importo}", { importo: importoVisibile(stats.incassato) }) } : { spiega: t("Incassi effettivamente registrati") }) },
        { nome: fattureOltrePiano ? t("Da incassare") : t("Da incassare sul piano"), valore: importoVisibile(residuoVisibile), daFare: residuoVisibile != null && residuoVisibile > 0,
          [stats.residuo != null ? "nota" : "spiega"]: `${fattureOltrePiano ? t("Dal contratto: {importo}", { importo: importoVisibile(residuoContratto) }) + " · " : ""}${t("Su fatture emesse: {importo}", { importo: importoVisibile(stats.residuo) })}` },
      ]} />
      {!!scarto && <p role="alert" className="text-sm font-semibold text-orange-800 dark:text-orange-300">{t("Scarto di {importo} tra fatturato netto e somma di incassi documentali e residui. Verifica gli storni e i bonifici prima di confermare la cassa.", {importo:formatCurrency(scarto)})}</p>}
      {(fatturatoOltreContratto>0 || incassatoOltreContratto>0 || (stats.residuo != null && stats.residuo>residuoPiano+0.005)) && <section aria-label={t("Fatture e incassi aggiuntivi")} className="rounded-xl border px-3 py-2 text-sm"><div className="flex flex-wrap gap-x-6 gap-y-2">{fatturatoOltreContratto>0 && <p>{t("Fatturato oltre il contratto:")} <strong>{formatCurrency(fatturatoOltreContratto)}</strong></p>}{incassatoOltreContratto>0 && <p>{t("Incassato oltre il contratto:")} <strong>{formatCurrency(incassatoOltreContratto)}</strong></p>}{stats.residuo != null && <p>{t("Residuo delle fatture emesse:")} <strong>{formatCurrency(stats.residuo)}</strong></p>}</div><p className="mt-1 text-xs text-muted-foreground">{t("Il contratto comprende i lavori extra approvati. Le fatture aggiuntive restano visibili e incassabili anche senza una rata collegata.")}</p></section>}
      {!(vista === 'tabella' && shown.length) && <BarraSezione>{comandi}</BarraSezione>}
      {!shown.length ? <EmptyRow action={<Button variant="link" size="sm" onClick={()=>{setFilter('tutte');setKind('tutti');setSearch('');}}>{t("Mostra tutte le voci")}</Button>}>{t("Nessuna voce corrisponde ai filtri.")}</EmptyRow>
        : vista === 'tabella' ? <TabellaIncassi onCreaFattura={onCreaFattura} barra={comandi} voci={shown} importoRata={piano.importoRata ?? (r => r.amount)} scheda={scheda} urlDocumento={d => documentUrl?.(d) ?? urlDocumentoIncasso(d)} tipoDocumento={d => tipiDocumento[d.tipo] ? t(tipiDocumento[d.tipo]) : d.tipo} />
        : <ul aria-label={t("Rate e fatture del cliente")} className="income-unified-list">{shown.map(scheda)}</ul>}
      {conteggio}
      {piano.notePiano}
      {(filtrato || arrotondamento) && <p className="income-documents-footnote">{filtrato && t("I totali restano riferiti all’intera commessa.")}{arrotondamento && ` ${t("Il piano comprende {importo} di arrotondamento rispetto agli incassi sulle fatture.", { importo: formatCurrency(Math.abs(rounding)) })}`}</p>}
    </>}
  </section>;
}
