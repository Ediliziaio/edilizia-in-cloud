import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { escapeCsvCell } from "@/lib/csvExport";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { useAdminRevenueData, type CompanyHealthScore, type HealthStatus } from "@/hooks/useAdminRevenueData";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { NumeriPagina, type TonoNumero } from "@/components/admin/NumeriPagina";
import { TendinaBarra } from "@/components/admin/TendinaBarra";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Stato } from "@/components/admin/ai-shared/Pezzi";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ArrowRight, Building, Download, ListChecks, Loader2 } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { format, addDays, differenceInDays } from "date-fns";
import { it } from "date-fns/locale";

/** I primi passi di un'azienda nuova: quanti ne ha fatti e quali mancano. */
function primiPassi(azienda: CompanyHealthScore) {
  const passi = [
    { nome: "Profilo completo", fatto: true },
    { nome: "Primo utente staff", fatto: azienda.hasStaff },
    { nome: "Primo cliente", fatto: azienda.hasCustomers },
    { nome: "Primo ordine", fatto: azienda.hasOrders },
    { nome: "Almeno 2 utenti", fatto: azienda.userCount >= 2 },
  ];
  return { fatti: passi.filter((p) => p.fatto).length, totale: passi.length, mancano: passi.filter((p) => !p.fatto).map((p) => p.nome).join(" · ") };
}

// ─── TrialExtensionButton ─────────────────────────────────────

