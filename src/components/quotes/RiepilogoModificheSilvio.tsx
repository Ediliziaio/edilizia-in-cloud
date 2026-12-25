import { useRef, useState } from 'react';
import { ArrowRight, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatCurrency } from '@/lib/formatters';
import { intlCampo, useT } from '@/lib/campo/lingua/LinguaCampo';
import { chatDraftLineSelected, type ChatDocument } from '@/lib/preventivi/quoteChatDocument';
import { importoVoceComputo, sommaVociComputo, type ComputoLineMetadata, type TotaliComputo } from '@/lib/preventivi/riepilogoVociSilvio';
import type { WizardAiChange } from '@/lib/preventivi/wizardAiDraft';
import { origineVoce, quoteLineFields } from './dev/campiVoce';
import type { QuoteLineActions } from './dev/QuoteLineEditor';
import './RiepilogoModificheSilvio.css';

/** «668,8 m²», non «668.8 m²»: le quantità nella revisione all'italiana. */
const quantitaIt = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 3 });

type Gruppo = 'aggiunta' | 'modifica' | 'confermato' | 'esclusione';
const ORDINE: Gruppo[] = ['aggiunta', 'modifica', 'confermato', 'esclusione'];
const gruppoDi = (change: WizardAiChange): Gruppo => change.prezzoConfermato ? 'confermato' : change.kind;

type Props = {
  open: boolean;
  /** Computo dentro la chat grande: si salva il preventivo, non si torna a un editor aperto dietro. */
  inline: boolean;
  changes: WizardAiChange[]; pending: number; errori: string[];
  original: ChatDocument; document: ChatDocument; metadata?: Record<string, ComputoLineMetadata>;
  /** Il totale dell'editor prima e dopo; assente nei moduli che lo calcolano altrove. */
  totali?: { prima: TotaliComputo | null; dopo: TotaliComputo | null };
  chapters: Record<string, string>; chapterMaxLength: number; onChapter?: (id: string, value: string) => void;
  /** Le stesse correzioni della tabella «Voci»: scrivono nella bozza, non nel preventivo. */
  azioni: QuoteLineActions;
  applying: boolean; disabled: boolean; onBack: () => void; onConfirm: () => void;
};

/**
 * L'ultima occhiata prima di scrivere nel preventivo, in un pop-up largo (23/12/2026): una voce per riga,
 * com'era e com'è, e tutto si corregge lì. Prima era un elenco schiacciato sotto chat e voci.
 */
