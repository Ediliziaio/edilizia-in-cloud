/**
 * CrmProductCards — riga "PRODOTTI · PERFORMANCE & LTV" del tab Cluster & LTV.
 *
 * Guidata dal catalogo gestibile `aedix_product_lines`. Finché la migration non
 * è applicata (tabella assente) usa un FALLBACK col seed dei 5 servizi, così le
 * card si vedono comunque. I conteggi/conv per-prodotto restano vuoti finché le
 * opportunità non vengono taggate con product_line_id.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { supabase } from "@/integrations/supabase/client";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Cloud, Megaphone, Trophy, BarChart3, Handshake, Package } from "lucide-react";
import { Riquadro } from "./Riquadro";

interface ProductLine {
  id?: string;
  slug: string;
  nome: string;
  tipo: string | null;
  descrizione: string | null;
  colore: string | null;
  icona: string | null;
  ltv_target: number;
  quota_mensile: number;
  prezzo_indicativo: number;
}

// Fallback = stesso seed della migration, così la riga si vede anche prima
// di applicare la tabella.
const DEFAULTS: ProductLine[] = [
  { slug: "eic_saas", nome: "Edilizia in Cloud", tipo: "SaaS · abbonamento annuale", descrizione: null, colore: "hsl(var(--chart-3))", icona: "Cloud", ltv_target: 2670, quota_mensile: 15, prezzo_indicativo: 1200 },
  { slug: "marketing_edile", nome: "Marketing Edile", tipo: "Agenzia · retainer mensile", descrizione: null, colore: "hsl(var(--chart-2))", icona: "Megaphone", ltv_target: 8400, quota_mensile: 5, prezzo_indicativo: 1500 },
  { slug: "vendita_edile", nome: "Vendita Edile", tipo: "Corso · una tantum + upsell", descrizione: null, colore: "hsl(var(--chart-4))", icona: "Trophy", ltv_target: 1490, quota_mensile: 8, prezzo_indicativo: 990 },
  { slug: "numeri_edilizia", nome: "Numeri in Edilizia", tipo: "Controllo gestione · continuativo", descrizione: null, colore: "hsl(var(--chart-1))", icona: "BarChart3", ltv_target: 5760, quota_mensile: 4, prezzo_indicativo: 800 },
  { slug: "delega_edilizia", nome: "Delega in Edilizia", tipo: "Outsourcing · retainer mensile", descrizione: null, colore: "hsl(var(--chart-5))", icona: "Handshake", ltv_target: 14400, quota_mensile: 2, prezzo_indicativo: 2000 },
];

const ICONS: Record<string, typeof Cloud> = { Cloud, Megaphone, Trophy, BarChart3, Handshake, Package };

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(Math.round(n || 0));

export function CrmProductCards({ companyId }: { companyId: string }) {
  const q = useQuery({
    queryKey: ["crm-dash", "product-lines", companyId],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from("aedix_product_lines") as any)
        .select("id,slug,nome,tipo,descrizione,colore,icona,ltv_target,quota_mensile,prezzo_indicativo,attivo,ordine")
        .eq("attivo", true)
        .order("ordine", { ascending: true });
      if (error || !data || data.length === 0) return DEFAULTS; // fallback al seed
      return data as ProductLine[];
    },
  });

  const trattative = useQuery({
    queryKey: ["crm-dash", "product-lines-opp", companyId],
    staleTime: 60_000,
    queryFn: () => leggiTutteLeRighe<{ product_line_id: string | null; status: string | null; won_at: string | null }>((da, a) =>
      supabase.from("marketing_opportunities").select("product_line_id,status,won_at").eq("company_id", companyId).is("deleted_at", null).order("id").range(da, a)),
  });
  const [inizioMese] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); });

  const products = q.data ?? DEFAULTS;
  const righe = trattative.data ?? [];
  const aperte = righe.filter((o) => (o.status ?? "open") === "open");
  const senza = aperte.filter((o) => !o.product_line_id).length;
  const cella = (n: number) => (trattative.isSuccess ? n : "—");

  return (
    <Riquadro titolo="Prodotti e obiettivi" icona={Package} tabella
      piede={senza > 0 && <>{senza === aperte.length ? `Nessuna delle ${aperte.length} trattative aperte` : `${aperte.length - senza} trattative aperte su ${aperte.length}`} ha un prodotto indicato: le colonne «Aperte» e «Vinte» contano solo quelle.</>}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Prodotto</TableHead>
            <TableHead>Tipo</TableHead>
            <TableHead className="text-right">Aperte</TableHead>
            <TableHead className="text-right">Vinte nel mese</TableHead>
            <TableHead className="text-right">Obiettivo del mese</TableHead>
            <TableHead className="text-right">Prezzo da</TableHead>
            <TableHead className="text-right">Valore cliente atteso</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {products.map((p) => {
            const Icon = ICONS[p.icona ?? "Package"] ?? Package;
            const sue = p.id ? righe.filter((o) => o.product_line_id === p.id) : [];
            const vinte = sue.filter((o) => o.status === "won" && o.won_at && new Date(o.won_at).getTime() >= inizioMese).length;
            return (
              <TableRow key={p.slug} className="whitespace-nowrap">
                <TableCell><span className="flex items-center gap-2 font-medium"><Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />{p.nome}</span></TableCell>
                <TableCell className="text-muted-foreground">{p.tipo ?? "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{cella(sue.filter((o) => (o.status ?? "open") === "open").length)}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{cella(vinte)}</TableCell>
                <TableCell className="text-right tabular-nums">{p.quota_mensile}</TableCell>
                <TableCell className="text-right tabular-nums">{eur(p.prezzo_indicativo)}</TableCell>
                <TableCell className="text-right tabular-nums">{eur(p.ltv_target)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Riquadro>
  );
}
