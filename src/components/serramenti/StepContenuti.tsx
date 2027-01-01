/**
 * StepContenuti — Step 3 wizard: scegli i contenuti del PDF cliente.
 *
 * L'azienda mantiene una "libreria" di esigenze/soluzioni/USP/incluso/passi
 * nel modello del preventivo Serramenti, in Impostazioni → Modelli preventivi e contratti → Moduli (più voci possibili). Qui il commerciale
 * sceglie per il preventivo specifico quali voci usare, ne aggiunge di
 * custom, può modificare i testi inline.
 *
 * Layout:
 *  - 5 sezioni in accordion: Esigenze · Soluzione · Perché noi · Incluso · Prossimi passi
 *  - Per ognuna: checkbox per ogni voce libreria, editor inline, "Aggiungi
 *    voce custom", "Seleziona tutto / nessuna"
 *  - Le voci spuntate diventano l'array salvato nel progetto
 */
import { useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Accordion, AccordionContent, AccordionItem, AccordionTrigger,
} from "@/components/ui/accordion";
import {
  MessageCircle, Sparkles, ListChecks, Plus, Trash2, ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import { useTemplatePdf } from "@/lib/serramenti/queries";
import { SrCallout } from "@/lib/serramenti/wizardUI";
import { ExtraRichiudibile } from "@/components/serramenti/ExtraRichiudibile";
import type {
  SrProgettoRow, SrEsigenza, SrSoluzioneItem, SrTemplatePdfRow,
} from "@/types/serramenti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  form: Partial<SrProgettoRow>;
  onChange: <K extends keyof SrProgettoRow>(key: K, value: SrProgettoRow[K]) => void;
  /** Le esigenze si scelgono altrove (la card «Cosa ti ha detto il cliente?» in cima al passo): qui non si ripetono. */
  senzaEsigenze?: boolean;
}

// ─── Object items (esigenze, soluzione) ──────────────────────────────────────


