import { origineVoce, quoteLineFields } from './campiVoce';
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { formatCurrency } from '@/lib/formatters';
import { chatDraftLineSelected, type ChatDocument } from '@/lib/preventivi/quoteChatDocument';
import { contaDatiDaCompletare, importoVoceComputo, prezzoIndicativo, sommaVociComputo, statiVociComputo, type ComputoLineMetadata, type TotaliComputo } from '@/lib/preventivi/riepilogoVociSilvio';
import { unitaVisibile, type QuoteMissingDatum } from '@/lib/preventivi/quoteMissingData';
import type { GruppoVoci } from './QuotePrezziTavoleCard';
import { fonteCalcolata, prezzoDalPrezzario, quotePriceLabel } from '@/lib/preventivi/quoteProposalReview';
import { quantitaProposta, type WizardAiChange } from '@/lib/preventivi/wizardAiDraft';
import type { ApartmentOverride } from "@/lib/preventivi/devLombardiaApartment";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
export type EditableQuoteLine = { id: string; title: string; description: string; quantity: number | null; price: number | null; unit: string; included: boolean; issue: string | null; reference: string; originalDescription?: string; archived?: boolean };
export type QuoteLineActions = { onPatch: (id: string, patch: ApartmentOverride) => void; onReset: (id: string) => void };
/** Le stesse azioni, per chi mostra le voci fuori dalla chat: restituiscono la bozza già corretta. */
export type CorrezioniVoci = { onPatch: (id: string, patch: ApartmentOverride) => ChatDocument; onReset: (id: string) => ChatDocument };
export type { ComputoLineMetadata };
/** Compact direct edits; the parent can keep this mounted in a workbench tab. */
export default function QuoteLineEditor({ rows, onPatch, onReset }: { rows: EditableQuoteLine[] } & QuoteLineActions) {
  const t = useT();
  const elements = useRef(new Map<string, HTMLTableRowElement>());
  const previous = useRef(new Map(rows.map(row => [row.id, row])));
  const animations = useRef(new Map<string, Animation>());
  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    for (const row of rows) {
      const old = previous.current.get(row.id);
      const changed = !old || old.title !== row.title || old.description !== row.description || old.quantity !== row.quantity || old.unit !== row.unit || old.price !== row.price || old.included !== row.included;
      if (!changed || row.archived) continue;
      animations.current.get(row.id)?.cancel(); animations.current.delete(row.id);
      if (reduced) continue;
      const animation = elements.current.get(row.id)?.animate?.([{ backgroundColor: '#fff0db' }, { backgroundColor: 'transparent' }], { duration: 650, easing: 'ease-out' });
      if (animation) { animations.current.set(row.id, animation); animation.onfinish = () => { if (animations.current.get(row.id) === animation) animations.current.delete(row.id); }; }
    }
    previous.current = new Map(rows.map(row => [row.id, row]));
  }, [rows]);
  useEffect(() => { const active = animations.current; return () => { active.forEach(a => a.cancel()); active.clear(); }; }, []);
  if (!rows.length) return null;
  return <section className="chat-inline-editor" aria-label={t("Voci modificabili del preventivo")}><header><h2>{t("Voci del preventivo")}</h2><p>{t("Modifica qui oppure scrivilo in chat. Gli importi si aggiornano subito. «Inclusa» non significa prezzo verificato: controlla la provenienza sotto ogni voce.")}</p></header>
    <div className="chat-inline-table"><table><thead><tr><th>{t("Voce e descrizione")}</th><th>{t("Quantità")}</th><th>{t("Unità")}</th><th>{t("Prezzo netto")}</th><th>{t("Inclusa")}</th></tr></thead>
      <tbody>{rows.map((row, i) => {
        if (row.archived) return null;
        const fields = quoteLineFields(t, row, i + 1, { onPatch, onReset });
        return <tr key={row.id} ref={element => { if (element) elements.current.set(row.id, element); else elements.current.delete(row.id); }}>
          <td><small>{t("Voce {n}", { n: i + 1 })}</small>{fields.description}{fields.reference}{fields.reset}
            {row.issue && <p className="regional-warning" role="status">{row.issue}</p>}
          </td>
          <td>{fields.quantity}</td><td>{fields.unit}</td><td>{fields.price}</td><td>{fields.included}</td>
        </tr>;
      })}</tbody>
    </table></div>
    {rows.some(r => r.archived) && <details><summary>{t("Storico voci sostituite ({n})", { n: rows.filter(r => r.archived).length })}</summary>{rows.filter(r => r.archived).map(r => <article key={r.id}><strong>{r.title}</strong><p>{r.description}</p><p>{r.issue} {t("Per ripristinare, chiedi «Mostra doppioni» nella chat.")}</p></article>)}</details>}
  </section>;
}

