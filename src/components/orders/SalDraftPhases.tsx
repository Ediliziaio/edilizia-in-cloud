import { Fragment, useState } from "react";
import { Search, StickyNote, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BarraScorrimentoOrizzontale } from "@/components/common/BarraScorrimentoOrizzontale";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/formatters";
import { salLineAmount, salNumber, type SalDraftLine } from "@/lib/orders/salDraft";
import { percentualePrecedenteVoce, type PercentualiPrecedenti } from "@/lib/orders/salDaFasi";
import { periodoInParole, type PeriodoDaiMovimenti } from "@/lib/orders/salPeriodoDaiMovimenti";
import { quantitaIllegibile, quantitaOltreContratto, type SottofaseSalDraft } from "@/lib/orders/salSottofasi";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { useFraseOltreContratto } from "./oltreContratto";

interface Props {
  lines: SalDraftLine[];
  previous: PercentualiPrecedenti;
  unchanged: Set<string>;
  showAll: boolean;
  onShowAll: () => void;
  onChange: (index: number, field: keyof SalDraftLine, value: string) => void;
  onSubphaseChange: (index: number, sub: number, field: "quantita" | "percentuale", value: string) => void;
  onRemove: (index: number) => void;
  /**
   * Quanto dicono i giorni, per lavorazione (28/11/2026): la riga «Nel periodo: …» sotto la
   * lavorazione. Vuota dove nessun rendiconto o rapportino ha ancora dichiarato niente.
   */
  periodo?: ReadonlyMap<string, PeriodoDaiMovimenti>;
}

const amount = (v: SalDraftLine) => {
  const a = salNumber(v.importo_contrattuale), p = salNumber(v.percentuale_avanzamento);
  return a !== null && p !== null && p <= 100 ? salLineAmount(a, p) : 0;
};
const keyOf = (v: SalDraftLine, i: number) => v.fase_id ?? `libera-${i}`;
const quantity = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 3 });
const virgola = (v: string | number) => String(v).replace(".", ",");
/** Si misura solo quello che ha una quantità nel contratto e non è «a corpo». */
const misurata = (d: SottofaseSalDraft) => !!d.quantita_contratto && !["corpo", "a corpo"].includes((d.unita ?? "").trim().toLocaleLowerCase("it"));

/** Una percentuale scritta che non è un numero da 0 a 100. */
const pctNonValida = (testo: string) => { const p = salNumber(testo); return !!testo.trim() && (p === null || p > 100); };
/** Qualcosa nella fase non si legge: finché resta così il verbale non va avanti, e l'elenco delle fasi lo deve dire. */
const daCorreggere = (v: SalDraftLine) => pctNonValida(v.percentuale_avanzamento)
  || (!!v.importo_contrattuale.trim() && salNumber(v.importo_contrattuale) === null)
  || (v.sottofasi ?? []).some(d => pctNonValida(d.percentuale_avanzamento) || (misurata(d) && quantitaIllegibile(d)));

