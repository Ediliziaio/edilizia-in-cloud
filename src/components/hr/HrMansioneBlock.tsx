/**
 * HrMansioneBlock — mansionario della persona: responsabilità ereditate dal ruolo (sola lettura), responsabilità
 * in più della persona, «Applica KPI del ruolo» e catalogo. La mansione (mansione_id) si sceglie sopra, in SchedaRuolo,
 * e le responsabilità in più si salvano con la scheda: aggiungendone due di fila la seconda cancellava la prima.
 */
import { useMemo, useState } from "react";
import { useHrMansioni } from "@/hooks/useHrMansioni";
import { useHrKpi, useHrKpiMutations } from "@/hooks/useHrKpi";
import { HrMansioniCatalogDialog } from "@/components/hr/HrMansioniCatalogDialog";
import type { HrMansione } from "@/types/hr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Plus, X, Loader2, Settings2, Sparkles, ShieldCheck } from "lucide-react";
import { SezioneScheda } from "@/components/hr/scheda/CampiScheda";
import { useBozzaScheda } from "@/components/hr/scheda/bozze";
import { toast } from "sonner";
import { mansioneDiversaDalCatalogo } from "@/lib/personale/schedaPersona";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  profiloId: string;
  companyId: string;
  mansioneId: string | null;
  /** Il nome scritto sulla persona: se non è quello del catalogo le responsabilità sarebbero di un altro ruolo. */
  mansione: string | null;
  responsabilita: string[];
  onResponsabilita: (v: string[]) => void;
}

export function HrMansioneBlock({ profiloId, companyId, mansioneId, mansione, responsabilita: extra, onResponsabilita }: Props) {
  const t = useT();
  const { data: mansioni = [] } = useHrMansioni(companyId);
  const { data: kpis = [] } = useHrKpi(profiloId);
  const { create } = useHrKpiMutations(profiloId, companyId);

  const [catalogOpen, setCatalogOpen] = useState(false);
  const [extraInput, setExtraInput] = useState("");
  useBozzaScheda(!!extraInput.trim(), t("Responsabilità extra della persona"), "ruolo");
  const [applying, setApplying] = useState(false);

  const selected: HrMansione | undefined = useMemo(
    () => mansioni.find((m) => m.id === mansioneId),
    [mansioni, mansioneId],
  );

  const diverso = mansioneDiversaDalCatalogo(selected?.nome, mansione);

  const addExtra = () => {
    const v = extraInput.trim();
    if (!v) return;
    if (!extra.includes(v)) onResponsabilita([...extra, v]);
    setExtraInput("");
  };

  const applyKpi = async () => {
    if (!selected || (selected.kpi_suggeriti ?? []).length === 0) return;
    setApplying(true);
    try {
      const existing = new Set(kpis.map((k) => k.nome.trim().toLowerCase()));
      let created = 0, skipped = 0;
      for (const sug of selected.kpi_suggeriti) {
        if (!sug.nome.trim()) continue;
        if (existing.has(sug.nome.trim().toLowerCase())) { skipped++; continue; }
        await create.mutateAsync({
          nome: sug.nome,
          unita: sug.unita,
          target: sug.target,
          direzione: sug.direzione,
          periodo: sug.periodo,
          tipo: "manuale",
          origine_mansione_id: selected.id,
        });
        existing.add(sug.nome.trim().toLowerCase());
        created++;
      }
      toast.success(`${created} KPI creati${skipped ? `, ${skipped} già presenti` : ""}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Errore applicazione KPI"));
    } finally {
      setApplying(false);
    }
  };

  return (
    <SezioneScheda titolo={t("Responsabilità")} azione={
      <Button type="button" size="sm" variant="ghost" onClick={() => setCatalogOpen(true)}>
        <Settings2 className="mr-1 h-4 w-4" aria-hidden="true" />{t("Gestisci catalogo")}
      </Button>
    }>
      {selected && diverso && (
        <p className="text-xs text-muted-foreground">{t("Le responsabilità del ruolo compaiono quando la mansione è quella del catalogo.")}</p>
      )}
      {selected && !diverso && (
        <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-sm font-medium">
              <ShieldCheck className="h-4 w-4 text-muted-foreground" />
              {t("Responsabilità del ruolo")}
            </div>
            {(selected.kpi_suggeriti ?? []).length > 0 && (
              <Button type="button" size="sm" variant="outline" onClick={applyKpi} disabled={applying}>
                {applying ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Sparkles className="h-4 w-4 mr-1" />}
                {t("Applica KPI del ruolo")}
              </Button>
            )}
          </div>
          {selected.descrizione && <p className="text-xs text-muted-foreground">{selected.descrizione}</p>}
          {(selected.responsabilita ?? []).length > 0 ? (
            <ul className="list-disc pl-5 text-sm space-y-0.5">
              {selected.responsabilita.map((r, i) => <li key={i}>{r}</li>)}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">{t("Nessuna responsabilità definita per questo ruolo.")}</p>
          )}
        </div>
      )}

      <div>
        <Label htmlFor="hr-responsabilita-extra">{t("Responsabilità extra della persona")}</Label>
        <div className="flex gap-2 mt-1">
          <Input
            id="hr-responsabilita-extra"
            value={extraInput}
            onChange={(e) => setExtraInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addExtra(); } }}
            placeholder={t("Aggiungi una responsabilità specifica e premi Invio")}
          />
          <Button type="button" variant="outline" onClick={addExtra} disabled={!extraInput.trim()} aria-label={t("Aggiungi")}>
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5 mt-2">
          {extra.map((r, i) => (
            <Badge key={i} variant="secondary" className="gap-1">
              {r}
              <button type="button" className="-m-1 p-1" aria-label={t("Rimuovi {nome}", { nome: r })} onClick={() => onResponsabilita(extra.filter((_, idx) => idx !== i))}><X className="h-3 w-3" aria-hidden="true" /></button>
            </Badge>
          ))}
        </div>
      </div>

      <HrMansioniCatalogDialog open={catalogOpen} onOpenChange={setCatalogOpen} companyId={companyId} />
    </SezioneScheda>
  );
}