const labels: Record<WizardAiChange['kind'], string> = { aggiunta: 'Nuova proposta', modifica: 'Modifica proposta', esclusione: 'Esclusione proposta' };
const testoRicerca = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('it');

type VoceElenco = { row: EditableQuoteLine; line: ChatDocument['lines'][number]; previous?: ChatDocument['lines'][number]; kind?: WizardAiChange['kind']; meta?: ComputoLineMetadata; number: number; capitolo?: string; confermato?: boolean };

/** Il totale sotto le voci: sempre in vista, con quello che manca per renderlo definitivo. */
function TotaleVociComputo({ voci, metadata, totali, missing, document, onCompleta }: {
  voci: VoceElenco[]; metadata?: Record<string, ComputoLineMetadata>; totali?: TotaliComputo | null;
  missing: QuoteMissingDatum[]; document: ChatDocument; onCompleta?: () => void;
}) {
  const t = useT();
  const { netto, senzaImporto } = sommaVociComputo(voci.filter(voce => voce.kind !== 'esclusione').map(voce => voce.line), metadata);
  const { prezzi, dati } = contaDatiDaCompletare(document, missing);
  const avviso = [prezzi && (prezzi === 1 ? t("1 prezzo da confermare") : t("{n} prezzi da confermare", { n: prezzi })),
    dati && (dati === 1 ? t("1 dato mancante") : t("{n} dati mancanti", { n: dati }))].filter(Boolean).join(' · ');
  // Capitoli esclusi dal PDF e voci facoltative: si vedono nell'elenco ma non fanno parte del totale.
  const esclusi = totali ? netto - (totali.imponibile ?? netto) - totali.sconto : 0;
  const importi: Array<[string, number, boolean?]> = totali
    ? [...(Math.abs(esclusi) >= 0.01 ? [[t("Fuori dal totale"), esclusi] as [string, number]] : []), ...(totali.sconto ? [[t("Sconto"), -totali.sconto] as [string, number]] : []),
      [t("Totale netto"), totali.imponibile ?? netto, !totali.iva],
      ...(totali.iva ? [[t("IVA"), totali.iva], [t("Totale IVA inclusa"), totali.totale, true]] as Array<[string, number, boolean?]> : [])]
    : [[senzaImporto ? t("Totale parziale") : t("Totale netto"), netto, true]];
  return <div className="quote-computo-totale" role="group" aria-label={t("Totale delle voci")}>
    {avviso ? onCompleta ? <button type="button" className="quote-computo-totale-avviso" onClick={onCompleta}>{avviso}</button>
      : <span className="quote-computo-totale-avviso">{avviso}</span> : <span className="quote-computo-totale-pronto"><Check size={14} aria-hidden="true" />{t("Dati completi")}</span>}
    <dl>{importi.map(([nome, valore, forte]) => <div key={nome} data-forte={forte || undefined}><dt>{nome}</dt><dd>{formatCurrency(valore)}</dd></div>)}</dl>
  </div>;
}

