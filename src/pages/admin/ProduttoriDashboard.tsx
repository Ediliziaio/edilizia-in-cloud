import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { CreateProduttoreDialog } from "@/components/admin/produttori/CreateProduttoreDialog";
import { ProduttoriAnalytics } from "@/components/admin/produttori/ProduttoriAnalytics";
import { AccessControlDialog } from "@/components/admin/AccessControlDialog";
import { ElencoTabella, type ColonnaElenco } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato, Valori } from "@/components/admin/ai-shared/Pezzi";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { DettaglioRiga, SCHEDA_ELENCO } from "@/components/admin/DettaglioRiga";
import { EditEntityDialog } from "@/components/admin/EditEntityDialog";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { LastAccessBadge } from "@/components/admin/LastAccessBadge";
import type { TonoNumero } from "@/components/admin/NumeriPagina";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useAdminActivity, latestActivity } from "@/hooks/useAdminActivity";
import { companyStatusLabelIt } from "@/lib/companyStatusLabel";
import { formatEuro } from "@/lib/formatEuro";
import { Link } from "react-router-dom";
import {
  Factory, Building2, Plus, BadgeEuro, ShieldCheck, Percent, Save, Loader2, Play, Ban, Link2, Copy, Package, KeyRound, Pencil, Settings2,
} from "lucide-react";

interface Rivenditore {
  id: string;
  name: string;
  status: string | null;
  billing_comped: boolean | null;
  created_at: string | null;
  subscription_plan_id: string | null;
  plan_name: string | null;
  plan_price: number;
}
interface Produttore {
  id: string;
  name: string;
  email: string | null;
  status: string | null;
  reseller_billing_mode: string | null;
  created_at: string;
  admin_email: string | null;
  admin_user_id: string | null;
  custom_domain: string | null;
  custom_domain_verified: boolean;
  wholesale_pct: number;
  reseller_limit: number;
  rivenditori: Rivenditore[];
  rivenditori_count: number;
  comped_count: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRow = any;

async function fetchProduttori(): Promise<{ produttori: Produttore[]; totals: { produttori: number; rivenditori: number; comped: number } }> {
  // parent_company_id / reseller_billing_mode / billing_comped / whitelabel_tier non
  // sono nei tipi generati (migration recente) → client non tipizzato.
   
  const sb = supabase;

  // PERF: 5 round-trip sequenziali → 3 livelli. I ruoli produttore_admin non
  // dipendono dal branding → partono SUBITO in parallelo; companies+rivenditori
  // dipendono solo dagli ids → in parallelo tra loro.
  const rolesPromise = sb.from("user_roles").select("user_id").eq("role", "produttore_admin");

  // 1. Produttori = aziende con branding agency.
  const { data: brand, error: e1 } = await sb
    .from("company_branding")
    .select("company_id, custom_domain, custom_domain_verified")
    .eq("whitelabel_tier", "agency");
  if (e1) throw new Error(e1.message);
  const ids: string[] = [...new Set((brand ?? []).map((b) => b.company_id).filter(Boolean))];
  if (ids.length === 0) return { produttori: [], totals: { produttori: 0, rivenditori: 0, comped: 0 } };

  const [compsRes, rivsRes, rolesRes] = await Promise.all([
    sb.from("companies")
      .select("id, name, email, status, reseller_billing_mode, reseller_wholesale_pct, reseller_limit, created_at")
      .in("id", ids),
    sb.from("companies")
      .select("id, name, parent_company_id, billing_comped, status, created_at, subscription_plan_id, subscription_plans:subscription_plan_id(name, price_monthly)")
      .in("parent_company_id", ids),
    rolesPromise,
  ]);
  const { data: comps, error: e2 } = compsRes;
  if (e2) throw new Error(e2.message);
  const { data: rivs, error: e3 } = rivsRes;
  if (e3) throw new Error(e3.message);
  const roleRows = rolesRes.data;
  const adminIds: string[] = [...new Set((roleRows ?? []).map((r) => r.user_id).filter(Boolean))];
  const { data: profs } = adminIds.length
    ? await sb.from("profiles").select("id, company_id, email").in("company_id", ids).in("id", adminIds)
    : { data: [] as AnyRow[] };

  const brandByCompany = new Map<string, AnyRow>((brand ?? []).map((b: AnyRow) => [b.company_id, b]));
  const adminByCompany = new Map<string, string>();
  const adminUserByCompany = new Map<string, string>();
  (profs ?? []).forEach((p: AnyRow) => {
    if (p.company_id && p.email && !adminByCompany.has(p.company_id)) adminByCompany.set(p.company_id, p.email);
    if (p.company_id && p.id && !adminUserByCompany.has(p.company_id)) adminUserByCompany.set(p.company_id, p.id);
  });
  const rivByParent = new Map<string, Rivenditore[]>();
  (rivs ?? []).forEach((r: AnyRow) => {
    const arr = rivByParent.get(r.parent_company_id) ?? [];
    arr.push({
      id: r.id, name: r.name, status: r.status, billing_comped: r.billing_comped,
      created_at: r.created_at ?? null,
      subscription_plan_id: r.subscription_plan_id ?? null,
      plan_name: (r.subscription_plans?.name as string | undefined) ?? null,
      plan_price: Number(r.subscription_plans?.price_monthly ?? 0),
    });
    rivByParent.set(r.parent_company_id, arr);
  });

  const produttori: Produttore[] = (comps ?? [])
    .map((c: AnyRow): Produttore => {
      const children = rivByParent.get(c.id) ?? [];
      const b = brandByCompany.get(c.id);
      return {
        id: c.id,
        name: c.name,
        email: c.email ?? null,
        status: c.status ?? null,
        reseller_billing_mode: c.reseller_billing_mode ?? null,
        created_at: c.created_at,
        admin_email: adminByCompany.get(c.id) ?? c.email ?? null,
        admin_user_id: adminUserByCompany.get(c.id) ?? null,
        custom_domain: b?.custom_domain ?? null,
        custom_domain_verified: !!b?.custom_domain_verified,
        wholesale_pct: Number(c.reseller_wholesale_pct ?? 0),
        reseller_limit: Number(c.reseller_limit ?? 0),
        rivenditori: children,
        rivenditori_count: children.length,
        comped_count: children.filter((x) => x.billing_comped).length,
      };
    })
    .sort((a: Produttore, b: Produttore) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));

