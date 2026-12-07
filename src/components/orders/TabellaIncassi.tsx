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
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { TabellaCommessa } from './TabellaCommessa';
import { formatCurrency } from '@/lib/formatters';
import { rigaIncasso, ORDINE_STATO_INCASSO, type RigaIncasso, type StatoRigaIncasso } from '@/lib/orders/rigaIncasso';
import type { VoceIncasso } from '@/lib/orders/elencoIncassi';
import type { FatturaCommessa } from '@/lib/orders/fattureCommessa';
import type { Installment } from '@/lib/orderUtils';
import { useT } from '@/lib/campo/lingua/LinguaCampo';

const dataIt = (v: string | null) => (v ? v.split('-').reverse().join('/') : '—');
const CLASSE_STATO: Record<StatoRigaIncasso, string> = {
  incassata: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  parziale: 'bg-sky-50 text-sky-800 ring-sky-200',
  scaduta: 'bg-red-50 text-red-800 ring-red-200',
  da_incassare: 'bg-amber-50 text-amber-800 ring-amber-200',
  altro: 'bg-muted text-muted-foreground ring-border',
};
const oggiIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function TabellaIncassi({ voci, importoRata, scheda, urlDocumento, tipoDocumento }: {
  voci: VoceIncasso[];
  importoRata: (rata: Installment) => number;
  /** La scheda completa della voce, con i suoi comandi: si apre dalla riga. */
  scheda: (voce: VoceIncasso) => ReactNode;
  urlDocumento: (d: FatturaCommessa) => string;
  tipoDocumento: (d: FatturaCommessa) => string;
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
  const soldi = (n: number | null) => (n == null ? '—' : formatCurrency(n));

  return <>
    <TabellaCommessa nome="incassi" ordinamentoIniziale={{ chiave: 'data_fattura', crescente: false }}
      etichetta={t('Rate e fatture del cliente')} righe={righe} chiave={(r) => r.voce.key}
      onRiga={(r) => setAperta(r.voce.key)}
      colonne={[
        { titolo: t('Data fattura'), chiave: 'data_fattura', valore: (r) => r.dataFattura,
          cella: (r) => <span className="whitespace-nowrap tabular-nums">{dataIt(r.dataFattura)}</span> },
        { titolo: t('Voce'), chiave: 'voce', principale: true, valore: nome,
          cella: (r) => <span className="font-medium">{nome(r)}{r.voce.rata && !r.voce.documento && !r.voce.rata.fattura && <span className="block text-xs font-normal text-muted-foreground">{t('Rata senza fattura')}</span>}</span> },
        { titolo: t('N. fattura'), chiave: 'numero', valore: (r) => r.numeroFattura,
          cella: (r) => r.voce.documento
            ? <Link to={urlDocumento(r.voce.documento)} className="whitespace-nowrap text-primary hover:underline">{r.numeroFattura || t('senza numero')}</Link>
            : r.voce.rata?.fattura ? <Link to={`/azienda/documenti/${r.voce.rata.fattura.id}/dettaglio`} className="whitespace-nowrap text-primary hover:underline">{r.numeroFattura ?? t('Fattura in bozza')}</Link>
              : <span className="text-muted-foreground">—</span> },
        { titolo: t('Stato'), chiave: 'stato', valore: (r) => ORDINE_STATO_INCASSO[r.stato],
          cella: (r) => <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${CLASSE_STATO[r.stato]}`}>{t(r.etichettaStato)}</span> },
        { titolo: t('Importo'), chiave: 'importo', destra: true, valore: (r) => r.importo, cella: (r) => soldi(r.importo) },
        { titolo: t('Incassato'), chiave: 'incassato', destra: true, soloComputer: true, valore: (r) => r.incassato,
          cella: (r) => (r.incassato ? soldi(r.incassato) : '—') },
        { titolo: t('Da incassare'), chiave: 'residuo', destra: true, valore: (r) => r.residuo,
          cella: (r) => <span className={r.residuo && r.residuo > 0 ? 'font-medium' : 'text-muted-foreground'}>{soldi(r.residuo)}</span> },
        { titolo: t('Scadenza'), chiave: 'scadenza', valore: (r) => r.scadenza,
          cella: (r) => <span className={`whitespace-nowrap tabular-nums ${r.stato === 'scaduta' ? 'font-medium text-red-700' : ''}`}>{dataIt(r.scadenza)}</span> },
        { titolo: t('Incassata il'), chiave: 'incassata_il', spenta: true, soloComputer: true, valore: (r) => r.incassatoIl,
          cella: (r) => <span className="whitespace-nowrap tabular-nums">{dataIt(r.incassatoIl)}</span> },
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
