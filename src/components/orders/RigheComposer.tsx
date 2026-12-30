import { useEffect, useMemo, useState, type ReactNode } from "react";
import { unitaDocumento } from "@/lib/orders/unitaDocumento";
import { toast } from "sonner";
import { Sparkles, Loader2, Info, Plus, Trash2, ListPlus, Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import type { RigaDocumento } from "@/types/fatturazione";
import { calcolaRiga } from "@/lib/fatturazione/calcoli";
import { articoliOltreContratto, righeScontoContratto } from "@/lib/orders/scontoContratto";
import { numeroScritto, testoDelNumero } from "@/lib/parseDecimalIT";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/**
 * RigheComposer — composizione FLESSIBILE delle righe di un documento fiscale
 * (fattura, proforma, DDT, nota di credito) a partire dagli articoli di una
 * commessa. Condiviso per non duplicare la UI (checkbox articoli + righe libere)
 * su 4 dialog. Uso: `const { righe, totals, node } = useRigheComposer({...})`,
 * poi si rende `node` nell'area anteprima e si usa `righe` per creare il doc.
 *
 * Non tutte le righe devono essere articoli: puoi escludere articoli e/o
 * aggiungere righe DESCRITTIVE libere (prestazioni, servizi, note).
 */

export interface RigaComposerItem {
  id: string;
  name: string;
  description: string | null;
  quantity: number | null;
  /** Unità della riga della commessa (m², kg…): sul documento al posto di «pz». */
  unita_misura?: string | null;
  unit_price: number | null;
  vat_rate: number | null;
  discount_percent: number | null;
  position: number | null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
function fmt(value: number): string {
  return new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }).format(value);
}

/** Riga documento da un articolo (id stabile = item.id → la selezione non salta). */
export function buildRigaFromItem(item: RigaComposerItem, defaultVat: number): RigaDocumento {
  const qty = item.quantity ?? 1;
  const discountPct = item.discount_percent ?? 0;
  let descrizione = item.name;
  if (item.description) descrizione += `\n${item.description}`;
  // Prezzo pieno e sconto a parte, col conto dell'editor: il prezzo già scontato PIÙ lo sconto veniva scontato due volte.
  return calcolaRiga({
    id: item.id,
    numero_linea: 0,
    descrizione,
    quantita: qty,
    unita_misura: unitaDocumento(item.unita_misura),
    prezzo_unitario: item.unit_price ?? 0,
    ...(discountPct > 0 && { sconto_percentuale: discountPct }),
    imponibile: 0,
    aliquota_iva: String(item.vat_rate ?? defaultVat),
    imposta: 0,
    totale_riga: 0,
  });
}

/** Sul telefono le colonne non ci stanno: quantità, prezzo e IVA vanno sotto la descrizione. */
const contiSulTelefono = (r: RigaDocumento) => (
  <span className="block tabular-nums text-muted-foreground sm:hidden">
    {testoDelNumero(r.quantita)} × {fmt(r.prezzo_unitario)}{r.sconto_percentuale ? ` −${testoDelNumero(r.sconto_percentuale)}%` : ""} · IVA {r.aliquota_iva}%
  </span>
);

interface FreeLine {
  id: string;
  descrizione: string;
  quantita: number;
  prezzo: number;
  aliquota: number;
}

function freeLineToRiga(fl: FreeLine, defaultVat: number): RigaDocumento {
  const qty = fl.quantita > 0 ? fl.quantita : 1;
  const price = fl.prezzo || 0;
  const aliquotaNum = Math.max(0, fl.aliquota ?? defaultVat);
  const imponibile = round2(price * qty);
  const imposta = round2(imponibile * aliquotaNum / 100);
  return {
    id: fl.id,
    numero_linea: 0,
    descrizione: fl.descrizione.trim() || "Prestazione",
    quantita: qty,
    unita_misura: "pz",
    prezzo_unitario: price,
    imponibile,
    aliquota_iva: String(aliquotaNum),
    imposta,
    totale_riga: round2(imponibile + imposta),
  };
}

export interface UseRigheComposerResult {
  /** Righe finali composte (articoli inclusi + righe libere), numero_linea in sequenza. */
  righe: RigaDocumento[];
  totals: { imponibile: number; iva: number; lordo: number };
  /** Blocco UI da rendere nell'area anteprima del dialog. */
  node: ReactNode;
}

