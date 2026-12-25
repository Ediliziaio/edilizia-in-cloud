import { decodeCompanyAccess } from "@/lib/admin/companySecondaryReads";
import { isDemoCompanyId } from "@/lib/constants/demoCompany";
import { assessment } from "@/lib/customer-os/csQuality";
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { PianificaRichiamo } from "@/components/admin/company/PianificaRichiamo";
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { AlertTriangle, Clock, Loader2 } from 'lucide-react';
import { useSuperAdminPermissions } from '@/hooks/useSuperAdminPermissions';
import { AccessDenied } from '@/components/admin/AccessDenied';
import { NumeriPagina } from '@/components/admin/NumeriPagina';
import { ElencoTabella } from '@/components/admin/ai-shared/ElencoTabella';
import { Avviso, Riquadro, Stato } from '@/components/admin/ai-shared/Pezzi';
import { queryKeys } from '@/lib/queryKeys';
import { cn } from '@/lib/utils';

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

/** «oggi», «3 giorni fa», «mai»: quanto aspetta si legge senza fare i conti. */
function daQuando(istante: number) {
  if (!istante) return "mai";
  const giorni = Math.floor((Date.now() - istante) / 86_400_000);
  return giorni <= 0 ? "oggi" : giorni === 1 ? "ieri" : `${giorni} giorni fa`;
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
      <Avviso critico azioni={<Button size="sm" variant="outline" onClick={() => void refetch()}>Riprova</Button>}>Impossibile caricare gli indicatori.</Avviso>
    );
  }

  const vecchi = (data.healthAgeHours ?? 0) > 24;
  const accesso = (id: string) => Date.parse(access.data?.[id] ?? "") || 0;

  return (
    <>
      <NumeriPagina titolo="Indicatori" destra={(
        <span className="text-xs text-muted-foreground">
          {data.lastCalculatedAt ? <>Punteggi del {new Date(data.lastCalculatedAt + 'T12:00:00').toLocaleDateString('it-IT')}{vecchi && <Stato tono="attenzione"> · dati da aggiornare</Stato>}</> : "Nessun punteggio disponibile"}
        </span>
      )} numeri={[
        ...(permissions.can_manage_tickets ? [
          { nome: "Da gestire", valore: ticketStats.data?.active ?? "—", spiega: "Ticket aperti · Apri ticket", to: "/admin/cs" },
          { nome: "Da rispondere", valore: ticketStats.data?.waiting ?? "—", spiega: "Ticket in attesa di una nostra risposta · Apri ticket", to: "/admin/cs" },
          { nome: "Oltre 4 ore", valore: ticketStats.data?.overdue ?? "—", spiega: "In attesa da oltre 4 ore · Apri ticket", tono: "attenzione" as const, to: "/admin/cs" },
        ] : []),
        { nome: "Attive", valore: data.activeCompanies, spiega: "Aziende attive" },
        { nome: "In prova", valore: data.trialCompanies, spiega: "Aziende in prova" },
        { nome: "Da verificare", valore: data.atRisk || (data.missing ? "—" : 0), spiega: "Tra le aziende attive e in prova", tono: data.atRisk ? "attenzione" : "neutro" },
        { nome: "Senza segnali", valore: data.healthRate !== null ? data.healthRate + '%' : '—', spiega: `Senza segnali di rischio su ${data.measured} profili valutabili` },
      ]} />

      {permissions.can_manage_tickets && ticketStats.isError && (
        <Avviso critico azioni={<Button size="sm" variant="outline" onClick={() => void ticketStats.refetch()}>Riprova</Button>}>Indicatori dei ticket non disponibili.</Avviso>
      )}
      {data.missing > 0 && (
        <Avviso>{data.missing} aziende con dati di utilizzo insufficienti o non aggiornati. Punteggio sospeso per questi profili. Restano visibili i segnali su abbonamenti e assistenza.</Avviso>
      )}

      <div className={cn("grid items-start gap-3", data.atRiskList.length > 0 && permissions.super_admin && "xl:grid-cols-2")}>
        {data.atRiskList.length > 0 && (
          <Riquadro pieno icona={AlertTriangle} titolo={`Aziende da verificare (${data.atRiskList.length})`}>
            <ElencoTabella nome="Aziende da verificare" righe={data.atRiskList} chiave={(c) => c.company_id} comandi={(c) => <PianificaRichiamo azienda={c.company_id} nome={c.name} motivo={c.reason} />} colonne={[
              { titolo: "Azienda", cella: (c) => <Link to={`/admin/aziende/${c.company_id}`} className="hover:underline">{c.name}</Link>, classe: "max-w-64 truncate", suggerimento: (c) => c.name },
              { titolo: "Motivo", cella: (c) => <Stato tono="attenzione">{c.reason}</Stato>, telefono: "intera" },
              { titolo: "Punteggio", numero: true, cella: (c) => c.score ?? "—" },
            ]} />
          </Riquadro>
        )}

        {permissions.super_admin && (
          <Riquadro pieno icona={Clock} titolo={`Ultima attività (${data.portfolio.length})`} nota="Ultima sessione o autenticazione registrata, dalla più lontana. Le demo sono escluse. Gli accessi da soli non determinano il rischio."
            azioni={access.isError && <Button size="sm" variant="outline" onClick={() => void access.refetch()}>Accessi non disponibili · Riprova</Button>}>
            {access.data ? (
              <div className="max-h-[32rem] overflow-y-auto">
                <ElencoTabella nome="Ultima attività" righe={[...data.portfolio].sort((a, b) => accesso(a.id) - accesso(b.id))} chiave={(c) => c.id} comandi={(c) => <PianificaRichiamo azienda={c.id} nome={c.name} motivo={`Ultimo accesso: ${daQuando(accesso(c.id))}`} />} colonne={[
                  { titolo: "Azienda", cella: (c) => <Link to={`/admin/aziende/${c.id}`} className="hover:underline">{c.name}</Link>, classe: "max-w-64 truncate", suggerimento: (c) => c.name },
                  { titolo: "Stato", telefono: "destra", cella: (c) => c.status === "trial" ? <Stato tono="attenzione">In prova</Stato> : <Stato tono="buono">Attiva</Stato> },
                  { titolo: "Ultimo accesso", numero: true, suggerimento: (c) => accesso(c.id) ? new Date(accesso(c.id)).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" }) : undefined,
                    cella: (c) => <Stato tono={Date.now() - accesso(c.id) > 14 * 86_400_000 ? "attenzione" : "neutro"}>{daQuando(accesso(c.id))}</Stato> },
                ]} />
              </div>
            ) : !access.isError && <p className="px-3 py-3 text-xs text-muted-foreground sm:px-4">Caricamento…</p>}
          </Riquadro>
        )}
      </div>
    </>
  );
}