function ObjectItemsPicker({
  label,
  emoji,
  templateItems,
  selectedItems,
  onChange,
  placeholderTitolo,
  placeholderDesc,
}: {
  label: string;
  emoji: string;
  templateItems: Array<SrEsigenza | SrSoluzioneItem>;
  selectedItems: Array<SrEsigenza | SrSoluzioneItem>;
  onChange: (next: Array<SrEsigenza | SrSoluzioneItem>) => void;
  placeholderTitolo: string;
  placeholderDesc: string;
}) {
  const t = useT();
  // Una voce è "selezionata" se il suo titolo+descrizione combaciano con una nelle selectedItems
  const keyOf = (it: SrEsigenza | SrSoluzioneItem) => `${it.titolo}||${it.descrizione}`;
  const selectedKeys = useMemo(
    () => new Set(selectedItems.map(keyOf)),
    [selectedItems],
  );

  // Custom voci = quelle che non hanno match nel template
  const templateKeys = useMemo(
    () => new Set(templateItems.map(keyOf)),
    [templateItems],
  );
  // customItemsWithIdx: voci custom + posizione assoluta in selectedItems.
  // Stesso pattern di StringItemsPicker. Risolve il bug di key duplicate
  // su voci vuote (due `{titolo:"",descrizione:""}` -> stesso keyOf ->
  // React warning + perdita focus durante editing).
  const customItemsWithIdx = useMemo(
    () => selectedItems
      .map((value, realIdx) => ({ value, realIdx }))
      .filter(({ value }) => !templateKeys.has(keyOf(value))),
    [selectedItems, templateKeys],
  );
  const customItems = useMemo(
    () => customItemsWithIdx.map((c) => c.value),
    [customItemsWithIdx],
  );

  const toggleTemplate = (it: SrEsigenza | SrSoluzioneItem) => {
    const k = keyOf(it);
    if (selectedKeys.has(k)) {
      onChange(selectedItems.filter((s) => keyOf(s) !== k));
    } else {
      onChange([...selectedItems, it]);
    }
  };

  const selectAllTemplate = () => onChange([
    ...templateItems,
    ...customItems,
  ]);
  const clearAll = () => onChange([]);

  const addCustom = () => {
    onChange([...selectedItems, { titolo: "", descrizione: "" }]);
  };
  // Update by realIdx: piu' robusto del confronto by reference perche'
  // ogni `setState` ricrea gli oggetti e la reference cambia.
  const updateCustomByIdx = (realIdx: number, field: "titolo" | "descrizione", value: string) => {
    if (realIdx < 0 || realIdx >= selectedItems.length) return;
    const next = [...selectedItems];
    next[realIdx] = { ...next[realIdx], [field]: value };
    onChange(next);
  };
  const removeCustomByIdx = (realIdx: number) => {
    if (realIdx < 0 || realIdx >= selectedItems.length) return;
    onChange(selectedItems.filter((_, i) => i !== realIdx));
  };

  return (
    <div className="space-y-3">
      {/* Voci dalla libreria */}
      {templateItems.length > 0 ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p className="text-[11px] text-muted-foreground">
              {t("Dalla tua")} <strong>{t("libreria dei modelli")}</strong> ({templateItems.length} {t("voci disponibili)")}
            </p>
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={selectAllTemplate} className="tap-compact h-7 text-[11px]">
                {t("Seleziona tutte")}
              </Button>
              <Button size="sm" variant="ghost" onClick={clearAll} className="tap-compact h-7 text-[11px]">
                {t("Nessuna")}
              </Button>
            </div>
          </div>

          {/* Selezione "calma": testo sempre nero/slate, bordo sottile,
              background leggerissimo. Il segnale di selezione e' il
              checkbox + bg-slate-50 sottile, non testo+bordo arancione
              saturo (era percepito come warning). */}
          {templateItems.map((it, idx) => {
            const k = keyOf(it);
            const isSelected = selectedKeys.has(k);
            return (
              <label
                key={idx}
                className={
                  "flex items-start gap-3 rounded-md border p-3 cursor-pointer transition max-md:gap-2.5 max-md:p-2.5 " +
                  (isSelected
                    ? "border-blue-300 bg-blue-50/40"
                    : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/30")
                }
              >
                <Checkbox
                  checked={isSelected}
                  onCheckedChange={() => toggleTemplate(it)}
                  className="mt-0.5"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-900 max-md:text-[13px]">
                    {emoji} {it.titolo || <span className="italic text-muted-foreground">{t("(senza titolo)")}</span>}
                  </p>
                  {/* Telefono: si sceglie dal titolo; del testo resta una riga. */}
                  <p className="text-xs mt-0.5 text-slate-600 max-md:line-clamp-1 max-md:text-[11px]">
                    {it.descrizione}
                  </p>
                </div>
              </label>
            );
          })}
        </div>
      ) : (
        <SrCallout variant="info">
          {t("La tua libreria dei modelli non ha ancora")} {label.toLowerCase()}{t(". Vai in")} <strong>{t("Impostazioni → Modelli preventivi e contratti → Moduli → Serramenti")}</strong> {t("per aggiungerne.")}
        </SrCallout>
      )}

      {/* Voci custom per questo preventivo */}
      {customItemsWithIdx.length > 0 && (
        <div className="space-y-2 pt-2 border-t">
          <p className="text-[11px] text-muted-foreground">
            {t("Voci personalizzate")} <strong>{t("solo per questo cliente")}</strong> ({customItemsWithIdx.length})
          </p>
          {customItemsWithIdx.map(({ value: it, realIdx }, displayIdx) => (
            <div key={realIdx} className="border-l-4 border-orange-300 pl-3 py-1 bg-orange-50/30 rounded-r-md">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-[10px] uppercase tracking-wide text-orange-700 font-semibold">{t("Custom #{displayIdx}", { displayIdx: displayIdx + 1 })}</Label>
                <Button
                  size="sm" variant="ghost"
                  onClick={() => removeCustomByIdx(realIdx)}
                  className="tap-compact h-7 px-2 text-xs text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5 mr-1" /> {t("Rimuovi")}
                </Button>
              </div>
              <Input
                value={it.titolo ?? ""}
                onChange={(e) => updateCustomByIdx(realIdx, "titolo", e.target.value)}
                placeholder={placeholderTitolo}
                className="h-9 mb-2 mt-1"
              />
              <Textarea
                value={it.descrizione ?? ""}
                onChange={(e) => updateCustomByIdx(realIdx, "descrizione", e.target.value)}
                placeholder={placeholderDesc}
                rows={2}
                className="max-md:h-16 max-md:min-h-0 max-md:placeholder:text-[13px]"
              />
            </div>
          ))}
        </div>
      )}

      <Button
        onClick={addCustom}
        variant="outline"
        size="sm"
        className="w-full border-dashed border border-slate-300 hover:border-slate-400 hover:bg-slate-50 text-slate-600 gap-1"
      >
        <Plus className="h-3.5 w-3.5" /> {t("Aggiungi")} {label.toLowerCase()}<span className="max-md:hidden"> {t("personalizzata per questo cliente")}</span>
      </Button>
    </div>
  );
}

// ─── String items (perché noi, incluso, prossimi passi) ────────────────────

function StringItemsPicker({
  label,
  emoji,
  templateItems,
  selectedItems,
  onChange,
  placeholder,
}: {
  label: string;
  emoji: string;
  templateItems: string[];
  selectedItems: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
}) {
  const t = useT();
  const selectedSet = useMemo(() => new Set(selectedItems), [selectedItems]);
  const templateSet = useMemo(() => new Set(templateItems), [templateItems]);
  const customItems = useMemo(
    () => selectedItems.filter((it) => !templateSet.has(it)),
    [selectedItems, templateSet],
  );

  const toggleTemplate = (it: string) => {
    if (selectedSet.has(it)) {
      onChange(selectedItems.filter((s) => s !== it));
    } else {
      onChange([...selectedItems, it]);
    }
  };

  const selectAllTemplate = () => onChange([...templateItems, ...customItems]);
  const clearAll = () => onChange([]);

  // customItemsWithIdx: ogni voce custom con la sua posizione assoluta in
  // selectedItems. Questo evita il bug di duplicati: due voci custom con
  // stesso testo (es. due stringhe vuote) non vengono più confuse da indexOf.
  const customItemsWithIdx = useMemo(
    () => selectedItems
      .map((value, realIdx) => ({ value, realIdx }))
      .filter(({ value }) => !templateSet.has(value)),
    [selectedItems, templateSet],
  );

  const addCustom = () => {
    onChange([...selectedItems, ""]);
  };
  const updateCustom = (realIdx: number, value: string) => {
    if (realIdx < 0 || realIdx >= selectedItems.length) return;
    const next = [...selectedItems];
    next[realIdx] = value;
    onChange(next);
  };
  const removeCustom = (realIdx: number) => {
    if (realIdx < 0 || realIdx >= selectedItems.length) return;
    onChange(selectedItems.filter((_, i) => i !== realIdx));
  };

  return (
    <div className="space-y-3">
      {templateItems.length > 0 ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p className="text-[11px] text-muted-foreground">
              {t("Dalla tua")} <strong>{t("libreria dei modelli")}</strong> ({templateItems.length} {t("voci disponibili)")}
            </p>
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={selectAllTemplate} className="tap-compact h-7 text-[11px]">
                {t("Seleziona tutte")}
              </Button>
              <Button size="sm" variant="ghost" onClick={clearAll} className="tap-compact h-7 text-[11px]">
                {t("Nessuna")}
              </Button>
            </div>
          </div>

          {templateItems.map((it, idx) => {
            const isSelected = selectedSet.has(it);
            return (
              <label
                key={idx}
                className={
                  "flex items-start gap-3 rounded-md border p-2.5 cursor-pointer transition " +
                  (isSelected
                    ? "border-blue-300 bg-blue-50/40"
                    : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/30")
                }
              >
                <Checkbox
                  checked={isSelected}
                  onCheckedChange={() => toggleTemplate(it)}
                  className="mt-0.5"
                />
                <span className={"text-xs flex-1 text-slate-800 " + (isSelected ? "font-medium" : "")}>
                  {emoji} {it || <span className="italic text-muted-foreground">{t("(vuota)")}</span>}
                </span>
              </label>
            );
          })}
        </div>
      ) : (
        <SrCallout variant="info">
          {t("La tua libreria dei modelli non ha ancora")} <strong>{label.toLowerCase()}</strong>{t(". Vai in")} <strong>{t("Impostazioni → Modelli preventivi e contratti → Moduli → Serramenti")}</strong> {t("per aggiungerne.")}
        </SrCallout>
      )}

      {customItemsWithIdx.length > 0 && (
        <div className="space-y-2 pt-2 border-t">
          <p className="text-[11px] text-muted-foreground">
            {t("Voci personalizzate")} <strong>{t("solo per questo cliente")}</strong> ({customItemsWithIdx.length})
          </p>
          {customItemsWithIdx.map(({ value, realIdx }, displayIdx) => (
            <div key={realIdx} className="flex items-center gap-2">
              <span className="h-7 w-7 rounded-full bg-orange-100 text-orange-700 flex items-center justify-center text-xs font-bold shrink-0">
                {displayIdx + 1}
              </span>
              <Input
                value={value}
                onChange={(e) => updateCustom(realIdx, e.target.value)}
                placeholder={placeholder}
                className="h-9 text-xs flex-1"
              />
              <Button aria-label={t("Elimina")}
                size="icon" variant="ghost"
                onClick={() => removeCustom(realIdx)}
                className="h-9 w-9 shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5 text-rose-600" />
              </Button>
            </div>
          ))}
        </div>
      )}

      <Button
        onClick={addCustom}
        variant="outline"
        size="sm"
        className="w-full border-dashed border border-slate-300 hover:border-slate-400 hover:bg-slate-50 text-slate-600 gap-1"
      >
        <Plus className="h-3.5 w-3.5" /> {t("Aggiungi voce")}<span className="max-md:hidden"> {t("personalizzata per questo cliente")}</span>
      </Button>
    </div>
  );
}

// ─── Step principale ────────────────────────────────────────────────────────

export function StepContenuti({ form, onChange, senzaEsigenze = false }: Props) {
  const t = useT();
  // Di serie chiusi: quasi sempre arrivano già compilati dal modello. Quante voci ci sono lo dice la targhetta.
  const [aperto, setAperto] = useState(false);
  const { data: template } = useTemplatePdf();
  const tpl: Partial<SrTemplatePdfRow> = (template ?? {}) as Partial<SrTemplatePdfRow>;

  const templateEsigenze = (tpl.esigenze_default ?? []) as SrEsigenza[];
  const templateSoluzione = (tpl.soluzione_default ?? []) as SrSoluzioneItem[];
  const templatePercheNoi = (tpl.perche_noi_default ?? []) as string[];
  const templateIncluso = (tpl.incluso_default ?? []) as string[];
  const templatePassi = (tpl.prossimi_passi_default ?? []) as string[];

  const selEsigenze = (form.esigenze ?? []) as SrEsigenza[];
  const selSoluzione = (form.soluzione ?? []) as SrSoluzioneItem[];
  const selPercheNoi = (form.perche_noi ?? []) as string[];
  const selIncluso = (form.incluso_investimento ?? []) as string[];
  const selPassi = (form.prossimi_passi ?? []) as string[];

  // Suggerimento UX: auto-seleziona tutto al primo accesso se vuoto + non ancora salvato
  const hasAnySelection =
    selEsigenze.length > 0 || selSoluzione.length > 0 ||
    selPercheNoi.length > 0 || selIncluso.length > 0 || selPassi.length > 0;

  const preselezionaTutto = () => {
    onChange("esigenze", templateEsigenze);
    onChange("soluzione", templateSoluzione);
    onChange("perche_noi", templatePercheNoi);
    onChange("incluso_investimento", templateIncluso);
    onChange("prossimi_passi", templatePassi);
    toast.success(t("Tutti i contenuti del template applicati al preventivo"));
  };

  const sezioni: Array<{
    key: string;
    title: string;
    emoji: string;
    icon: React.ReactNode;
    count: number;
    total: number;
    body: React.ReactNode;
  }> = [
    {
      key: "esigenze",
      title: t("Esigenze del cliente"),
      emoji: "💬",
      icon: <MessageCircle className="h-4 w-4 text-orange-600" />,
      count: selEsigenze.length,
      total: templateEsigenze.length,
      body: (
        <ObjectItemsPicker
          label={t("Esigenza")}
          emoji="💬"
          templateItems={templateEsigenze}
          selectedItems={selEsigenze}
          onChange={(v) => onChange("esigenze", v as SrEsigenza[])}
          placeholderTitolo={t("Es. Spifferi e correnti d'aria")}
          placeholderDesc={t("Cosa risolve il nuovo serramento")}
        />
      ),
    },
    {
      key: "soluzione",
      title: t("Soluzione proposta"),
      emoji: "✨",
      icon: <Sparkles className="h-4 w-4 text-orange-600" />,
      count: selSoluzione.length,
      total: templateSoluzione.length,
      body: (
        <ObjectItemsPicker
          label={t("Soluzione")}
          emoji="✨"
          templateItems={templateSoluzione}
          selectedItems={selSoluzione}
          onChange={(v) => onChange("soluzione", v as SrSoluzioneItem[])}
          placeholderTitolo={t("Es. Posa qualificata UNI 11673")}
          placeholderDesc={t("Cosa proponi e perché ti distingue")}
        />
      ),
    },
    {
      key: "perche_noi",
      title: t("Perché scegliere noi (USP)"),
      emoji: "🏆",
      icon: <ListChecks className="h-4 w-4 text-orange-600" />,
      count: selPercheNoi.length,
      total: templatePercheNoi.length,
      body: (
        <StringItemsPicker
          label="USP"
          emoji="🏆"
          templateItems={templatePercheNoi}
          selectedItems={selPercheNoi}
          onChange={(v) => onChange("perche_noi", v)}
          placeholder={t("Es. Garanzia decennale scritta in contratto")}
        />
      ),
    },
    {
      key: "incluso",
      title: t("Cosa è incluso nel preventivo"),
      emoji: "✅",
      icon: <ListChecks className="h-4 w-4 text-orange-600" />,
      count: selIncluso.length,
      total: templateIncluso.length,
      body: (
        <StringItemsPicker
          label={t("Voce inclusa")}
          emoji="✅"
          templateItems={templateIncluso}
          selectedItems={selIncluso}
          onChange={(v) => onChange("incluso_investimento", v)}
          placeholder={t("Es. Sopralluogo tecnico gratuito")}
        />
      ),
    },
    {
      key: "prossimi_passi",
      title: t("Prossimi passi"),
      emoji: "👣",
      icon: <ListChecks className="h-4 w-4 text-orange-600" />,
      count: selPassi.length,
      total: templatePassi.length,
      body: (
        <StringItemsPicker
          label={t("Step")}
          emoji="👣"
          templateItems={templatePassi}
          selectedItems={selPassi}
          onChange={(v) => onChange("prossimi_passi", v)}
          placeholder={t("Es. Ci vediamo a casa tua per la consulenza tecnica")}
        />
      ),
    },
  ];

  // «Applica tutto» continua a portare anche le esigenze nel preventivo: qui si nasconde solo
  // l'editor, che è già in cima al passo.
  const sezioniVisibili = senzaEsigenze ? sezioni.filter((s) => s.key !== "esigenze") : sezioni;
  const hasAnyTemplate = sezioni.some((s) => s.total > 0);

  const vociScelte = sezioniVisibili.reduce((n, s) => n + s.count, 0);

  return (
    <ExtraRichiudibile
      titolo={t("Contenuti del preventivo")}
      icona={<ListChecks className="h-4 w-4" />}
      descrizione={t("Soluzione proposta, perché scegliere voi, cosa è incluso e prossimi passi.")}
      stato={vociScelte > 0 ? t(vociScelte === 1 ? "{n} voce scelta" : "{n} voci scelte", { n: vociScelte }) : null}
      aperto={aperto}
      onApertoChange={setAperto}
    >
      <div className="flex flex-wrap items-center gap-3 max-md:justify-end">
        <div className="min-w-[220px] flex-1 max-md:hidden">
          <p className="mb-1.5 text-[11px] leading-snug text-muted-foreground">
            {t("Scegli quali voci della tua libreria dei modelli includere per questo cliente. Puoi anche aggiungerne di personalizzate solo per questo preventivo.")}
          </p>
          <p className="text-[11px] leading-snug text-slate-700">
            <strong>{t("Suggerimento:")}</strong> {t("applica tutti i contenuti e poi rifinisci. Più veloce per il commerciale, più completo per il cliente.")}
          </p>
        </div>
        {hasAnyTemplate && (
          <Button variant="outline"
            size="sm"
            onClick={preselezionaTutto}
            className="tap-compact border-orange-300 text-orange-700 hover:bg-orange-50 hover:text-orange-800 dark:border-orange-500/40 dark:text-orange-300 gap-1 shrink-0 max-md:h-8"
          >
            <ChevronRight className="h-3.5 w-3.5" />
            {hasAnySelection ? t("Riapplica tutto") : t("Applica tutto")}
          </Button>
        )}
      </div>

      {!hasAnyTemplate && (
        <SrCallout variant="warning" className="max-md:hidden">
          {t("La libreria dei modelli è vuota. Configurala in")} <strong>{t("Impostazioni → Modelli preventivi e contratti → Moduli → Serramenti")}</strong> {t("per accelerare la compilazione dei preventivi.")}
        </SrCallout>
      )}

      <Card>
        <CardContent className="p-0">
          <Accordion type="multiple" className="w-full">
            {sezioniVisibili.map((s) => (
              <AccordionItem key={s.key} value={s.key} className="border-b last:border-b-0">
                <AccordionTrigger className="px-4 py-3 hover:no-underline hover:bg-orange-50/40 max-md:px-3 max-md:py-2.5">
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    {s.icon}
                    <span className="min-w-0 text-left text-sm font-semibold text-slate-900">{s.title}</span>
                    <span className={
                      "text-[10px] px-2 py-0.5 rounded-full font-semibold ml-auto mr-2 shrink-0 whitespace-nowrap " +
                      (s.count > 0
                        ? "bg-orange-100 text-orange-600"
                        : "bg-slate-100 text-slate-500")
                    }>{t("{count} di {total} scelte", { count: String(s.count ?? ""), total: s.total + Math.max(0, s.count - s.total) })}</span>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="px-4 pb-4 pt-1 max-md:px-3 max-md:pb-3">
                  {s.body}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </CardContent>
      </Card>

      <SrCallout variant="info" className="max-md:hidden">
        {t("Le voci che selezioni qui andranno nel PDF cliente nelle rispettive sezioni:")}
        <ul className="list-disc list-inside mt-1 space-y-0.5">
          <li><strong>{senzaEsigenze ? t("Soluzione") : t("Esigenze + Soluzione")}</strong> {t("→ Pagina 1 (Proposta)")}</li>
          <li><strong>{t("Cosa è incluso")}</strong> {t("→ Pagina economica")}</li>
          <li><strong>{t("Perché noi + Prossimi passi")}</strong> {t("→ fine PDF (chiusura)")}</li>
        </ul>
      </SrCallout>
    </ExtraRichiudibile>
  );
}