export function useRigheComposer({
  orderItems,
  defaultVat,
  itemsLoading = false,
  open,
  label,
  freeLinesLabel,
  contratto,
  conScontoContratto = false,
}: {
  orderItems: RigaComposerItem[];
  defaultVat: number;
  itemsLoading?: boolean;
  /** stato apertura dialog: al passaggio a true si resetta la composizione. */
  open: boolean;
  label?: string;
  freeLinesLabel?: string;
  /** Importo della commessa senza IVA: se gli articoli lo superano (sconto sul totale) lo si dice. */
  contratto?: number;
  /** Aggiunge da sé la riga «Sconto», che si può togliere. */
  conScontoContratto?: boolean;
}): UseRigheComposerResult {
  const t = useT();
  const [excludedItemIds, setExcludedItemIds] = useState<Set<string>>(new Set());
  const [senzaSconto, togliSconto] = useState(false);
  const [freeLines, setFreeLines] = useState<FreeLine[]>([]);
  const [draft, setDraft] = useState({ descrizione: "", quantita: "1", prezzo: "", aliquota: "" });

  useEffect(() => {
    if (open) {
      setExcludedItemIds(new Set());
      togliSconto(false);
      setFreeLines([]);
      setDraft({ descrizione: "", quantita: "1", prezzo: "", aliquota: "" });
    }
  }, [open]);

  const includedItemRighe = useMemo(
    () => orderItems.filter((it) => !excludedItemIds.has(it.id)).map((it) => buildRigaFromItem(it, defaultVat)),
    [orderItems, excludedItemIds, defaultVat],
  );

  const tutteLeRighe = useMemo(() => orderItems.map((it) => buildRigaFromItem(it, defaultVat)), [orderItems, defaultVat]);
  const oltre = articoliOltreContratto(tutteLeRighe, contratto);

  const righe = useMemo(() => {
    const free = freeLines.map((fl) => freeLineToRiga(fl, defaultVat));
    const sconto = conScontoContratto && !senzaSconto ? righeScontoContratto(includedItemRighe, tutteLeRighe, contratto, t("Sconto")) : [];
    return [...includedItemRighe, ...sconto, ...free].map((r, i) => ({ ...r, numero_linea: i + 1 }));
  }, [includedItemRighe, tutteLeRighe, contratto, conScontoContratto, senzaSconto, freeLines, defaultVat, t]);

  const totals = useMemo(() => ({
    imponibile: righe.reduce((s, r) => s + r.imponibile, 0),
    iva: righe.reduce((s, r) => s + r.imposta, 0),
    lordo: righe.reduce((s, r) => s + r.totale_riga, 0),
  }), [righe]);

  const toggleItem = (id: string) => setExcludedItemIds((prev) => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const addFreeLine = (campi: HTMLElement | null) => {
    const descrizione = draft.descrizione.trim();
    if (!descrizione) { toast.error(t("Scrivi una descrizione per la riga")); return; }
    const [quantita, prezzo, aliquota] = [draft.quantita, draft.prezzo, draft.aliquota].map((v) => numeroScritto(v));
    // Un numero che non si legge resta dov'è, col motivo sotto: la riga non si aggiunge.
    if ([quantita, prezzo, aliquota].some((n) => Number.isNaN(n))) {
      campi?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    setFreeLines((prev) => [...prev, {
      id: crypto.randomUUID(),
      descrizione,
      quantita: quantita || 1,
      prezzo: prezzo ?? 0,
      aliquota: aliquota ?? defaultVat,
    }]);
    setDraft({ descrizione: "", quantita: "1", prezzo: "", aliquota: "" });
  };
  const removeFreeLine = (id: string) => setFreeLines((prev) => prev.filter((f) => f.id !== id));

  const node = (
    <div className="space-y-3">
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
        <Sparkles className="h-3.5 w-3.5 text-amber-500" />
        {label ?? t("Righe documento")} ({righe.length})
      </p>

      {itemsLoading ? (
        <div className="flex items-center justify-center py-6">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          {orderItems.length > 0 && (
            <div className="border rounded-lg overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-muted/60">
                <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <Package className="h-3 w-3" /> {t("Articoli · {inclusi}/{totale} inclusi", { inclusi: includedItemRighe.length, totale: orderItems.length })}
                </span>
                <div className="flex gap-2">
                  <button type="button" className="text-[10px] font-medium text-primary hover:underline" onClick={() => setExcludedItemIds(new Set())}>{t("Tutti")}</button>
                  <button type="button" className="text-[10px] font-medium text-muted-foreground hover:underline" onClick={() => setExcludedItemIds(new Set(orderItems.map((i) => i.id)))}>{t("Nessuno")}</button>
                </div>
              </div>
              <div className="divide-y max-h-48 overflow-auto">
                {orderItems.map((item) => {
                  const riga = buildRigaFromItem(item, defaultVat);
                  const included = !excludedItemIds.has(item.id);
                  return (
                    <label
                      key={item.id}
                      className={`grid grid-cols-[22px_minmax(0,1fr)_auto] sm:grid-cols-[22px_1fr_44px_74px_40px_74px] gap-1 px-3 py-2 text-xs items-start cursor-pointer transition-colors hover:bg-muted/30 ${included ? "" : "opacity-45"}`}
                    >
                      <Checkbox checked={included} onCheckedChange={() => toggleItem(item.id)} className="mt-0.5" />
                      <span className="min-w-0 leading-tight"><span className="line-clamp-2 text-gray-800">{riga.descrizione}</span>{contiSulTelefono(riga)}</span>
                      <span className="hidden text-right tabular-nums text-muted-foreground sm:block">{testoDelNumero(riga.quantita)}</span>
                      <span className="hidden text-right tabular-nums text-muted-foreground sm:block">{fmt(riga.prezzo_unitario)}{!!riga.sconto_percentuale && <span className="block text-[10px]">−{testoDelNumero(riga.sconto_percentuale)}%</span>}</span>
                      <span className="hidden text-right tabular-nums text-muted-foreground sm:block">{riga.aliquota_iva}%</span>
                      <span className="text-right tabular-nums font-medium">{fmt(riga.totale_riga)}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {oltre > 0 && (
            <div role="status" className="space-y-1.5 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
              <p>{t("Gli articoli valgono {articoli}, la commessa {contratto} senza IVA: lo sconto sul totale non è nei prezzi degli articoli.", { articoli: fmt((contratto ?? 0) + oltre), contratto: fmt(contratto ?? 0) })}</p>
              {conScontoContratto && <label className="flex items-center gap-2 font-medium">
                <Checkbox checked={!senzaSconto} onCheckedChange={(v) => togliSconto(v !== true)} />{t("Aggiungi la riga «Sconto»")}
              </label>}
            </div>
          )}

          <div className="rounded-lg border overflow-hidden">
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-muted/60 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              <ListPlus className="h-3 w-3" /> {freeLinesLabel ?? t("Righe descrittive (prestazioni, servizi, note)")}
            </div>
            {freeLines.length > 0 && (
              <div className="divide-y">
                {freeLines.map((fl) => {
                  const riga = freeLineToRiga(fl, defaultVat);
                  return (
                    <div key={fl.id} className="grid grid-cols-[minmax(0,1fr)_auto_26px] sm:grid-cols-[1fr_44px_74px_40px_74px_26px] gap-1 px-3 py-2 text-xs items-center">
                      <span className="min-w-0 leading-tight"><span className="line-clamp-2 text-gray-800">{riga.descrizione}</span>{contiSulTelefono(riga)}</span>
                      <span className="hidden text-right tabular-nums text-muted-foreground sm:block">{testoDelNumero(riga.quantita)}</span>
                      <span className="hidden text-right tabular-nums text-muted-foreground sm:block">{fmt(riga.prezzo_unitario)}</span>
                      <span className="hidden text-right tabular-nums text-muted-foreground sm:block">{riga.aliquota_iva}%</span>
                      <span className="text-right tabular-nums font-medium">{fmt(riga.totale_riga)}</span>
                      <button type="button" onClick={() => removeFreeLine(fl.id)} className="justify-self-end text-muted-foreground hover:text-red-600" title={t("Rimuovi riga")}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="grid grid-cols-[52px_minmax(0,1fr)_52px_auto] sm:grid-cols-[1fr_72px_92px_52px_auto] gap-1.5 border-t bg-background p-2 items-start">
              <Input
                value={draft.descrizione}
                onChange={(e) => setDraft((d) => ({ ...d, descrizione: e.target.value }))}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addFreeLine(e.currentTarget.parentElement); } }}
                placeholder={t("Descrizione (es. Manodopera, Sopralluogo…)")}
                className="h-8 text-xs max-sm:col-span-full"
              />
              <div><CampoNumeroIT testo={draft.quantita} onTesto={(quantita) => setDraft((d) => ({ ...d, quantita }))} placeholder={t("Qtà")} className="h-8 px-2 text-right text-xs md:text-xs" title={t("Quantità")} /></div>
              <div><CampoNumeroIT testo={draft.prezzo} onTesto={(prezzo) => setDraft((d) => ({ ...d, prezzo }))} placeholder={t("Prezzo")} className="h-8 px-2 text-right text-xs md:text-xs" title={t("Prezzo unitario (netto)")} /></div>
              <div><CampoNumeroIT testo={draft.aliquota} onTesto={(aliquota) => setDraft((d) => ({ ...d, aliquota }))} placeholder={`${defaultVat}`} className="h-8 px-2 text-right text-xs md:text-xs" title={t("Aliquota IVA %")} /></div>
              <Button type="button" size="sm" variant="outline" className="h-8 gap-1" onClick={(e) => addFreeLine(e.currentTarget.parentElement)}>
                <Plus className="h-3.5 w-3.5" /> {t("Aggiungi")}
              </Button>
            </div>
          </div>

          {righe.length === 0 && (
            <div className="flex items-center gap-2 p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-700">
              <Info className="h-4 w-4 shrink-0" />
              <span>{t("Nessuna riga selezionata: includi un articolo o aggiungi una riga descrittiva.")}</span>
            </div>
          )}

          {righe.length > 0 && (
            <div className="rounded-lg border bg-muted/30 px-3 py-2 space-y-0.5">
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>{t("Imponibile")}</span>
                <span className="tabular-nums">{fmt(totals.imponibile)}</span>
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>IVA</span>
                <span className="tabular-nums">{fmt(totals.iva)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold pt-1 border-t border-dashed">
                <span>{t("Totale")}</span>
                <span className="tabular-nums text-primary">{fmt(totals.lordo)}</span>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );

  return { righe, totals, node };
}
