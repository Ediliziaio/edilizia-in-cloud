/**
 * «Fatture e incassi» in colonna (07/12/2026, richiesta di Florin: «fai lo stesso anche nelle
 * pagine dei ricavi e incassi», come nei costi). Per prima la data della fattura, poi lo stato,
 * l'incassato e quanto resta; colonne a scelta e ordinamento col clic sulla testa.
 *
 * I comandi di ogni rata (segna incassata, date, collega fattura, registra incasso) restano
 * quelli della scheda: la riga la apre in una finestra, così niente è scritto due volte.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { TabellaCommessa, sommaColonna } from './TabellaCommessa';
import { formatCurrency } from '@/lib/formatters';
import { rigaIncasso, ORDINE_STATO_INCASSO, type RigaIncasso, type StatoRigaIncasso } from '@/lib/orders/rigaIncasso';
import type { VoceIncasso } from '@/lib/orders/elencoIncassi';
import type { FatturaCommessa } from '@/lib/orders/fattureCommessa';
import { statoFattura, type TonoFattura } from '@/lib/orders/statoFatturaCommessa';
import type { Installment } from '@/lib/orderUtils';
import { useT } from '@/lib/campo/lingua/LinguaCampo';

const dataIt = (v: string) => v.split('-').reverse().join('/');
/** Niente da dire: un trattino. */
const VUOTO = <span className="text-muted-foreground">—</span>;
const CLASSE_STATO: Record<StatoRigaIncasso, string> = {
  incassata: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  parziale: 'bg-sky-50 text-sky-800 ring-sky-200',
  scaduta: 'bg-red-50 text-red-800 ring-red-200',
  da_incassare: 'bg-orange-50 text-orange-800 ring-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:ring-orange-900',
  altro: 'bg-muted text-muted-foreground ring-border',
};
const CLASSE_FATTURA: Record<TonoFattura, string> = {
  verde: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  blu: 'bg-sky-50 text-sky-800 ring-sky-200',
  ambra: 'bg-orange-50 text-orange-800 ring-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:ring-orange-900',
  rosso: 'bg-red-50 text-red-800 ring-red-200',
  grigio: 'bg-background text-muted-foreground ring-border',
};
const oggiIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function TabellaIncassi({ voci, importoRata, scheda, urlDocumento, tipoDocumento, barra, vuoto, onCreaFattura }: {
  voci: VoceIncasso[];
  /** Ricerca e filtri, sulla stessa riga di «Colonne». */
  barra?: ReactNode;
  /** Cosa mostrare quando i filtri non trovano niente. */
  vuoto?: ReactNode;
  importoRata: (rata: Installment) => number;
  /** La scheda completa della voce, con i suoi comandi: si apre dalla riga. */
  scheda: (voce: VoceIncasso) => ReactNode;
  urlDocumento: (d: FatturaCommessa) => string;
  tipoDocumento: (d: FatturaCommessa) => string;
  /** «Crea fattura» sulla rata che non ne ha una. Senza, la rata resta col trattino. */
  onCreaFattura?: (rata: Installment) => void;
}) {
  const t = useT();
  const oggi = oggiIso();
  // Come la scheda: una rata a zero che non è il saldo non si mostra.
  const righe = useMemo(() => voci.map((v) => rigaIncasso(v, importoRata, oggi))
    .filter((r) => !r.voce.rata || r.voce.rata.type === 'balance' || (r.importo ?? 0) > 0), [voci, importoRata, oggi]);
  const [aperta, setAperta] = useState<string | null>(null);
  // La voce si rilegge a ogni giro: dopo un comando la finestra mostra lo stato nuovo.
  const voceAperta = aperta ? voci.find((v) => v.key === aperta) ?? null : null;
  const nome = (r: RigaIncasso) => r.voce.rata?.label
    ?? (r.voce.documento ? `${tipoDocumento(r.voce.documento)} ${r.voce.documento.numero || t('senza numero')}` : '—');
  // Una fattura divisa su più rate compare intera solo sulla prima: per le altre si cerca il documento per id.
  const perId = useMemo(() => new Map(voci.flatMap((v) => (v.documento ? [[v.documento.id, v.documento] as const] : []))), [voci]);
  const fatturaDi = (r: RigaIncasso) => {
    const collegata = r.voce.rata?.fattura;
    return statoFattura(r.voce.documento ?? (collegata ? perId.get(collegata.id) : undefined),
      collegata ?? (r.voce.rata?.documento_fiscale_id || r.voce.rata?.invoice_id ? { stato: null } : null));
  };
  const daFatturare = (r: RigaIncasso) => !!r.voce.rata && !r.voce.documento && !r.voce.rata.fattura && !r.voce.rata.documento_fiscale_id && !r.voce.rata.invoice_id;
  const soldi = (n: number | null) => (n == null ? VUOTO : formatCurrency(n));

  return <>
    <TabellaCommessa nome="incassi" ordinamentoIniziale={{ chiave: 'data_fattura', crescente: false }}
      etichetta={t('Rate e fatture del cliente')} righe={righe} chiave={(r) => r.voce.key}
      onRiga={(r) => setAperta(r.voce.key)} barra={barra} vuoto={vuoto}
      colonne={[
        { titolo: t('Data fattura'), chiave: 'data_fattura', valore: (r) => r.dataFattura,
          cella: (r) => r.dataFattura ? <span className="whitespace-nowrap tabular-nums">{dataIt(r.dataFattura)}</span> : VUOTO },
        { titolo: t('Voce'), chiave: 'voce', principale: true, valore: nome,
          // Senza rata la voce è il documento: il numero è già nella colonna accanto.
          cella: (r) => <span className="block font-medium sm:min-w-24">{!r.voce.rata && r.voce.documento?.numero ? tipoDocumento(r.voce.documento) : nome(r)}
            {r.rataIntera != null && <span className="block text-xs font-normal text-muted-foreground">{t('Rata di {importo}', { importo: formatCurrency(r.rataIntera) })}</span>}</span> },
        { titolo: t('N. fattura'), chiave: 'numero', valore: (r) => r.numeroFattura,
          cella: (r) => r.voce.documento
            ? <Link to={urlDocumento(r.voce.documento)} className="whitespace-nowrap text-primary hover:underline">{r.numeroFattura || t('senza numero')}</Link>
            : r.voce.rata?.fattura ? <Link to={`/azienda/documenti/${r.voce.rata.fattura.id}/dettaglio`} className="whitespace-nowrap text-primary hover:underline">{r.numeroFattura ?? t('Fattura in bozza')}</Link>
              : onCreaFattura && daFatturare(r)
                ? <button type="button" className="income-crea-fattura" onClick={() => onCreaFattura(r.voce.rata!)}><Plus className="h-3 w-3" aria-hidden />{t('Crea fattura')}</button>
                : VUOTO },
        // A che punto è la fattura e se i soldi sono entrati sono due cose diverse: due colonne (22/12/2026).
        { titolo: t('Stato fattura'), chiave: 'stato_fattura', valore: (r) => fatturaDi(r).ordine,
          cella: (r) => {
            const s = fatturaDi(r);
            return <span title={s.spiegazione ? t(s.spiegazione) : undefined} className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${CLASSE_FATTURA[s.tono]}`}>{t(s.etichetta)}</span>;
          } },
        { titolo: t('Incasso'), chiave: 'stato', valore: (r) => ORDINE_STATO_INCASSO[r.stato],
          // Bozze, scartate e annullate non hanno un incasso: lo stato è già quello della fattura.
          cella: (r) => r.stato === 'altro' && r.etichettaStato === fatturaDi(r).etichetta ? VUOTO
            : <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${CLASSE_STATO[r.stato]}`}>{t(r.etichettaStato)}</span> },
        { titolo: t('Importo'), chiave: 'importo', destra: true, valore: (r) => r.importo, cella: (r) => soldi(r.importo),
          totale: (v) => soldi(sommaColonna(v.filter((r) => r.stato !== 'altro'), (r) => r.importo)) },
        { titolo: t('Incassato'), chiave: 'incassato', destra: true, soloComputer: true, valore: (r) => r.incassato,
          cella: (r) => (r.incassato ? soldi(r.incassato) : VUOTO), totale: (v) => soldi(sommaColonna(v, (r) => r.incassato)) },
        { titolo: t('Da incassare'), chiave: 'residuo', destra: true, valore: (r) => r.residuo,
          cella: (r) => r.residuo == null ? VUOTO : <span className={r.residuo > 0 ? 'font-medium' : 'text-muted-foreground'}>{soldi(r.residuo)}</span>, totale: (v) => soldi(sommaColonna(v, (r) => r.residuo)) },
        { titolo: t('Scadenza'), chiave: 'scadenza', valore: (r) => r.scadenza,
          cella: (r) => r.scadenza ? <span className={`whitespace-nowrap tabular-nums ${r.stato === 'scaduta' ? 'font-medium text-red-700' : ''}`}>{dataIt(r.scadenza)}</span> : VUOTO },
        { titolo: t('Incassata il'), chiave: 'incassata_il', spenta: true, soloComputer: true, valore: (r) => r.incassatoIl,
          cella: (r) => r.incassatoIl ? <span className="whitespace-nowrap tabular-nums">{dataIt(r.incassatoIl)}</span> : VUOTO },
        { titolo: t('Azioni'), chiave: 'azioni', inFondo: true, destra: true, senzaEtichetta: true,
          cella: (r) => <Button type="button" variant="outline" size="sm" onClick={() => setAperta(r.voce.key)}>{t('Gestisci')}</Button> },
      ]} />
    <Dialog open={!!voceAperta} onOpenChange={(o) => { if (!o) setAperta(null); }}>
      <DialogContent className="max-w-2xl">
        {/* Il nome si legge già in testa alla scheda: il titolo resta per i lettori di schermo. */}
        <DialogHeader className="sr-only">
          <DialogTitle>{voceAperta ? nome(righe.find((r) => r.voce.key === voceAperta.key) ?? rigaIncasso(voceAperta, importoRata, oggi)) : ''}</DialogTitle>
          <DialogDescription>{t('Incassi, date e fattura di questa voce.')}</DialogDescription>
        </DialogHeader>
        {voceAperta && <ul className="income-unified-list">{scheda(voceAperta)}</ul>}
      </DialogContent>
    </Dialog>
  </>;
}