export function QuoteComputoLines({ document, original, changes, rows, metadata, reviewValid, missing, totali, gruppo, onTogliGruppo, onCompleta, onConfermaPrezzo, ...actions }: {
  document: ChatDocument; original: ChatDocument;
  changes: WizardAiChange[]; reviewValid?: boolean; rows: EditableQuoteLine[]; metadata?: Record<string, ComputoLineMetadata>;
  /** Dati ancora da completare: danno lo stato di ogni riga e l'avviso accanto al totale. */
  missing?: QuoteMissingDatum[];
  totali?: TotaliComputo | null;
  /** Le voci scelte dalla scheda in chat. L'elenco è fermo al momento del tocco: correggere una riga non la fa sparire. */
  gruppo?: GruppoVoci | null;
  onTogliGruppo?: () => void;
  onCompleta?: () => void;
  onConfermaPrezzo?: (id: string) => void;
} & QuoteLineActions) {
  const t = useT();
  const [soloModifiche, setSoloModifiche] = useState(false);
  const [ricerca, setRicerca] = useState('');
  const [voceAperta, setVoceAperta] = useState<string | null>(null);
  // Un gruppo appena scelto si vede tutto: la ricerca di prima non lo nasconde.
  const [gruppoVisto, setGruppoVisto] = useState(gruppo);
  if (gruppo !== gruppoVisto) { setGruppoVisto(gruppo); if (gruppo) { setRicerca(''); setSoloModifiche(false); } }
  const idDettaglio = useId();
  const before = new Map(original.lines.map(line => [line.id, line]));
  const proposed = new Map(changes.map(change => [change.id, change]));
  const stati = missing && statiVociComputo(document, missing);
  const entries = rows.map((row, index): VoceElenco => {
    const line = document.lines[index];
    const previous = before.get(row.id);
    const changed = previous && (previous.title !== row.title || previous.description !== row.description || previous.quantity !== row.quantity ||
      previous.unit !== row.unit || previous.price !== row.price || previous.included !== row.included);
    const change = proposed.get(row.id);
    const kind = change?.kind ?? (row.archived && previous ? 'esclusione' : !previous ? 'aggiunta' : changed && !reviewValid ? 'modifica' : undefined);
    const meta = metadata?.[row.id];
    return { row, line, previous, kind, meta, number: index + 1, confermato: change?.prezzoConfermato,
      // Senza i dati del computo (altri usi della tabella) i capitoli non si mostrano.
      capitolo: metadata && ((meta?.capitolo ?? change?.chapter ?? line.nativeChapter)?.trim() || undefined) };
  });
  const visible = entries.filter(({ row, previous }) => !row.archived || previous);
  const revisioni = visible.filter(({ kind }) => kind);
  const storico = entries.filter(({ row, previous }) => row.archived && !previous);
  const cerca = testoRicerca(ricerca.trim());
  const scelte = new Set(gruppo?.ids), gruppoAttivo = gruppo && visible.some(({ row }) => scelte.has(row.id)) ? gruppo : null;
  const filtered = (soloModifiche && revisioni.length ? revisioni : visible).filter(({ row, line, meta, capitolo }) => (!gruppoAttivo || scelte.has(row.id)) && (
    !cerca || testoRicerca([row.title, row.description, capitolo, meta?.codice, line.reference?.code, line.reference?.sourceName].filter(Boolean).join(' ')).includes(cerca)
  ));
  // New suggestions lead the list. Editing a saved row keeps it in its original position.
  const nuove = filtered.filter(entry => !entry.previous), esistenti = filtered.filter(entry => entry.previous);
  // Un capitolo solo non si ripete su ogni riga. Con più capitoli diventano titoli col loro totale.
  const conCapitoli = new Set(visible.map(entry => entry.capitolo).filter(Boolean)).size > 1;
  const capitoli = conCapitoli ? [...new Set(esistenti.map(entry => entry.capitolo))] : [];
  const ordered = [...nuove, ...(conCapitoli ? capitoli.flatMap(capitolo => esistenti.filter(entry => entry.capitolo === capitolo)) : esistenti)];
  const titoloGruppo = (entry: VoceElenco, prima?: VoceElenco) => {
    if (!conCapitoli) return null;
    if (!entry.previous) return prima ? null : { nome: t("Nuove proposte"), voci: nuove };
    return prima?.previous && prima.capitolo === entry.capitolo ? null : { nome: entry.capitolo ?? t("Senza capitolo"), voci: esistenti.filter(voce => voce.capitolo === entry.capitolo) };
  };
  const mostraTotale = missing !== undefined && visible.some(({ line }) => chatDraftLineSelected(line));

  return <section className="quote-computo-lines" aria-label={t("Voci del computo")}>
    <div className="quote-computo-lines-toolbar" data-has-modifiche={!!revisioni.length || undefined}>
      <label className="quote-computo-search">
        <Search size={15} aria-hidden="true" />
        <input type="search" aria-label={t("Cerca nelle voci")} placeholder={t("Cerca voce o codice")} value={ricerca} onChange={e => setRicerca(e.target.value)} />
      </label>
      {!!revisioni.length && <label className="quote-computo-line-filter">
        <input type="checkbox" checked={soloModifiche} onChange={e => setSoloModifiche(e.target.checked)} />
        {t("Solo modifiche")} <span className="tabular-nums">{revisioni.length}</span>
      </label>}
      {gruppoAttivo && <button type="button" className="quote-computo-gruppo" title={t("Mostra tutte le voci")} onClick={onTogliGruppo}>{gruppoAttivo.nome}<X size={14} aria-hidden="true" /><span className="sr-only"> · {t("Mostra tutte le voci")}</span></button>}
      <span className="quote-computo-lines-count" role="status">
        {ordered.length === visible.length ? t(visible.length === 1 ? "{n} voce" : "{n} voci", { n: visible.length }) : t("{n} di {totale} voci", { n: ordered.length, totale: visible.length })}
      </span>
    </div>
    <div className="quote-computo-lines-scroll">
    {ordered.length ? <table role="table" className="quote-computo-lines-table" aria-label={t("Lavorazioni del computo")}>
      <colgroup><col className="quote-cme-numero" /><col /><col className="quote-cme-quantita" /><col className="quote-cme-unita" /><col className="quote-cme-prezzo" /><col className="quote-cme-importo" /><col className="quote-cme-stato" /></colgroup>
      <thead><tr><th scope="col">{t("N.")}</th><th scope="col">{t("Lavorazione")}</th><th scope="col">{t("Quantità")}</th><th scope="col">{t("U.M.")}</th><th scope="col">{t("Prezzo unit. €")}</th><th scope="col">{t("Importo netto")}</th><th scope="col">{t("Stato")}</th></tr></thead>
      <tbody>
      {ordered.map((entry, posizione) => {
        const { row, line, previous, kind, meta, number, capitolo, confermato } = entry;
        const gruppo = titoloGruppo(entry, ordered[posizione - 1]);
        const excluded = kind === 'esclusione';
        const shown = excluded && previous ? previous : line;
        const quantity = quantitaProposta(shown);
        const estimate = shown.price == null ? shown.estimate : undefined;
        const reference = shown.reference?.id === shown.referenceId ? shown.reference : null;
        const origine = origineVoce(t, shown);
        const calcolata = fonteCalcolata(shown);
        const fonte = reference ? `${reference.code} · ${reference.sourceName}` : calcolata ?? [origine?.tipo === 'storico' && origine.testo, meta?.codice, meta?.detrazione && t("Detrazione"), conCapitoli && !previous && capitolo, kind && !confermato && shown.quantityBasis].filter(Boolean).join(' · ');
        const open = voceAperta === row.id;
        const fields = !row.archived ? quoteLineFields(t, row, number, actions) : null;
        const amount = importoVoceComputo(shown, meta);
        const stato = row.issue ? 'dati' : stati?.get(row.id);
        const daConfermare = !row.archived && prezzoIndicativo(line);
        return <Fragment key={row.id}>
          {gruppo && <tr className="quote-computo-capitolo"><th scope="colgroup" colSpan={5}>{gruppo.nome}</th>
            <td>{!cerca && !soloModifiche && !gruppoAttivo && formatCurrency(sommaVociComputo(gruppo.voci.filter(voce => voce.kind !== 'esclusione').map(voce => voce.line), metadata).netto)}</td><td aria-hidden="true" /></tr>}
          <tr className="quote-computo-line" data-kind={kind} data-open={open || undefined}>
            <td className="quote-cme-numero">{number}</td>
            <td className="quote-cme-nome"><button type="button" aria-expanded={open} aria-controls={open ? idDettaglio : undefined}
              onClick={() => setVoceAperta(open ? null : row.id)} title={shown.title}>
              <span className="quote-computo-line-heading">
                <strong>{shown.title.split(/\r?\n/).find(part => part.trim())?.trim() || t("Voce da completare")}</strong>
                <ChevronDown className="quote-computo-line-chevron" size={16} aria-hidden="true" />
              </span>
              {fonte && <small className="quote-computo-line-source">{fonte}</small>}
            </button></td>
            <td className="quote-cme-quantita" data-label={t("Quantità")}>{fields?.quantity ?? (quantity == null ? '—' : quantity.toLocaleString(intlCampo(), { maximumFractionDigits: 6 }))}</td>
            <td className="quote-cme-unita" data-label={t("U.M.")}>{fields?.unit ?? unitaVisibile(shown.unit)}</td>
            <td className="quote-cme-prezzo" data-label={t("Prezzo unit. €")}>{fields?.price ?? (shown.price != null ? formatCurrency(shown.price) : '—')}</td>
            <td className="quote-cme-importo" data-label={t("Importo netto")}><output aria-label={t("Importo netto voce {n}", { n: number })}>{amount == null ? '—' : formatCurrency(amount)}</output></td>
            <td className="quote-cme-stato" data-vuoto={!kind && (!stato || stato === 'completa') || undefined}>
              {kind && confermato && <span className="quote-computo-stato" data-stato="completa" title={t("Prezzo confermato")}><Check size={13} aria-hidden="true" />{t("Confermato")}</span>}
              {kind && !confermato && <span className="quote-wizard-ai-change" data-kind={kind}>{t(labels[kind])}</span>}
              {kind !== 'esclusione' && (stato === 'prezzo' || stato === 'dati') && <span className="quote-computo-stato" data-stato={stato} title={stato === 'prezzo' ? t("Prezzo da confermare") : undefined}>{stato === 'prezzo' ? t("Da confermare") : t("Da completare")}</span>}
              {!kind && stato === 'completa' && <span className="quote-computo-stato" data-stato="completa" title={t("Dati completi")}><Check size={15} aria-hidden="true" /><span className="sr-only">{t("Dati completi")}</span></span>}
            </td>
          </tr>
          {open && <tr className="quote-computo-line-detail"><td colSpan={7} id={idDettaglio}>
            {fields ? (
              <div className="quote-computo-line-fields">
                {fields.description}
                {(reference || calcolata) && line.quantityBasis && <small>{line.quantityBasis}</small>}
                {line.price != null && <small>{line.pricing && (prezzoDalPrezzario(line) || line.pricing.basis.startsWith(quotePriceLabel(line))) ? line.pricing.basis : <>{quotePriceLabel(line)}{line.pricing?.basis && ` · ${line.pricing.basis}`}</>}</small>}
                {daConfermare && onConfermaPrezzo && <button type="button" className="quote-computo-conferma" onClick={() => onConfermaPrezzo(row.id)}><Check size={14} aria-hidden="true" />{t("Conferma prezzo")}</button>}
                {estimate && <small>{estimate.basis} · {estimate.assumptions}</small>}
                {row.originalDescription && <details><summary>{t("Testo originale del listino")}</summary><p>{row.originalDescription}</p></details>}
                {row.issue && <p className="text-amber-800" role="status">{row.issue}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2"><label className="inline-flex items-center gap-2">{fields.included} {t("Inclusa")}</label>{fields.reset}</div>
              </div>
            ) : <p className="p-3 text-xs text-slate-600">{row.issue} {t("Per ripristinare la voce, chiedi «Mostra doppioni» in chat.")}</p>}
          </td></tr>}
        </Fragment>;
      })}
      </tbody>
    </table> : <p className="quote-computo-lines-empty">{visible.length ? t("Nessuna voce corrisponde alla ricerca.") : t("Le lavorazioni che prepari con Silvio compariranno qui.")}</p>}
    {!!storico.length && <details className="m-3 text-xs text-slate-600"><summary>{t("Storico voci sostituite ({n})", { n: storico.length })}</summary>
      {storico.map(({ row }) => <article key={row.id} className="mt-2"><strong>{row.title}</strong><p>{row.description}</p><p>{row.issue} {t("Per ripristinare, chiedi «Mostra doppioni» in chat.")}</p></article>)}
    </details>}
    </div>
    {mostraTotale && <TotaleVociComputo voci={visible} metadata={metadata} totali={totali} missing={missing} document={document} onCompleta={onCompleta} />}
  </section>;
}