function TrialExtensionButton({
  companyId, currentEnd, extensionsCount = 0,
}: {
  companyId: string;
  currentEnd: string | null;
  extensionsCount?: number;
}) {
  const queryClient = useQueryClient();
  const [showWarning, setShowWarning] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [days, setDays] = useState(14);

  const mutation = useMutation({
    mutationFn: async () => {
      const newEnd = addDays(currentEnd ? new Date(currentEnd) : new Date(), days).toISOString();
      const { error } = await supabase
        .from("companies")
        .update({
          trial_ends_at: newEnd,
          status: "trial",
          trial_extensions_count: extensionsCount + 1,
        })
        .eq("id", companyId);
      if (error) throw error;
      return newEnd;
    },
    onSuccess: () => {
      toast.success(`Trial esteso di ${days} giorni`);
      setShowWarning(false);
      setShowConfirm(false);
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.revenueIntelligence() });
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.companiesFull });
      queryClient.invalidateQueries({ queryKey: ["admin-companies-summary"] });
    },
    onError: () => toast.error("Errore nell'estensione del trial"),
  });

  const handleClick = () => {
    if (extensionsCount >= 3) setShowWarning(true);
    else setShowConfirm(true);
  };

  return (
    <>
      <div className="flex items-center gap-1.5">
        <Input
          type="number"
          min={1}
          max={90}
          value={days}
          onChange={(e) => setDays(Math.max(1, Math.min(90, parseInt(e.target.value) || 14)))}
          className="h-7 w-14 px-1 text-center text-xs"
          aria-label="Giorni estensione trial"
        />
        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={handleClick} disabled={mutation.isPending}>
          {mutation.isPending && <Loader2 className="animate-spin" />}Allunga la prova
        </Button>
      </div>
      <AlertDialog open={showConfirm} onOpenChange={setShowConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Conferma estensione trial</AlertDialogTitle>
            <AlertDialogDescription>
              Vuoi estendere il trial di {days} giorni? Estensioni effettuate: {extensionsCount}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction onClick={() => mutation.mutate()}>Conferma</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={showWarning} onOpenChange={setShowWarning}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Attenzione: {extensionsCount} estensioni già effettuate</AlertDialogTitle>
            <AlertDialogDescription>
              Questa azienda ha già ricevuto {extensionsCount} estensioni trial. Proseguire con un'ulteriore estensione di {days} giorni?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction onClick={() => mutation.mutate()}>Estendi comunque</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ─── CSV export ────────────────────────────────────────────────

function exportLifecycleCsv(companies: CompanyHealthScore[], filename: string) {
  const header = [
    "company_id", "company_name", "sector", "status", "score", "health",
    "order_count", "orders_last_30d", "user_count", "last_order_date",
    "has_customers", "has_staff", "has_orders",
    "trial_ends_at", "trial_extensions_count", "price_monthly",
  ];
  const escape = (v: unknown) => escapeCsvCell(v as string | number | null | undefined, ",");
  const keyMap: Record<string, keyof CompanyHealthScore> = {
    company_id: "companyId", company_name: "companyName", sector: "sector",
    status: "status", score: "score", health: "health",
    order_count: "orderCount", orders_last_30d: "ordersLast30d", user_count: "userCount",
    last_order_date: "lastOrderDate",
    has_customers: "hasCustomers", has_staff: "hasStaff", has_orders: "hasOrders",
    trial_ends_at: "trialEndsAt", trial_extensions_count: "trialExtensionsCount",
    price_monthly: "priceMonthly",
  };
  const lines = [
    header.join(","),
    ...companies.map(c =>
      header.map(h => escape(c[keyMap[h]])).join(",")
    ),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ─── Main page ────────────────────────────────────────────────

type SortMode = "name" | "score_asc" | "score_desc" | "daysLeft";
type HealthFilter = "all" | HealthStatus;
type StatoAzienda = "active" | "trial" | "suspended" | "expired";

const STATI: Record<StatoAzienda, { nome: string; vuoto: string; spiega: string }> = {
  active: { nome: "Attive", vuoto: "Nessuna azienda attiva", spiega: "Non ci sono aziende paganti" },
  trial: { nome: "In prova", vuoto: "Nessuna azienda in prova", spiega: "Le aziende in prova compariranno qui." },
  suspended: { nome: "Sospese", vuoto: "Nessuna azienda sospesa", spiega: "Nessun account sospeso al momento" },
  expired: { nome: "Da riattivare", vuoto: "Nessuna azienda da riattivare", spiega: "Qui compaiono le aziende con la prova scaduta." },
};

const UTILIZZO: Record<HealthStatus, { nome: string; tono: TonoNumero }> = {
  healthy: { nome: "Buon utilizzo", tono: "buono" },
  at_risk: { nome: "Da seguire", tono: "attenzione" },
  critical: { nome: "Utilizzo critico", tono: "critico" },
};

const giorniProva = (c: CompanyHealthScore) => c.trialEndsAt ? differenceInDays(new Date(c.trialEndsAt), new Date()) : null;

export default function CompanyLifecycle() {
  const { permissions } = useSuperAdminPermissions();
  const { data: revenueData, isLoading } = useAdminRevenueData();
  const [search, setSearch] = useState("");
  const [healthFilter, setHealthFilter] = useState<HealthFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("score_asc");
  const [stato, setStato] = useState<StatoAzienda>("active");

  if (!permissions.can_manage_companies) return <AccessDenied />;

  const healthScores = revenueData?.healthScores ?? [];

  // Filter: search + health
  const filterAndSort = (list: CompanyHealthScore[]) => {
    const q = search.trim().toLowerCase();
    let out = list.filter((c) => {
      if (q && !(String(c.companyName ?? "").toLowerCase().includes(q)
        || String(c.sector ?? "").toLowerCase().includes(q))) return false;
      if (healthFilter !== "all" && c.health !== healthFilter) return false;
      return true;
    });

    // Sort
    switch (sortMode) {
      case "name":
        out = [...out].sort((a, b) => a.companyName.localeCompare(b.companyName));
        break;
      case "score_asc":
        out = [...out].sort((a, b) => a.score - b.score);
        break;
      case "score_desc":
        out = [...out].sort((a, b) => b.score - a.score);
        break;
      case "daysLeft":
        out = [...out].sort((a, b) => {
          const dA = a.trialEndsAt ? differenceInDays(new Date(a.trialEndsAt), new Date()) : 999;
          const dB = b.trialEndsAt ? differenceInDays(new Date(b.trialEndsAt), new Date()) : 999;
          return dA - dB;
        });
        break;
    }
    return out;
  };

  const perStato = (id: StatoAzienda) => healthScores.filter((h) => h.status === id);
  const righe = filterAndSort(perStato(stato));
  const inProva = stato === "trial" || stato === "expired";
  const hasFilters = search.trim() !== "" || healthFilter !== "all";
  const azzera = () => { setSearch(""); setHealthFilter("all"); };

  const totale = healthScores.length;
  const inScadenza = perStato("trial").filter((h) => { const g = giorniProva(h); return g !== null && g >= 0 && g <= 7; }).length;
  const buone = healthScores.filter((h) => h.health === "healthy").length;
  const punteggioMedio = totale > 0 ? Math.round(healthScores.reduce((s, h) => s + h.score, 0) / totale) : 0;
  const scegli = (id: StatoAzienda) => ({ onClick: () => setStato(id), attivo: stato === id });

  const exportAll = () => {
    const ts = format(new Date(), "yyyy-MM-dd");
    exportLifecycleCsv(healthScores, `lifecycle-all-${ts}.csv`);
    toast.success(`Export CSV: ${healthScores.length} aziende`);
  };

  return (
    <>
      <ComandiPagina azioni={
        <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} aria-label="Esporta CSV" onClick={exportAll} disabled={isLoading || totale === 0}>
          <Download aria-hidden="true" /><span className="max-sm:hidden">Esporta CSV</span>
        </Button>
      } />

      <NumeriPagina titolo="Aziende" inAttesa={isLoading} numeri={[
        { nome: "Aziende", valore: totale, spiega: `Punteggio medio ${punteggioMedio} su 100` },
        { nome: "Attive", valore: perStato("active").length, spiega: totale > 0 ? `${Math.round((perStato("active").length / totale) * 100)}% del totale` : undefined, ...scegli("active") },
        { nome: "In prova", valore: perStato("trial").length, spiega: inScadenza > 0 ? `${inScadenza} scadono entro 7 giorni` : "Nessuna scade entro 7 giorni", tono: inScadenza > 0 ? "attenzione" : "neutro", ...scegli("trial") },
        { nome: "Sospese", valore: perStato("suspended").length, tono: "attenzione", ...scegli("suspended") },
        { nome: "Da riattivare", valore: perStato("expired").length, spiega: "Prova scaduta", ...scegli("expired") },
        { nome: "Utilizzo critico", valore: healthScores.filter((h) => h.health === "critical").length, spiega: `${buone} con un buon utilizzo`, tono: "critico" },
      ]} />

      <BarraElenco label="Filtra le aziende" classeFiltri={FILTRI_A_CAPO}>
        <CampoRicerca rigaIntera etichetta="Cerca azienda o settore" placeholder="Cerca azienda o settore…" valore={search} onCambia={setSearch} />
        <TendinaBarra etichetta="Stato aziende" valore={stato} onCambia={(id) => setStato(id as StatoAzienda)}>
          {(Object.keys(STATI) as StatoAzienda[]).map((id) => <option key={id} value={id}>{STATI[id].nome} ({hasFilters ? `${filterAndSort(perStato(id)).length} di ` : ""}{perStato(id).length})</option>)}
        </TendinaBarra>
        <TendinaBarra etichetta="Utilizzo piattaforma" valore={healthFilter} onCambia={(v) => setHealthFilter(v as HealthFilter)}>
          <option value="all">Tutti i punteggi</option>
          {(Object.keys(UTILIZZO) as HealthStatus[]).map((id) => <option key={id} value={id}>{UTILIZZO[id].nome}</option>)}
        </TendinaBarra>
        <TendinaBarra etichetta="Ordina aziende" valore={sortMode} onCambia={(v) => setSortMode(v as SortMode)}>
          <option value="score_asc">Utilizzo più basso</option>
          <option value="score_desc">Utilizzo più alto</option>
          <option value="daysLeft">Prove più vicine alla scadenza</option>
          <option value="name">Nome A→Z</option>
        </TendinaBarra>
        {hasFilters && <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" onClick={azzera}>Azzera filtri</Button>}
      </BarraElenco>

      {isLoading ? <Skeleton className="h-48 rounded-lg" /> : (
        <Card className="overflow-hidden">
          {righe.length === 0 ? (
            <StatoVuoto icona={Building} titolo={STATI[stato].vuoto} testo={hasFilters ? "Nessun risultato con i filtri applicati" : STATI[stato].spiega}
              azione={hasFilters && <Button variant="outline" size="sm" onClick={azzera}>Azzera filtri</Button>} />
          ) : (
            <ElencoTabella nome={`Aziende: ${STATI[stato].nome}`} righe={righe} chiave={(c) => c.companyId} colonne={[
              { titolo: "Azienda", cella: (c) => <Link to={`/admin/aziende/${c.companyId}`} className="hover:underline">{c.companyName}</Link>, classe: "max-w-64 truncate", suggerimento: (c) => c.companyName },
              { titolo: "Settore", cella: (c) => c.sector || "—", classe: "max-w-48 truncate" },
              stato === "trial" && { titolo: "Prova", telefono: "destra" as const, cella: (c: CompanyHealthScore) => { const g = giorniProva(c); return g === null ? "—" : <Stato tono={g <= 3 ? "critico" : g <= 7 ? "attenzione" : "neutro"}>{g > 0 ? `${g} giorni` : "Scaduta"}</Stato>; } },
              stato === "expired" && { titolo: "Scaduta il", numero: true, cella: (c: CompanyHealthScore) => c.trialEndsAt ? format(new Date(c.trialEndsAt), "d MMM yyyy", { locale: it }) : "—" },
              { titolo: "Punteggio", numero: true, cella: (c) => c.score },
              { titolo: "Utilizzo", telefono: stato === "trial" ? undefined : "destra", cella: (c) => <Stato tono={UTILIZZO[c.health].tono}>{UTILIZZO[c.health].nome}</Stato> },
              { titolo: "Ordini", numero: true, cella: (c) => c.orderCount },
              { titolo: "Utenti", numero: true, cella: (c) => c.userCount || "—" },
              inProva && { titolo: "Primi passi", numero: true, cella: (c: CompanyHealthScore) => { const p = primiPassi(c); return `${p.fatti}/${p.totale}`; } },
              inProva && { titolo: "Da completare", telefono: "intera" as const, cella: (c: CompanyHealthScore) => <TestoLungo testo={primiPassi(c).mancano} className="text-xs text-muted-foreground" /> },
              inProva && { titolo: "Proroghe", numero: true, cella: (c: CompanyHealthScore) => c.trialExtensionsCount ? <Stato tono={c.trialExtensionsCount >= 3 ? "critico" : "neutro"}>{c.trialExtensionsCount}</Stato> : "—" },
            ]} comandi={(c) => <>
              {/* Mai sulle sospese: la sospensione arriva dai pagamenti falliti, e allungare la prova riattiverebbe in
                  silenzio un moroso regalandogli giorni. */}
              {inProva && <TrialExtensionButton companyId={c.companyId} currentEnd={c.trialEndsAt} extensionsCount={c.trialExtensionsCount} />}
              <Button size="icon" variant="ghost" className="h-7 w-7" asChild>
                <Link to={`/admin/attivita?tab=tutte&company=${c.companyId}`} title="Attività di questa azienda" aria-label={`Attività di ${c.companyName}`}><ListChecks /></Link>
              </Button>
              <Button size="icon" variant="ghost" className="h-7 w-7" asChild>
                <Link to={`/admin/aziende/${c.companyId}`} title="Apri scheda azienda" aria-label={`Apri scheda di ${c.companyName}`}><ArrowRight /></Link>
              </Button>
            </>} />
          )}
        </Card>
      )}
    </>
  );
}
