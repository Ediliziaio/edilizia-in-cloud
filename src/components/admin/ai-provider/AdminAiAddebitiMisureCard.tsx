/**
 * AdminAiAddebitiMisureCard — le misure dell'AI per il titolare (15/11/2026).
 *
 * Legge `ai_metriche_piattaforma(giorni)` (solo super admin): le due strade di
 * addebito insieme (router e chiamate dirette), quanto si chiude senza AI
 * (regole, dati già presenti, triage email), il costo medio, le chiamate per
 * tipo, e quanto paga la piattaforma per conto suo. Dettaglio e regole:
 * docs/ai-addebiti-censimento.md.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { Gauge } from "lucide-react";

interface Totali {
  chiamate: number; addebitate: number; costo_reale_eur: number | null; addebitato_eur: number | null;
  costo_medio_eur: number | null; pct_lavori_senza_ai: number | null;
}
interface RigaCompito {
  compito: string; origine: string; chiamate: number; addebitate: number;
  costo_reale_eur: number | null; addebitato_eur: number | null; costo_medio_eur: number | null;
}
interface RigaAzienda {
  company_id: string; azienda: string | null; chiamate: number; addebitate: number;
  costo_reale_eur: number | null; addebitato_eur: number | null; costo_non_addebitato_eur: number | null;
  pct_lavori_senza_ai: number | null;
}
interface RigaFlusso { flusso: string; totali: number; senza_ai: number; pct_senza_ai: number | null; chiamate_ai: number }
interface Metriche {
  totali?: Totali; compiti?: RigaCompito[]; aziende?: RigaAzienda[]; flussi?: RigaFlusso[];
  interno?: { router_senza_azienda_usd: number; diretta_senza_azienda_usd: number; registro_interno_usd: number };
}

const eur = (n: number | null | undefined, cifre = 2) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", minimumFractionDigits: cifre, maximumFractionDigits: cifre }).format(Number(n ?? 0));
const usd = (n: number | null | undefined) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(Number(n ?? 0));
const pct = (n: number | null | undefined) => (n == null ? "—" : `${n.toLocaleString("it-IT")}%`);

const FLUSSI: Record<string, string> = {
  email_triage: "Triage email",
  fattura_classifica: "Classificazione fatture ricevute",
};

export function AdminAiAddebitiMisureCard() {
  const [giorni, setGiorni] = useState(30);
  const { data, isLoading, error } = useQuery({
    queryKey: ["ai_metriche_piattaforma", giorni],
    queryFn: async () => {
      const { data: r, error: e } = await supabase.rpc("ai_metriche_piattaforma", { p_giorni: giorni });
      if (e) throw e;
      return (r ?? {}) as Metriche;
    },
  });

  const t = data?.totali;
  const interno = data?.interno;
  const internoTot = Number(interno?.router_senza_azienda_usd ?? 0) + Number(interno?.diretta_senza_azienda_usd ?? 0) + Number(interno?.registro_interno_usd ?? 0);

  const num = (n: number) => n.toLocaleString("it-IT");

  return (
    <>
      <NumeriPagina titolo="Addebiti AI" icona={Gauge} inAttesa={isLoading} numeri={!t && !isLoading ? [] : [
        { nome: "Lavori senza AI", valore: pct(t?.pct_lavori_senza_ai), spiega: "Lavori chiusi senza chiamare l'AI" },
        { nome: "Chiamate", valore: num(t?.chiamate ?? 0), spiega: "Router e chiamate dirette insieme" },
        { nome: "Addebitate", valore: num(t?.addebitate ?? 0) },
        { nome: "Costo reale", valore: eur(t?.costo_reale_eur) },
        { nome: "Addebitato alle aziende", valore: eur(t?.addebitato_eur) },
        { nome: "Costo medio per chiamata", valore: eur(t?.costo_medio_eur, 4) },
        { nome: "A carico nostro", valore: usd(internoTot), spiega: "Senza azienda: Silvio dei super admin, diagnostica, KB" },
      ]} destra={<VisteElenco label="Periodo degli addebiti AI" valore={String(giorni)} onCambia={(g) => setGiorni(Number(g))} viste={["7", "30", "90"].map((g) => ({ id: g, nome: `${g} giorni` }))} />} />
      {error && <p role="alert" className="text-sm text-destructive">Misure non disponibili: {(error as Error).message}</p>}

      {t && (
        <>
          {(data?.flussi ?? []).length > 0 && (
            <Card className="overflow-hidden"><CardContent className="p-0"><Table>
              <TableHeader><TableRow className="whitespace-nowrap">
                <TableHead>Flusso</TableHead><TableHead className="text-right">Lavori</TableHead>
                <TableHead className="text-right">Senza AI</TableHead><TableHead className="text-right">Chiamate AI</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {(data?.flussi ?? []).map((f) => (
                  <TableRow key={f.flusso} className="whitespace-nowrap">
                    <TableCell className="font-medium">{FLUSSI[f.flusso] ?? f.flusso}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(f.totali)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pct(f.pct_senza_ai)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(f.chiamate_ai)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table></CardContent></Card>
          )}
          <div className="grid items-start gap-3 2xl:grid-cols-2">
            <Card className="overflow-hidden"><CardContent className="p-0"><Table>
              <TableHeader><TableRow className="whitespace-nowrap">
                <TableHead>Compito</TableHead><TableHead>Strada</TableHead>
                <TableHead className="text-right">Chiamate</TableHead><TableHead className="text-right">Addebitate</TableHead>
                <TableHead className="text-right">Costo</TableHead><TableHead className="text-right">Addebitato</TableHead>
                <TableHead className="text-right">Medio</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {(data?.compiti ?? []).slice(0, 15).map((c) => (
                  <TableRow key={`${c.origine}-${c.compito}`} className="whitespace-nowrap">
                    <TableCell className="max-w-60 truncate font-medium" title={c.compito}>{c.compito}</TableCell>
                    <TableCell>{c.origine}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(c.chiamate)}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(c.addebitate)}</TableCell>
                    <TableCell className="text-right tabular-nums">{eur(c.costo_reale_eur, 4)}</TableCell>
                    <TableCell className="text-right tabular-nums">{eur(c.addebitato_eur, 4)}</TableCell>
                    <TableCell className="text-right tabular-nums">{eur(c.costo_medio_eur, 4)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table></CardContent></Card>
            <Card className="overflow-hidden"><CardContent className="p-0"><Table>
              <TableHeader><TableRow className="whitespace-nowrap">
                <TableHead>Azienda</TableHead><TableHead className="text-right">Chiamate</TableHead>
                <TableHead className="text-right">Costo</TableHead><TableHead className="text-right">Addebitato</TableHead>
                <TableHead className="text-right">Non addebitato</TableHead><TableHead className="text-right">Senza AI</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {(data?.aziende ?? []).slice(0, 15).map((a) => (
                  <TableRow key={a.company_id} className="whitespace-nowrap">
                    <TableCell className="max-w-60 truncate font-medium" title={a.azienda ?? a.company_id}>{a.azienda ?? a.company_id}</TableCell>
                    <TableCell className="text-right tabular-nums">{num(a.chiamate)}</TableCell>
                    <TableCell className="text-right tabular-nums">{eur(a.costo_reale_eur)}</TableCell>
                    <TableCell className="text-right tabular-nums">{eur(a.addebitato_eur)}</TableCell>
                    <TableCell className="text-right tabular-nums">{eur(a.costo_non_addebitato_eur)}</TableCell>
                    <TableCell className="text-right tabular-nums">{pct(a.pct_lavori_senza_ai)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table></CardContent></Card>
          </div>
        </>
      )}
    </>
  );
}
