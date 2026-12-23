import { useState } from 'react';
import { CheckCheck, X } from 'lucide-react';
import { formatCurrency } from '@/lib/formatters';
import { useT } from '@/lib/campo/lingua/LinguaCampo';
import type { ChatDocument } from '@/lib/preventivi/quoteChatDocument';
import { applyQuoteMissingAnswer, nomeBreveVoce, quoteMissingData, quoteMissingFieldLabel, unitaVisibile, type QuoteMissingDatum } from '@/lib/preventivi/quoteMissingData';
import { confermaPrezziIndicativi, prezzoIndicativo } from '@/lib/preventivi/riepilogoVociSilvio';

/** Un dato alla volta, con una domanda corta. Prima quello che manca davvero, poi i prezzi indicativi: si confermano o si correggono, anche tutti insieme. */
export function QuoteMissingDataPanel({ document, native = false, disabled, skipped, onSkip, onApply, onClose }: { document: ChatDocument; native?: boolean; disabled: boolean; skipped: string[]; onSkip: (target: QuoteMissingDatum) => void; onApply: (next: ChatDocument, notice: string) => void; onClose: () => void }) {
  const t = useT();
  const missing = quoteMissingData(document, native);
  const lines = new Map(document.lines.map(line => [line.id, line]));
  const indicativo = (item?: QuoteMissingDatum) => { const line = item?.field === 'price' ? lines.get(item.lineId) : undefined; return line && prezzoIndicativo(line) ? line : undefined; };
  const aperti = missing.filter(item => !item.deferred && !skipped.includes(item.key));
  const daConfermare = aperti.filter(item => indicativo(item)), mancano = aperti.filter(item => !indicativo(item));
  const targets = [...mancano, ...daConfermare];
  const [selected, setSelected] = useState<QuoteMissingDatum | null>(null);
  const target = selected && targets.find(item => item.key === selected.key) || targets[0];
  // Nullo finché nessuno scrive: così il campo mostra il prezzo indicativo della voce attuale.
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState('');
  const stale = !!selected && selected.revision !== document.revision;
  const line = indicativo(target);
  const value = answer ?? (line ? String(line.price).replace('.', ',') : '');
  // «2 di 4»: quanti ce n'erano all'apertura, contando a parte i dati che mancano e i prezzi da confermare.
  const [partenza] = useState({ mancano: mancano.length, daConfermare: daConfermare.length });
  const restano = line ? daConfermare.length : mancano.length, totale = Math.max(line ? partenza.daConfermare : partenza.mancano, restano);
  const domanda = (item: QuoteMissingDatum) => {
    const unita = unitaVisibile(lines.get(item.lineId)?.unit ?? '');
    const testo = item.field === 'quantity' ? /^(?:m[²³]?|ml|kg|pz)$/.test(unita) ? t("Quanti {unita}?", { unita }) : t("Che quantità?")
      : item.field === 'unit' ? t("Quale unità di misura?") : item.field === 'specification' ? t("Quale specifica?") : indicativo(item) ? t("Confermi il prezzo?") : t("Che prezzo?");
    const { sigla } = nomeBreveVoce(item.title);
    return sigla ? `${sigla} · ${testo}` : testo;
  };
  const azzera = () => { setSelected(null); setAnswer(null); setError(''); };
  const intervallo = line?.pricing?.low != null && line.pricing.high != null ? ` · ${t("da {minimo} a {massimo}", { minimo: formatCurrency(line.pricing.low), massimo: formatCurrency(line.pricing.high) })}` : '';
  const conferma = () => {
    try {
      if (stale) throw new Error('Il computo è cambiato. Riseleziona il dato da completare.');
      const uguale = line && Number(value.trim().replace(',', '.')) === line.price;
      const next = uguale ? confermaPrezziIndicativi(document, [line.id]) : applyQuoteMissingAnswer(document, selected ?? target, value, native);
      onApply(next, `Voce ${target.row}, ${nomeBreveVoce(target.title).sigla ?? target.title}: ${quoteMissingFieldLabel[target.field]}: ${value.trim()}.`);
      azzera();
    } catch (e) { setError((e as Error).message); }
  };
  // Prima la domanda in corso; i prezzi da confermare insieme stanno davanti solo quando si è arrivati lì.
  const tutti = daConfermare.length > 1 && <div className="quote-mancanti-tutti">
    <p>{t("{n} prezzi sono indicativi. Se ti vanno bene, confermali insieme: potrai sempre cambiarli.", { n: daConfermare.length })}</p>
    <button type="button" disabled={disabled} onClick={() => { onApply(confermaPrezziIndicativi(document, daConfermare.map(item => item.lineId)), `Confermo i ${daConfermare.length} prezzi indicativi così come sono.`); azzera(); }}>
      <CheckCheck size={16} aria-hidden="true" />{t("Conferma tutti i prezzi ({n})", { n: daConfermare.length })}</button>
  </div>;
  return <section className="quote-mancanti" aria-label="Completa i dati mancanti">
    <header><strong>{missing.length ? t("Da completare") : t("Dati completi")}</strong>{target && <span>{t("{n} di {totale}", { n: totale - restano + 1, totale })}</span>}
      <button type="button" className="quote-mancanti-chiudi" aria-label={t("Chiudi")} title={t("Chiudi")} onClick={onClose}><X size={16} aria-hidden="true" /></button></header>
    {line && tutti}
    {!target ? <p>{missing.length ? t("I dati rimasti sono rinviati. Puoi scriverli nelle voci quando li conosci.") : t("Quantità, unità, specifiche e prezzi ci sono tutti.")}</p> : <form onSubmit={event => { event.preventDefault(); conferma(); }}>
      <label htmlFor="quote-missing-answer"><b>{domanda(target)}</b> <span>{nomeBreveVoce(target.title).resto}</span></label>
      {line && <small>{t("Prezzo indicativo: {prezzo}", { prezzo: formatCurrency(line.price) })}{intervallo}</small>}
      <div className="quote-mancanti-risposta">
        <input id="quote-missing-answer" value={value} disabled={disabled || stale} inputMode={target.field === 'quantity' || target.field === 'price' ? 'decimal' : 'text'} onFocus={() => setSelected(target)} onChange={event => { setSelected(target); setAnswer(event.target.value); }} />
        <button type="submit" data-primario disabled={disabled || stale || !value.trim()}>{t("Conferma")}</button>
        <button type="button" disabled={disabled} onClick={() => { onSkip(target); azzera(); }}>{t("Salta")}</button>
      </div>
      {stale && <button type="button" onClick={azzera}>{t("Riparti dai dati attuali")}</button>}
      {error && <p role="alert">{error}</p>}
      {targets.length > 1 && <details><summary>{t("Altri dati")} · {targets.length - 1}</summary>
        <ul>{targets.filter(item => item.key !== target.key).map(item => <li key={item.key}><button type="button" disabled={disabled} onClick={() => { setSelected(item); setAnswer(null); setError(''); }}><b>{domanda(item)}</b><span>{nomeBreveVoce(item.title).resto}</span></button></li>)}</ul></details>}
    </form>}
    {!line && tutti}
  </section>;
}
