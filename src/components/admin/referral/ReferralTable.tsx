import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, CreditCard, Eye, Gift, KeyRound, MailPlus, MoreHorizontal, Pencil, RefreshCw, Search, ToggleLeft, ToggleRight } from "lucide-react";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Stato } from "@/components/admin/ai-shared/Pezzi";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatCurrency } from "@/lib/formatters";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { buildReferralLink } from "@/lib/referral";
import { toast as sonnerToast } from "sonner";
import type { Referrer } from "@/pages/admin/ReferralDashboard";
import { AccessControlDialog } from "@/components/admin/AccessControlDialog";
import { NomePartner } from "./Pezzi";

interface Props {
  referrers: Referrer[];
  aziendePortate: number;
  isToggling?: boolean;
  getCompanyCount: (id: string) => number;
  getMonthlyCommission: (r: Referrer) => number;
  onEdit: (r: Referrer) => void;
  onDetail: (r: Referrer) => void;
  onPayout: (r: Referrer) => void;
  onToggleActive: (id: string, active: boolean) => void;
  onTierRecalculated?: () => void;
}

const PAGE_SIZE = 10;

/** Quanto resta da pagare al singolo partner: chi ha ricevuto di più non copre il debito verso un altro. */
const saldo = (r: Referrer) => Math.max(0, (r.total_earned || 0) - (r.total_paid || 0));

