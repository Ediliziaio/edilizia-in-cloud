import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatCurrency } from '@/lib/formatters';
import { dettaglioRisorse, numeroCosto, risorsaVuota, soldi, type RisorsaCosto, type VoceAnalisi } from '@/lib/preventivi/analisiCosti';
import { moltiplicatoreProgressivo } from '@/lib/preventivi/progressioneVoce';

/** Un costo aggregato esplicito, alternativo alla composizione dettagliata. */
export default function CostoDirettoSilvio({ voce, superata, onSave, onClose }: {
  voce: VoceAnalisi; superata: boolean; onSave: (risorse: RisorsaCosto[]) => Promise<void>; onClose: () => void;
}) {
  const perUnita = !!voce.unita.trim() && voce.unita.trim() !== '%' && voce.quantita !== null && voce.quantita > 0 && voce.basePrezzo !== 'corpo';
  const [base, setBase] = useState<'unitaria' | 'totale'>(perUnita ? 'unitaria' : 'totale');
  const [valore, setValore] = useState(() => {
    if (voce.costoUnitario === null) return '';
    const fattore = moltiplicatoreProgressivo(voce.quantita,voce.basePrezzo,voce.detrazione);
    return perUnita ? String(voce.costoUnitario) : fattore === null ? '' : String(voce.costoUnitario * fattore);
  });
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [seed] = useState(() => risorsaVuota('altro'));
  const prezzo = numeroCosto(valore);
  const risorsa: RisorsaCosto = { ...seed, nome: 'Costo interno complessivo', base, unita: base === 'unitaria' ? voce.unita : 'corpo',
    quantita: '1', fattore: '1', prezzo: valore, fonte: 'Costo inserito manualmente dall’utente' };
  const totale = prezzo === null ? null : soldi(dettaglioRisorse([risorsa], voce.quantita).costo);
  async function save() {
    if (busy || superata || prezzo === null) return;
    setBusy(true);setError('');
    try { await onSave([risorsa]); } catch (e) { setError(e instanceof Error ? e.message : 'Costo non salvato.'); } finally { setBusy(false); }
  }
  return <section aria-label="Inserisci costo interno" className="space-y-3 rounded-xl border border-blue-100 bg-slate-50 p-3">
    <div><h4 className="text-sm font-semibold">{voce.descrizione.split('\n')[0]}</h4><p className="mt-1 text-xs text-slate-600">Inserisci il costo dell’impresa, al netto IVA. Il prezzo di vendita resta invariato.</p></div>
    <fieldset disabled={busy || superata} className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-xs text-slate-600">Costo interno €<Input aria-label="Costo interno della lavorazione" inputMode="decimal" maxLength={32} className="h-9 w-36 bg-white" value={valore} onChange={e => setValore(e.target.value)} autoFocus /></label>
      <label className="grid gap-1 text-xs text-slate-600">Applica il costo<UniformSelect aria-label="Base del costo interno" className="h-9 rounded-md border bg-white px-2 text-sm" value={base} onChange={e => { setBase(e.target.value as typeof base);setValore(''); }}>
        {perUnita && <option value="unitaria">A ogni {voce.unita}</option>}<option value="totale">All’intera lavorazione</option>
      </UniformSelect></label>
      <p className="pb-2 text-xs text-slate-600">Costo totale <strong className="tabular-nums text-slate-900">{totale === null ? '—' : formatCurrency(totale)}</strong></p>
    </fieldset>
    {valore.trim() && prezzo === null && <p role="alert" className="text-xs text-red-700">Inserisci un costo valido, anche zero.</p>}
    {superata && <p role="alert" className="text-xs text-amber-800">I dati sono cambiati. Riapri la lavorazione prima di salvare.</p>}
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    <div className="flex justify-end gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={onClose}>Annulla</Button><Button size="sm" disabled={busy || superata || prezzo === null} onClick={() => void save()}>{busy ? 'Salvataggio…' : 'Salva costo'}</Button></div>
  </section>;
}
