/**
 * CampaignCostsCard — input delle spese marketing per canale.
 *
 * campaign_costs alimenta CPL/CAC/ROAS (CrmUnitEconomics, CrmChannelRoi) ma
 * non esisteva NESSUNA UI di inserimento: le card chiedevano onestamente i
 * costi e nessuno poteva inserirli. Form minimo (fonte, importo, data, nota)
 * + storico recente con elimina. La fonte è testo libero con suggerimenti
 * dalle fonti reali dei contatti, così spesa e lead si agganciano per nome.
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { importoSpesa } from "@/lib/admin/dashboardCrm";
import { useCrmSegmenti } from "./useCrmSegmenti";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Euro, Loader2, Plus, Trash2 } from "lucide-react";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { Riquadro } from "./Riquadro";

const eur = (n: number) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 2, useGrouping: "always" }).format(n);

// Data locale (Europe/Rome), NON toISOString (UTC scala di un giorno la sera).
const todayLocal = () => new Date().toLocaleDateString("en-CA");

interface CostRow {
  id: string;
  source: string;
  date: string;
  spend_amount: number;
  notes: string | null;
}

const ALTRE_FONTI = ["Meta Lead Ads", "Google Ads", "Fiere ed eventi"];

export function CampaignCostsCard({ companyId }: { companyId: string }) {
  const qc = useQueryClient();
  // Le fonti vere dei contatti: «meta_ads» non si agganciava a «Meta Lead Ads» e il costo per lead restava vuoto.
  const segmenti = useCrmSegmenti(companyId);
  const fonti = useMemo(
    () => [...new Set([...(segmenti.data?.fonti ?? []).map((f) => f.fonte), ...ALTRE_FONTI])],
    [segmenti.data],
  );
  const [nowMs] = useState(() => Date.now());
  const [source, setSource] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayLocal);
  const [notes, setNotes] = useState("");

  const costs = useQuery({
    queryKey: ["crm-dash", "campaign-costs", companyId],
    staleTime: 30_000,
    queryFn: async (): Promise<CostRow[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("campaign_costs")
        .select("id, source, date, spend_amount, notes")
        .eq("company_id", companyId)
        .order("date", { ascending: false })
        .limit(12);
      if (error) throw error;
      return (data ?? []) as CostRow[];
    },
  });

  const invalidate = () => {
    // La spesa alimenta unit economics e ROI per canale: refresh coordinato.
    qc.invalidateQueries({ queryKey: ["crm-dash", "campaign-costs", companyId] });
    qc.invalidateQueries({ queryKey: ["crm-dash", "unit-economics"] });
    qc.invalidateQueries({ queryKey: ["crm-dash", "channel-roi"] });
  };

  const addMut = useMutation({
    mutationFn: async () => {
      const spend = importoSpesa(amount);
      if (!source.trim()) throw new Error("Indica la fonte (es. Meta Lead Ads)");
      if (spend == null || spend <= 0) throw new Error("Importo non valido");
      if (!date) throw new Error("Indica la data");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).from("campaign_costs").insert({
        company_id: companyId,
        source: source.trim(),
        date,
        spend_amount: spend,
        notes: notes.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Spesa registrata");
      setAmount("");
      setNotes("");
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const delMut = useMutation({
    mutationFn: async ({ id }: CostRow) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from("campaign_costs")
        .delete()
        .eq("id", id)
        .eq("company_id", companyId);
      if (error) throw error;
    },
    onSuccess: (_, { id, source, date, spend_amount, notes }) => {
      toast.success("Spesa eliminata", {
        action: {
          label: "Annulla",
          onClick: async () => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const { error } = await (supabase as any).from("campaign_costs").insert({ id, company_id: companyId, source, date, spend_amount, notes });
            if (error) toast.error("Spesa non ripristinata");
            invalidate();
          },
        },
      });
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const totale30gg = useMemo(() => {
    const cutoff = nowMs - 30 * 86_400_000;
    return (costs.data ?? [])
      .filter((c) => new Date(c.date).getTime() >= cutoff)
      .reduce((s, c) => s + (c.spend_amount ?? 0), 0);
  }, [costs.data, nowMs]);

  const campo = "h-8 text-xs";
  return (
    <Riquadro titolo="Spese per canale" icona={Euro} nota={`ultimi 30gg: ${eur(totale30gg)}`} tabella>
      <form className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5.5rem_9rem_auto]" onSubmit={(e) => { e.preventDefault(); if (!addMut.isPending) addMut.mutate(); }}>
        <Input list="campaign-cost-sources" placeholder="Fonte (es. Meta Lead Ads)" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Fonte della spesa" className={cn(campo, "max-sm:col-span-2")} />
        <datalist id="campaign-cost-sources">{fonti.map((s) => <option key={s} value={s} />)}</datalist>
        <Input placeholder="Nota (es. campagna Nord)" title="Facoltativa — es. campagna 'Ristrutturatori Nord'" value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Nota" className={cn(campo, "max-sm:col-span-2")} />
        <Input type="text" inputMode="decimal" placeholder="€" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Importo in euro" className={campo} />
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Data della spesa" className={campo} />
        <Button type="submit" size="sm" variant="outline" className={cn(BOTTONE_SECONDARIO, "max-sm:col-span-2")} disabled={addMut.isPending}>
          {addMut.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />} Aggiungi
        </Button>
      </form>
      {costs.isLoading ? (
        <div className="flex justify-center border-t py-6 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /></div>
      ) : (costs.data ?? []).length === 0 ? (
        <p className="border-t px-3 py-4 text-center text-sm text-muted-foreground">Nessuna spesa registrata: aggiungi la prima qui sopra per calcolare il costo per lead e per cliente.</p>
      ) : (
        <Table wrapperClassName="max-h-72 border-t">
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead><TableHead>Fonte</TableHead><TableHead>Nota</TableHead><TableHead className="text-right">Importo</TableHead><TableHead><span className="sr-only">Elimina</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(costs.data ?? []).map((c) => (
              <TableRow key={c.id}>
                <TableCell className="tabular-nums">{new Date(c.date).toLocaleDateString("it-IT")}</TableCell>
                <TableCell className="font-medium">{c.source}</TableCell>
                <TableCell className="max-w-56 truncate" title={c.notes ?? undefined}>{c.notes || "—"}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{eur(c.spend_amount)}</TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => delMut.mutate(c)} disabled={delMut.isPending} aria-label={`Elimina spesa ${c.source} del ${c.date}`}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Riquadro>
  );
}