export function ReferralTable({
  referrers, aziendePortate, isToggling, getCompanyCount, getMonthlyCommission,
  onEdit, onDetail, onPayout, onToggleActive, onTierRecalculated,
}: Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [accessTarget, setAccessTarget] = useState<Referrer | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortMode, setSortMode] = useState("balance_desc");
  const [page, setPage] = useState(1);
  const [relinkingId, setRelinkingId] = useState<string | null>(null);

  const copyLink = async (code: string) => {
    const url = buildReferralLink(code);
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Link copiato!", description: url });
    } catch {
      toast({ title: "Impossibile copiare", description: "Copia manualmente il link referral.", variant: "destructive" });
    }
  };

  const recalcTier = async (referrerId: string) => {
    try {
      const { error } = await supabase.rpc("update_referrer_tier", { p_referrer_id: referrerId });
      if (error) throw error;
      onTierRecalculated?.();
      sonnerToast.success("Tier ricalcolato");
    } catch {
      sonnerToast.error("Errore nel ricalcolo tier");
    }
  };

  // Collega/reinvita l'account del portale per i referrer creati senza user_id
  // (es. fallback offline): senza account il partner non supera le RLS e non
  // vede nulla nel portale. La edge function invita o riusa il profilo esistente.
  const relinkAccount = async (referrer: Referrer) => {
    setRelinkingId(referrer.id);
    try {
      const { data, error } = await supabase.functions.invoke("link-referral-partner", {
        body: { referrer_id: referrer.id },
      });
      if (error) throw error;
      const alreadyLinked = (data as { already_linked?: boolean } | null)?.already_linked;
      sonnerToast.success(alreadyLinked ? "Account già collegato" : "Invito inviato", {
        description: alreadyLinked
          ? `${referrer.email} ha già accesso al portale.`
          : `${referrer.email} può ora accedere al portale partner.`,
      });
      queryClient.invalidateQueries({ queryKey: ["referrers"] });
    } catch (err) {
      sonnerToast.error("Collegamento non riuscito", {
        description: err instanceof Error ? err.message : "Riprova più tardi.",
      });
    } finally {
      setRelinkingId(null);
    }
  };

  const referrerRows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return referrers
      .filter((r) => {
        if (statusFilter === "active" && !r.is_active) return false;
        if (statusFilter === "inactive" && r.is_active) return false;
        if (statusFilter === "to_pay" && saldo(r) <= 0) return false;
        if (statusFilter === "orphan" && r.user_id) return false;
        if (!needle) return true;
        return [
          r.name,
          r.email,
          r.referral_code,
          r.phone || "",
          r.referral_tiers?.name || "",
          r.partner_type || "",
        ].some((value) => value.toLowerCase().includes(needle));
      })
      .sort((a, b) => {
        switch (sortMode) {
          case "monthly_desc":
            return getMonthlyCommission(b) - getMonthlyCommission(a);
          case "companies_desc":
            return getCompanyCount(b.id) - getCompanyCount(a.id);
          case "conversion_desc":
            return (b.conversion_rate || 0) - (a.conversion_rate || 0);
          case "created_desc":
            return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
          case "name_asc":
            return a.name.localeCompare(b.name);
          case "balance_desc":
          default:
            return saldo(b) - saldo(a);
        }
      });
  }, [getCompanyCount, getMonthlyCommission, referrers, search, sortMode, statusFilter]);

  const orphanCount = useMemo(() => referrers.filter((r) => !r.user_id).length, [referrers]);

  const pageCount = Math.max(1, Math.ceil(referrerRows.length / PAGE_SIZE));
  const effectivePage = Math.min(page, pageCount);
  const pageRows = referrerRows.slice((effectivePage - 1) * PAGE_SIZE, effectivePage * PAGE_SIZE);

  const attivi = referrers.filter((r) => r.is_active);
  const daPagare = referrers.reduce((sum, r) => sum + saldo(r), 0);
  const filtra = (stato: string) => { setStatusFilter(stato); setPage(1); };

  const comandi = (r: Referrer) => (
    <>
      <Button variant="ghost" size="icon" className="h-8 w-8" title="Copia link" aria-label={`Copia il link di ${r.name}`} onClick={() => copyLink(r.referral_code)}><Copy /></Button>
      <Button variant="ghost" size="icon" className="h-8 w-8" disabled={saldo(r) <= 0} title={saldo(r) > 0 ? "Prepara pagamento" : "Nessun saldo da pagare"} aria-label={`Prepara il pagamento di ${r.name}`} onClick={() => onPayout(r)}><CreditCard /></Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Altre azioni per ${r.name}`}><MoreHorizontal /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onDetail(r)}><Eye className="mr-2 h-4 w-4" />Dettaglio</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onEdit(r)}><Pencil className="mr-2 h-4 w-4" />Modifica</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => recalcTier(r.id)}><RefreshCw className="mr-2 h-4 w-4" />Ricalcola livello</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setAccessTarget(r)}><KeyRound className="mr-2 h-4 w-4" />Gestisci accesso</DropdownMenuItem>
          {!r.user_id && (
            <DropdownMenuItem disabled={relinkingId === r.id} onSelect={() => relinkAccount(r)}><MailPlus className="mr-2 h-4 w-4" />Reinvita o collega l'account del portale</DropdownMenuItem>
          )}
          <DropdownMenuItem disabled={isToggling} onSelect={() => onToggleActive(r.id, !r.is_active)}>
            {r.is_active ? <ToggleRight className="mr-2 h-4 w-4" /> : <ToggleLeft className="mr-2 h-4 w-4" />}{r.is_active ? "Disattiva" : "Attiva"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );

  return (
    <div className="space-y-3">
      <NumeriPagina numeri={[
        { nome: "Partner attivi", valore: attivi.length, dettaglio: `${referrers.length} in tutto` },
        { nome: "Aziende portate", valore: aziendePortate, spiega: "Registrazioni totali" },
        { nome: "Commissioni del mese", valore: formatCurrency(attivi.reduce((sum, r) => sum + getMonthlyCommission(r), 0)), spiega: "Stima sul listino" },
        {
          nome: "Da pagare", valore: formatCurrency(daPagare), tono: daPagare > 0 ? "attenzione" : undefined,
          dettaglio: `${formatCurrency(referrers.reduce((sum, r) => sum + r.total_paid, 0))} già pagati`,
          onClick: () => filtra(statusFilter === "to_pay" ? "all" : "to_pay"), attivo: statusFilter === "to_pay",
        },
        {
          nome: "Senza accesso", valore: orphanCount, tono: orphanCount > 0 ? "attenzione" : undefined, spiega: "Partner senza account del portale",
          onClick: () => filtra(statusFilter === "orphan" ? "all" : "orphan"), attivo: statusFilter === "orphan",
        },
      ]} />

      <BarraElenco label="Filtri dei partner" classeFiltri={FILTRI_A_CAPO}
        sotto={<p aria-live="polite" className="mt-2 text-xs text-muted-foreground">{referrerRows.length} di {referrers.length} partner</p>}>
        <CampoRicerca etichetta="Cerca partner" placeholder="Cerca nome, email, codice, livello…" valore={search} onCambia={(testo) => { setSearch(testo); setPage(1); }} rigaIntera />
        <Select value={statusFilter} onValueChange={filtra}>
          <SelectTrigger className={TENDINA_STATO_BARRA} aria-label="Stato"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutti gli stati</SelectItem>
            <SelectItem value="active">Solo attivi</SelectItem>
            <SelectItem value="inactive">Solo inattivi</SelectItem>
            <SelectItem value="to_pay">Con saldo da pagare</SelectItem>
            <SelectItem value="orphan">Senza accesso portale</SelectItem>
          </SelectContent>
        </Select>
        <Select value={sortMode} onValueChange={(value) => { setSortMode(value); setPage(1); }}>
          <SelectTrigger className={TENDINA_STATO_BARRA} aria-label="Ordina"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="balance_desc">Saldo da pagare</SelectItem>
            <SelectItem value="monthly_desc">Commissione mensile</SelectItem>
            <SelectItem value="companies_desc">Aziende portate</SelectItem>
            <SelectItem value="conversion_desc">Tasso di conversione</SelectItem>
            <SelectItem value="created_desc">Più recenti</SelectItem>
            <SelectItem value="name_asc">Nome A-Z</SelectItem>
          </SelectContent>
        </Select>
      </BarraElenco>

      <Card className="overflow-hidden">
        {referrers.length === 0 ? (
          <StatoVuoto icona={Gift} titolo="Nessun partner" testo="Crea il primo partner per attivare il programma di affiliazione." />
        ) : referrerRows.length === 0 ? (
          <StatoVuoto icona={Search} titolo="Nessun partner corrisponde ai filtri."
            azione={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => { setSearch(""); filtra("all"); }}>Azzera filtri</Button>} />
        ) : (
          <ElencoTabella nome="Partner" righe={pageRows} chiave={(r) => r.id} comandi={comandi} colonne={[
            { titolo: "Partner", cella: (r) => <NomePartner partner={r} onApri={onDetail} /> },
            { titolo: "Stato", telefono: "destra", cella: (r) => <Stato tono={r.is_active ? "buono" : "spento"}>{r.is_active ? "Attivo" : "Inattivo"}</Stato> },
            { titolo: "Email", telefono: "intera", classe: "max-w-44 truncate", suggerimento: (r) => r.email, cella: (r) => <span className="text-muted-foreground">{r.email}</span> },
            { titolo: "Livello", cella: (r) => r.referral_tiers?.name ?? "—" },
            { titolo: "Codice", cella: (r) => <code className="text-xs">{r.referral_code}</code> },
            { titolo: "Comm.", numero: true, cella: (r) => (r.commission_type === "percentage" ? `${r.commission_value}%` : formatCurrency(r.commission_value)) },
            { titolo: "Aziende", numero: true, cella: (r) => getCompanyCount(r.id) },
            { titolo: "Click", numero: true, cella: (r) => r.total_clicks || 0 },
            { titolo: "Conv.", numero: true, cella: (r) => `${(r.conversion_rate || 0).toFixed(1)}%` },
            { titolo: "Al mese", numero: true, cella: (r) => formatCurrency(getMonthlyCommission(r)) },
            { titolo: "Da pagare", numero: true, cella: (r) => <span className="font-semibold">{formatCurrency(saldo(r))}</span> },
            { titolo: "Portale", cella: (r) => (r.user_id ? "Collegato" : <Stato tono="attenzione">Senza accesso</Stato>) },
          ]} />
        )}
        {pageCount > 1 && (
          <div className="flex items-center justify-between gap-2 border-t px-3 py-2">
            <p className="text-xs text-muted-foreground">Pagina {effectivePage} di {pageCount}</p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={effectivePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Precedente</Button>
              <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={effectivePage >= pageCount} onClick={() => setPage((p) => Math.min(pageCount, p + 1))}>Successiva</Button>
            </div>
          </div>
        )}
      </Card>

      <AccessControlDialog
        open={!!accessTarget}
        onOpenChange={(o) => { if (!o) setAccessTarget(null); }}
        email={accessTarget?.email ?? null}
        label={accessTarget?.name}
        denorm={accessTarget ? { table: "referrers", id: accessTarget.id } : null}
        onChanged={() => queryClient.invalidateQueries({ queryKey: ["referrers"] })}
      />
    </div>
  );
}
