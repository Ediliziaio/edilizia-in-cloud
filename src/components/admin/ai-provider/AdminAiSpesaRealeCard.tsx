/**
 * AdminAiSpesaRealeCard — quanto spendo davvero in AI, e quanto rivendo.
 *
 * PERCHE' ESISTE: il pannello "Overview Margini" chiama
 * `get_ai_economics_dashboard`, che legge `ai_model_usage_log` — 7 righe.
 * Gli addebiti veri stanno in `ai_call_ledger` — 1073 righe. Il superadmin
 * stava guardando lo 0,65% della propria spesa. Questa card legge la fonte
 * giusta, senza intermediari.
 *
 * La colonna che conta e' il MOLTIPLICATORE effettivo (incassato / speso):
 * e' il ricarico vero, quello che finisce in banca, non quello dichiarato nel
 * listino. Sotto la soglia minima la riga si accende.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { cn } from "@/lib/utils";
import { Wallet, TriangleAlert } from "lucide-react";

/** Ricarico minimo accettabile sulla rivendita. Sotto, si vende troppo basso. */
const MOLTIPLICATORE_MINIMO = 3;

const PERIODI = [
  { key: "30", label: "30 giorni", giorni: 30 },
  { key: "90", label: "90 giorni", giorni: 90 },
  { key: "all", label: "Sempre", giorni: null as number | null },
];

interface RigaLedger {
  tier_key: string | null;
  task_key: string | null;
  chiamate: number;
  cost_real_eur: number | null;
  cost_billed_eur: number | null;
}

const eur = (n: number) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 2, useGrouping: "always" }).format(n);
const eur4 = (n: number) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 4, useGrouping: "always" }).format(n);

function aggrega(righe: RigaLedger[], chiave: (r: RigaLedger) => string) {
  const m = new Map<string, { nome: string; n: number; speso: number; incassato: number }>();
  for (const r of righe) {
    const k = chiave(r) || "(non classificato)";
    const acc = m.get(k) ?? { nome: k, n: 0, speso: 0, incassato: 0 };
    acc.n += Number(r.chiamate ?? 1);
    acc.speso += Number(r.cost_real_eur ?? 0);
    acc.incassato += Number(r.cost_billed_eur ?? 0);
    m.set(k, acc);
  }
  return [...m.values()]
    .map((x) => ({ ...x, margine: x.incassato - x.speso, mult: x.speso > 0 ? x.incassato / x.speso : null }))
    .sort((a, b) => b.speso - a.speso);
}

export function AdminAiSpesaRealeCard() {
  const [periodo, setPeriodo] = useState("30");
  const giorni = PERIODI.find((p) => p.key === periodo)?.giorni ?? null;

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-ai-spesa-reale", periodo],
    refetchInterval: 60_000,
    queryFn: async () => {
      // Costi e margini non sono più leggibili dalle tabelle grezze (GRANT per
      // colonna, 15/11/2026): li dà la funzione riservata agli admin, già sommati.
      const { data, error } = await supabase.rpc("admin_ai_spesa_reale", { p_giorni: giorni ?? undefined });
      if (error) throw error;
      return (data ?? []) as RigaLedger[];
    },
  });

  if (isLoading) return <Skeleton className="h-56 w-full" />;
  if (error) {
    return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">Impossibile leggere il registro chiamate AI: {(error as Error).message}</p>;
  }

  const righe = data ?? [];
  const speso = righe.reduce((s, r) => s + Number(r.cost_real_eur ?? 0), 0);
  const incassato = righe.reduce((s, r) => s + Number(r.cost_billed_eur ?? 0), 0);
  const margine = incassato - speso;
  const multGlobale = speso > 0 ? incassato / speso : null;

  const perTier = aggrega(righe, (r) => r.tier_key ?? "");
  const perTask = aggrega(righe, (r) => r.task_key ?? "").slice(0, 8);
  const sottoSoglia = perTier.filter((t) => t.mult != null && t.mult < MOLTIPLICATORE_MINIMO);

  const colore = (mult: number | null) =>
    mult == null ? "text-muted-foreground"
      : mult < 1 ? "font-semibold text-destructive"
      : mult < MOLTIPLICATORE_MINIMO ? "font-semibold text-orange-700 dark:text-orange-300"
      : "text-emerald-700 dark:text-emerald-400";
  const volte = (mult: number | null) => (mult != null ? `${mult.toFixed(1)}x` : "—");

  return (
    <>
      <NumeriPagina titolo="Spesa AI reale" icona={Wallet} numeri={righe.length === 0 ? [] : [
        { nome: "Speso", valore: eur(speso), spiega: "Costo del provider, dal registro degli addebiti" },
        { nome: "Addebitato ai clienti", valore: eur(incassato) },
        { nome: "Margine", valore: eur(margine), tono: margine < 0 ? "critico" : undefined },
        { nome: "Ricarico effettivo", valore: volte(multGlobale), tono: multGlobale == null || multGlobale >= MOLTIPLICATORE_MINIMO ? undefined : multGlobale < 1 ? "critico" : "attenzione", spiega: "Calcolato sugli addebiti realmente registrati, non sul markup dichiarato a listino" },
        { nome: "Chiamate riuscite", valore: righe.length.toLocaleString("it-IT") },
      ]} destra={<VisteElenco label="Periodo della spesa AI" valore={periodo} onCambia={setPeriodo} viste={PERIODI.map((p) => ({ id: p.key, nome: p.label }))} />} />

      {righe.length === 0 ? (
        <p className="rounded-xl border bg-card px-3 py-2 text-sm text-muted-foreground">Nessuna chiamata AI riuscita nel periodo scelto.</p>
      ) : (
        <>
          {sottoSoglia.length > 0 && (
            <p role="status" className="flex items-start gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
              <span><b>{sottoSoglia.length} tier sotto il {MOLTIPLICATORE_MINIMO}x</b> ({sottoSoglia.map((t) => t.nome).join(", ")}). Su questi stai rivendendo troppo vicino al costo.</span>
            </p>
          )}
          <div className="grid items-start gap-3 lg:grid-cols-2">
            {([["Per tier", perTier], ["Dove va la spesa (primi 8 compiti)", perTask]] as const).map(([titolo, voci]) => (
              <Card key={titolo} className="overflow-hidden"><CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow className="whitespace-nowrap">
                      <TableHead>{titolo}</TableHead>
                      <TableHead className="text-right">Speso</TableHead>
                      <TableHead className="text-right">Addebitato</TableHead>
                      <TableHead className="text-right">Ricarico</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {voci.map((t) => (
                      <TableRow key={t.nome} className="whitespace-nowrap">
                        <TableCell className="max-w-60 truncate font-medium" title={t.nome}>{t.nome}</TableCell>
                        <TableCell className="text-right tabular-nums">{eur4(t.speso)}</TableCell>
                        <TableCell className="text-right tabular-nums">{eur4(t.incassato)}</TableCell>
                        <TableCell className={cn("text-right tabular-nums", colore(t.mult))}>{volte(t.mult)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent></Card>
            ))}
          </div>
        </>
      )}
    </>
  );
}