export function RiepilogoModificheSilvio({ open, inline, applying, disabled, onBack, onConfirm, ...dati }: Props) {
  const t = useT();
  const titolo = useRef<HTMLHeadingElement>(null);
  return <Dialog open={open} onOpenChange={aperto => { if (!aperto && !applying) onBack(); }}>
    <DialogContent struttura="scorrevole" ampiezza="spazio" className="silvio-riepilogo foglio-bianco" overlayClassName="bg-slate-900/30"
      onOpenAutoFocus={event => { event.preventDefault(); titolo.current?.focus({ preventScroll: true }); }}>
      <DialogHeader>
        <div>
          <DialogTitle ref={titolo} tabIndex={-1}>{inline ? t("Controlla il preventivo prima di salvarlo") : t("Controlla cosa cambia nel preventivo")}</DialogTitle>
          <DialogDescription>{t("Correggi qui quantità, prezzi e capitoli. Nulla cambia finché non confermi.")}</DialogDescription>
        </div>
        <Totale original={dati.original} document={dati.document} metadata={dati.metadata} totali={dati.totali} />
      </DialogHeader>
      <Righe {...dati} applying={applying} />
      <DialogFooter>
        <Button type="button" variant="outline" disabled={applying} onClick={onBack}>{t("Torna alla chat")}</Button>
        <Button type="button" disabled={disabled} onClick={onConfirm}>{applying ? inline ? t("Salvo…") : t("Applico…") : inline ? t("Salva preventivo") : t("Conferma e applica al preventivo")}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function Totale({ original, document, metadata, totali }: Pick<Props, 'original' | 'document' | 'metadata' | 'totali'>) {
  const t = useT();
  if (!totali) return null;
  const parziale = !totali.prima || !totali.dopo;
  const prima = parziale ? sommaVociComputo(original.lines, metadata).netto : totali.prima!.imponibile ?? 0;
  const dopo = parziale ? sommaVociComputo(document.lines, metadata).netto : totali.dopo!.imponibile ?? 0;
  const differenza = dopo - prima, uguale = Math.abs(differenza) < 0.005;
  return <div className="silvio-riepilogo-totale" aria-live="polite">
    <span>{parziale ? t("Totale parziale") : t("Totale netto")}</span>
    {!uguale && <><s>{formatCurrency(prima)}</s><ArrowRight size={16} aria-hidden="true" /></>}
    <strong>{formatCurrency(dopo)}</strong>
    <em>{uguale ? t("Il totale non cambia") : conSegno(differenza)}</em>
  </div>;
}
const conSegno = (n: number) => `${n > 0 ? '+' : '−'}${formatCurrency(Math.abs(n))}`;

function Righe({ changes, pending, errori, original, document, metadata, chapters, chapterMaxLength, onChapter, azioni, applying }: Omit<Props, 'open' | 'inline' | 'disabled' | 'onBack' | 'onConfirm'>) {
  const t = useT();
  // Mentre si scrive una voce può tornare uguale a prima, o restare a metà: la riga non sparisce e non cambia posto.
  const [viste, setViste] = useState(changes);
  const nuove = changes.filter(change => !viste.some(vista => vista.id === change.id));
  if (nuove.length) setViste([...viste, ...nuove]);

  const attuali = new Map(changes.map(change => [change.id, change]));
  const prima = new Map(original.lines.map(line => [line.id, line]));
  const dopo = new Map(document.lines.map(line => [line.id, line]));
  const numeri = new Map(document.lines.map((line, index) => [line.id, index + 1]));
  const testo = (value: number | null, formato: (n: number) => string) => value == null || !Number.isFinite(value) ? t("da definire") : formato(value);
  const nomi: Record<Gruppo, string> = { aggiunta: t("Nuove proposte"), modifica: t("Modifiche"), confermato: t("Prezzi confermati"), esclusione: t("Esclusioni") };

  const riga = (vista: WizardAiChange) => {
    const change = attuali.get(vista.id) ?? vista;
    const line = dopo.get(vista.id), vecchia = prima.get(vista.id);
    const numero = numeri.get(vista.id) ?? viste.indexOf(vista) + 1;
    const sostituita = !!line?.supersededBy?.length;
    const esclusa = line ? sostituita || !chatDraftLineSelected(line) : change.kind === 'esclusione';
    // Chi corregge una riga qui la vuole nel preventivo: svuotare un campo per riscriverlo non deve toglierla.
    const campi = line && !esclusa ? quoteLineFields(t, { ...line, issue: null, reference: '' }, numero, { ...azioni, onPatch: (id, patch) => azioni.onPatch(id, { approved: true, ...patch }) }) : null;
    const importoPrima = vecchia ? importoVoceComputo(vecchia, metadata?.[vista.id]) : null;
    const importoDopo = esclusa ? null : line ? importoVoceComputo(line, metadata?.[vista.id]) : null;
    const differenza = (importoDopo ?? 0) - (importoPrima ?? 0);
    const { before, after } = change;
    const origine = line && !esclusa ? origineVoce(t, line) : null;
    return <tr key={vista.id} data-esclusa={esclusa || undefined}>
      <td className="silvio-rm-numero">{numero}</td>
      <td className="silvio-rm-nome"><strong>{line?.title ?? change.title}</strong>{metadata?.[vista.id]?.detrazione && <small>{t("Detrazione")}</small>}{change.nota && <small>{change.nota}</small>}{origine && <small className="silvio-rm-origine" data-origine={origine.tipo}>{origine.testo}</small>}</td>
      <td className="silvio-rm-capitolo" data-label={t("Capitolo")}>{onChapter && !esclusa
        ? <input aria-label={t("Capitolo di {voce}", { voce: change.title })} maxLength={chapterMaxLength} value={chapters[vista.id] ?? change.chapter} onChange={event => onChapter(vista.id, event.target.value)} />
        : change.chapter}</td>
      <td className="silvio-rm-prima" data-label={t("Prima")}>{before ? `${testo(before.quantity, quantitaIt)} ${before.unit} × ${testo(before.price, formatCurrency)}` : '—'}</td>
      <td className="silvio-rm-quantita" data-label={t("Quantità")}>{campi?.quantity ?? (after ? testo(after.quantity, quantitaIt) : '—')}</td>
      <td className="silvio-rm-unita" data-label={t("U.M.")}>{campi?.unit ?? after?.unit ?? '—'}</td>
      <td className="silvio-rm-prezzo" data-label={t("Prezzo unit. €")}>{campi?.price ?? (after ? testo(after.price, formatCurrency) : '—')}</td>
      <td className="silvio-rm-importo" data-label={t("Importo netto")}>{importoDopo == null ? '—' : formatCurrency(importoDopo)}</td>
      <td className="silvio-rm-differenza" data-label={t("Differenza")} data-verso={Math.abs(differenza) < 0.005 ? undefined : differenza > 0 ? 'su' : 'giu'}>{Math.abs(differenza) < 0.005 ? '—' : conSegno(differenza)}</td>
      <td className="silvio-rm-azione">{line && !sostituita && (vecchia || esclusa
        ? <button type="button" title={t("Ripristina")} aria-label={t("Ripristina voce {n}", { n: numero })} onClick={() => vecchia ? azioni.onReset(vista.id) : azioni.onPatch(vista.id, { approved: true })}><RotateCcw size={16} aria-hidden="true" /></button>
        : <button type="button" title={t("Escludi")} aria-label={t("Escludi voce {n}", { n: numero })} onClick={() => azioni.onPatch(vista.id, { approved: false })}><X size={17} aria-hidden="true" /></button>)}</td>
    </tr>;
  };

  return <section aria-label={t("Riepilogo modifiche prima di applicare")} className="silvio-riepilogo-corpo">
    {errori.map(errore => <p key={errore} role="alert" className="silvio-riepilogo-errore">{errore}</p>)}
    <fieldset disabled={applying}><table className="silvio-riepilogo-tabella">
      <colgroup><col className="silvio-rm-numero" /><col /><col className="silvio-rm-capitolo" /><col className="silvio-rm-prima" /><col className="silvio-rm-quantita" /><col className="silvio-rm-unita" /><col className="silvio-rm-prezzo" /><col className="silvio-rm-importo" /><col className="silvio-rm-differenza" /><col className="silvio-rm-azione" /></colgroup>
      <thead><tr>
        <th>{t("N.")}</th><th>{t("Lavorazione")}</th><th>{t("Capitolo")}</th><th>{t("Prima")}</th><th>{t("Quantità")}</th><th>{t("U.M.")}</th>
        <th>{t("Prezzo unit. €")}</th><th>{t("Importo netto")}</th><th>{t("Differenza")}</th><td />
      </tr></thead>
      {ORDINE.map(gruppo => {
        const voci = viste.filter(vista => gruppoDi(vista) === gruppo);
        return voci.length ? <tbody key={gruppo} data-gruppo={gruppo}>
          <tr className="silvio-riepilogo-gruppo"><th scope="rowgroup" colSpan={10}>{nomi[gruppo]}<b>{voci.length}</b></th></tr>
          {voci.map(riga)}
        </tbody> : null;
      })}
    </table></fieldset>
    {!!pending && <p className="silvio-riepilogo-fuori">{t("{n} nuove proposte incomplete o non confermate restano fuori dal computo.", { n: pending })}</p>}
  </section>;
}
