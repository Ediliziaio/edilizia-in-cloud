import { decodeCompanyAccess } from "@/lib/admin/companySecondaryReads";
import { isDemoCompanyId } from "@/lib/constants/demoCompany";
import { assessment } from "@/lib/customer-os/csQuality";
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Button } from '@/components/ui/button';
import { AlertTriangle, Clock, Users, Loader2 } from 'lucide-react';
import { useSuperAdminPermissions } from '@/hooks/useSuperAdminPermissions';
import { AccessDenied } from '@/components/admin/AccessDenied';
import { CustomerSuccessSectionHeader } from '@/components/admin/support/CustomerSuccessSection';
import { queryKeys } from '@/lib/queryKeys';

interface CSData {
  portfolio: { id: string; name: string; status: string }[];
  missing: number;
  measured: number;
  activeCompanies: number;
  trialCompanies: number;
  atRisk: number;
  healthRate: number | null;
  lastCalculatedAt: string | null;
  healthAgeHours: number | null;
  atRiskList: Array<{ company_id: string; name: string; score: number | null; reason: string | null }>;
}

export default function AdminCSDashboard() {
  const { permissions } = useSuperAdminPermissions();

  const { data, isLoading, isError, refetch } = useQuery<CSData>({
    queryKey: ['admin-cs-dashboard'],
    queryFn: async () => {
      const [companiesRes, profilesRes] = await Promise.all([
        supabase
          .from('companies')
          .select('id,name,status')
          .eq('is_platform_admin_company', false),
        supabase
          .from('customer_profile')
          .select('company_id,is_at_risk,health_label_latest,health_score_latest,health_snapshot_date,login_count_30d,features_used_30d_count,stripe_subscription_status,angry_msgs_30d')
          .limit(5000),
      ]);
      if (companiesRes.error) throw companiesRes.error;
      if (profilesRes.error) throw profilesRes.error;

      const companies = (companiesRes.data ?? []).filter(c => !isDemoCompanyId(c.id));

      const activeCompanies = companies.filter((c) => c.status === 'active').length;
      const trialCompanies = companies.filter((c) => c.status === 'trial').length;

      // Stesso perimetro del Cockpit: niente azienda della piattaforma.
      const nameById = new Map(companies.map((c) => [c.id, c.name]));
      const ids = new Set(companies.filter(c => c.status === "active" || c.status === "trial").map(c => c.id));
      const profiles = (profilesRes.data ?? []).filter(p => p.company_id && ids.has(p.company_id))
        .map(p => ({ ...p, ...assessment(p) }));
      const atRiskRows = profiles.filter(p => p.reason);
      const atRisk = atRiskRows.length;
      const measured = profiles.filter(p => p.measured);
      const missing = ids.size - measured.length;
      const healthRate = measured.length ? Math.round(100 * measured.filter(p => !p.reason).length / measured.length) : null;
      const atRiskList = atRiskRows.sort((a,b) => (a.score ?? -1) - (b.score ?? -1))
        .map(p => ({ company_id: p.company_id!, name: nameById.get(p.company_id!) ?? "Azienda", score: p.score, reason: p.reason }));

      // Freschezza: la data dell'ultimo giro dell'agente giornaliero.
      const lastCalculatedAt = profiles.reduce<string | null>(
        (max, p) => (p.health_snapshot_date && (!max || p.health_snapshot_date > max) ? p.health_snapshot_date : max),
        null,
      );

      return {
        portfolio: companies.filter(c => ids.has(c.id)),
        missing, measured: measured.length,
        activeCompanies,
        trialCompanies,
        atRisk,
        healthRate,
        lastCalculatedAt,
        healthAgeHours: lastCalculatedAt
          ? (Date.now() - new Date(lastCalculatedAt + 'T23:59:59').getTime()) / 3600000
          : null,
        atRiskList,
      };
    },
    staleTime: 2 * 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
    enabled: permissions.impersonation,
  });
  const access = useQuery({
    queryKey: ["cs-last-access-v1"],
    enabled: permissions.super_admin && !!data,
    queryFn: async () => {
      const result = await supabase.rpc("get_company_last_access");
      if (result.error) throw result.error;
      return decodeCompanyAccess(result.data);
    },
    staleTime: 300_000,
    retry: false,
  });
  const ticketStats = useQuery({
    queryKey: [...queryKeys.admin.supportConversations, 'indicators'],
    enabled: permissions.impersonation && permissions.can_manage_tickets,
    queryFn: async () => {
      const { data: conversations, error } = await supabase.from('support_conversations')
        .select('company_id')
        .in('status', ['open', 'in_progress', 'pending', 'waiting']);
      if (error) throw error;
      const active = new Set((conversations ?? []).map((conversation) => conversation.company_id).filter(id => !isDemoCompanyId(id)));
      if (!permissions.super_admin) return { active: active.size, waiting: null, overdue: null };
      const activity = await supabase.rpc('admin_support_last_message_by_company');
      if (activity.error) return { active: active.size, waiting: null, overdue: null };
      const observedAt = Date.now();
      const waiting = (activity.data ?? []).filter((message) =>
        active.has(message.company_id) && message.sender_role !== 'super_admin',
      );
      return {
        active: active.size,
        waiting: waiting.length,
        overdue: waiting.filter((message) => observedAt - Date.parse(message.created_at) > 4 * 3_600_000).length,
      };
    },
    staleTime: 30_000,
    refetchInterval: 30_000,
  });

  if (!permissions.impersonation) return <AccessDenied />;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-4 text-sm">
        Impossibile caricare gli indicatori.
        <Button size="sm" variant="outline" onClick={() => void refetch()}>Riprova</Button>
      </div>
    );
  }

  const kpis = [
    { label: 'Aziende attive', value: data.activeCompanies, icon: Users, color: 'text-primary' },
    { label: 'Aziende in prova', value: data.trialCompanies, icon: Clock, color: 'text-amber-600' },
    {
      label: 'Da verificare · attive e in prova',
      value: data.atRisk || (data.missing ? "—" : 0),
      icon: AlertTriangle,
      color: (data?.atRisk ?? 0) > 0 ? 'text-destructive' : 'text-muted-foreground',
    },
  ];

  return (
    <div className="space-y-3">
      <CustomerSuccessSectionHeader title="Indicatori" description="Controlla la coda di assistenza e l’andamento delle aziende." />

      {permissions.can_manage_tickets && (
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 px-4 py-3">
            <CardTitle className="text-base">Coda di assistenza</CardTitle>
            <Button asChild size="sm" variant="outline"><Link to="/admin/cs">Apri ticket</Link></Button>
          </CardHeader>
          <CardContent className="px-4 pb-4">
            {ticketStats.isError ? (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
                Indicatori dei ticket non disponibili.
                <Button size="sm" variant="outline" onClick={() => void ticketStats.refetch()}>Riprova</Button>
              </div>
            ) : (
              <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
                {[
                  ["Da gestire", ticketStats.data?.active],
                  ["Da rispondere", ticketStats.data?.waiting],
                  ["In attesa da oltre 4 ore", ticketStats.data?.overdue],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border bg-muted/30 px-3 py-2.5">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="text-lg font-semibold tabular-nums">{value ?? '—'}</dd>
                  </div>
                ))}
              </dl>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardContent className="flex items-center gap-3 p-3">
              <div className="bg-muted rounded-lg p-2.5">
                <k.icon className={`h-5 w-5 ${k.color}`} />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{k.label}</p>
                <p className={`text-2xl font-bold ${k.color}`}>{k.value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {permissions.super_admin && <details className="rounded-lg border bg-card p-3 text-sm">
        <summary className="cursor-pointer font-medium">Ultima attività · {data.portfolio.length} aziende attive o in prova</summary>
        {access.isError ? <Button variant="outline" onClick={() => void access.refetch()}>Accessi non disponibili · Riprova</Button>
          : !access.data ? <p>Caricamento…</p> : <>
            <p className="my-2 text-xs text-muted-foreground">Ultima sessione o autenticazione registrata. Le demo sono escluse. Gli accessi da soli non determinano il rischio.</p>
            <div className="max-h-80 overflow-auto">
              {[...data.portfolio].sort((a,b) => (Date.parse(access.data[a.id] ?? "") || 0) - (Date.parse(access.data[b.id] ?? "") || 0)).map(c => {
                const last = access.data[c.id];
                return <Link key={c.id} to={"/admin/aziende/" + c.id} className="flex items-center justify-between gap-3 border-t py-2 hover:bg-muted">
                  <span className="truncate">{c.name} · {c.status === "trial" ? "In prova" : "Attiva"}</span>
                  <span className="shrink-0">{last ? new Date(last).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" }) : "Nessun dato"}</span>
                </Link>;
              })}
            </div>
          </>}
      </details>}
      <div className="grid items-start gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Clienti monitorati</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Senza segnali di rischio su {data.measured} profili valutabili</span>
              <span className="font-bold">{data.healthRate !== null ? data.healthRate + '%' : '—'}</span>
            </div>
            {data.missing > 0 && <p role="status" className="text-sm text-amber-800 dark:text-amber-300">{data.missing} aziende con dati di utilizzo insufficienti o non aggiornati. Punteggio sospeso per questi profili. Restano visibili i segnali su abbonamenti e assistenza.</p>}
            {data.healthRate !== null && <Progress value={data.healthRate} className="h-2" />}
            {(data?.atRisk ?? 0) > 0 && (
              <Badge variant="destructive" className="gap-1">
                <AlertTriangle className="h-3 w-3" /> {data?.atRisk} a rischio — azione richiesta
              </Badge>
            )}
            {/* Freschezza: se il cron compute-health-scores non gira, i numeri
                sopra sono stantii — prima non c'era alcun indicatore. */}
            {data?.lastCalculatedAt ? (
              <p className={`text-[11px] ${(data.healthAgeHours ?? 0) > 24 ? 'text-amber-600 dark:text-amber-400 font-medium' : 'text-muted-foreground'}`}>
                Ultimo calcolo: {new Date(data.lastCalculatedAt + 'T12:00:00').toLocaleDateString('it-IT')}
                {(data.healthAgeHours ?? 0) > 24 ? ' · dati da aggiornare' : ''}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">Nessun punteggio disponibile.</p>
            )}
          </CardContent>
        </Card>

      {data.atRiskList.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-destructive" /> Aziende da verificare ({data.atRiskList.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-1">
            {data.atRiskList.map((c) => (
              <Link key={c.company_id} to={`/admin/aziende/${c.company_id}`}
                className="flex items-center justify-between rounded-md border px-3 py-1.5 text-sm hover:bg-muted/50 transition-colors">
                <span className="truncate font-medium">{c.name}</span>
                <span className="flex items-center gap-2 shrink-0">
                  <Badge variant="outline">{c.reason}</Badge>
                  {c.score !== null && <span className="text-xs text-muted-foreground">punteggio {c.score}</span>}
                </span>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}
      </div>
    </div>
  );
}
