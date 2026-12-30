import { CompilaCampiNelTesto } from "@/components/condizioni/DatiDelContratto";
import { costoExtra as costoDelleVoci } from "@/lib/orders/extraOperativo";
import { PrevisioneExtra } from "./PrevisioneExtra";
import { useState } from "react";
import { ChevronRight, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatCurrency } from "@/lib/formatters";
import { CONDIZIONI_STANDARD_VARIANTE, prepareVariation, variationDocumentParts, variationImpact, VARIATION_KINDS, type VariationDraft, type VariationKind } from "@/lib/orders/variationDraft";
import { bozzaPulita, calaIlContratto, importoDigitato, leggiImporto, numeroItaliano, totaleVoci as sommaVoci } from "@/lib/orders/variationCampi";
import { cn } from "@/lib/utils";

import type {VariationContext} from "@/lib/orders/variationDocumentContext";
import { OfficeSelect } from "./OfficeSelect";
import { opzioniUnita, unitaNormalizzata } from "@/lib/orders/rigaAcquisto";
import { CercaNelListino } from "./CercaNelListino";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
export type {VariationContext} from "@/lib/orders/variationDocumentContext";

/** La tabella delle voci sullo schermo grande, con e senza prezzo e importo. */
const COLONNE_VOCI = {
  conPrezzo: "sm:grid-cols-[minmax(0,1fr)_4.5rem_6rem_7.5rem_6.5rem_2.25rem]",
  senza: "sm:grid-cols-[minmax(0,1fr)_4.5rem_6rem_2.25rem]",
};
export function VariationEditor({ draft, setDraft, phases, chiPuo, context, busy, review, onBack, error,showPdfPreview=true,persistentDraft=false,orderId,campoErrato,mostraCosto=true,mostraPrezzi=true }: {
  draft: VariationDraft; setDraft: (draft: VariationDraft) => void; phases: {id: string; name: string; end_date?: string | null}[];
  /** Persone e ditte/squadre per «chi lo farà»; senza, il riquadro non chiede chi. */
  chiPuo?: { persone: { id: string; nome: string }[]; ditte: { id: string; nome: string; squadra?: boolean }[] };
  context: VariationContext; busy: boolean; review: boolean; onBack: () => void; error?: string;showPdfPreview?:boolean;persistentDraft?:boolean;
  /** La commessa, per cercare nel listino col prezzo giusto (cantiere → committente → generale). */
  orderId?: string;
  /** L'id del campo che ha fermato la variante: bordo rosso finché non lo si tocca. La frase la mostra la finestra. */
  campoErrato?: string | null;
  /** Il costo previsto è solo per l'impresa: chi non può vedere i costi non lo legge. */
  mostraCosto?: boolean;
  /** Chi non vede gli importi di vendita scrive cosa si fa e quanto; il prezzo lo mette chi li vede (24/12/2026). */
  mostraPrezzi?: boolean;
}) {
  const t = useT();
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const [pdfReady, setPdfReady] = useState<{url:string;snapshot:string} | null>(null);
  let prepared: ReturnType<typeof prepareVariation> | null = null;
  try { prepared = prepareVariation(bozzaPulita(draft)); } catch { /* Validation appears on review, not on each keystroke. */ }
  const impact = prepared ? variationImpact(context.currentNet, prepared.impatto_economico, context.vatRate) : null;
  // Quanto fa la tabella mentre la si scrive: l'impatto economico sotto appare
  // solo quando la bozza è completa, e intanto non si sa a che punto si è.
  const totaleVoci = sommaVoci(draft.lines);
  // Costo delle voci che vengono dal listino (26/11/2026): il listino sa quanto costa una
  // lavorazione, non solo quanto si vende. Le voci scritte a mano non hanno costo e restano
  // fuori dal conto; se nessuna ce l'ha, la riga del margine non compare.
  const costoVoci = costoDelleVoci(draft.lines);
  // Un importo in meno non crea nessuna fase, anche quando il tipo è «Modifica» (22/12/2026): prima il
  // riquadro prometteva la fase e diceva «il contratto sale».
  const cala = calaIlContratto(draft);
  /** Il bordo rosso e l'avviso per chi usa il lettore, sul campo che ha fermato la variante. */
  const errato = (id: string) => campoErrato === id ? { "aria-invalid": true as const, "aria-describedby": "variation-error" } : {};
  const rosso = (id: string, altre = "") => cn(altre, campoErrato === id && "border-destructive ring-1 ring-destructive");
  const set = <K extends keyof VariationDraft>(key: K, value: VariationDraft[K]) => {
    const prossimo={...draft,[key]:value};
    if ((key==="lines" || key==="pricing") && (!draft.estimatedCost?.trim() ||
        (costoVoci!==null && leggiImporto(draft.estimatedCost)===costoVoci))) {
      const totale=prossimo.pricing==="voci"?costoDelleVoci(prossimo.lines):null;
      prossimo.estimatedCost=totale===null?"":numeroItaliano(totale);
    }
    setDraft(prossimo);
  };
  /** «1.250,00» diventa «1250,00» quando si esce dal campo: è la forma che si salva. */
  const pulisci = (chiave: "amount" | "estimatedCost") => () => { const v = importoDigitato(draft[chiave]); if (v !== draft[chiave]) set(chiave, v); };
  const cost = draft.estimatedCost?.trim() ? leggiImporto(draft.estimatedCost) : null;
  /** Il costo stava in fondo, sotto «Tempi e dettagli facoltativi»: senza, il margine non si vede. Ora è accanto al prezzo. */
  const campoCosto = mostraCosto && <div className="space-y-1.5"><Label htmlFor="variation-estimated-cost">{t("Costo previsto (€) · solo per l'impresa")}</Label>
        <Input id="variation-estimated-cost" {...errato("variation-estimated-cost")} className={rosso("variation-estimated-cost", draft.pricing === "voci" ? "sm:max-w-xs" : "")} inputMode="decimal" value={draft.estimatedCost} onChange={e=>set("estimatedCost",e.target.value)} onBlur={pulisci("estimatedCost")} placeholder={t("Facoltativo, es. 350,00")}/>
        <p className="text-xs text-muted-foreground">{draft.pricing === "voci" && draft.lines.length > 0 && costoVoci === null && cost === null
          ? t("Scrivi il costo totale per vedere il margine: qualche voce non ce l'ha.")
          : t("Serve a vedere il margine. Il cliente non lo vede. Quando accetta diventa il costo previsto delle lavorazioni, non una spesa già fatta.")}</p>
      </div>;
  const phaseEnd = (draft.phaseId ? phases.find(p => p.id === draft.phaseId) : phases.filter(p => p.name === draft.phase).length === 1 ? phases.find(p => p.name === draft.phase) : undefined)?.end_date;
  const ultima = phases.map(p=>p.end_date??"").sort().at(-1)??"";
  const baseFine = draft.destinazione==="fase" ? phaseEnd : ultima;
  const pdfSnapshot = prepared ? JSON.stringify([prepared.titolo,prepared.descrizione,prepared.motivazione,prepared.richiesto_da,prepared.impatto_economico,context]) : "";
  // L'unità che si vede è quella che va nel documento (22/12/2026): prima il menu mostrava «mq» ma la
  // voce ne restava senza, e nel PDF non compariva. Una riga nuova riprende l'unità dell'ultima.
  const nuovaVoce = () => ({ id: crypto.randomUUID(), description: "", quantity: "1", price: "", unit: draft.lines.at(-1)?.unit || "mq" });
  const input = (key: "title" | "description" | "amount" | "days" | "reason" | "requester" | "internalNotes") =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(key, e.target.value);
  return <div className="space-y-4">
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {review && prepared ? <>
      <div className="rounded-lg border bg-slate-50 p-4 space-y-3" aria-label={t("Anteprima per il cliente")}>
        <p className="text-xs text-muted-foreground">{t("Riepilogo per il cliente · non ancora salvato o inviato")}</p>
        <h3 className="font-semibold break-words">{prepared.titolo}</h3>
        <p className="whitespace-pre-wrap break-words text-sm">{prepared.descrizione}</p>
        {prepared.motivazione && <p className="text-sm whitespace-pre-wrap">{t("Motivazione: {testo}", { testo: prepared.motivazione })}</p>}
        {prepared.richiesto_da && <p className="text-sm">{t("Richiesto da: {nome}", { nome: prepared.richiesto_da })}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={onBack}>{t("Modifica bozza")}</Button>
        {showPdfPreview && <Button variant="outline" disabled={busy || pdfBusy} onClick={async () => {
          setPdfBusy(true); setPdfError("");
          try { const { variationPreviewPdf } = await import("@/lib/orders/variationPreviewPdf");
            const doc = await variationPreviewPdf(prepared!, {...context,parti:variationDocumentParts(draft)});
            setPdfReady({url:doc.output("datauristring"),snapshot:pdfSnapshot});
          } catch { setPdfError(t("PDF non disponibile. Riprova: la bozza è conservata.")); }
          finally { setPdfBusy(false); }
        }}>{pdfBusy ? t("Preparo PDF…") : t("Prepara anteprima PDF")}</Button>}
        {showPdfPreview && pdfReady?.snapshot === pdfSnapshot && <a href={pdfReady.url} download="anteprima-variante.pdf" className="inline-flex min-h-10 items-center rounded-md border px-4 text-sm font-medium">{t("Scarica PDF pronto")}</a>}
      </div>
      {pdfError && <p role="alert" className="text-sm text-destructive">{pdfError}</p>}
    </> : <fieldset disabled={busy} className="space-y-4 min-w-0">
      <div className="grid gap-3 sm:grid-cols-[13rem_minmax(0,1fr)]">
      <div className="space-y-1.5"><Label htmlFor="variation-kind">{t("Cosa cambia")}</Label>
        <OfficeSelect id="variation-kind" label={t("Cosa cambia")} value={draft.kind} onValueChange={v => set("kind", v as VariationKind)}
          options={Object.entries(VARIATION_KINDS).map(([key,label]) => ({ value: key, label: t(label) }))} />
      </div>
      <div className="space-y-1.5"><Label htmlFor="variation-title">{t("Titolo *")}</Label><Input id="variation-title" {...errato("variation-title")} className={rosso("variation-title")} value={draft.title} onChange={input("title")} placeholder={t("Es. Sostituzione pavimento cucina")} /></div>
      </div>
      <div className="space-y-1.5"><Label htmlFor="variation-description">{t("Descrizione dei lavori *")}</Label><Textarea id="variation-description" {...errato("variation-description")} className={rosso("variation-description")} rows={3} value={draft.description} onChange={input("description")} placeholder={t("Cosa viene aggiunto, sostituito o eliminato?")} /></div>
      {/* 26/11/2026: due scelte in vista, non una tendina. Il modo «a voci» — quello che fa
          la variante come un piccolo computo, con quantità e prezzi — restava nascosto dentro
          il menu e quasi nessuno lo apriva. Scegliendolo nasce già la prima riga. */}
      <div className="space-y-1.5">
        <span className="block text-sm font-medium">{t("Come definisci il prezzo")}</span>
        <div className="flex flex-wrap gap-2 max-sm:grid max-sm:grid-cols-2 max-sm:[&>*]:!h-auto max-sm:[&>*]:!min-h-11 max-sm:[&>*]:whitespace-normal max-sm:[&>*]:leading-tight" role="radiogroup" aria-label={t("Come definisci il prezzo")}>
          <Button type="button" size="sm" variant={draft.pricing === "corpo" ? "scelta" : "outline"} role="radio" aria-checked={draft.pricing === "corpo"}
            onClick={() => set("pricing", "corpo")}>{t("Un prezzo a corpo")}</Button>
          <Button type="button" size="sm" variant={draft.pricing === "voci" ? "scelta" : "outline"} role="radio" aria-checked={draft.pricing === "voci"}
            onClick={() => setDraft({ ...draft, pricing: "voci", lines: draft.lines.length ? draft.lines : [nuovaVoce()] })}>{t("Voce per voce, come un computo")}</Button>
        </div>
        <p className="text-xs text-muted-foreground">{!mostraPrezzi
          ? t("Il prezzo, il PDF e l'invio al cliente li fa chi vede gli importi di vendita.")
          : draft.pricing === "voci"
          ? t("Quantità, unità e prezzo riga per riga, IVA esclusa: la tabella finisce nel PDF e ogni voce diventa una sottofase.")
          : t("Un importo unico per tutto il lavoro extra.")}</p>
      </div>
      {draft.pricing === "corpo" ? (mostraPrezzi || campoCosto) && <div className="grid items-start gap-x-3 gap-y-4 sm:grid-cols-2">{mostraPrezzi && <div className="space-y-1.5"><Label htmlFor="variation-amount">{draft.kind === "riduzione" ? t("Importo da sottrarre, IVA esclusa (€) *") : t("Variazione del prezzo, IVA esclusa (€) *")}</Label>
        <Input id="variation-amount" {...errato("variation-amount")} className={rosso("variation-amount")} inputMode="decimal" value={draft.amount} onChange={input("amount")} onBlur={pulisci("amount")} placeholder={t("Es. 1.250,00")} />
        <p className="text-xs text-muted-foreground">{draft.kind === "riduzione" ? t("Scrivi un valore positivo: sarà sottratto dal contratto.") : draft.kind === "modifica" ? t("Indica solo la differenza rispetto al contratto. Il segno meno riduce il prezzo.") : t("Si aggiunge al contratto solo dopo l'approvazione.")}</p>
      </div>}{campoCosto}</div> : <div className="space-y-2">
        {/* 26/11/2026: le voci si possono prendere dal listino invece di scriverle, come nei
            rapportini. Il prezzo è quello che vale per questa commessa (eccezione di cantiere →
            listino del committente → listino generale); quantità e unità restano modificabili. */}
        {orderId && <CercaNelListino dove={{ orderId, data: null }}
          segnaposto={t("Prendi dal listino: lavorazione, materiale, manodopera…")}
          onScegli={(m) => {
            const voce = { id: crypto.randomUUID(), description: m.descrizione, quantity: "1",
              unit: unitaNormalizzata(m.unita) || m.unita || "cad",
              price: m.prezzo == null ? "" : String(m.prezzo).replace(".", ","),
              // Il costo arriva solo a chi ha il permesso di vedere i costi: lo decide la funzione
              // del listino, non il browser. Senza, la voce resta senza costo e il margine non si dà.
              ...(m.costo_unitario == null ? {} : { cost: String(m.costo_unitario).replace(".", ",") }) };
            // La riga vuota appena nata viene riempita, non lasciata lì sopra.
            const vuota = (l: { description: string; price: string }) => !l.description.trim() && !l.price.trim();
            const righe = draft.lines.length === 1 && vuota(draft.lines[0]) ? [voce] : [...draft.lines, voce];
            // Il costo previsto della variante si compila da sé finché nessuno l'ha scritto a mano:
            // se il campo è vuoto o è ancora il totale calcolato prima, lo aggiorniamo.
            const primaCosto = costoDelleVoci(draft.lines), dopoCosto = costoDelleVoci(righe);
            const scrittoAMano = !!draft.estimatedCost?.trim()
              && (primaCosto === null || draft.estimatedCost.trim() !== numeroItaliano(primaCosto));
            setDraft({ ...draft, lines: righe,
              ...(scrittoAMano ? {} : { estimatedCost: dopoCosto===null?"":numeroItaliano(dopoCosto) }) });
            // La quantità è la prima cosa da cambiare su una voce a mq o a ml: il cursore va lì.
            const posizione = righe.length - 1;
            requestAnimationFrame(() => {
              const campo = document.getElementById(`variation-quantity-${posizione}`);
              if (campo instanceof HTMLInputElement) { campo.focus(); campo.select(); }
            });
          }} />}
        {/* Le intestazioni stanno in cima una volta sola: ripetute su ogni riga
            mandavano «Prezzo unitario €» a capo e allungavano il popup. */}
        {draft.lines.length > 0 && <div className={cn("hidden gap-2 px-2.5 text-xs text-muted-foreground sm:grid", COLONNE_VOCI[mostraPrezzi ? "conPrezzo" : "senza"])} aria-hidden="true">
          <span>{t("Voce")}</span><span>{t("Quantità")}</span><span>{t("U.M.")}</span>{mostraPrezzi && <><span>{t("Prezzo unitario €")}</span><span className="text-right">{t("Importo")}</span></>}<span />
        </div>}
        {draft.lines.map((line,i) => {
          const quantita = leggiImporto(line.quantity), prezzo = leggiImporto(line.price);
          const setLine = (patch: Partial<typeof line>) => set("lines",draft.lines.map(l => l.id === line.id ? {...l,...patch} : l));
          const pulisciVoce = (chiave: "quantity" | "price") => () => { const v = importoDigitato(line[chiave]); if (v !== line[chiave]) setLine({ [chiave]: v }); };
          // Sul telefono ogni campo tiene la sua etichetta; sullo schermo grande
          // la dice la colonna, e l'etichetta resta per chi usa il lettore.
          const etichetta = "text-xs sm:sr-only";
          return <div key={line.id} className={cn("grid grid-cols-[minmax(0,4.5rem)_minmax(0,6rem)_minmax(0,1fr)] items-center gap-2 rounded-lg border p-2.5", COLONNE_VOCI[mostraPrezzi ? "conPrezzo" : "senza"])}>
            <div className="col-span-3 space-y-1 sm:col-span-1 sm:space-y-0"><Label htmlFor={`variation-line-${i}`} className={etichetta}>{t("Voce {n}", { n: i+1 })}</Label><Input id={`variation-line-${i}`} {...errato(`variation-line-${i}`)} className={rosso(`variation-line-${i}`)} value={line.description} placeholder={t("Materiale, manodopera o lavorazione")} onChange={e => setLine({description:e.target.value})} /></div>
            <div className="space-y-1 sm:space-y-0"><Label htmlFor={`variation-quantity-${i}`} className={etichetta}>{t("Quantità")}</Label><Input id={`variation-quantity-${i}`} {...errato(`variation-quantity-${i}`)} inputMode="decimal" className={rosso(`variation-quantity-${i}`, "text-right tabular-nums")} value={line.quantity} onChange={e => setLine({quantity:e.target.value})} onBlur={pulisciVoce("quantity")} /></div>
            <div className="space-y-1 sm:space-y-0"><Label htmlFor={`variation-unit-${i}`} className={etichetta}>{t("U.M.")}</Label>
              <OfficeSelect id={`variation-unit-${i}`} label={t("Unità di misura voce {n}", { n: i+1 })} value={unitaNormalizzata(line.unit)}
                className="h-10 px-2 [&_.spiega]:hidden"
                options={[...(line.unit ? [] : [{ value: "", label: "—" }]), ...opzioniUnita(line.unit).map(o => ({ value: o.value, label: <>{o.breve}{o.nota && <span className="spiega"> — {o.nota}</span>}</> }))]}
                onValueChange={v => setLine({unit:v})} />
            </div>
            {mostraPrezzi && <div className="space-y-1 sm:space-y-0"><Label htmlFor={`variation-price-${i}`} className={etichetta}>{t("Prezzo unitario €")}</Label><Input id={`variation-price-${i}`} {...errato(`variation-price-${i}`)} inputMode="decimal" className={rosso(`variation-price-${i}`, "text-right tabular-nums")} value={line.price} onChange={e => setLine({price:e.target.value})} onBlur={pulisciVoce("price")} /></div>}
            <Button size="icon" type="button" variant="ghost" aria-label={t("Rimuovi voce {n}", { n: i+1 })} title={t("Rimuovi voce {n}", { n: i+1 })} className={cn("h-9 w-9 text-muted-foreground hover:text-destructive sm:order-last", !mostraPrezzi && "max-sm:self-end max-sm:justify-self-end")} onClick={() => set("lines",draft.lines.filter(l => l.id !== line.id))}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
            {mostraPrezzi && <p className="col-span-2 text-right text-sm font-medium tabular-nums sm:col-span-1" aria-label={t("Importo voce {n}", { n: i+1 })}>{quantita !== null && prezzo !== null ? formatCurrency(Math.round(quantita*prezzo*100)/100) : "—"}</p>}
          </div>;
        })}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button id="variation-add-line" type="button" size="sm" variant="outline" onClick={() => set("lines",[...draft.lines,nuovaVoce()])}>{t("Aggiungi voce")}</Button>
          {mostraPrezzi && draft.lines.length > 0 && <p className="text-sm tabular-nums" aria-label={t("Totale delle voci")}>{t("Totale voci:")} <strong>{formatCurrency(totaleVoci)}</strong></p>}
        </div>
      </div>}
      {draft.pricing === "voci" && campoCosto}
      {!cala && <fieldset className="grid gap-x-4 gap-y-2 rounded-lg border p-3 sm:grid-cols-2" aria-label={t("Nelle Lavorazioni")}>
        <legend className="px-1 text-sm font-medium">{t("Nelle Lavorazioni, quando il cliente accetta")}</legend>
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("Dove va il lavoro extra")}>
            <Button type="button" size="sm" variant={(draft.destinazione ?? "nuova") === "nuova" ? "scelta" : "outline"} aria-pressed={(draft.destinazione ?? "nuova") === "nuova"} onClick={() => setDraft({ ...draft, destinazione: "nuova" })}>
              {t("In una fase nuova")}
            </Button>
            <Button type="button" size="sm" variant={draft.destinazione === "fase" ? "scelta" : "outline"} aria-pressed={draft.destinazione === "fase"} onClick={() => setDraft({ ...draft, destinazione: "fase", phaseId: draft.phaseId ?? phases[0]?.id, phase: draft.phase || phases[0]?.name || "" })}>
              {t("Dentro una fase che c'è già")}
            </Button>
          </div>
          {draft.destinazione === "fase" && <div className="space-y-1">
            <Label htmlFor="variation-phase">{t("In quale fase")}</Label>
            <OfficeSelect id="variation-phase" label={t("Fase")} className="h-9" value={draft.phaseId ?? ""}
              onValueChange={v => { const phase = phases.find(p => p.id === v); setDraft({ ...draft, phaseId: phase?.id, phase: phase?.name ?? "" }); }}
              options={[{ value: "", label: t("Scegli la fase") }, ...phases.map(p => ({ value: p.id, label: p.name }))]} />
          </div>}
          <p className="text-xs text-muted-foreground">{draft.destinazione !== "fase" && <>{t("Si chiamerà «Lavoro extra · {titolo}», in fondo alle Lavorazioni.", { titolo: draft.title.trim() || t("titolo") })} </>}{draft.pricing === "voci" ? t("Ogni voce diventa una sottofase, con quantità e prezzo.") : t("Diventa una sottofase col titolo, a corpo.")} {t("Nessuna data viene spostata.")}</p>
        </div>
        {chiPuo && <div className="min-w-0 space-y-1.5">
          <Label htmlFor="variation-chi">{t("Chi lo farà")}</Label>
          {(draft.chi ?? []).length > 0 && <div className="flex flex-wrap gap-1">
            {(draft.chi ?? []).map((c) => <span key={c.id} className="flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-xs text-sky-900">{c.nome}
              <button type="button" aria-label={t("Togli {nome}", { nome: c.nome })} className="hover:text-rose-700" onClick={() => set("chi", (draft.chi ?? []).filter((x) => x.id !== c.id))}>×</button></span>)}
          </div>}
          <OfficeSelect id="variation-chi" label={t("Chi lo farà")} className="h-9" value=""
            placeholder={t("+ Persona, squadra o ditta…")}
            onValueChange={(v) => { const [tipo, id] = v.split(":"); const nome = tipo === "p" ? chiPuo.persone.find((x) => x.id === id)?.nome : chiPuo.ditte.find((x) => x.id === id)?.nome;
              if (id && nome && !(draft.chi ?? []).some((x) => x.id === id)) set("chi", [...(draft.chi ?? []), { tipo: tipo === "p" ? "persona" : "ditta", id, nome }]); }}
            options={[
              ...chiPuo.ditte.filter((d) => d.squadra).map((d) => ({ value: `d:${d.id}`, label: d.nome, group: t("Squadre") })),
              ...chiPuo.persone.map((d) => ({ value: `p:${d.id}`, label: d.nome, group: t("Persone") })),
              ...chiPuo.ditte.filter((d) => !d.squadra).map((d) => ({ value: `d:${d.id}`, label: d.nome, group: t("Ditte") })),
            ]} />
          <p className="text-xs text-muted-foreground">{t("Non compare nel documento del cliente. Costi e accessi si danno poi dalla fase, come per le altre.")}</p>
        </div>}
      </fieldset>}
      {cala && <div className="space-y-1.5"><Label htmlFor="variation-phase-rid">{t("Lavorazione di riferimento")}</Label>
        <OfficeSelect id="variation-phase-rid" label={t("Lavorazione di riferimento")} className="sm:max-w-xs" value={draft.phaseId ?? ""}
          onValueChange={v => { const phase = phases.find(p => p.id === v); setDraft({ ...draft, phaseId: phase?.id, phase: phase?.name ?? "" }); }}
          options={[{ value: "", label: t("Tutta la commessa") }, ...phases.map(p => ({ value: p.id, label: p.name }))]} />
        <p className="text-xs text-muted-foreground">{t("Il contratto scende dell'importo e nelle Lavorazioni non nasce nessuna fase.")}</p>
      </div>}
      {/* Un solo riquadro da aprire (22/12/2026): prima erano tre, e per trovare i giorni o le note si aprivano tutti. */}
      <details className="group rounded-lg border">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-0.5 p-3 [&::-webkit-details-marker]:hidden">
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
          <span className="text-sm font-medium">{t("Altri dettagli")}</span>
          <span className="text-xs text-muted-foreground max-sm:basis-full max-sm:pl-6">{Number(draft.days) > 0 && <strong className="font-medium text-foreground">{t("+{n} giorni", { n: Number(draft.days) })} · </strong>}{t("tempi, pagamento, condizioni e dati del documento")}</span>
        </summary>
        <div className="grid gap-x-6 gap-y-4 border-t p-3 sm:grid-cols-2">
          <section className="min-w-0 space-y-2" aria-label={t("Tempi e note")}>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Tempi e note")}</h4>
            <div className="grid grid-cols-2 gap-2"><div className="space-y-1"><Label htmlFor="variation-days">{t("Giorni aggiuntivi")}</Label><Input id="variation-days" {...errato("variation-days")} className={rosso("variation-days")} inputMode="numeric" value={draft.days} onChange={input("days")} /></div><div className="space-y-1"><Label htmlFor="variation-day-unit">{t("Tipo di giorni")}</Label><OfficeSelect id="variation-day-unit" label={t("Tipo di giorni")} value={draft.dayUnit} onValueChange={v => set("dayUnit", v as "calendario" | "lavorativi")}
              options={[{ value: "calendario", label: t("Calendario") }, { value: "lavorativi", label: t("Lavorativi") }]} /></div></div>
            <p className="text-xs text-muted-foreground">{t("Una richiesta di tempo in più non sposta automaticamente le date del cantiere.")}</p>
            <div className="space-y-1"><Label htmlFor="variation-reason">{t("Motivazione")}</Label><Textarea id="variation-reason" rows={2} value={draft.reason} onChange={input("reason")} /></div>
            <div className="space-y-1"><Label htmlFor="variation-requester">{t("Richiesto da")}</Label><Input id="variation-requester" list="variation-requesters" value={draft.requester} onChange={input("requester")} /><datalist id="variation-requesters">{context.customerName && <option value={context.customerName}/>}<option value="Direzione lavori"/><option value="Impresa"/></datalist></div>
            <div className="space-y-1"><Label htmlFor="variation-notes">{persistentDraft ? t("Note interne · non visibili al cliente") : t("Appunti privati della bozza · non salvati")}</Label><Textarea id="variation-notes" rows={2} value={draft.internalNotes} onChange={input("internalNotes")} /></div>
          </section>
          <section className="min-w-0 space-y-2" aria-label={t("Pagamento e condizioni")}>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Pagamento e condizioni")}</h4>
            <div className="space-y-1"><Label htmlFor="variation-payment">{t("Pagamento del lavoro extra")}</Label><Textarea id="variation-payment" rows={2} value={draft.paymentTerms ?? ""} onChange={e=>set("paymentTerms",e.target.value)} placeholder={t("Condizioni concordate con il cliente; non si generano rate o incassi")}/></div>
            <div className="space-y-1"><Label htmlFor="variation-reference">{t("Preventivo / contratto di riferimento")}</Label><Input id="variation-reference" value={draft.contractReference ?? ""} onChange={e=>set("contractReference",e.target.value)} placeholder={t("Es. Preventivo PRE-2026-015 del 10/10/2026")}/></div>
            <details className="text-xs text-muted-foreground"><summary className="cursor-pointer font-medium">{t("Le condizioni che ci sono sempre nel PDF")}</summary>
              <ol className="mt-1 list-decimal space-y-0.5 pl-4">{CONDIZIONI_STANDARD_VARIANTE.map(c => <li key={c}>{c}</li>)}</ol></details>
            <div className="space-y-1"><Label htmlFor="variation-terms">{t("Condizioni specifiche di questo lavoro extra")}</Label><Textarea id="variation-terms" rows={3} value={draft.additionalTerms ?? ""} onChange={e => set("additionalTerms", e.target.value)} placeholder={t("Si aggiungono a quelle sopra")} /></div>
            <CompilaCampiNelTesto testo={draft.additionalTerms} onTesto={(testo) => set("additionalTerms", testo)}
              dati={{ company: { name: context.companyName }, quote: { client_name: context.customerName }, cantiere: { indirizzo: context.siteAddress } }} />
            <p className="text-xs text-muted-foreground">{t("L'IVA è quella della commessa: se questo lavoro extra ha un'altra aliquota, scrivilo nelle condizioni.")}</p>
          </section>
          <section className="min-w-0 space-y-2 sm:col-span-2" aria-label={t("Dati del documento")}>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Dati del documento")}</h4>
            <p className="text-xs text-muted-foreground">{t("Cliente e impresa sono precompilati quando disponibili. Verifica i dati prima di inviare il PDF; non vengono modificate le anagrafiche.")}</p>
            <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              <div className="space-y-1"><Label htmlFor="variation-company">{t("Impresa / ragione sociale")}</Label><Input id="variation-company" value={draft.documentCompanyName ?? context.companyName ?? ""} onChange={e=>set("documentCompanyName",e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="variation-customer">{t("Cliente / committente")}</Label><Input id="variation-customer" value={draft.documentCustomerName ?? context.customerName ?? ""} onChange={e=>set("documentCustomerName",e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="variation-company-details">{t("Indirizzo e dati fiscali impresa")}</Label><Textarea id="variation-company-details" rows={2} value={draft.documentCompanyDetails ?? context.companyDetails ?? ""} onChange={e=>set("documentCompanyDetails",e.target.value)} placeholder={t("Indirizzo, P.IVA e contatti da riportare sul PDF")}/></div>
              <div className="space-y-1"><Label htmlFor="variation-customer-details">{t("Indirizzo e dati fiscali cliente")}</Label><Textarea id="variation-customer-details" rows={2} value={draft.documentCustomerDetails ?? context.customerAddress ?? ""} onChange={e=>set("documentCustomerDetails",e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="variation-heading">{t("Titolo del documento PDF")}</Label><Input id="variation-heading" maxLength={120} value={draft.documentHeading ?? ""} onChange={e => set("documentHeading", e.target.value)} placeholder="Lavori extra al contratto" /></div>
              <div className="space-y-1"><Label htmlFor="variation-intro">{t("Introduzione del documento")}</Label><Textarea id="variation-intro" rows={2} value={draft.documentIntro ?? ""} onChange={e => set("documentIntro", e.target.value)} /></div>
            </div>
          </section>
        </div>
      </details>
    </fieldset>}
    {/* Nella finestra i conti stanno nella striscia fissa in fondo: qui restano solo per il riepilogo a sé. */}
    {!persistentDraft && impact && <div className="rounded-lg border p-3 text-sm space-y-1" aria-label={t("Impatto economico")}>
      <p className="flex justify-between gap-2">{t("Variazione netta")} <strong>{formatCurrency(impact.delta)}</strong></p>
      {impact.vat !== null && <><p className="flex justify-between gap-2">{t("IVA stimata ({pct}%)", { pct: impact.rate })} <span>{formatCurrency(impact.vat)}</span></p><p className="flex justify-between gap-2">{t("Differenza IVA inclusa")} <strong>{formatCurrency(impact.grossDelta)}</strong></p></>}
      {impact.revisedNet !== null && <p className="flex justify-between gap-2 border-t pt-2">{t("Nuovo contratto netto, se approvato")} <strong>{formatCurrency(impact.revisedNet)}</strong></p>}
      <p className="text-xs text-muted-foreground">{t("Stima con l'IVA della commessa. Verifica l'aliquota del lavoro extra prima dell'invio; eventuali aliquote diverse vanno specificate nelle condizioni.")}</p>
    </div>}
    {!persistentDraft && impact && cost !== null && <p className="rounded-lg border p-3 text-sm">{t("Solo per l'impresa · variazione margine prevista:")} <strong>{formatCurrency(impact.delta-cost)}{impact.delta>0 && cost>=0 ? " · "+((impact.delta-cost)*100/impact.delta).toLocaleString("it-IT",{maximumFractionDigits:1})+"%" : ""}</strong>. {t("Non salvata e non inclusa nel PDF per il cliente.")}</p>}
    {!review && orderId && context.companyId && baseFine && Number(draft.days)>0 &&
      <PrevisioneExtra ordine={orderId} azienda={context.companyId} fine={baseFine} ultima={ultima} giorni={Number(draft.days)} feriali={draft.dayUnit==="lavorativi"}/>}
    {!review && Number(draft.days)>0 && !baseFine && <p className="text-xs">{t("Imposta la fine prevista nel cronoprogramma per simulare i giorni aggiuntivi.")}</p>}
  </div>;
}
