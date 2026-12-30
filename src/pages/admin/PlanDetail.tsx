import { useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { AccessDenied } from "@/components/admin/AccessDenied";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ArrowLeft, ClipboardList, Copy, Edit, Loader2, Mail, Package, RefreshCw, Trash2, Power } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { ALL_MODULES } from "@/lib/adminConstants";
import { useState } from "react";
import { PlanFeatureDefaultsCard } from "@/components/admin/plan/PlanFeatureDefaultsCard";
import { DeletePlanDialog } from "@/components/admin/plan/DeletePlanDialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useAuth } from "@/contexts/AuthContext";

export default function PlanDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { permissions: saPermissions } = useSuperAdminPermissions();
  const { user } = useAuth();
  const [duplicateConfirmOpen, setDuplicateConfirmOpen] = useState(false);
  const [disattivaOpen, setDisattivaOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const { data: plan, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-plan-detail", id],
    queryFn: async () => {
      if (!id) return null;
      const { data, error } = await supabase
        .from("subscription_plans")
        .select("id,name,slug,description,price_monthly,price_yearly,max_orders,max_users,max_storage_mb,features,is_active,position,created_at,included_modules,sla_response_hours,sla_resolution_hours,trial_days,produttore_id,email_monthly_included,email_overage_price_eur,price_per_extra_render_eur,is_full_plan,monthly_free_ai_eur")
        .eq("id", id)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!id,
    staleTime: 60 * 1000,
  });

  const { data: companyCount } = useQuery({
    queryKey: ["admin-plan-company-count", id],
    queryFn: async () => {
      if (!id) return 0;
      const { count, error } = await supabase
        .from("companies")
        .select("id", { count: "exact", head: true })
        .eq("subscription_plan_id", id)
        // Come nelle altre pagine admin: fuori l'azienda di piattaforma e le
        // cancellate (restano 30 giorni nel database ma non sono clienti).
        .eq("is_platform_admin_company", false)
        .is("deleted_at", null);
      if (error) throw error;
      return count ?? 0;
    },
    enabled: !!id,
    staleTime: 60 * 1000,
  });

  // Shape della lista legacy feature_flags per slug piano — serve solo a
  // renderizzare la card "plans_included" sotto. I campi sono esattamente
  // quelli selezionati: nessun allargamento opportunistico a `any`.
  interface LegacyPlanFeature {
    id: string;
    key: string;
    name: string;
    description: string | null;
    category: string;
    is_beta: boolean;
    default_value: boolean;
    plans_included: string[];
    price_per_month: number | null;
    icon: string | null;
    sort_order: number;
  }

  const { data: features = [] } = useQuery<LegacyPlanFeature[]>({
    queryKey: ["admin-plan-features", plan?.slug],
    queryFn: async () => {
      if (!plan?.slug) return [];
      const { data, error } = await supabase
        .from("platform_feature_flags")
        .select("id, key, name, description, category, is_beta, default_value, plans_included, price_per_month, icon, sort_order")
        .contains("plans_included", [plan.slug])
        .order("sort_order");
      if (error) throw error;
      return (data ?? []) as LegacyPlanFeature[];
    },
    enabled: !!plan?.slug,
    staleTime: 2 * 60 * 1000,
  });

  const toggleActiveMutation = useMutation({
    mutationFn: async (is_active: boolean) => {
      if (!id) throw new Error("ID piano mancante");
      if (!saPermissions.can_manage_plans) throw new Error("Non hai i permessi per gestire i piani");
      const { error } = await supabase
        .from("subscription_plans")
        .update({ is_active })
        .eq("id", id);
      if (error) throw error;
      if (user?.id) {
        await supabase.from("admin_audit_log").insert({
          user_id: user.id,
          action: is_active ? "subscription_plan_activate" : "subscription_plan_deactivate",
          target_type: "subscription_plan",
          target_id: id,
          details: {
            plan_name: plan?.name ?? null,
            slug: plan?.slug ?? null,
            is_active,
            source: "admin_plan_detail",
          },
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-plan-detail", id] });
      queryClient.invalidateQueries({ queryKey: ["subscription-plans"] });
      toast({ title: "Stato aggiornato" });
    },
    onError: (err: Error) => toast({ title: "Errore", description: err.message, variant: "destructive" }),
  });

  const duplicatePlanMutation = useMutation({
    mutationFn: async () => {
      if (!plan) throw new Error("Piano non caricato");
      if (!saPermissions.can_manage_plans) throw new Error("Non hai i permessi per gestire i piani");
      // `plan` è tipato dal generato di supabase-js (subscription_plans row).
      // Escludiamo i campi auto-generati; il resto è copiato 1:1 e poi
      // sovrascriviamo i campi che devono differire nella copia.
      const {
        id: _id,
        created_at: _c,
        ...rest
      } = plan;
      // Silence unused destructuring warnings: questi campi vengono esclusi
      // di proposito dal payload di insert.
      void _id;
      void _c;
      const payload = {
        ...rest,
        name: `${plan.name} (copia)`,
        slug: `${plan.slug}-copia-${Date.now().toString(36)}`,
        is_active: false,
        stripe_product_id: null as null,
        stripe_price_monthly_id: null as null,
        stripe_price_yearly_id: null as null,
      };
      const { data, error } = await supabase
        .from("subscription_plans")
        .insert(payload as never)
        .select("id")
        .single();
      if (error) throw error;
      // Le funzionalità vanno con il piano: le righe del piano originale, più
      // quelle accese solo da plans_included (che citano lo slug vecchio e non
      // varrebbero per la copia). Prima la copia nasceva con quasi tutto spento.
      if (data?.id) {
        const [{ data: righe, error: errRighe }, { data: flagDelPiano, error: errFlag }] = await Promise.all([
          supabase.from("plan_feature_defaults")
            .select("feature_key, access_level, is_enabled, limit_value, credits_included, credit_type, notes")
            .eq("plan_id", plan.id),
          supabase.from("platform_feature_flags").select("key").contains("plans_included", [plan.slug]),
        ]);
        if (errRighe || errFlag) throw new Error(`Piano copiato, ma le funzionalità no: ${(errRighe ?? errFlag)!.message}`);
        const giaInRiga = new Set((righe ?? []).map((r) => r.feature_key));
        const copia = [
          ...(righe ?? []).map((r) => ({ ...r, plan_id: data.id })),
          ...(flagDelPiano ?? []).filter((f) => !giaInRiga.has(f.key))
            .map((f) => ({ plan_id: data.id, feature_key: f.key, access_level: "enabled", is_enabled: true })),
        ];
        if (copia.length > 0) {
          const { error: errCopia } = await supabase.from("plan_feature_defaults").insert(copia as never);
          if (errCopia) throw new Error(`Piano copiato, ma le funzionalità no: ${errCopia.message}`);
        }
      }
      if (user?.id && data?.id) {
        await supabase.from("admin_audit_log").insert({
          user_id: user.id,
          action: "subscription_plan_duplicate",
          target_type: "subscription_plan",
          target_id: data.id,
          details: {
            source_plan_id: plan.id,
            source_plan_name: plan.name,
            new_plan_name: payload.name,
            new_slug: payload.slug,
            source: "admin_plan_detail",
          },
        });
      }
      return data;
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["subscription-plans"] });
      toast({ title: "Piano duplicato" });
      setDuplicateConfirmOpen(false);
      if (created?.id) navigate(`/admin/piani/${created.id}`);
    },
    onError: (err: Error) => toast({ title: "Errore", description: err.message, variant: "destructive" }),
  });

  const displayLimit = (val: number) => (val === -1 ? "Illimitati" : val.toString());
  // Le email incluse hanno un terzo stato che gli altri limiti non hanno:
  // NULL. Il calcolo della quota lo legge come ZERO, quindi ogni email va a
  // borsellino e con saldo vuoto l'invio si blocca — su un piano a pagamento è
  // una paywall che nessuno ha deciso. Va detto a schermo, non lasciato
  // indovinare da un trattino.
  const displayEmailIncluse = (val: number | null | undefined) =>
    val === -1 ? "Illimitate" : val == null ? "non configurate" : val.toString();
  const displayStorage = (mb: number) => (mb >= 1024 ? `${Math.round(mb / 1024)} GB` : `${mb} MB`);

  const planFeatures = useMemo(() => {
    return Array.isArray(plan?.features) ? (plan!.features as string[]) : [];
  }, [plan]);

  const includedModules = useMemo(() => {
    return Array.isArray(plan?.included_modules) ? (plan!.included_modules as string[]) : [];
  }, [plan]);

  if (!saPermissions.can_manage_plans) return <AccessDenied />;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  const indietro = <Button variant="ghost" size="sm" className={BOTTONE_SECONDARIO} onClick={() => navigate("/admin/piani")}><ArrowLeft />Piani</Button>;

  if (isError || !plan) {
    return (
      <PaginaAzienda titolo="Piano" icona={Package} azioni={indietro}>
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <span className="flex-1">Piano non trovato o errore nel caricamento.</span>
          <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => refetch()}><RefreshCw />Riprova</Button>
        </div>
      </PaginaAzienda>
    );
  }

  const emailIncluse = (plan as { email_monthly_included?: number | null }).email_monthly_included;
  const esclusi = ALL_MODULES.filter((mod) => !includedModules.includes(mod.key));

  return (
    <PaginaAzienda titolo={plan.name} icona={Package}
      azioni={<>
        {indietro}
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => navigate(`/admin/piani?edit=${plan.id}`)}><Edit />Modifica</Button>
      </>}
      altre={[
        { etichetta: plan.is_active ? "Disattiva" : "Attiva", icona: Power, disabled: toggleActiveMutation.isPending, onSelect: () => (plan.is_active ? setDisattivaOpen(true) : toggleActiveMutation.mutate(true)) },
        { etichetta: "Duplica", icona: Copy, disabled: duplicatePlanMutation.isPending, onSelect: () => setDuplicateConfirmOpen(true) },
        { etichetta: "Elimina", icona: Trash2, onSelect: () => setDeleteConfirmOpen(true) },
      ]}>
      <NumeriPagina titolo="Piano" icona={Package} numeri={[
        { nome: "Stato", valore: plan.is_active ? "Attivo" : "Disattivo", tono: plan.is_active ? "buono" : undefined },
        { nome: "Aziende", valore: companyCount ?? "—", spiega: companyCount == null ? "Dato non disponibile: la lettura non è riuscita o è in corso" : "Aziende che hanno questo piano adesso", to: "/admin/aziende" },
        { nome: "Al mese", valore: plan.price_monthly === 0 ? "Gratis" : formatCurrency(plan.price_monthly) },
        { nome: "All'anno", valore: formatCurrency(plan.price_yearly) },
        { nome: "Prova", valore: (plan.trial_days ?? 0) === 0 ? "Illimitata" : `${plan.trial_days} giorni` },
        { nome: "Posizione", valore: plan.position },
      ]} />
      <NumeriPagina titolo="Limiti" icona={ClipboardList} numeri={[
        { nome: "Ordini", valore: displayLimit(plan.max_orders) },
        { nome: "Utenti", valore: displayLimit(plan.max_users) },
        { nome: "Spazio", valore: displayStorage(plan.max_storage_mb) },
        { nome: "Email al mese", valore: displayEmailIncluse(emailIncluse), tono: emailIncluse == null ? "attenzione" : undefined },
      ]} />
      {emailIncluse == null && (
        <p role="note" className="flex items-start gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300">
          <Mail className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Email incluse non configurate: vale come zero, ogni email va a borsellino e con saldo vuoto l'invio si blocca. Si imposta per singola azienda dalla scheda azienda → Email.</span>
        </p>
      )}

      <Card><CardContent className="p-3">
        <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
          <dt className="text-muted-foreground">Descrizione</dt><dd>{plan.description || "Nessuna descrizione"}</dd>
          <dt className="text-muted-foreground">Codice interno</dt><dd>{plan.slug}</dd>
          <dt className="text-muted-foreground">Moduli inclusi</dt>
          <dd>{includedModules.length === 0
            ? "Nessuno: il gestionale operativo è nascosto al cliente. Il piano dà vendite, marketing e le funzioni qui sotto."
            : ALL_MODULES.filter((mod) => includedModules.includes(mod.key)).map((mod) => mod.label).join(", ")}</dd>
          {includedModules.length > 0 && esclusi.length > 0 && <><dt className="text-muted-foreground">Moduli esclusi</dt><dd className="text-muted-foreground">{esclusi.map((mod) => mod.label).join(", ")}</dd></>}
          {planFeatures.length > 0 && <><dt className="text-muted-foreground" title="Caratteristiche mostrate nella pagina prezzi">Nella pagina prezzi</dt><dd><ul className="grid list-inside list-disc gap-x-4 sm:grid-cols-2 xl:grid-cols-3">{planFeatures.map((f, i) => <li key={i}>{f}</li>)}</ul></dd></>}
        </dl>
      </CardContent></Card>

      {/* Editor default per-piano (plan_feature_defaults): toggle/limit/credits per ogni feature */}
      <PlanFeatureDefaultsCard
        planId={plan.id}
        planSlug={plan.slug}
        planName={plan.name}
      />

      {/* Legacy: elenco feature legacy da plans_included[] — mantenuto per compat, mostrato solo se ci sono righe */}
      {features.length > 0 && (
        <Card className="overflow-hidden"><CardContent className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
            <h2 className="text-sm font-semibold" title="Vale la tabella sopra: questo elenco resta solo come riferimento">
              Funzioni dal vecchio elenco <span className="font-normal text-muted-foreground">· solo per riferimento: vale la tabella sopra</span>
            </h2>
            <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => navigate(`/admin/feature-flags`)}>Catalogo</Button>
          </div>
          <Table>
            <TableHeader><TableRow className="whitespace-nowrap">
              <TableHead>Funzione</TableHead><TableHead>Chiave</TableHead><TableHead>Descrizione</TableHead><TableHead className="text-right">Al mese</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {features.map((f) => (
                <TableRow key={f.id} className="whitespace-nowrap">
                  <TableCell className="max-w-64 truncate font-medium" title={f.name}>{f.name}{f.is_beta && <span className="font-normal text-orange-700 dark:text-orange-300"> · in prova</span>}</TableCell>
                  <TableCell className="max-w-56 truncate text-muted-foreground" title={f.key}>{f.key}</TableCell>
                  <TableCell className="max-w-[30rem] truncate text-muted-foreground" title={f.description ?? undefined}>{f.description || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{f.price_per_month != null ? formatCurrency(f.price_per_month) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent></Card>
      )}

      <AlertDialog open={disattivaOpen} onOpenChange={setDisattivaOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disattivare il piano «{plan.name}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Non si potrà più scegliere per le aziende nuove né per i cambi di piano.
              {companyCount == null ? " Quante aziende lo usano non è stato letto: chi ce l'ha resta su questo piano finché non lo sposti."
                : companyCount > 0
                ? ` Le ${companyCount} aziende che lo usano oggi restano su questo piano finché non le sposti.`
                : " Nessuna azienda lo usa oggi."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction onClick={() => { toggleActiveMutation.mutate(false); setDisattivaOpen(false); }}>
              Disattiva
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={duplicateConfirmOpen} onOpenChange={setDuplicateConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Duplicare il piano "{plan.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              Sarà creata una copia disattiva con le stesse funzioni. Potrai
              rinominarla e modificarla prima di attivarla. Il collegamento a Stripe non si copia.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => duplicatePlanMutation.mutate()}
              disabled={duplicatePlanMutation.isPending}
            >
              {duplicatePlanMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Duplica piano
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DeletePlanDialog
        open={deleteConfirmOpen}
        plan={{ id: plan.id, name: plan.name, slug: plan.slug }}
        onOpenChange={setDeleteConfirmOpen}
        onDeleted={() => navigate("/admin/piani")}
      />
    </PaginaAzienda>
  );
}
