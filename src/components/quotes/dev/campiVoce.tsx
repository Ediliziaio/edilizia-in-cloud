import type { useT } from '@/lib/campo/lingua/LinguaCampo';
import type { ChatLine } from '@/lib/preventivi/quoteChatDocument';
import { origineVoceComputo } from '@/lib/preventivi/riepilogoVociSilvio';
import type { EditableQuoteLine, QuoteLineActions } from './QuoteLineEditor';

/** «Dal tuo listino», «Dal tuo preventivo del…», «Stima da confermare»: le stesse parole nella tabella e nel riepilogo. */
export function origineVoce(t: ReturnType<typeof useT>, line: ChatLine) {
  const origine = origineVoceComputo(line);
  return origine && { tipo: origine.tipo, testo: origine.tipo === 'listino' ? t("Dal tuo listino") : origine.tipo === 'stima' ? t("Stima da confermare")
    : origine.data ? t("Dal tuo preventivo del {data}", { data: origine.data }) : t("Da un tuo preventivo") };
}

const numeric = (value: string) => {
  if (!value.trim()) return null;
  const n = Number(value); return Number.isFinite(n) && (n === 0 || n >= .01) && n <= 1_000_000 ? n : null;
};

/** I campi con cui si corregge una voce: gli stessi nella tabella «Voci» e nel riepilogo prima di applicare. */
export function quoteLineFields(t: ReturnType<typeof useT>, row: EditableQuoteLine, number: number, { onPatch, onReset }: QuoteLineActions) {
  return {
    description: <>
      <input aria-label={t("Titolo voce {n}", { n: number })} value={row.title} maxLength={200} onChange={e => onPatch(row.id, { title: e.target.value })} />
      <details><summary>{t("Descrizione")}</summary><textarea aria-label={t("Descrizione voce {n}", { n: number })} rows={3} maxLength={6000} value={row.description} onChange={e => onPatch(row.id, { description: e.target.value })} /></details>
    </>,
    quantity: <input aria-label={t("Quantità voce {n}", { n: number })} type="number" min="0" max="1000000" step="0.01" value={row.quantity ?? ''} placeholder={t("Da definire")} onChange={e => onPatch(row.id, { quantity: numeric(e.target.value) })} />,
    unit: <input key={row.unit} aria-label={t("Unità voce {n}", { n: number })} defaultValue={row.unit} maxLength={24}
      onBlur={e => { if (e.currentTarget.value !== row.unit) onPatch(row.id, { unit: e.currentTarget.value }); }}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />,
    price: <input aria-label={t("Prezzo voce {n}", { n: number })} type="number" min="0" max="1000000" step="0.01" value={row.price ?? ''} placeholder={t("Da definire")} onChange={e => onPatch(row.id, { price: numeric(e.target.value) })} />,
    included: <input aria-label={t("Includi voce {n}", { n: number })} type="checkbox" checked={row.included} disabled={!!row.issue} onChange={e => onPatch(row.id, { approved: e.target.checked })} />,
    reference: <>
      <small>{row.reference}</small>
      {row.originalDescription && <details><summary>{t("Testo originale del listino")}</summary><p>{row.originalDescription}</p></details>}
    </>,
    reset: <button type="button" className="chat-inline-reset" onClick={() => onReset(row.id)} aria-label={t("Ripristina voce {n}", { n: number })}>{t("Ripristina")}</button>,
  };
}
