/**
 * ServiziFatturatoTab — tab "Servizi" di /admin/fatturato (Fase 3).
 *
 * Fatturato + incassato dei servizi (consulenze, agenzia, performance…) — SEPARATO
 * da Edilizia in Cloud (SaaS/Stripe). Aggrega public.aedix_service_billings per
 * servizio, categoria, società e mese, e stima il ricorrente attivo dai
 * clienti-servizio. Fonte del "voglio vedere fatturato e incassato dei servizi".
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { BrandTrendChart } from "@/components/admin/BrandTrendChart";
import { leggiTutto } from "@/components/admin/settings/letturaServizi";
import { oggiLocale } from "@/components/admin/settings/formatoServizi";
import { contiPerContratto, ricorrenteMese, sommaConti } from "@/components/admin/settings/contiServizi";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { cn } from "@/lib/utils";
import { Loader2, Package, Wallet, Users, AlertTriangle } from "lucide-react";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sb = () => supabase as any;
const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(Math.round(n || 0));
const monthKey = (d: string) => d.slice(0, 7);
const monthShort = (k: string) => new Date(k + "-01T00:00:00").toLocaleDateString("it-IT", { month: "short", year: "2-digit" });

interface Billing { id: string; service_client_id: string; periodo: string; importo_dovuto: number; importo_incassato: number; societa: string | null; provvigione_importo: number; provvigione_stato: string; provvigione_commerciale: string | null; righe_provvigione: { base: string; importo: number }[] | null; }
interface Client { id: string; product_line_id: string; billing_model: string; importo: number; ricorrenza: string; stato: string; cliente_nome: string; }
interface Line { id: string; nome: string; categoria: string; colore: string | null; }
const CAT_LABEL: Record<string, string> = { saas: "SaaS", consulenza: "Consulenza", agenzia: "Agenzia", performance: "Performance", una_tantum: "Una-tantum" };

export function ServiziFatturatoTab() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin", "servizi-fatturato"],
    queryFn: async () => {
      const [b, c, l] = await Promise.all([
        leggiTutto<Billing>("aedix_service_billings", "id,service_client_id,periodo,importo_dovuto,importo_incassato,societa,provvigione_importo,provvigione_stato,provvigione_commerciale,righe_provvigione"),
        leggiTutto<Client>("aedix_service_clients", "id,product_line_id,billing_model,importo,ricorrenza,stato,cliente_nome"),
        sb().from("aedix_product_lines").select("id,nome,categoria,colore"),
      ]);
      if (l.error) throw l.error;
      return {
        billings: b,
        clients: c,
        lines: (l.data ?? []) as Line[],
      };
    },
  });

  const agg = useMemo(() => {
    const billings = data?.billings ?? [];
    const clients = data?.clients ?? [];
    const lines = data?.lines ?? [];
    const lineMap = new Map(lines.map((l) => [l.id, l]));
    const clientMap = new Map(clients.map((c) => [c.id, c]));

    let dovuto = 0, incassato = 0, provTot = 0, provDaPagare = 0;
    const perServizio = new Map<string, { nome: string; colore: string | null; dovuto: number; incassato: number }>();
    const perCategoria = new Map<string, { dovuto: number; incassato: number }>();
    const perSocieta = new Map<string, { dovuto: number; incassato: number }>();
    const perMese = new Map<string, { dovuto: number; incassato: number }>();
    const perCommerciale = new Map<string, { tot: number; daPagare: number }>();
    const perCliente = new Map<string, { nome: string; dovuto: number; incassato: number }>();
    const perBase = new Map<string, number>();

    for (const b of billings) {
      const d = Number(b.importo_dovuto) || 0, i = Number(b.importo_incassato) || 0;
      dovuto += d; incassato += i;
      const cl = clientMap.get(b.service_client_id);
      const line = cl ? lineMap.get(cl.product_line_id) : undefined;
      const sKey = line?.id ?? "—";
      const s = perServizio.get(sKey) ?? { nome: line?.nome ?? "Senza servizio", colore: line?.colore ?? null, dovuto: 0, incassato: 0 };
      s.dovuto += d; s.incassato += i; perServizio.set(sKey, s);
      const cat = line?.categoria ?? "—";
      const cc = perCategoria.get(cat) ?? { dovuto: 0, incassato: 0 }; cc.dovuto += d; cc.incassato += i; perCategoria.set(cat, cc);
      const soc = b.societa?.trim() || "Non indicata";
      const sc = perSocieta.get(soc) ?? { dovuto: 0, incassato: 0 }; sc.dovuto += d; sc.incassato += i; perSocieta.set(soc, sc);
      const mk = monthKey(b.periodo);
      const mm = perMese.get(mk) ?? { dovuto: 0, incassato: 0 }; mm.dovuto += d; mm.incassato += i; perMese.set(mk, mm);
      const pcl = perCliente.get(b.service_client_id) ?? { nome: cl?.cliente_nome ?? "Senza nome", dovuto: 0, incassato: 0 };
      pcl.dovuto += d; pcl.incassato += i; perCliente.set(b.service_client_id, pcl);
      for (const rg of b.righe_provvigione ?? []) { const bk = rg.base === "incassato" ? "incassato" : "fatturato"; perBase.set(bk, (perBase.get(bk) ?? 0) + (Number(rg.importo) || 0)); }
      const prov = Number(b.provvigione_importo) || 0;
      if (prov > 0) {
        provTot += prov;
        if (b.provvigione_stato !== "pagata") provDaPagare += prov;
        const comm = b.provvigione_commerciale?.trim() || "Non assegnato";
        const pc = perCommerciale.get(comm) ?? { tot: 0, daPagare: 0 };
        pc.tot += prov; if (b.provvigione_stato !== "pagata") pc.daPagare += prov;
        perCommerciale.set(comm, pc);
      }
    }

    // Ricorrente attivo (stima MRR servizi) dai clienti-servizio attivi
    const mrr = clients.reduce((s, c) => s + ricorrenteMese(c), 0);

    const trend = Array.from(perMese.entries()).sort((a, b) => a[0].localeCompare(b[0])).slice(-12)
      .map(([k, v]) => ({ mese: monthShort(k), dovuto: v.dovuto, incassato: v.incassato }));

    return {
      dovuto, incassato, mrr,
      daIncassare: sommaConti([...contiPerContratto(billings, oggiLocale().slice(0, 7)).values()]).daIncassare,
      provTot, provDaPagare, margineNetto: incassato - provTot,
      servizi: Array.from(perServizio.values()).sort((a, b) => b.dovuto - a.dovuto),
      societa: Array.from(perSocieta.entries()).map(([nome, v]) => ({ nome, ...v })).sort((a, b) => b.incassato - a.incassato),
      commerciali: Array.from(perCommerciale.entries()).map(([nome, v]) => ({ nome, ...v })).sort((a, b) => b.tot - a.tot),
      categorie: Array.from(perCategoria.entries()).map(([k, v]) => ({ nome: CAT_LABEL[k] ?? (k === "—" ? "Senza categoria" : k), ...v })).sort((a, b) => b.dovuto - a.dovuto),
      clienti: Array.from(perCliente.values()).sort((a, b) => b.incassato - a.incassato).slice(0, 8),
      provBaseFatturato: perBase.get("fatturato") ?? 0,
      provBaseIncassato: perBase.get("incassato") ?? 0,
      trend,
      hasData: billings.length > 0,
    };
  }, [data]);

  if (isLoading) {
    return <div className="flex justify-center py-16 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  }
  if (isError) {
    return <Card><CardContent className="p-0"><StatoVuoto icona={AlertTriangle} titolo="Errore nel caricamento del fatturato servizi." azione={<Button variant="outline" size="sm" onClick={() => refetch()}>Riprova</Button>} /></CardContent></Card>;
  }

  return (
    <>
      <NumeriPagina titolo="Servizi" icona={Package} numeri={[
        { nome: "Fatturato", valore: eur(agg.dovuto) },
        { nome: "Incassato", valore: eur(agg.incassato) },
        { nome: "Da incassare", valore: eur(agg.daIncassare), tono: agg.daIncassare > 0 ? "attenzione" : undefined },
        { nome: "Provvigioni da pagare", valore: eur(agg.provDaPagare), tono: agg.provDaPagare > 0 ? "attenzione" : undefined },
        { nome: "Margine netto", valore: eur(agg.margineNetto), spiega: "Incassato meno provvigioni", tono: agg.margineNetto < 0 ? "critico" : undefined },
        { nome: "Ricorrente al mese", valore: eur(agg.mrr), spiega: "Stima dai contratti attivi" },
      ]} />

      {!agg.hasData ? (
        <Card><CardContent className="p-0">
          <StatoVuoto icona={Wallet} titolo="Nessun incasso servizi registrato." testo="Registra gli incassi dai Clienti Servizi per popolare questa vista."
            azione={<Button asChild variant="outline" size="sm"><Link to="/admin/marketing/clienti-servizio">Vai ai Clienti Servizi</Link></Button>} />
        </CardContent></Card>
      ) : (
        <>
          <Card><CardContent className="p-3">
            <h2 className="mb-2 text-sm font-semibold">Fatturato e incassato per mese</h2>
            <BrandTrendChart
              data={agg.trend as unknown as Record<string, unknown>[]}
              xKey="mese"
              height={220}
              bars={[{ key: "dovuto", name: "Fatturato", color: "hsl(217 91% 60%)" }]}
              line={{ key: "incassato", name: "Incassato", color: "hsl(160 84% 39%)" }}
              yFormatter={(v) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v)))}
              valueFormatter={(v) => eur(v)}
            />
          </CardContent></Card>

          <div className="grid items-start gap-3 lg:grid-cols-2">
            <TabellaQuote titolo="Primi clienti per incassato" righe={agg.clienti} quota="incassato" totale={agg.incassato} />
            <div className="space-y-3">
            <TabellaQuote titolo="Servizio" righe={agg.servizi} quota="dovuto" totale={agg.dovuto} />
            <TabellaQuote titolo="Categoria" righe={agg.categorie} />
            <TabellaQuote titolo="Società" righe={agg.societa} />
            <Card className="overflow-hidden"><CardContent className="p-0">
              {agg.commerciali.length === 0 ? (
                <StatoVuoto icona={Users} titolo="Nessuna provvigione registrata." testo="Assegna un commerciale e la % negli Incassi." />
              ) : (
                <Table>
                  <TableHeader><TableRow className="whitespace-nowrap">
                    <TableHead>Commerciale</TableHead>
                    <TableHead className="text-right">Provvigioni</TableHead>
                    <TableHead className="text-right">Da pagare</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {agg.commerciali.map((c) => (
                      <TableRow key={c.nome} className="whitespace-nowrap">
                        <TableCell className="max-w-60 truncate font-medium" title={c.nome}>{c.nome}</TableCell>
                        <TableCell className="text-right tabular-nums">{eur(c.tot)}</TableCell>
                        <TableCell className={cn("text-right tabular-nums", c.daPagare > 0 && "font-medium text-orange-700 dark:text-orange-300")}>{c.daPagare > 0 ? eur(c.daPagare) : "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              {(agg.provBaseFatturato > 0 || agg.provBaseIncassato > 0) && (
                <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                  Provvigioni per base: <span className="font-medium tabular-nums text-foreground">{eur(agg.provBaseFatturato)}</span> su fatturato, <span className="font-medium tabular-nums text-foreground">{eur(agg.provBaseIncassato)}</span> su incassato
                </p>
              )}
            </CardContent></Card>
            </div>
          </div>
        </>
      )}
    </>
  );
}

/** Incassato e fatturato per riga; con `quota`, anche il peso sul totale. */
function TabellaQuote({ titolo, righe, quota, totale = 0 }: {
  titolo: string;
  righe: { nome: string; colore?: string | null; incassato: number; dovuto: number }[];
  quota?: "incassato" | "dovuto";
  totale?: number;
}) {
  return (
    <Card className="overflow-hidden"><CardContent className="p-0">
      <Table className="max-sm:[&_td]:px-2 max-sm:[&_th]:px-2">
        <TableHeader><TableRow className="whitespace-nowrap">
          <TableHead className="max-sm:whitespace-normal">{titolo}</TableHead>
          <TableHead className="text-right">Incassato</TableHead>
          <TableHead className="text-right">Fatturato</TableHead>
          {quota && <TableHead className="text-right" title={quota === "incassato" ? "Sul totale incassato" : "Sul totale fatturato"}>Quota</TableHead>}
        </TableRow></TableHeader>
        <TableBody>
          {righe.map((r, i) => (
            <TableRow key={`${r.nome}-${i}`} className="whitespace-nowrap">
              <TableCell className="max-w-60 truncate font-medium max-sm:max-w-28" title={r.nome}>
                {r.colore && <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: r.colore }} aria-hidden="true" />}{r.nome}
              </TableCell>
              <TableCell className="text-right tabular-nums">{eur(r.incassato)}</TableCell>
              <TableCell className="text-right tabular-nums">{eur(r.dovuto)}</TableCell>
              {quota && <TableCell className="text-right tabular-nums text-muted-foreground">{totale > 0 ? Math.round((r[quota] / totale) * 100) : 0}%</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </CardContent></Card>
  );
}