  return {
    produttori,
    totals: {
      produttori: produttori.length,
      rivenditori: (rivs ?? []).length,
      comped: (rivs ?? []).filter((x: AnyRow) => x.billing_comped).length,
    },
  };
}

/** L'ordine degli stati nell'elenco: attivi, in prova, sospesi, poi gli altri. */
const ORDINE_STATI = ["active", "trial", "suspended"];
const posizioneStato = (stato: string | null) => (ORDINE_STATI.indexOf(stato ?? "") + 100) % 100;
const TONO_STATO: Record<string, TonoNumero> = { active: "buono", trial: "attenzione", suspended: "critico" };
const statoAzienda = (stato: string | null) => <Stato tono={TONO_STATO[stato ?? ""] ?? "neutro"}>{companyStatusLabelIt(stato)}</Stato>;

const COLONNE_RIVENDITORI: ColonnaElenco<Rivenditore>[] = [
  { titolo: "Rivenditore", cella: (r) => <Link to={`/admin/aziende/${r.id}`} title="Apri la scheda azienda" className="font-medium hover:underline">{r.name}</Link> },
  { titolo: "Stato", telefono: "destra", cella: (r) => statoAzienda(r.status) },
  { titolo: "Piano", cella: (r) => r.plan_name ?? "—" },
  { titolo: "Prezzo", numero: true, cella: (r) => (r.plan_name && r.plan_price > 0 ? formatEuro(r.plan_price) : "—") },
  { titolo: "Chi paga", cella: (r) => (r.billing_comped ? "Il produttore" : "Il rivenditore") },
];

/** Una tendina della barra. */
function Filtro({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={TENDINA_STATO_BARRA} aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent>{options.map(([id, testo]) => <SelectItem key={id} value={id}>{testo}</SelectItem>)}</SelectContent>
    </Select>
  );
}

