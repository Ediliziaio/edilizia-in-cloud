// Una voce del computo. Si ridisegna solo quando cambia lei: con mille voci, scrivere un prezzo non ridisegna le altre.
import { Fragment, memo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, Ruler, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { calcolaVoceVeloce } from "@/lib/computo/calcoloVeloce";
import { formatEuro } from "@/lib/computo/computoStrutturato";
import { senzaPrezzo } from "@/lib/computo/modificheVoci";
import { campiDaListino } from "@/lib/computo/voceDaListino";
import type { VoceEditor } from "@/lib/computo/editorNativo";
import type { PickedVoce } from "@/components/ristrutturazione/ComputoEditor/types";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import ComputoMisure from "./ComputoMisure";
import { ScegliUnita } from "./ComputoUnitaCampo";
import { SuggerimentiVoce, type TastiSuggerimenti } from "./SuggerimentiVoce";

const quantitaTesto = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 2, useGrouping: "always" });
const ETICHETTA_CAMPO = "mb-1 block text-xs font-medium text-muted-foreground md:hidden";
const CAMPO_VOCE = "h-10 w-full min-w-0 bg-card px-2 text-base shadow-none focus:border-blue-400 md:h-7 md:border-transparent md:bg-transparent md:px-1.5 md:text-[13px] md:hover:border-border md:focus:bg-card";
const AVVISO = "text-allerta-800";

/** Gli stessi per tutte le righe e per tutta la vita della tabella: se cambiassero, si ridisegnerebbero tutte. */
export interface AzioniRiga {
  modifica: (id: string, patch: Partial<VoceEditor>) => void;
  attiva: (id: string) => void;
  fuoco: (id: string, dentro: boolean) => void;
  apri: (id: string, aperta: boolean) => void;
  misure: (id: string, aperta: boolean) => void;
  stima: (id: string) => void;
  spunta: (id: string, conMaiuscole: boolean) => void;
  /** Invio nel prezzo di una voce appena aggiunta: ne apre un'altra nello stesso capitolo. */
  unaltra: (id: string) => void;
  /** Esc su una voce appena aggiunta e ancora vuota: la toglie. */
  scarta: (id: string) => void;
}

type Props = {
  voce: VoceEditor; indice: number; aperta: boolean; misureVisibili: boolean; evidenziata: boolean; nuova: boolean; primaEvidenziata: boolean;
  /** Il sottocapitolo da scrivere sopra la riga, solo dove cambia. */
  intestazione?: string; scelta?: boolean; conStima: boolean; conListino: boolean; azioni: AzioniRiga; dettaglio?: ReactNode;
};

