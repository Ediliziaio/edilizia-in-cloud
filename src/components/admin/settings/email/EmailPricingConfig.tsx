import { InterruttoreConferma } from "@/components/admin/InterruttoreConferma";
import { useState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Mail } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { calculateMarginPercent, formatEur } from "@/modules/ai-agents/lib/creditCalculator";

interface EmailPricingRow {
  id: string;
  provider: string;
  label: string | null;
  cost_real_per_email: number;
  cost_billed_per_email: number;
  markup_multiplier: number;
  is_active: boolean;
}

export function EmailPricingConfig() {
  const queryClient = useQueryClient();
  const [globalMarkup, setGlobalMarkup] = useState("3.0");
  const [editedPricing, setEditedPricing] = useState<EmailPricingRow[]>([]);
  const [dirtyRows, setDirtyRows] = useState<Set<string>>(new Set());
  const [isApplying, setIsApplying] = useState(false);
  // Draft stringa per gli input numerici: svuotare il campo non deve far
  // saltare il valore a un default (parseFloat(...) || N) sotto le dita.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftKey = (id: string, field: string) => `${id}:${field}`;

  const { data: pricing, isLoading } = useQuery({
    queryKey: ["email-pricing"],
    queryFn: async (): Promise<EmailPricingRow[]> => {
      const { data, error } = await supabase
        .from("email_pricing" as never)
        .select("*")
        .order("cost_real_per_email", { ascending: true });
      if (error) throw error;
      return (data as unknown as EmailPricingRow[]) ?? [];
    },
  });

  // Ref per leggere le righe dirty nell'effect di merge senza metterle
  // nelle deps (un dep su dirtyRows farebbe ri-sincronizzare con dati
  // stale al save). Deve stare PRIMA dell'effect di merge.
  const dirtyRowsRef = useRef(dirtyRows);
  useEffect(() => {
    dirtyRowsRef.current = dirtyRows;
  }, [dirtyRows]);

  useEffect(() => {
    if (!pricing) return;
    // Merge: le righe con modifiche non salvate NON vengono sovrascritte
    // dal refetch (l'invalidate di un'altra riga resettava tutto).
    setEditedPricing((prev) =>
      pricing.map((serverRow) => {
        const local = prev.find((r) => r.id === serverRow.id);
        return dirtyRowsRef.current.has(serverRow.id) && local ? local : serverRow;
      })
    );
  }, [pricing]);

  const updateRow = (id: string, field: keyof EmailPricingRow, value: unknown) => {
    setEditedPricing((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const updated = { ...r, [field]: value };
        if (field === "cost_real_per_email" || field === "markup_multiplier") {
          updated.cost_billed_per_email = Number(
            ((updated.cost_real_per_email || 0) * (updated.markup_multiplier || 3)).toFixed(6)
          );
        }
        return updated;
      })
    );
    setDirtyRows((prev) => new Set(prev).add(id));
  };

  const handleNumericChange = (
    id: string,
    field: "cost_real_per_email" | "markup_multiplier",
    raw: string
  ) => {
    setDrafts((prev) => ({ ...prev, [draftKey(id, field)]: raw }));
    const parsed = parseFloat(raw);
    if (!isNaN(parsed)) {
      updateRow(id, field, parsed);
    } else {
      // Campo vuoto/non parsabile: la riga resta dirty ma il valore
      // precedente non viene sostituito da un default.
      setDirtyRows((prev) => new Set(prev).add(id));
    }
  };

  const validateRow = (row: EmailPricingRow): string | null => {
    const realDraft = drafts[draftKey(row.id, "cost_real_per_email")];
    const markupDraft = drafts[draftKey(row.id, "markup_multiplier")];
    if (realDraft !== undefined && isNaN(parseFloat(realDraft))) return "Costo reale non valido";
    if (markupDraft !== undefined && isNaN(parseFloat(markupDraft))) return "Markup non valido";
    if (row.cost_real_per_email < 0) return "Il costo reale deve essere ≥ 0";
    if (row.markup_multiplier < 1) return "Il markup deve essere almeno 1.0";
    return null;
  };

  const clearRowDrafts = (id: string) => {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[draftKey(id, "cost_real_per_email")];
      delete next[draftKey(id, "markup_multiplier")];
      return next;
    });
  };

  const savePricingRow = async (row: EmailPricingRow) => {
    const validationError = validateRow(row);
    if (validationError) { toast.error(validationError); return; }
    const { error } = await supabase
      .from("email_pricing" as never)
      .update({
        cost_real_per_email: row.cost_real_per_email,
        cost_billed_per_email: row.cost_billed_per_email,
        markup_multiplier: row.markup_multiplier,
        is_active: row.is_active,
        updated_at: new Date().toISOString(),
      } as never)
      .eq("id" as never, row.id as never);

    if (error) { toast.error("Errore nel salvataggio"); return; }
    toast.success(`Tariffa "${row.label || row.provider}" aggiornata`);
    setDirtyRows((prev) => { const next = new Set(prev); next.delete(row.id); return next; });
    clearRowDrafts(row.id);
    queryClient.invalidateQueries({ queryKey: ["email-pricing"] });
  };

  // Salvataggio immediato on-toggle: azione atomica per riga, non passa
  // dallo stato dirty (il flip locale senza save si perdeva).
  const toggleActive = async (row: EmailPricingRow, value: boolean) => {
    setEditedPricing((prev) => prev.map((r) => (r.id === row.id ? { ...r, is_active: value } : r)));
    const { error } = await supabase
      .from("email_pricing" as never)
      .update({ is_active: value, updated_at: new Date().toISOString() } as never)
      .eq("id" as never, row.id as never);
    if (error) {
      setEditedPricing((prev) => prev.map((r) => (r.id === row.id ? { ...r, is_active: !value } : r)));
      toast.error("Errore nell'aggiornamento dello stato");
      return;
    }
    toast.success(`Tariffa "${row.label || row.provider}" ${value ? "attivata" : "disattivata"}`);
    queryClient.invalidateQueries({ queryKey: ["email-pricing"] });
  };

  const applyGlobalMarkup = async () => {
    const markup = parseFloat(globalMarkup);
    if (isNaN(markup) || markup < 1) { toast.error("Markup deve essere almeno 1.0"); return; }
    // Base di calcolo = valori salvati (pricing), non lo stato locale non
    // salvato: evita di scrivere billed incoerenti col cost_real in DB.
    const rows = pricing ?? [];
    if (rows.length === 0) { toast.error("Nessuna tariffa da aggiornare"); return; }
    setIsApplying(true);
    try {
      let done = 0;
      for (const row of rows) {
        const newBilled = Number((row.cost_real_per_email * markup).toFixed(6));
        const { error } = await supabase
          .from("email_pricing" as never)
          .update({ markup_multiplier: markup, cost_billed_per_email: newBilled, updated_at: new Date().toISOString() } as never)
          .eq("id" as never, row.id as never);
        if (error) {
          toast.error(`Errore: applicate ${done} tariffe su ${rows.length}`, {
            description: error.message ?? "Aggiornamento interrotto.",
          });
          return;
        }
        done++;
      }
      toast.success(`Markup ${markup}x applicato a tutte le tariffe`);
    } finally {
      setIsApplying(false);
      queryClient.invalidateQueries({ queryKey: ["email-pricing"] });
    }
  };

  // Bonus signup settings
  const { data: bonusSettings } = useQuery({
    queryKey: ["platform-settings-email-bonus"],
    queryFn: async () => {
      const { data } = await supabase
        .from("platform_settings" as never)
        .select("key, value")
        .in("key" as never, ["email_signup_bonus_eur"] as never);
      return (data as unknown as { key: string; value: string }[]) ?? [];
    },
  });


  const [bozzaBonus, setBozzaBonus] = useState<string | null>(null);
  const signupBonus = bozzaBonus ?? (bonusSettings?.find((s) => s.key === "email_signup_bonus_eur")?.value || "1.00");

  const saveSignupBonus = async () => {
    const { error } = await supabase
      .from("platform_settings" as never)
      .upsert({ key: "email_signup_bonus_eur", value: signupBonus, updated_at: new Date().toISOString() } as never, { onConflict: "key" as never });
    if (error) {
      toast.error("Errore salvataggio bonus signup", {
        description: error.message ?? "Impossibile salvare la configurazione.",
      });
      return;
    }
    toast.success("Bonus signup salvato");
    queryClient.invalidateQueries({ queryKey: ["platform-settings-email-bonus"] });
  };

  const previewReal = 0.0001;
  const previewMarkup = parseFloat(globalMarkup) || 3;
  const previewBilled = previewReal * previewMarkup;
  const previewMarginPct = calculateMarginPercent(previewBilled, previewReal);

  return (
    <Card className="overflow-hidden">
      <CardHeader className="space-y-0.5 p-3">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold"><Mail className="h-4 w-4" /> Prezzi Email & Markup</CardTitle>
        <p className="text-xs text-muted-foreground">Costo reale per email e prezzo addebitato alle aziende.</p>
      </CardHeader>
      <CardContent className="p-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-3 py-2 text-xs">
          <Label htmlFor="markup-email" className="text-xs" title="Applica a tutte le tariffe email">Moltiplicatore markup globale</Label>
          <Input
            id="markup-email" type="number" step={0.5} min={1}
            value={globalMarkup}
            onChange={(e) => setGlobalMarkup(e.target.value)}
            className="h-8 w-20 text-right text-xs tabular-nums"
          />
          <span className="tabular-nums text-muted-foreground">
            Costo reale {formatEur(previewReal, 4)}/email × {previewMarkup} = <strong className="text-foreground">{formatEur(previewBilled, 4)}/email</strong> pagato dall'azienda
            {" · "}margine {previewMarginPct}%, {formatEur(previewBilled - previewReal, 4)} per email
          </span>
          <Button size="sm" variant="outline" className="ml-auto h-8 text-xs" onClick={applyGlobalMarkup} disabled={isApplying}>
            {isApplying ? "Applicazione in corso..." : "Applica markup a tutte le tariffe"}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2">
          <Label htmlFor="bonus-crediti-email" className="mr-auto text-xs">Bonus crediti email al signup <span className="font-normal text-muted-foreground">— crediti gratuiti assegnati a ogni nuova azienda</span></Label>
          <Input
            id="bonus-crediti-email" type="number" step={0.5} min={0}
            value={signupBonus}
            onChange={(e) => setBozzaBonus(e.target.value)}
            className="h-8 w-24 text-right text-xs tabular-nums"
          />
          <span className="text-xs text-muted-foreground">€</span>
          <Button size="sm" variant="outline" className="h-8 text-xs" onClick={saveSignupBonus}>Salva</Button>
        </div>

        {isLoading ? (
          <Skeleton className="m-3 h-[200px]" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="whitespace-nowrap">
                <TableHead>Tariffa</TableHead>
                <TableHead>Provider</TableHead>
                <TableHead className="text-right">Costo reale (€/email)</TableHead>
                <TableHead className="text-right">Markup</TableHead>
                <TableHead className="text-right">Costo azienda (€/email)</TableHead>
                <TableHead className="text-right">Margine</TableHead>
                <TableHead>Attiva</TableHead>
                <TableHead><span className="sr-only">Salva</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {editedPricing.map((row) => {
                const marginPct = calculateMarginPercent(row.cost_billed_per_email, row.cost_real_per_email);
                const nome = row.label || row.provider;
                return (
                  <TableRow key={row.id} className="whitespace-nowrap">
                    <TableCell className="max-w-64 truncate font-medium" title={nome}>{nome}</TableCell>
                    <TableCell className="text-muted-foreground">{row.provider}</TableCell>
                    <TableCell className="py-1 text-right">
                      <Input type="number" step={0.00001} min={0} aria-label={`Costo reale di ${nome}`}
                        value={drafts[draftKey(row.id, "cost_real_per_email")] ?? row.cost_real_per_email}
                        onChange={(e) => handleNumericChange(row.id, "cost_real_per_email", e.target.value)}
                        className="ml-auto h-8 w-28 text-right text-xs tabular-nums" />
                    </TableCell>
                    <TableCell className="py-1 text-right">
                      <Input type="number" step={0.5} min={1} aria-label={`Markup di ${nome}`}
                        value={drafts[draftKey(row.id, "markup_multiplier")] ?? row.markup_multiplier}
                        onChange={(e) => handleNumericChange(row.id, "markup_multiplier", e.target.value)}
                        className="ml-auto h-8 w-16 text-right text-xs tabular-nums" />
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{formatEur(row.cost_billed_per_email, 6)}</TableCell>
                    <TableCell className="text-right tabular-nums">{marginPct}%</TableCell>
                    <TableCell>
                      <InterruttoreConferma acceso={row.is_active} onConferma={(v) => void toggleActive(row, v)} nome={row.is_active ? `Disattiva ${nome}` : `Attiva ${nome}`}
                        testo={(acceso) => ({
                          titolo: `${acceso ? "Attivare" : "Disattivare"} la tariffa «${nome}»?`,
                          chi: "il listino della piattaforma, uguale per tutte le aziende.",
                          effetto: "solo questo listino. Gli invii oggi non leggono queste tariffe: quello che si addebita alle aziende non cambia.",
                          conferma: acceso ? "Attiva" : "Disattiva",
                        })} />
                    </TableCell>
                    <TableCell className="py-1 text-right">
                      {dirtyRows.has(row.id) && (
                        <Button size="sm" variant="ghost" className="h-8" onClick={() => savePricingRow(row)}>Salva</Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
