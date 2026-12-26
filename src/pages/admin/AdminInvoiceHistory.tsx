/**
 * Fatture (dentro Fatturato): tutto ciò che le aziende hanno pagato alla piattaforma, cioè abbonamenti (Stripe) e
 * ricariche del credito AI, mese per mese. Le fatture elettroniche che le aziende mandano ai loro clienti sono altrove.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { subMonths, format } from "date-fns";
import { it } from "date-fns/locale";
import { Download, ExternalLink, FileText } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { variazioneSu } from "@/hooks/superadmin/useConfrontoRicavi";
import { exportToCSV } from "@/lib/csvExport";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { Avviso, Stato } from "@/components/admin/ai-shared/Pezzi";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina, type TonoNumero } from "@/components/admin/NumeriPagina";
import { BarraElenco, VisteElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

const euro = (v: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" }).format(v);
const TETTO = 2000;

type Tipo = "abbonamento" | "ricarica";
interface Azienda { name: string; vat_number: string | null }
interface Riga { id: string; tipo: Tipo; azienda: string; piva: string | null; numero: string | null; quando: Date; importo: number; stato: string; documento: string | null }

const STATI: Record<string, { nome: string; tono: TonoNumero }> = {
  paid: { nome: "Pagata", tono: "buono" },
  open: { nome: "Da pagare", tono: "critico" },
  uncollectible: { nome: "Non recuperabile", tono: "critico" },
  void: { nome: "Annullata", tono: "spento" },
};
const CSV_COLUMNS = [
  { key: "azienda", label: "Azienda" }, { key: "piva", label: "P.IVA" }, { key: "tipo", label: "Tipo" }, { key: "stato", label: "Stato" },
  { key: "importo_eur", label: "Importo EUR" }, { key: "numero_fattura", label: "N. Fattura" }, { key: "data", label: "Data" },
];

function useDocumenti(enabled: boolean) {
  return useQuery({
    queryKey: ["admin-invoice-history", "abbonamenti-e-ricariche"],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const [abbonamenti, ricariche] = await Promise.all([
        supabase.from("subscription_invoices")
          .select("id, amount_due, amount_paid, status, paid_at, created_at, period_start, stripe_invoice_id, invoice_url, invoice_pdf, company:companies!company_id(name,vat_number)")
          .neq("status", "draft").order("created_at", { ascending: false }).limit(TETTO),
        supabase.from("ai_credit_topups")
          .select("id, amount_eur, invoice_number, created_at, company:companies!company_id(name,vat_number)")
          .eq("status", "completed").order("created_at", { ascending: false }).limit(TETTO),
      ]);
      if (abbonamenti.error) throw abbonamenti.error;
      if (ricariche.error) throw ricariche.error;
      const righe: Riga[] = [
        ...(abbonamenti.data ?? []).map((r): Riga => {
          const a = r.company as unknown as Azienda | null, pagata = r.status === "paid";
          // Su Stripe gli importi sono in centesimi. Si conta il giorno in cui i soldi sono entrati.
          return { id: r.id, tipo: "abbonamento" as const, azienda: a?.name ?? "—", piva: a?.vat_number ?? null, numero: null, quando: new Date((pagata && r.paid_at) || r.period_start || r.created_at), importo: (pagata ? r.amount_paid : r.amount_due) / 100, stato: r.status, documento: r.invoice_pdf ?? r.invoice_url };
        }),
        ...(ricariche.data ?? []).map((r): Riga => {
          const a = r.company as unknown as Azienda | null;
          return { id: r.id, tipo: "ricarica" as const, azienda: a?.name ?? "—", piva: a?.vat_number ?? null, numero: r.invoice_number, quando: new Date(r.created_at ?? 0), importo: Number(r.amount_eur) || 0, stato: "paid", documento: null };
        }),
      ].sort((a, b) => +b.quando - +a.quando);
      return { righe, tagliato: (abbonamenti.data?.length ?? 0) >= TETTO || (ricariche.data?.length ?? 0) >= TETTO };
    },
  });
}

const mese = (d: Date) => format(d, "yyyy-MM");
const maiuscola = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const somma = (righe: Riga[], stato: string) => righe.reduce((t, r) => (r.stato === stato ? t + r.importo : t), 0);

export default function AdminInvoiceHistory() {
  const { permissions } = useSuperAdminPermissions();
  const { data, isLoading, isError, isFetching, refetch } = useDocumenti(permissions.billing_read);
  const [quale, setQuale] = useState("tutti");
  const [tipo, setTipo] = useState<"tutti" | Tipo>("tutti");

  if (!permissions.billing_read) return <AccessDenied />;

  const oggi = new Date();
  // Dal primo del mese: il 30, «30 febbraio» diventava marzo.
  const mesi = Array.from({ length: 12 }, (_, i) => { const d = new Date(oggi.getFullYear(), oggi.getMonth() - i, 1); return { id: mese(d), nome: maiuscola(format(d, "MMMM yyyy", { locale: it })) }; });
  const delTipo = (data?.righe ?? []).filter((r) => tipo === "tutti" || r.tipo === tipo);
  const righe = quale === "tutti" ? delTipo : delTipo.filter((r) => mese(r.quando) === quale);
  const incassato = somma(righe, "paid"), daPagare = somma(righe, "open");
  const pagate = righe.filter((r) => r.stato === "paid"), aperte = righe.filter((r) => r.stato === "open").length;
  // Il confronto si fa solo tra mesi interi: quello in corso non è finito.
  const confronta = quale !== "tutti" && quale !== mese(oggi);
  const prima = confronta ? somma(delTipo.filter((r) => mese(r.quando) === mese(subMonths(new Date(`${quale}-01T00:00:00`), 1))), "paid") : null;
  const perMese = [...new Set(righe.map((r) => mese(r.quando)))].map((m) => {
    const sue = righe.filter((r) => mese(r.quando) === m);
    return { mese: m, nome: maiuscola(format(new Date(`${m}-01T00:00:00`), "MMMM yyyy", { locale: it })), righe: sue, incassato: somma(sue, "paid") };
  });
  const oppure = (v: string | number) => (data ? v : "—");

  const esporta = () => exportToCSV(righe.map((r) => ({
    azienda: r.azienda, piva: r.piva ?? "", tipo: r.tipo === "abbonamento" ? "Abbonamento" : "Ricarica AI", stato: STATI[r.stato]?.nome ?? r.stato,
    importo_eur: String(r.importo), numero_fattura: r.numero ?? "", data: format(r.quando, "dd/MM/yyyy"),
  })), CSV_COLUMNS, `fatture-${tipo}-${quale}.csv`);

  const nomeTipo = (r: Riga) => (r.tipo === "abbonamento" ? "Abbonamento" : "Ricarica AI");
  const stato = (r: Riga) => <Stato tono={STATI[r.stato]?.tono}>{STATI[r.stato]?.nome ?? r.stato}</Stato>;
  const apri = (r: Riga) => r.documento && (
    <Button asChild variant="ghost" size="icon" className="h-7 w-7"><a href={r.documento} target="_blank" rel="noreferrer" aria-label={`Apri la fattura di ${r.azienda}`} title="Apri la fattura su Stripe"><ExternalLink className="h-3.5 w-3.5" /></a></Button>
  );

  return (
    <>
      <ComandiPagina azioni={
        <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={esporta} disabled={righe.length === 0}><Download />Esporta CSV</Button>
      } />
      {isError && (
        <Avviso critico azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={isFetching} onClick={() => void refetch()}>Riprova</Button>}>
          {data ? "Aggiornamento non riuscito: sono gli ultimi dati letti." : "Le fatture non sono state lette."}
        </Avviso>
      )}
      <NumeriPagina titolo="Fatture" icona={FileText} inAttesa={isLoading} numeri={[
        { nome: "Incassato", valore: oppure(euro(incassato)), variazione: variazioneSu(data && incassato, prima), spiega: `Fatture pagate nel periodo${prima != null ? `. Il mese prima: ${euro(prima)}` : ""}` },
        { nome: "Da pagare", valore: oppure(euro(daPagare)), tono: daPagare > 0 ? "critico" : undefined, spiega: "Fatture di abbonamento ancora aperte. Apre Insoluti", to: "/admin/insoluti" },
        { nome: "Fatture", valore: oppure(righe.length), dettaglio: aperte ? `${aperte} da pagare` : undefined },
        { nome: "Importo medio", valore: pagate.length ? euro(incassato / pagate.length) : "—", spiega: "Delle fatture pagate" },
        { nome: "Aziende", valore: oppure(new Set(pagate.map((r) => r.azienda)).size), spiega: "Che hanno pagato almeno una fattura" },
      ]} />

      <BarraElenco label="Filtra le fatture" destra={
        <VisteElenco label="Tipo" valore={tipo} onCambia={setTipo} viste={[{ id: "tutti", nome: "Tutte" }, { id: "abbonamento", nome: "Abbonamenti" }, { id: "ricarica", nome: "Ricariche AI" }]} />
      }>
        <Select value={quale} onValueChange={setQuale}>
          <SelectTrigger aria-label="Mese" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutti">Tutti i mesi</SelectItem>
            {mesi.map((m) => <SelectItem key={m.id} value={m.id}>{m.nome}</SelectItem>)}
          </SelectContent>
        </Select>
      </BarraElenco>

      <Card className="overflow-hidden"><CardContent className="p-0">
        {isLoading ? (
          <div className="space-y-2 p-3">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
        ) : !data ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">Elenco non disponibile.</p>
        ) : righe.length === 0 ? (
          <StatoVuoto icona={FileText} titolo="Nessuna fattura in questo periodo" testo="Qui compaiono gli abbonamenti e le ricariche del credito AI pagati dalle aziende."
            azione={quale !== "tutti" || tipo !== "tutti" ? <Button variant="outline" size="sm" onClick={() => { setQuale("tutti"); setTipo("tutti"); }}>Mostra tutte</Button> : undefined} />
        ) : (
          <>
            <div className="md:hidden">
              {perMese.map((g) => (
                <section key={g.mese}>
                  <h2 className="flex justify-between bg-muted/50 px-3 py-1.5 text-xs font-semibold"><span>{g.nome} · {g.righe.length}</span><span className="tabular-nums">{euro(g.incassato)}</span></h2>
                  <ul className="divide-y">
                    {g.righe.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2 px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{r.azienda}</p>
                          <p className="truncate text-xs text-muted-foreground">{format(r.quando, "dd/MM/yyyy")} · {nomeTipo(r)}{r.numero ? ` · n. ${r.numero}` : ""}</p>
                        </div>
                        <div className="shrink-0 text-right"><p className="text-sm font-semibold tabular-nums">{euro(r.importo)}</p>{stato(r)}</div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            <Table wrapperClassName="hidden md:block" aria-label="Fatture">
              <TableHeader>
                <TableRow className="whitespace-nowrap">
                  <TableHead>Azienda</TableHead><TableHead className="text-right">Importo</TableHead><TableHead>Stato</TableHead><TableHead>Data</TableHead><TableHead>Tipo</TableHead><TableHead>Numero</TableHead><TableHead>P.IVA</TableHead><TableHead><span className="sr-only">Documento</span></TableHead>
                </TableRow>
              </TableHeader>
              {perMese.map((g) => (
                <TableBody key={g.mese}>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableCell className="py-1.5 text-xs font-semibold">{g.nome} · {g.righe.length} {g.righe.length === 1 ? "fattura" : "fatture"}</TableCell>
                    <TableCell className="py-1.5 text-right text-xs font-semibold tabular-nums" title="Incassato nel mese">{euro(g.incassato)}</TableCell>
                    <TableCell colSpan={6} className="py-1.5" />
                  </TableRow>
                  {g.righe.map((r) => (
                    <TableRow key={r.id} className="whitespace-nowrap">
                      <TableCell className="max-w-80 truncate py-2 font-medium" title={r.azienda}>{r.azienda}</TableCell>
                      <TableCell className="py-2 text-right font-medium tabular-nums">{euro(r.importo)}</TableCell>
                      <TableCell className="py-2">{stato(r)}</TableCell>
                      <TableCell className="py-2 tabular-nums">{format(r.quando, "dd/MM/yyyy")}</TableCell>
                      <TableCell className="py-2">{nomeTipo(r)}</TableCell>
                      <TableCell className="py-2" title={r.tipo === "abbonamento" ? "Il numero è sul documento di Stripe" : undefined}>{r.numero ?? "—"}</TableCell>
                      <TableCell className="py-2 tabular-nums">{r.piva ?? "—"}</TableCell>
                      <TableCell className="py-1 text-right">{apri(r)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              ))}
            </Table>
          </>
        )}
      </CardContent></Card>
      <p className="text-xs text-muted-foreground">
        {data?.tagliato && `Sono mostrate le ultime ${TETTO.toLocaleString("it-IT")} per tipo. `}
        Chi paga con bonifico non passa da Stripe e qui non compare. Le fatture elettroniche che le aziende mandano ai loro clienti sono in{" "}
        <Link to="/admin/fatturazione-elettronica" className="font-medium text-foreground underline underline-offset-2">Fatturazione elettronica</Link>.
      </p>
    </>
  );
}