/** «2.740,00», come negli altri importi: senza «always» l'italiano scrive 2740,00 sotto i diecimila. */
const CON_CENTESIMI = { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" } as unknown as Intl.NumberFormatOptions;
/** Fin qui le voci nascono aperte: si compila senza aprire una fase alla volta. */
const VOCI_APERTE = 40;

/** La stessa gerarchia del cantiere: fase → voci. I filtri cambiano solo la vista, mai il verbale. */
export function SalDraftPhases({ lines, previous, unchanged, showAll, onShowAll, onChange, onSubphaseChange, onRemove, periodo }: Props) {
  const t = useT();
  const fraseOltre = useFraseOltreContratto();
  const [selection, setSelection] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [expandAll, setExpandAll] = useState(() => lines.length <= 3 || lines.reduce((n, v) => n + (v.sottofasi?.length ?? 0), 0) <= VOCI_APERTE);
  const [expansion, setExpansion] = useState<Record<string, boolean>>({});
  const [noteAperte, setNoteAperte] = useState<Record<string, boolean>>({});
  const [importoAttivo, setImportoAttivo] = useState<number | null>(null);
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const confronto = previous.numero !== null;
  const colonnaPrima = `SAL ${previous.numero}`;
  const selected = lines.some((v, i) => keyOf(v, i) === selection) ? selection : null;
  const isUnchanged = (v: SalDraftLine) => !!v.fase_id && unchanged.has(v.fase_id);
  const conDettaglio = lines.some(v => !!v.sottofasi?.length);
  const visible = lines.map((v, i) => ({ v, i, key: keyOf(v, i) })).filter(({ v, key }) => {
    if (selected && key !== selected) return false;
    if (!selected && !showAll && isUnchanged(v)) return false;
    const text = [v.descrizione, ...(v.sottofasi ?? []).map(d => d.descrizione)].join(" ").toLocaleLowerCase("it");
    return text.includes(search.trim().toLocaleLowerCase("it"));
  });

  return <div className="sal-phase-workspace">
    <nav aria-label={t("Fasi del verbale")} className="sal-phase-nav" data-single={lines.length === 1}>
      <button type="button" aria-pressed={!selected} onClick={() => { setSelection(null); setSearch(""); onShowAll(); }} className="sal-phase-nav-all">{t("Tutte le fasi")} <span>{lines.length}</span></button>
      <div className="sal-phase-nav-list">
      {lines.map((v, i) => <button key={keyOf(v, i)} type="button" aria-pressed={selected === keyOf(v, i)} onClick={() => {
        const key = keyOf(v, i);
        setSelection(key);
        setSearch("");
        setExpansion(current => ({ ...current, [key]: true }));
      }} className="sal-phase-nav-item">
        <span title={v.descrizione}>{v.descrizione || t("Voce {n}", { n: i + 1 })}</span>
        {/* Percentuale e importo stanno già nella tabella: qui solo quello che chiede attenzione. */}
        {daCorreggere(v) ? <small className="sal-illegibile">{t("Da correggere")}</small> : isUnchanged(v) && <small>{t("Invariata")}</small>}
      </button>)}
      </div>
    </nav>
    <div className="min-w-0 space-y-2">
      <div className="sal-phase-tools">
        <div className="relative min-w-0 flex-1"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden /><Input aria-label={t("Cerca nelle fasi e nelle voci del SAL")} placeholder={t("Cerca una fase o una voce…")} className="h-9 pl-8" value={search} onChange={e => setSearch(e.target.value)} /></div>
        {unchanged.size > 0 && !showAll && <Button type="button" size="sm" variant="outline" onClick={() => { setSelection(null); setSearch(""); onShowAll(); }}>{t("Mostra tutte le voci")}</Button>}
        {conDettaglio && !selected && !search.trim() && lines.length > 1 && <Button type="button" size="sm" variant="ghost" onClick={() => {
          setExpansion({});
          setExpandAll(!expandAll);
        }}>{expandAll ? t("Chiudi le voci") : t("Apri le voci")}</Button>}
      </div>
      {search.trim() && <p className="text-xs text-muted-foreground">{t("{visibili} di {totale} fasi", { visibili: visible.length, totale: lines.length })}</p>}
      <BarraScorrimentoOrizzontale contenitore={scrollEl} className="px-0 pt-0 pb-1" />
      <div ref={setScrollEl} className="sal-phase-table-scroll" role="region" aria-label={t("Tabella delle lavorazioni, scorribile orizzontalmente")} tabIndex={0}>
        <table className="sal-phase-table" data-confronto={confronto}>
          <caption className="sr-only">{t("Lavorazioni del verbale SAL: importi netti e avanzamento cumulativo")}</caption>
          <colgroup><col className="sal-col-name" /><col className="sal-col-quantity" />{confronto && <col className="sal-col-previous" />}<col className="sal-col-progress" /><col className="sal-col-money" /><col className="sal-col-money" /><col className="sal-col-action" /></colgroup>
          <thead><tr><th>{t("Fase / voce")}</th><th>{t("Quantità a oggi")}</th>{confronto && <th>{colonnaPrima}</th>}<th>{t("% a oggi")}</th><th className="text-right">{t("Contrattuale €")}</th><th className="text-right">{t("Eseguito €")}</th><th><span className="sr-only">{t("Azioni")}</span></th></tr></thead>
          <tbody>{visible.map(({ v, i, key }) => {
            const nome = v.descrizione || t("Voce {n}", { n: i + 1 });
            const sottofasi = v.sottofasi ?? [];
            const before = percentualePrecedenteVoce(v, previous);
            const pct = salNumber(v.percentuale_avanzamento);
            const regression = before !== null && pct !== null && pct < before;
            const pctSbagliata = pctNonValida(v.percentuale_avanzamento);
            const importoSbagliato = !!v.importo_contrattuale.trim() && salNumber(v.importo_contrattuale) === null;
            // Una quantità che non si legge, o oltre il contratto, non resta nascosta in una fase chiusa.
            const daVedere = sottofasi.some(d => misurata(d) && (quantitaIllegibile(d) || !!quantitaOltreContratto(d)));
            const open = sottofasi.length > 0 && (expansion[key] ?? (expandAll || daVedere || !!search.trim()));
            const notaAperta = noteAperte[key] ?? !!v.note;
            return <Fragment key={key}>
              <tr className="sal-phase-main">
                <td>
                  <Label htmlFor={`sal-desc-${i}`} className="sr-only">{t("Descrizione *")}</Label><Textarea id={`sal-desc-${i}`} value={v.descrizione} onChange={e => onChange(i, "descrizione", e.target.value)} placeholder={t("Descrizione della lavorazione")} rows={1} className="sal-phase-description min-h-0 resize-none" />
                  {(sottofasi.length > 0 || !v.fase_id) && <small className="sal-phase-sotto">
                    {sottofasi.length > 0 && <button type="button" aria-expanded={open} aria-label={open ? t("Chiudi le voci di {nome}", { nome }) : t("Apri le voci di {nome}", { nome })}
                      onClick={() => setExpansion(current => ({ ...current, [key]: !open }))}>{open ? t("Chiudi le voci") : `${t("Apri le voci")} (${sottofasi.length})`}</button>}
                    {!v.fase_id && <span>{t("Voce libera")}</span>}
                  </small>}</td>
                <td />
                {confronto && <td data-etichetta={colonnaPrima} className={`sal-prima ${regression ? "text-orange-800" : "text-muted-foreground"}`}>{before !== null ? `${virgola(before)}%` : "—"}</td>}
                <td data-etichetta={t("% a oggi")}><Label htmlFor={`sal-pct-${i}`} className="sr-only">{t("Avanzamento cumulativo (%)")}</Label><div className="sal-percent-field"><Input id={`sal-pct-${i}`} inputMode="decimal" value={virgola(v.percentuale_avanzamento)} onChange={e => onChange(i, "percentuale_avanzamento", e.target.value)} readOnly={!!sottofasi.length} title={sottofasi.length ? t("Calcolato dalle voci qui sotto") : undefined} aria-invalid={pctSbagliata || undefined} className="h-8 text-right" /><span>%</span></div>
                  <span className="sal-progress-bar" data-finita={pct !== null && pct >= 100} aria-hidden><i style={{ width: `${Math.max(0, Math.min(100, pct ?? 0))}%` }} /></span>
                  <small className={`sal-cell-helper ${pctSbagliata ? "text-destructive" : regression ? "text-orange-800" : "text-muted-foreground"}`}>{pctSbagliata ? t("Scrivi un numero da 0 a 100") : regression ? t("In calo") : !confronto && sottofasi.length ? t("Dalle voci") : ""}</small></td>
                <td data-etichetta={t("Contrattuale €")}><Label htmlFor={`sal-amount-${i}`} className="sr-only">{t("Importo contrattuale netto (€)")}</Label><Input id={`sal-amount-${i}`} inputMode="decimal" value={importoAttivo !== i && salNumber(v.importo_contrattuale) !== null ? salNumber(v.importo_contrattuale)!.toLocaleString(intlCampo(), CON_CENTESIMI) : v.importo_contrattuale}
                  onFocus={() => setImportoAttivo(i)} onBlur={() => setImportoAttivo(null)} onChange={e => onChange(i, "importo_contrattuale", e.target.value)} placeholder={t("Da completare")} aria-invalid={importoSbagliato || undefined} className="h-8 text-right" />
                  <small className={`sal-cell-helper ${importoSbagliato ? "text-destructive" : "text-orange-800"}`}>{importoSbagliato ? t("Non si legge: scrivi per esempio 8.000,00") : !v.importo_contrattuale.trim() ? t("Da completare") : ""}</small></td>
                <td data-etichetta={t("Eseguito €")} className="sal-money-cell font-semibold text-primary"><span>{formatCurrency(amount(v))}</span></td>
                <td>{(!notaAperta || lines.length > 1) && <div className="sal-phase-azioni">
                  {!notaAperta && <Button type="button" size="icon" variant="ghost" title={t("Aggiungi nota per il cliente")} aria-label={t("Aggiungi nota per il cliente")}
                    onClick={() => setNoteAperte(current => ({ ...current, [key]: true }))} className="h-7 w-7 text-muted-foreground"><StickyNote className="h-3.5 w-3.5" aria-hidden /></Button>}
                  {lines.length > 1 && <Button type="button" size="icon" variant="ghost" title={t("Rimuovi voce {nome}", { nome: v.descrizione || i + 1 })} onClick={() => onRemove(i)} aria-label={t("Rimuovi voce {nome}", { nome: v.descrizione || i + 1 })} className="h-7 w-7 text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" aria-hidden /></Button>}
                </div>}</td>
              </tr>
              {open && sottofasi.map((d, j) => {
                  const previousPct = d.sottofase_id ? previous.perSottofase.get(d.sottofase_id) : undefined;
                  const previousQuantity = d.sottofase_id ? previous.quantitaPerSottofase?.get(d.sottofase_id) : undefined;
                  const measured = misurata(d);
                  const illegibile = measured && quantitaIllegibile(d);
                  const oltre = measured ? quantitaOltreContratto(d) : null;
                  const subPct = salNumber(d.percentuale_avanzamento);
                  const subPctSbagliata = pctNonValida(d.percentuale_avanzamento);
                  const subAmount = d.importo_contrattuale != null && subPct !== null && subPct <= 100 ? salLineAmount(d.importo_contrattuale, subPct) : null;
                  const daiGiorni = d.sottofase_id ? periodoInParole(periodo?.get(d.sottofase_id), t) : "";
                  return <tr key={d.sottofase_id ?? j} className="sal-subphase-row">
                    <td>{d.descrizione}
                      {daiGiorni && <small className="sal-cell-helper block text-muted-foreground">{daiGiorni}</small>}
                      {oltre && <small className="sal-oltre">{fraseOltre(oltre)}</small>}</td>
                    <td data-etichetta={t("Quantità a oggi")}>{measured ? <div className="sal-quantity-field"><Input inputMode="decimal" value={d.quantita_a_oggi} aria-label={t("Quantità a oggi di {nome}", { nome: d.descrizione })} aria-invalid={illegibile || undefined} className="h-8 text-right" onChange={e => onSubphaseChange(i, j, "quantita", e.target.value)} /><small className={illegibile ? "sal-illegibile" : undefined}>{illegibile ? t("Non si legge: scrivi per esempio 12,5") : t("su {quantita} {unita}", { quantita: quantity(d.quantita_contratto!), unita: d.unita ?? "" })}</small></div> : <span className="sal-body-unit text-muted-foreground">{d.quantita_contratto ? `${quantity(d.quantita_contratto)} ${d.unita ?? ""}` : t("A percentuale")}</span>}</td>
                    {confronto && <td data-etichetta={colonnaPrima} className={previousPct != null && subPct != null && subPct < previousPct ? "text-orange-800" : "text-muted-foreground"}>
                      {previousPct != null ? `${virgola(previousPct)}%` : "—"}
                      {measured && previousQuantity && <small>{quantity(previousQuantity.quantita)} {previousQuantity.unita}</small>}
                    </td>}
                    <td data-etichetta={t("% a oggi")}><div className="sal-percent-field"><Input inputMode="decimal" value={virgola(d.percentuale_avanzamento)} aria-label={t("Avanzamento di {nome}", { nome: d.descrizione })} readOnly={measured} title={measured ? t("Calcolato dalla quantità eseguita") : undefined} aria-invalid={subPctSbagliata || undefined} className="h-8 text-right" onChange={e => onSubphaseChange(i, j, "percentuale", e.target.value)} /><span>%</span></div>
                      {subPctSbagliata && <small className="sal-illegibile">{t("Scrivi un numero da 0 a 100")}</small>}</td>
                    <td data-etichetta={t("Contrattuale €")} className="sal-money-cell sal-contract-cell">{d.importo_contrattuale != null ? formatCurrency(d.importo_contrattuale) : "—"}</td>
                    <td data-etichetta={t("Eseguito €")} className="sal-money-cell">{subAmount != null ? formatCurrency(subAmount) : "—"}</td><td />
                  </tr>;
                })}
              {notaAperta && <tr id={`sal-detail-${i}`}><td colSpan={confronto ? 7 : 6} className="sal-phase-detail">
                <Label htmlFor={`sal-note-${i}`} className="sr-only">{t("Note voce · visibili al cliente")}</Label><Input id={`sal-note-${i}`} value={v.note} onChange={e => onChange(i, "note", e.target.value)} placeholder={t("Note voce · visibili al cliente")} autoFocus={noteAperte[key]} className="h-8" />
              </td></tr>}
            </Fragment>;
          })}</tbody>
        </table>
        {!visible.length && <div className="p-4 text-sm text-muted-foreground">{t("Nessuna voce in questa vista.")} <button type="button" className="underline" onClick={() => { setSearch(""); setSelection(null); onShowAll(); }}>{t("Mostra tutte le fasi")}</button></div>}
      </div>

    </div>
  </div>;
}