export const RigaVoce = memo(function RigaVoce({ voce, indice, aperta, misureVisibili, evidenziata, nuova, primaEvidenziata, intestazione, scelta, conStima, conListino, azioni, dettaglio }: Props) {
  const t = useT();
  const suggerimenti = useRef<TastiSuggerimenti>(null);
  const [scrive, setScrive] = useState(false);
  const calcolo = calcolaVoceVeloce(voce);
  const daMisure = voce.misure.length > 0, incompleta = calcolo.errori.length > 0, n = indice + 1;
  const segni = [voce.corpo && t("A corpo"), voce.sicurezza && t("Sicurezza"), voce.detrazione && t("Detrazione"), voce.fonte?.startsWith("Stima di mercato di Silvio") && t("Prezzo stimato"), voce.iva?.trim() && `IVA ${voce.iva}%`].filter(Boolean) as string[];
  const sfondo = evidenziata ? "bg-blue-100/85 dark:bg-blue-500/20" : scelta ? "bg-orange-50/70 dark:bg-orange-500/10" : aperta || misureVisibili ? "bg-blue-50/40 dark:bg-blue-500/10" : "hover:bg-muted/40";

  /** Va al campo di questa riga; se non si può scrivere (quantità dalle misure), a quello dopo. */
  const vai = (da: HTMLElement, ...campi: string[]) => {
    for (const campo of campi) {
      const input = da.closest("tr")?.querySelector<HTMLInputElement>(`input[data-campo="${campo}"]`);
      if (input) { input.focus(); input.select(); return; }
    }
  };
  /** La stessa colonna, nella riga sotto o sopra, anche nel capitolo vicino. */
  const colonna = (da: HTMLInputElement, passo: 1 | -1) => {
    const tutti = [...(da.closest("table")?.querySelectorAll<HTMLInputElement>(`input[data-campo="${da.dataset.campo}"]`) ?? [])];
    const prossimo = tutti[tutti.indexOf(da) + passo];
    prossimo?.focus(); prossimo?.select();
  };
  const scarta = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !nuova || voce.descrizione.trim() || voce.prezzo.trim() || voce.quantita.trim() || daMisure) return false;
    e.preventDefault(); azioni.scarta(voce.id); return true;
  };
  const tasti = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.altKey || e.metaKey || e.ctrlKey || scarta(e)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); colonna(e.currentTarget, e.key === "ArrowDown" ? 1 : -1); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (e.currentTarget.dataset.campo === "quantita") vai(e.currentTarget, "prezzo");
      else if (nuova) azioni.unaltra(voce.id);
      else colonna(e.currentTarget, 1);
    }
  };
  const riga = useRef<HTMLTableRowElement>(null);
  const prendi = (dalListino: PickedVoce) => {
    azioni.modifica(voce.id, campiDaListino(dalListino));
    if (riga.current) vai(riga.current, "quantita", "prezzo");
  };
  const descrizione = <Textarea data-campo="descrizione" rows={1} maxLength={30000}
    aria-label={t("Descrizione voce {indice}", { indice: n })} placeholder={nuova && conListino ? t("Scrivi il codice o la lavorazione") : t("Scrivi la lavorazione")} title={voce.descrizione || undefined}
    className={cn(CAMPO_VOCE, "h-auto min-h-10 max-h-[4.5rem] resize-none overflow-hidden py-2 leading-6 [field-sizing:content] focus:max-h-40 focus:overflow-auto supports-[not_(field-sizing:content)]:focus:h-16 md:h-auto md:min-h-0 md:max-h-6 md:py-0.5 md:leading-5 md:focus:max-h-40")}
    value={voce.descrizione} onFocus={() => setScrive(true)} onBlur={() => setScrive(false)}
    onKeyDown={(e) => {
      if (e.nativeEvent.isComposing || suggerimenti.current?.tasto(e) || scarta(e)) return;
      // Invio passa alla quantità come in un foglio di calcolo; per andare a capo si tiene premuto Maiuscole.
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); vai(e.currentTarget, "quantita", "prezzo"); }
    }}
    onChange={(e) => azioni.modifica(voce.id, { descrizione: e.target.value })} />;

  return <Fragment>
    {!!intestazione && <tr className="border-t border-border/60 max-md:block"><td colSpan={6} className="bg-muted/30 py-1 pl-11 pr-2 text-[11px] font-medium text-muted-foreground max-md:block max-md:px-3">{intestazione}</td></tr>}
    <tr ref={riga} data-voce={voce.id} data-prima-aggiornata={primaEvidenziata || undefined} data-silvio-updated={evidenziata || undefined}
      onClickCapture={() => azioni.attiva(voce.id)} onFocusCapture={() => azioni.fuoco(voce.id, true)}
      onBlurCapture={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) azioni.fuoco(voce.id, false); }}
      className={cn("group scroll-mt-32 border-t border-border/60 max-md:grid max-md:grid-cols-3 max-md:items-end max-md:gap-2 max-md:p-3", sfondo)}>
      <td className="align-middle max-md:col-span-full md:py-1 md:pl-3 md:pr-1">
        <div className="flex min-w-0 items-start gap-2">
          {scelta === undefined ? <span className="w-5 shrink-0 pt-1 text-right text-[10px] tabular-nums text-muted-foreground">{n}</span>
            : <Checkbox checked={scelta} aria-label={t("Seleziona voce {indice}", { indice: n })} className="mx-0.5 mt-1 max-md:mt-3 max-md:size-5" onClick={(e) => azioni.spunta(voce.id, e.shiftKey)} />}
          <div className="min-w-0 flex-1">
            {nuova && conListino ? <SuggerimentiVoce testo={voce.descrizione} attivi={scrive} comandi={suggerimenti} onScegli={prendi}>{descrizione}</SuggerimentiVoce> : descrizione}
            {(voce.tariffa || segni.length > 0 || voce.opzionale || incompleta || daMisure || voce.daQuantificare) && <div className="flex items-center gap-x-2 px-1.5 text-[11px] leading-4 text-muted-foreground max-md:flex-wrap md:overflow-hidden md:whitespace-nowrap">
              {voce.tariffa && <span className="font-mono">{voce.tariffa}</span>}{daMisure && <span>{voce.misure.length} {voce.misure.length === 1 ? t("riga") : t("righe")} {t("di misura")}</span>}{segni.map((s) => <span key={s}>{s}</span>)}
              {voce.opzionale && <span className="text-blue-700 dark:text-blue-300">{t("Opzionale · fuori dal totale")}</span>}
              {incompleta && <span className={AVVISO}>{senzaPrezzo(voce) ? t("Da prezzare") : t("Da completare")}</span>}
              {voce.daQuantificare && (calcolo.quantita !== null && !incompleta
                ? <button type="button" className="font-medium text-blue-700 underline underline-offset-2 dark:text-blue-300" aria-label={t("Conferma quantità voce {indice}", { indice: n })}
                    onClick={() => azioni.modifica(voce.id, { daQuantificare: false })}>{t("Conferma quantità")}</button>
                : <span className={AVVISO}>{t("Da quantificare")}</span>)}
            </div>}
          </div>
        </div>
      </td>
      <td className="min-w-0 align-middle md:p-1">
        <span aria-hidden="true" className={ETICHETTA_CAMPO}>U.M.</span>
        <div className="group/um relative">
          <Input aria-label={t("Unità voce {indice}", { indice: n })} maxLength={40} className={`${CAMPO_VOCE} pr-6`} value={voce.unita} placeholder="U.M."
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); vai(e.currentTarget, "quantita", "prezzo"); } }}
            onChange={(e) => azioni.modifica(voce.id, { unita: e.target.value, corpo: ["corpo", "a corpo"].includes(e.target.value.trim().toLowerCase()) })} />
          <ScegliUnita etichetta={t("Scegli unità voce {indice}", { indice: n })} valore={voce.unita} onScegli={(unita) => azioni.modifica(voce.id, { unita, corpo: ["corpo", "a corpo"].includes(unita) })} />
        </div>
      </td>
      <td className="min-w-0 align-middle md:p-1">
        <span aria-hidden="true" className={ETICHETTA_CAMPO}>{t("Quantità")}</span>
        {daMisure
          ? <output className="block px-2 text-right text-sm tabular-nums max-md:flex max-md:h-10 max-md:items-center max-md:justify-end max-md:rounded-md max-md:bg-muted md:text-[13px]" aria-label={t("Quantità voce {indice} dalle misure", { indice: n })} title={t("Dalle righe di misura")}>{calcolo.quantita == null ? "—" : quantitaTesto(calcolo.quantita)}</output>
          : <Input data-campo="quantita" aria-label={t("Quantità voce {indice}", { indice: n })} inputMode="decimal" maxLength={40} className={`${CAMPO_VOCE} text-right tabular-nums`} placeholder="—" value={voce.quantita} onKeyDown={tasti} onChange={(e) => azioni.modifica(voce.id, { quantita: e.target.value })} />}
      </td>
      <td className="min-w-0 align-middle md:p-1">
        <span aria-hidden="true" className={ETICHETTA_CAMPO}>{t("Prezzo €")}</span>
        <Input data-campo="prezzo" data-prezzo-voce aria-label={t("Prezzo voce {indice}", { indice: n })} inputMode="decimal" maxLength={40} className={`${CAMPO_VOCE} text-right tabular-nums`} placeholder="—" value={voce.prezzo} onKeyDown={tasti} onChange={(e) => azioni.modifica(voce.id, { prezzo: e.target.value })} />
      </td>
      <td className="text-right align-middle tabular-nums max-md:self-center max-md:text-left md:px-2 md:py-1">
        <span aria-hidden="true" className="mr-2 text-xs text-muted-foreground md:hidden">{t("Importo")}</span>
        <strong className={cn("whitespace-nowrap text-sm md:text-[13px]", calcolo.importo === null || incompleta ? "font-normal text-muted-foreground" : voce.opzionale ? "font-medium text-muted-foreground" : "font-semibold")}>{calcolo.importo === null || incompleta ? "—" : `${formatEuro(calcolo.importo)} €`}</strong>
      </td>
      <td className="align-middle max-md:col-span-2 md:py-1 md:pr-1">
        <div className="flex flex-wrap items-center justify-end gap-0.5 md:flex-nowrap">
          <Button type="button" variant="ghost" size="sm" className="h-10 gap-1 px-1.5 text-muted-foreground md:h-7 md:w-7 md:p-0"
            aria-label={`${aperta ? "Chiudi" : "Apri"} voce ${n}`} aria-expanded={aperta} title={aperta ? t("Chiudi dettagli") : t("Apri dettagli")} onClick={() => azioni.apri(voce.id, aperta)}>
            <ChevronDown className={cn("h-3.5 w-3.5", aperta && "rotate-180")} /><span className="text-xs md:hidden">{t("Dettagli")}</span>
          </Button>
          {conStima && <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0 text-blue-800 dark:text-blue-300 md:h-7 md:w-7"
            aria-label={t("Stima costi e tempi della voce {indice}", { indice: n })} title={t("Stima costi e tempi")} onClick={() => azioni.stima(voce.id)}><Sparkles className="h-3.5 w-3.5" aria-hidden="true" /></Button>}
          <Button variant="ghost" size="sm" className={cn("h-10 gap-1 px-1.5 md:h-7 md:w-7 md:p-0", daMisure || misureVisibili ? "text-blue-700 dark:text-blue-300" : "text-muted-foreground")} aria-expanded={misureVisibili} aria-label={`${misureVisibili ? "Nascondi" : "Mostra"} misure voce ${n}`} title={misureVisibili ? t("Chiudi le misure") : t("Misure e formule nella riga")} onClick={() => azioni.misure(voce.id, aperta)}>
            <Ruler className="h-3.5 w-3.5" /><span className="text-xs md:hidden">{t("Misure")}</span>
          </Button>
        </div>
      </td>
    </tr>
    {misureVisibili && !aperta && <tr onFocusCapture={() => azioni.attiva(voce.id)} onClickCapture={() => azioni.attiva(voce.id)} className="border-t border-blue-100 bg-blue-50/30 dark:border-blue-500/30 dark:bg-blue-500/5 max-md:block"><td colSpan={6} className="px-3 py-2 max-md:block"><div className="md:max-h-[420px] md:overflow-auto md:overscroll-contain"><ComputoMisure conVuoti misure={voce.misure} unita={voce.unita} onChange={(misure) => azioni.modifica(voce.id, { misure })} /></div></td></tr>}
    {aperta && dettaglio && <tr id={`computo-dettaglio-${voce.id}`} className="max-md:block"><td colSpan={6} className="border-y border-blue-200 bg-blue-50/30 p-3 dark:border-blue-500/30 dark:bg-blue-500/5 max-md:block">{dettaglio}</td></tr>}
  </Fragment>;
});
