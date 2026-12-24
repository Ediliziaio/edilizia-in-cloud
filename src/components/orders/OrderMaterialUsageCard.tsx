import { useContext, useMemo, useState } from 'react';
import { PackageCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ContatoriFiltro } from '@/components/orders/ContatoriFiltro';
import { DescrizioneVista } from "@/components/orders/SezioneCommessa";
import { RiquadroCommessa, StatoPill, TabellaCommessa, type ColonnaTabella } from '@/components/orders/TabellaCommessa';
import { formatCurrency } from '@/lib/formatters';
import { useAuth } from '@/contexts/AuthContext';
import { useOrderMaterialUsage } from '@/hooks/useOrderMaterialUsage';
import { intlCampo, useT } from '@/lib/campo/lingua/LinguaCampo';

type Riga = NonNullable<ReturnType<typeof useOrderMaterialUsage>['data']>['rows'][number];
type Filtro = 'verifica' | 'residuo' | 'reso';

const FILTRI: Record<Filtro, (r: Riga) => boolean> = {
  verifica: r => r.review,
  residuo: r => r.remaining !== 0,
  reso: r => r.returned !== 0,
};
/** Prima quello che chiede uno sguardo. */
const peso = (r: Riga) => (r.review ? 0 : r.remaining !== 0 ? 1 : 2);
const quantita = (n: number, unita: string | null | undefined) =>
  n === 0 ? '—' : `${n.toLocaleString(intlCampo(), { maximumFractionDigits: 3, useGrouping: true })}${unita ? ` ${unita}` : ''}`;

export function OrderMaterialUsageCard({ orderId, showCosts }: { orderId: string; showCosts: boolean }) {
  const tr = useT();
  const descrizioneVista = useContext(DescrizioneVista);
  const { effectiveCompany } = useAuth();
  const query = useOrderMaterialUsage(effectiveCompany?.id, orderId);
  const [expanded, setExpanded] = useState(false);
  const [filtro, setFiltro] = useState<Filtro | null>(null);
  const data = query.data;
  const rows = useMemo(() => [...(data?.rows ?? [])].sort((a, b) => peso(a) - peso(b)), [data?.rows]);

  const icona = <PackageCheck aria-hidden />;
  if (query.isLoading || query.isError) {
    return <RiquadroCommessa icona={icona} titolo={tr("Materiali in cantiere")}>
      {query.isLoading ? <p role="status" className="text-sm text-muted-foreground">{tr("Verifico consegne e rapportini…")}</p>
        : <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">{tr("Non riesco a leggere i consumi.")}
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>{tr("Riprova")}</Button></div>}
    </RiquadroCommessa>;
  }

  const valori = rows.filter(r => !r.review && r.estimatedUsedValue != null);
  const totaleUsato = valori.reduce((t, r) => t + (r.estimatedUsedValue ?? 0), 0);
  const filtrate = filtro ? rows.filter(FILTRI[filtro]) : rows;
  const visibili = filtro || expanded ? filtrate : filtrate.slice(0, 6);
  const conta = (f: Filtro) => rows.filter(FILTRI[f]).length;

  const colonne: ColonnaTabella<Riga>[] = [
    { titolo: tr("Articolo"), principale: true, cella: r => <span className="commessa-nome-lungo font-medium">{r.name}{r.review && <> <StatoPill tono="ambra">{tr("Da verificare")}</StatoPill></>}</span> },
    { titolo: tr("Consegnato"), destra: true, cella: r => quantita(r.delivered, r.unit) },
    { titolo: tr("Usato"), destra: true, soloSePiena: true, cella: r => quantita(r.used, r.unit) },
    { titolo: tr("Reso"), destra: true, soloSePiena: true, cella: r => quantita(r.returned, r.unit) },
    { titolo: tr("Residuo"), destra: true, cella: r => <span className={r.remaining !== 0 ? 'font-medium' : undefined}>{quantita(r.remaining, r.unit)}</span> },
    ...(showCosts ? [{ titolo: tr("Valore usato"), destra: true, soloSePiena: true, cella: (r: Riga) => (r.estimatedUsedValue && !r.review ? `≈ ${formatCurrency(r.estimatedUsedValue)}` : '—') }] : []),
  ];

  return <RiquadroCommessa icona={icona} titolo={tr("Materiali in cantiere")} conteggio={rows.length}
    riassunto={showCosts && totaleUsato > 0 ? tr("≈ {importo} usati", { importo: formatCurrency(totaleUsato) }) : descrizioneVista}
    numeri={rows.length > 0 ? <ContatoriFiltro etichetta={tr("Filtra i materiali")} totale={rows.length} attivo={filtro} onScegli={c => setFiltro(c as Filtro | null)} voci={[
      { chiave: 'verifica', etichetta: tr("Da verificare"), valore: conta('verifica'), avviso: true },
      { chiave: 'residuo', etichetta: tr("Con residuo"), valore: conta('residuo') },
      { chiave: 'reso', etichetta: tr("Con reso"), valore: conta('reso') },
    ]} /> : undefined}>
    <div className="space-y-3">
      {data?.unlinked ? <p className="text-xs font-semibold text-orange-800 dark:text-orange-300">{tr(data.unlinked === 1 ? "{n} voce nei rapportini non collegata a un articolo di magazzino: esclusa dal conteggio." : "{n} voci nei rapportini non collegate a un articolo di magazzino: escluse dal conteggio.", { n: data.unlinked })}</p> : null}
      {!rows.length ? <p className="commessa-empty text-sm text-muted-foreground">{tr("Nessun materiale tracciato per questa commessa.")}</p>
        : <TabellaCommessa etichetta={tr("Materiali in cantiere")} colonne={colonne} righe={visibili} chiave={r => r.id} />}
      {!filtro && rows.length > 6 && <Button variant="outline" size="sm" onClick={() => setExpanded(!expanded)}>{expanded ? tr("Mostra meno") : tr("Tutti gli articoli ({n})", { n: rows.length })}</Button>}
      {rows.length > 0 && <p className="text-xs text-muted-foreground max-sm:hidden">
        {tr("Usato = rapportini approvati. Il residuo è da verificare in cantiere, non è una giacenza certificata.")}
        {showCosts ? tr(" Valori indicativi al costo medio delle consegne: non aggiungono costi agli OdA.") : ''}
      </p>}
    </div>
  </RiquadroCommessa>;
}