export default function ProduttoriDashboard() {
  const { permissions: saPermissions } = useSuperAdminPermissions();
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [billingFilter, setBillingFilter] = useState("all");
  const [sortKey, setSortKey] = useState("recent");
  const [inactiveOnly, setInactiveOnly] = useState(false);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-produttori"],
    queryFn: fetchProduttori,
    staleTime: 60_000,
    enabled: saPermissions.can_manage_companies,
  });

  const produttori = useMemo(() => data?.produttori ?? [], [data]);
  const { activity, isLoading: activityLoading } = useAdminActivity(produttori.map((p) => p.admin_user_id));
  const [nowMs] = useState(() => Date.now());
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const cutoff = nowMs - 30 * 86_400_000;
    const arr = produttori.filter((p) => {
      if (statusFilter !== "all" && (p.status ?? "") !== statusFilter) return false;
      if (billingFilter !== "all" && (p.reseller_billing_mode ?? "fabbrica_paga") !== billingFilter) return false;
      if (inactiveOnly) {
        const ts = latestActivity(activity[p.admin_user_id ?? ""]);
        if (ts && Date.parse(ts) >= cutoff) return false;
      }
      if (q) {
        const hay = `${p.name} ${p.admin_email ?? ""} ${p.email ?? ""} ${p.custom_domain ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return arr.sort((a, b) => {
      const stato = posizioneStato(a.status) - posizioneStato(b.status);
      if (stato) return stato;
      if (sortKey === "name") return a.name.localeCompare(b.name);
      if (sortKey === "rivenditori") return b.rivenditori_count - a.rivenditori_count;
      return (b.created_at ?? "").localeCompare(a.created_at ?? "");
    });
  }, [produttori, search, statusFilter, billingFilter, sortKey, inactiveOnly, activity, nowMs]);

  const conStato = (stato: string) => ` (${produttori.filter((p) => p.status === stato).length})`;

  const inactiveCount = useMemo(() => {
    if (activityLoading) return undefined;
    const cutoff = nowMs - 30 * 86_400_000;
    return produttori.reduce((n, p) => {
      const ts = latestActivity(activity[p.admin_user_id ?? ""]);
      return n + (!ts || Date.parse(ts) < cutoff ? 1 : 0);
    }, 0);
  }, [produttori, activity, nowMs, activityLoading]);

  if (!saPermissions.can_manage_companies) return <AccessDenied />;

  const colonne: ColonnaElenco<Produttore>[] = [
    { titolo: "Produttore", classe: "max-w-64 truncate", suggerimento: (p) => p.name, cella: (p) => p.name },
    { titolo: "Stato", telefono: "destra", cella: (p) => statoAzienda(p.status) },
    { titolo: "Email", telefono: "intera", classe: "max-w-60 truncate text-muted-foreground", suggerimento: (p) => p.admin_email, cella: (p) => p.admin_email ?? "—" },
    { titolo: "Dominio", cella: (p) => p.custom_domain ? <span className="inline-flex items-center gap-1">{p.custom_domain}{p.custom_domain_verified && <ShieldCheck role="img" aria-label="Dominio verificato" className="h-3.5 w-3.5 text-emerald-600" />}</span> : "—" },
    { titolo: "Ultimo accesso", cella: (p) => <LastAccessBadge lastSeen={latestActivity(activity[p.admin_user_id ?? ""])} nowMs={nowMs} loading={activityLoading} /> },
    { titolo: "Rivenditori", numero: true, cella: (p) => p.rivenditori_count },
    { titolo: "Chi paga", cella: (p) => (p.reseller_billing_mode === "reseller_paga" ? "Il rivenditore" : "Il produttore") },
  ];

  return (
    <PaginaAzienda titolo="Produttori" icona={Factory} nuovo={{ etichetta: "Crea produttore", breve: "Produttore", onClick: () => setCreateOpen(true) }}>
      {isError && <Avviso critico azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => refetch()}>Riprova</Button>}>Errore nel caricamento dei produttori.</Avviso>}

      {!isLoading && !isError && produttori.length > 0 && <>
        <ProduttoriAnalytics produttori={produttori} inactiveCount={inactiveCount} soloInattivi={inactiveOnly} onInactiveClick={() => setInactiveOnly((v) => !v)} />
        <BarraElenco label="Filtri dei produttori" classeFiltri={FILTRI_A_CAPO}
          sotto={<p aria-live="polite" className="mt-2 text-xs text-muted-foreground">{filtered.length} di {produttori.length} produttori</p>}>
          <CampoRicerca etichetta="Cerca produttori" placeholder="Cerca nome, email, dominio…" valore={search} onCambia={setSearch} rigaIntera />
          <Filtro label="Stato" value={statusFilter} onChange={setStatusFilter} options={[["all", "Tutti gli stati"], ["active", `Attivi${conStato("active")}`], ["trial", `In prova${conStato("trial")}`], ["suspended", `Sospesi${conStato("suspended")}`]]} />
          <Filtro label="Fatturazione" value={billingFilter} onChange={setBillingFilter} options={[["all", "Tutti i modelli"], ["fabbrica_paga", "Paga il produttore"], ["reseller_paga", "Paga il rivenditore"]]} />
          <Filtro label="Accessi" value={inactiveOnly ? "inattivi" : "all"} onChange={(v) => setInactiveOnly(v === "inattivi")} options={[["all", "Tutti gli accessi"], ["inattivi", "Solo inattivi / mai entrati"]]} />
          <Filtro label="Ordina" value={sortKey} onChange={setSortKey} options={[["recent", "Più recenti"], ["name", "Nome A-Z"], ["rivenditori", "Più rivenditori"]]} />
        </BarraElenco>
      </>}

      {isLoading ? <Skeleton className="h-40 w-full" />
        : produttori.length === 0 ? !isError && <Card><StatoVuoto icona={Factory} titolo="Nessun produttore ancora"
          testo="I produttori sono fabbriche che gestiscono i propri rivenditori, col proprio brand e dominio. Crea il primo per iniziare." /></Card>
        : filtered.length === 0 ? <Card><p className="p-6 text-center text-sm text-muted-foreground">Nessun produttore corrisponde ai filtri.</p></Card>
        : (
          <Card className={SCHEDA_ELENCO}>
            <ElencoTabella nome="Elenco produttori" colonne={colonne} righe={filtered} chiave={(p) => p.id}
              dettaglio={(p) => <DettaglioProduttore p={p} onChanged={() => qc.invalidateQueries({ queryKey: ["admin-produttori"] })} />} />
          </Card>
        )}

      <CreateProduttoreDialog open={createOpen} onOpenChange={setCreateOpen} />
    </PaginaAzienda>
  );
}

function DettaglioProduttore({ p, onChanged }: { p: Produttore; onChanged: () => void }) {
  return (
    <DettaglioRiga>
      <Valori voci={[
        { nome: "Cliente da", valore: p.created_at ? new Date(p.created_at).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" }) : "—" },
        { nome: "Rivenditori, a listino", valore: `${formatEuro(p.rivenditori.reduce((s, r) => s + (r.plan_price || 0), 0))}/mese` },
        { nome: "Rivenditori attivi", valore: p.rivenditori.filter((r) => r.status === "active").length },
        { nome: "Rivenditori sospesi", valore: p.rivenditori.filter((r) => r.status === "suspended").length },
        { nome: "Sconto", valore: `${p.wholesale_pct}%` },
        { nome: "Tetto rivenditori", valore: p.reseller_limit > 0 ? p.reseller_limit : "illimitato" },
      ]} />
      <div className="grid items-start gap-3 xl:grid-cols-2">
        <Riquadro titolo="Gestione produttore" icona={Settings2}>
          <ProduttoreActions p={p} onChanged={onChanged} />
          <WholesaleControl produttoreId={p.id} initialPct={p.wholesale_pct} onSaved={onChanged} />
          <ChargeControl produttoreId={p.id} produttoreName={p.name} />
        </Riquadro>
        <ProduttorePiani produttoreId={p.id} />
      </div>
      <Riquadro titolo={`Rivenditori (${p.rivenditori_count})`} icona={Building2} pieno
        nota={p.rivenditori_count === 0 ? "Nessun rivenditore creato da questo produttore." : `${p.comped_count} gratuiti: li paga il produttore`}>
        {p.rivenditori_count > 0 && <ElencoTabella nome={`Rivenditori di ${p.name}`} colonne={COLONNE_RIVENDITORI} righe={p.rivenditori} chiave={(r) => r.id} />}
      </Riquadro>
    </DettaglioRiga>
  );
}

function ProduttoreActions({ p, onChanged }: { p: Produttore; onChanged: () => void }) {
  const [limit, setLimit] = useState(String(p.reseller_limit ?? 0));
  const [accessLink, setAccessLink] = useState<string | null>(null);
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const setConfig = useMutation({
    mutationFn: async (patch: { status?: string; reseller_limit?: number }) => {
      const { data, error } = await supabase.functions.invoke("set-produttore-config", { body: { produttore_id: p.id, ...patch } });
      if (error) throw new Error(error.message);
      const r = data as { success?: boolean; error?: string } | null;
      if (r && r.success === false) throw new Error(r.error ?? "Aggiornamento fallito");
    },
    onSuccess: () => { toast.success("Produttore aggiornato"); setSuspendOpen(false); onChanged(); },
    onError: (e) => toast.error("Aggiornamento fallito", { description: (e as Error).message }),
  });

  const reinvite = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("resend-produttore-invite", { body: { produttore_id: p.id } });
      if (error) throw new Error(error.message);
      const r = data as { success?: boolean; error?: string; action_link?: string } | null;
      if (!r || r.success === false) throw new Error(r?.error ?? "Operazione fallita");
      return r.action_link ?? null;
    },
    onSuccess: (link) => { setAccessLink(link); toast.success("Link d'accesso generato"); },
    onError: (e) => toast.error("Operazione fallita", { description: (e as Error).message }),
  });

  const copy = async (t: string) => {
    try { await navigator.clipboard.writeText(t); toast.success("Copiato negli appunti"); }
    catch { toast.error("Impossibile copiare"); }
  };
  const limitDirty = String(p.reseller_limit ?? 0) !== limit.trim();

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        {p.status === "suspended" ? (
          <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={setConfig.isPending} onClick={() => setConfig.mutate({ status: "active" })}>
            <Play className="h-3.5 w-3.5" /> Riattiva
          </Button>
        ) : (
          <Button size="sm" variant="outline" className={`${BOTTONE_SECONDARIO} text-destructive`} disabled={setConfig.isPending} onClick={() => setSuspendOpen(true)}>
            <Ban className="h-3.5 w-3.5" /> Sospendi
          </Button>
        )}
        <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={reinvite.isPending} onClick={() => reinvite.mutate()}>
          {reinvite.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />} Reinvito
        </Button>
        <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setAccessOpen(true)}>
          <KeyRound className="h-3.5 w-3.5" /> Accesso
        </Button>
        <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setEditOpen(true)}>
          <Pencil className="h-3.5 w-3.5" /> Modifica
        </Button>
      </div>

      {accessLink && (
        <div className="flex items-center gap-1.5">
          <Input readOnly value={accessLink} className="h-8 text-xs" onFocus={(e) => e.currentTarget.select()} />
          <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={() => copy(accessLink)} aria-label="Copia link"><Copy className="h-4 w-4" /></Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm">Tetto rivenditori</span>
        <span className="text-xs text-muted-foreground">vale per i prossimi: chi c'è già resta. 0 = illimitato</span>
        <div className="ml-auto flex items-center gap-1.5">
          <Input type="number" min={0} value={limit} onChange={(e) => setLimit(e.target.value)} className="h-8 w-20" aria-label="Tetto rivenditori" />
          <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={!limitDirty || setConfig.isPending} onClick={() => {
            const n = Number(limit);
            if (!Number.isInteger(n) || n < 0) { toast.error("Il tetto deve essere un intero ≥ 0"); return; }
            setConfig.mutate({ reseller_limit: n });
          }}>
            <Save className="h-3.5 w-3.5" /> Salva
          </Button>
        </div>
      </div>

      <AlertDialog open={suspendOpen} onOpenChange={setSuspendOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sospendere {p.name}?</AlertDialogTitle>
            <AlertDialogDescription>Il produttore verrà sospeso. Nessun dato viene eliminato: puoi riattivarlo quando vuoi.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={setConfig.isPending} onClick={() => setConfig.mutate({ status: "suspended" })}>
              Sospendi
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AccessControlDialog
        open={accessOpen}
        onOpenChange={setAccessOpen}
        email={p.admin_email}
        label={p.name}
        onChanged={onChanged}
      />

      <EditEntityDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        title="Modifica produttore"
        description="Aggiorna ragione sociale ed email di contatto dell'azienda."
        fields={[
          { key: "name", label: "Nome", required: true, maxLength: 120 },
          { key: "email", label: "Email di contatto", type: "email", placeholder: "info@azienda.it" },
        ]}
        initial={{ name: p.name, email: p.email ?? "" }}
        onSave={async (v) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { error } = await (supabase as any).from("companies")
            .update({ name: v.name.trim(), email: v.email.trim().toLowerCase() || null }).eq("id", p.id);
          if (error) throw new Error(error.message);
          toast.success("Produttore aggiornato");
          onChanged();
        }}
      />
    </>
  );
}

function WholesaleControl({ produttoreId, initialPct, onSaved }: { produttoreId: string; initialPct: number; onSaved: () => void }) {
  const [pct, setPct] = useState(String(initialPct ?? 0));
  const save = useMutation({
    mutationFn: async () => {
      const n = Number(pct);
      if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error("Inserisci una percentuale tra 0 e 100");
      const { data: res, error } = await supabase.functions.invoke("set-produttore-wholesale", {
        body: { produttore_id: produttoreId, wholesale_pct: n },
      });
      if (error) throw new Error(error.message);
      const r = res as { success?: boolean; error?: string } | null;
      if (r && r.success === false) throw new Error(r.error ?? "Salvataggio fallito");
    },
    onSuccess: () => { toast.success("Sconto aggiornato"); onSaved(); },
    onError: (e) => toast.error("Salvataggio fallito", { description: (e as Error).message }),
  });
  const dirty = String(initialPct ?? 0) !== pct.trim();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Percent className="h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <span className="text-sm font-medium">Sconto</span>
        <span className="ml-1 text-xs text-muted-foreground">sui rivenditori che paga lui, dal prossimo conto</span>
      </div>
      <div className="ml-auto flex items-center gap-1.5">
        <Input
          type="number" min={0} max={100} value={pct}
          onChange={(e) => setPct(e.target.value)}
          className="h-8 w-20"
          aria-label="Percentuale di sconto"
        />
        <span className="text-sm text-muted-foreground">%</span>
        <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Salva
        </Button>
      </div>
    </div>
  );
}

function ChargeControl({ produttoreId, produttoreName }: { produttoreId: string; produttoreName: string }) {
  const [confirm, setConfirm] = useState<{ amount: number; period: string; key: string } | null>(null);

  const preview = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("charge-produttore-billing", {
        body: { produttore_id: produttoreId, preview: true },
      });
      if (error) throw new Error(error.message);
      const r = data as { success?: boolean; error?: string; amount?: number; period?: string; preview_key?: string; has_customer?: boolean; status?: string } | null;
      if (!r || r.success === false) throw new Error(r?.error ?? "Errore");
      return r;
    },
    onSuccess: (r) => {
      if ((r.amount ?? 0) <= 0) { toast.info("Nessun importo da addebitare"); return; }
      if (!r.has_customer) { toast.warning("Il produttore non ha ancora una carta a sistema"); return; }
      if (r.status === "paid") { toast.info("Conto del periodo già pagato"); return; }
      if (r.period && r.preview_key) setConfirm({ amount: r.amount as number, period: r.period, key: r.preview_key });
    },
    onError: (e) => toast.error("Errore", { description: (e as Error).message }),
  });

  const charge = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("charge-produttore-billing", {
        body: { produttore_id: produttoreId, preview: false, preview_key: confirm?.key },
      });
      if (error) throw new Error(error.message);
      const r = data as { success?: boolean; error?: string; charged?: boolean; reason?: string; status?: string; amount?: number } | null;
      if (!r || r.success === false) throw new Error(r?.error ?? "Errore");
      return r;
    },
    onSuccess: (r) => {
      setConfirm(null);
      if (r.reason === "already_billed") toast.info(`Conto già registrato (${r.status === "paid" ? "pagato" : r.status ?? "in attesa"})`);
      else if (r.reason === "preview_changed") toast.warning("Il conto è cambiato. Apri una nuova anteprima.");
      else if (r.reason === "needs_review") toast.warning("Verifica il conto e la fattura in Stripe prima di riprovare.");
      else if (r.charged) toast.success(`Pagamento confermato di ${formatEuro(r.amount ?? 0)}`);
      else if (r.status === "open") toast.warning("Fattura emessa e ancora da pagare. Verifica la carta o lo stato su Stripe.");
      else if (r.reason === "no_card") toast.warning("Il produttore non ha una carta a sistema");
      else if (r.reason === "no_amount") toast.info("Nessun importo da addebitare");
      else toast.info(`Non addebitato: ${r.reason ?? r.status ?? "—"}`);
    },
    onError: (e) => toast.error("Addebito fallito", { description: (e as Error).message }),
  });

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <BadgeEuro className="h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <span className="text-sm font-medium">Conto del mese</span>
          <span className="ml-1 text-xs text-muted-foreground">si addebita sulla sua carta</span>
        </div>
        <Button size="sm" variant="outline" className={`${BOTTONE_SECONDARIO} ml-auto`} disabled={preview.isPending || charge.isPending} onClick={() => preview.mutate()}>
          {preview.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BadgeEuro className="h-3.5 w-3.5" />}
          Anteprima addebito
        </Button>
      </div>

      <AlertDialog open={!!confirm} onOpenChange={(o) => { if (!o) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Addebitare {formatEuro(confirm?.amount ?? 0)}?</AlertDialogTitle>
            <AlertDialogDescription>
              Verrà addebitato il conto di <strong>{produttoreName}</strong> ({confirm?.period}) sulla sua carta.
              È un pagamento <strong>reale</strong> e immediato.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction disabled={charge.isPending} onClick={(event) => { event.preventDefault(); charge.mutate(); }}>
              {charge.isPending ? "Addebito…" : "Addebita ora"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

interface CustomPlan { id: string; name: string; price_monthly: number; is_active: boolean }

function ProduttorePiani({ produttoreId }: { produttoreId: string }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");

  const { data: plans = [], isError: pianiNonLetti, refetch: rileggiPiani } = useQuery({
    queryKey: ["admin-produttore-plans", produttoreId],
    staleTime: 60_000,
    queryFn: async (): Promise<CustomPlan[]> => {
       
      const sb = supabase;
      const { data, error } = await sb
        .from("subscription_plans")
        .select("id, name, price_monthly, is_active")
        .eq("produttore_id", produttoreId)
        .eq("is_active", true)
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as CustomPlan[];
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      const n = name.trim();
      const p = Number(price);
      if (!n) throw new Error("Inserisci un nome");
      if (!Number.isFinite(p) || p < 0) throw new Error("Inserisci un prezzo valido");
      const { data, error } = await supabase.functions.invoke("manage-produttore-plan", {
        body: { action: "create", produttore_id: produttoreId, name: n, price_monthly: p },
      });
      if (error) throw new Error(error.message);
      const r = data as { success?: boolean; error?: string } | null;
      if (r && r.success === false) throw new Error(r.error ?? "Creazione fallita");
    },
    onSuccess: () => { toast.success("Piano creato"); setName(""); setPrice(""); qc.invalidateQueries({ queryKey: ["admin-produttore-plans", produttoreId] }); },
    onError: (e) => toast.error("Creazione fallita", { description: (e as Error).message }),
  });

  const deactivate = useMutation({
    mutationFn: async (planId: string) => {
      const { data, error } = await supabase.functions.invoke("manage-produttore-plan", {
        body: { action: "deactivate", plan_id: planId },
      });
      if (error) throw new Error(error.message);
      const r = data as { success?: boolean; error?: string } | null;
      if (r && r.success === false) throw new Error(r.error ?? "Operazione fallita");
    },
    onSuccess: () => { toast.success("Piano disattivato"); qc.invalidateQueries({ queryKey: ["admin-produttore-plans", produttoreId] }); },
    onError: (e) => toast.error("Operazione fallita", { description: (e as Error).message }),
  });

  return (
    <Riquadro titolo="Piani personalizzati" icona={Package}>
      {plans.length > 0 ? (
        <div className="-mx-3 -mt-3 border-b sm:-mx-4">
          <ElencoTabella nome="Piani personalizzati" righe={plans} chiave={(pl) => pl.id}
            colonne={[{ titolo: "Piano", cella: (pl) => pl.name }, { titolo: "Prezzo al mese", numero: true, cella: (pl) => formatEuro(pl.price_monthly) }]}
            comandi={(pl) => <Button size="sm" variant="ghost" className="h-7 text-xs text-destructive" disabled={deactivate.isPending} onClick={() => deactivate.mutate(pl.id)}>Disattiva</Button>} />
        </div>
      ) : pianiNonLetti ? (
        <Avviso critico azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => void rileggiPiani()}>Riprova</Button>}>I piani non sono stati letti.</Avviso>
      ) : (
        <p className="text-xs text-muted-foreground">Nessun piano personalizzato. Creane uno per offrirlo ai rivenditori di questo produttore.</p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome piano (es. Plus)" className="h-8 min-w-[140px] flex-1" maxLength={80} />
        <Input type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="€/mese" className="h-8 w-24" />
        <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={create.isPending || !name.trim()} onClick={() => create.mutate()}>
          {create.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Crea
        </Button>
      </div>
    </Riquadro>
  );
}
