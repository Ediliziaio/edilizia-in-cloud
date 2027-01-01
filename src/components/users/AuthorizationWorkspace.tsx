import {
  authorizationAreas,
  type AuthorizationAreaSelection,
} from "@/lib/authorization/areas";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronRight,
  Eye,
  GitBranch,
  Layers,
  ListChecks,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { queryKeys } from "@/lib/queryKeys";
import { messaggioErrorePersone } from "@/lib/users/erroriPersone";
import { mapDbRowToPermissions, ALL_PERMISSIONS } from "@/hooks/usePermissions";
import {
  fetchAuthorizationBindings,
  fetchAuthorizationUser,
  saveAuthorizationUser,
  type AuthorizationUserWorkspace,
} from "@/lib/authorization/api";
import {
  AUTHORIZATION_ACTIONS,
  AUTHORIZATION_ACTION_BY_ID,
} from "../../../shared/authorization/catalog";
import {
  ACTION_GROUPS,
  actionGroup,
  actionSection,
  type ActionGroupId,
} from "../../../shared/authorization/groups";
import {
  diffActionPolicies,
  editActions,
  orderConsultationIssues,
  ledgerConsultationIssues,
  billingConsultationIssues,
  variationEditIssues,
  fieldDependencyIssues,
  marketingEmailConsultationIssues,
  reportDecisionDependencyIssues,
} from "../../../shared/authorization/editor";

// Four catalog labels repeat across resources (e.g. «Consultare dettagli
// autorizzati»): only those carry the resource in their accessible name, so
// every selector is distinguishable while all unique labels stay unchanged.
const REPEATED_ACTION_LABELS = new Set(
  AUTHORIZATION_ACTIONS.map((action) => action.label).filter(
    (label, index, labels) => labels.indexOf(label) !== index,
  ),
);
import { parseActionPolicy } from "../../../shared/authorization/policy";
import type {
  ActionDefinition,
  ActionPolicy,
  ActionRule,
  AuthorizationDecision,
  AuthorizationScope,
} from "../../../shared/authorization/types";
import { AuthorizationPreview } from "./AuthorizationPreview";
import { AuthorizationOrganizationPanel } from "./AuthorizationOrganizationPanel";
import { AuthorizationBaselinePanel } from "./AuthorizationBaselinePanel";
import {
  patchBaseline,
  baselinePermissions,
  baselineReviewChanges,
  previewBaseline,
  type BaselinePatch,
} from "@/lib/authorization/baselineEditor";
import {
  permissionLabel,
  permissionValue,
} from "@/lib/users/permissionChanges";

const SCOPE_LABELS: Record<AuthorizationScope, string> = {
  legacy: "Ambito attuale",
  company: "Intera azienda",
  branch: "Proprio ramo",
  assigned: "Risorse assegnate",
  own: "Risorse proprie",
};
const DECISION_LABELS: Record<AuthorizationDecision, string> = {
  inherit: "Eredita configurazione attuale",
  allow: "Consenti",
  deny: "Non consentire",
};
const PANELS = [
  ["activities", "Attività e permessi", ListChecks],
  ["baseline", "Dati, limiti e modelli", SlidersHorizontal],
  ["organization", "Aree e organigramma", GitBranch],
  ["delegation", "Deleghe", ShieldCheck],
  ["review", "Confronto", Eye],
  ["commercial", "Risorse commerciali", Layers],
] as const;
type Panel = (typeof PANELS)[number][0];
interface Draft {
  source: AuthorizationUserWorkspace;
  policy: ActionPolicy;
  legacyPatch: BaselinePatch;
  areas: AuthorizationAreaSelection;
  history: {
    policy: ActionPolicy;
    legacyPatch: BaselinePatch;
    areas: AuthorizationAreaSelection;
  }[];
}
const newDraft = (source: AuthorizationUserWorkspace): Draft => ({
  source,
  policy: parseActionPolicy(source.permissions?.action_permissions),
  legacyPatch: {},
  areas: authorizationAreas(source.permissions),
  history: [],
});
const text = (value: string) =>
  value
    .toLocaleLowerCase("it-IT")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
const ruleLabel = (rule?: ActionRule) =>
  rule && rule.decision !== "inherit"
    ? `${DECISION_LABELS[rule.decision]} · ${SCOPE_LABELS[rule.scope]}`
    : DECISION_LABELS.inherit;

export function AuthorizationWorkspace({
  companyId,
  userId,
  userName,
  role,
  readOnly = false,
  onDirtyChange,
  commercial,
  onOpenPerson,
}: {
  companyId: string;
  userId: string;
  userName: string;
  role?: string;
  readOnly?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  commercial?: ReactNode;
  onOpenPerson?: (id: string) => void;
}) {
  const t = useT();
  const { toast } = useToast();
  const cache = useQueryClient();
  const [fieldModel, setFieldModel] = useState("");
  const [previewFor, setPreviewFor] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedGroup = searchParams.get("gruppo");
  const group: ActionGroupId = ACTION_GROUPS.some(
    ([id]) => id === requestedGroup,
  )
    ? (requestedGroup as ActionGroupId)
    : "commesse";
  const setGroup = (next: ActionGroupId) => {
    setSelection([]);
    setSearchParams(
      (previous) => {
        const params = new URLSearchParams(previous);
        params.set("gruppo", next);
        return params;
      },
      { replace: true, preventScrollReset: true },
    );
  };
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [selection, setSelection] = useState<string[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [organizationDirty, setOrganizationDirty] = useState(false);
  const queryKey = ["authorization-user", companyId, userId];
  const workspace = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchAuthorizationUser(companyId, userId, signal),
    staleTime: 30_000,
    retry: 1,
  });
  const bindings = useQuery({
    queryKey: ["authorization-catalog"],
    queryFn: ({ signal }) => fetchAuthorizationBindings(signal),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  if (
    workspace.data &&
    (!draft ||
      draft.source.userId !== userId ||
      draft.source.companyId !== companyId)
  ) {
    setDraft(newDraft(workspace.data));
  } else if (
    workspace.data &&
    draft &&
    workspace.data.revision !== draft.source.revision
  ) {
    const original = parseActionPolicy(
      draft.source.permissions?.action_permissions,
    );
    const remote = parseActionPolicy(
      workspace.data.permissions?.action_permissions,
    );
    if (
      !Object.keys(diffActionPolicies(original, draft.policy)).length &&
      !Object.keys(draft.legacyPatch).length &&
      !(draft.areas.mode === "selected" && !draft.areas.ids.length)
    ) {
      setDraft(newDraft(workspace.data));
    } else if (
      !Object.keys(diffActionPolicies(original, remote)).length &&
      !Object.keys(draft.legacyPatch).length &&
      !(draft.areas.mode === "selected" && !draft.areas.ids.length)
    ) {
      // A concurrent area/coarse change is retained without dropping this action draft.
      setDraft({
        ...draft,
        source: workspace.data,
        areas: authorizationAreas(workspace.data.permissions),
        history: [],
      });
    }
  }
  const baseline = useMemo(
    () => parseActionPolicy(draft?.source.permissions?.action_permissions),
    [draft?.source],
  );
  const remotePolicy = useMemo(
    () => parseActionPolicy(workspace.data?.permissions?.action_permissions),
    [workspace.data],
  );
  const changes = useMemo(
    () => (draft ? diffActionPolicies(baseline, draft.policy) : {}),
    [baseline, draft],
  );
  const changedIds = useMemo(() => Object.keys(changes), [changes]);
  const baselineChangedIds = Object.keys(draft?.legacyPatch ?? {});
  const baselineReview = draft
    ? baselineReviewChanges(draft.source.permissions, draft.legacyPatch)
    : [];
  const pipelineNames =
    cache.getQueryData<{ id: string; name: string }[]>([
      "authorization-pipelines",
      companyId,
      userId,
    ]) ?? [];
  const areasIncomplete =
    draft?.areas.mode === "selected" && !draft.areas.ids.length;
  const changeCount =
    changedIds.length +
    baselineChangedIds.length +
    (areasIncomplete && !baselineChangedIds.includes("visible_areas") ? 1 : 0);
  const dirty = changeCount > 0;
  const concurrent =
    !!draft &&
    !!workspace.data &&
    draft.source.revision !== workspace.data.revision;
  const management = workspace.data?.management;
  const targetIsAdministrator =
    role === "company_admin" || management?.targetIsAdministrator === true;
  const canEdit =
    !readOnly &&
    !targetIsAdministrator &&
    management?.mode !== "viewer" &&
    !management?.targetIsAdministrator;
  const canEditAction = (id: string) =>
    canEdit &&
    (management?.editableActions == null ||
      management.editableActions.includes(id));
  const canEditBaseline = canEdit && management?.mode === "administrator";
  const previewKey = companyId + "/" + userId;
  const canPreview = management?.mode === "administrator" && !targetIsAdministrator &&
    draft?.source.companyId === companyId && draft.source.userId === userId &&
    !concurrent && !areasIncomplete;
  const availablePanels = PANELS.filter(
    ([id]) => id !== "commercial" || commercial,
  )
    .filter(([id]) => id !== "delegation" || management?.mode !== "delegate")
    .filter(
      ([id]) =>
        id !== "baseline" ||
        (management?.mode === "administrator" && !targetIsAdministrator),
    );
  // Finché nessuna azione ha il suo collegamento al database le scelte singole sono tutte spente: lo si dice,
  // e si apre la scheda che funziona.
  const nothingReady = !!bindings.data && !Object.values(bindings.data).some((b) => b.ready);
  const fallback: Panel = nothingReady && availablePanels.some(([id]) => id === "baseline") ? "baseline" : "activities";
  const activePanel = availablePanels.some(([id]) => id === panel) ? panel! : fallback;

  const positiveScopes = (id: string) =>
    management
      ? (management.allowedScopes[id] ?? [])
      : (bindings.data?.[id]?.scopes ?? []);
  const runtime = useMemo(
    () =>
      targetIsAdministrator
        ? ALL_PERMISSIONS
        : mapDbRowToPermissions({
            ...baselinePermissions(draft?.source.permissions ?? null),
          }),
    [draft?.source, targetIsAdministrator],
  );
  const currentModule = (action: ActionDefinition) => {
    if (management?.mode === "delegate") return undefined;
    if (!action.legacyView) return undefined;
    const permissions = runtime as unknown as Record<string, unknown>;
    let allowed = permissions[action.legacyView] === true;
    if (action.mutation && action.legacyEdit)
      allowed = allowed && permissions[action.legacyEdit] === true;
    if (action.readOnlyBlocked && runtime.solaLettura) allowed = false;
    return allowed;
  };
  const orderIssues = draft
    ? orderConsultationIssues(
        baseline,
        draft.policy,
        management?.mode === "delegate"
          ? undefined
          : mapDbRowToPermissions({
              ...previewBaseline(draft.source.permissions, draft.legacyPatch),
            }).canViewOrders,
        Object.hasOwn(draft.legacyPatch, "can_view_orders"),
      )
    : [];
  const ledgerIssues = draft
    ? ledgerConsultationIssues(
        baseline,
        draft.policy,
        management?.mode === "delegate"
          ? undefined
          : mapDbRowToPermissions({
              ...previewBaseline(draft.source.permissions, draft.legacyPatch),
            }).canViewPrimaNota,
        Object.hasOwn(draft.legacyPatch, "can_view_prima_nota"),
      )
    : [];
  const variationIssues = draft
    ? variationEditIssues(
        baseline,
        draft.policy,
        management?.mode === "delegate"
          ? undefined
          : previewBaseline(draft.source.permissions, draft.legacyPatch)
              .can_edit_orders,
        Object.hasOwn(draft.legacyPatch, "can_edit_orders") ||
          Object.hasOwn(draft.legacyPatch, "can_view_orders") ||
          Object.hasOwn(draft.legacyPatch, "permessi_dettagliati"),
      )
    : [];
  const billingIssues = draft
    ? billingConsultationIssues(
        baseline,
        draft.policy,
        management?.mode === "delegate" || role === "accountant"
          ? undefined
          : mapDbRowToPermissions({
              ...previewBaseline(draft.source.permissions, draft.legacyPatch),
            }).canViewBilling,
        Object.hasOwn(draft.legacyPatch, "can_view_billing"),
      )
    : [];
  const fieldIssues = draft
    ? fieldDependencyIssues(baseline, draft.policy)
    : [];
  const marketingIssues = draft
    ? marketingEmailConsultationIssues(baseline, draft.policy)
    : [];
  const reportDecisionIssues = draft
    ? reportDecisionDependencyIssues(baseline, draft.policy)
    : [];
  const consultationIssues = [
    ...orderIssues,
    ...ledgerIssues,
    ...variationIssues,
    ...billingIssues,
    ...fieldIssues.map((issue) => issue.actionId),
    ...marketingIssues,
    ...reportDecisionIssues,
  ];
  const rows = useMemo(
    () =>
      AUTHORIZATION_ACTIONS.filter(
        (action) =>
          (management?.editableActions == null ||
            management.editableActions.includes(action.id)) &&
          (search
            ? text(
                `${action.label} ${action.resource} ${ACTION_GROUPS.find((row) => row[0] === actionGroup(action))?.[1]}`,
              ).includes(text(search))
            : actionGroup(action) === group) &&
          (filter === "all" ||
            (filter === "read" && !action.mutation) ||
            (filter === "write" && action.mutation) ||
            (filter === "changed" && changedIds.includes(action.id))),
      ),
    [group, search, filter, changedIds, management],
  );
  const sections = useMemo(
    () => Array.from(new Set(rows.map((action) => action.resource))),
    [rows],
  );
  const apply = (
    ids: readonly string[],
    decision: AuthorizationDecision,
    scope?: AuthorizationScope,
  ) => {
    if (!canEdit || !draft || !bindings.data) return;
    try {
      if (decision === "inherit" && management?.canRestoreInheritance === false)
        throw new Error(
          t("Il ripristino dei permessi ereditati richiede un amministratore."),
        );
      // Valida l'intera selezione prima di modificare la bozza. Copia la policy
      // una volta per ambito, anche quando si seleziona un intero modulo.
      const perScope = new Map<AuthorizationScope | undefined, string[]>();
      for (const id of ids) {
        if (!canEditAction(id))
          throw new Error(
            t("La selezione contiene un’attività fuori dalla delega."),
          );
        const scopes = positiveScopes(id);
        const previousScope = draft.policy.actions[id]?.scope;
        const selectedScope =
          decision === "allow"
            ? (scope ??
              (previousScope && scopes.includes(previousScope)
                ? previousScope
                : scopes[0]))
            : scope;
        if (
          decision === "allow" &&
          (!selectedScope || !scopes.includes(selectedScope))
        )
          throw new Error(
            t("Non puoi concedere questa attività in questo ambito."),
          );
        const groupIds = perScope.get(selectedScope);
        if (groupIds) groupIds.push(id);
        else perScope.set(selectedScope, [id]);
      }
      let next = draft.policy;
      for (const [selectedScope, groupIds] of perScope) {
        next = editActions(next, groupIds, decision, bindings.data, selectedScope);
      }
      setDraft({
        ...draft,
        policy: next,
        history: [
          ...draft.history,
          {
            policy: draft.policy,
            legacyPatch: draft.legacyPatch,
            areas: draft.areas,
          },
        ].slice(-30),
      });
    } catch (error) {
      toast({
        title: t("Operazione non disponibile"),
        description: messaggioErrorePersone(
          error,
          t("Controlla la selezione delle attività."),
        ),
        variant: "destructive",
      });
    }
  };
  const consultationShortcut = (readId: string) =>
    canEditAction(readId) &&
    bindings.data?.[readId]?.ready &&
    positiveScopes(readId).includes("company") ? (
      <Button
        variant="link"
        onClick={() => apply([readId], "allow", "company")}
      >
        {t("Consenti la consultazione nell’azienda")}
      </Button>
    ) : null;
  const applyBaseline = (values: BaselinePatch) => {
    if (!canEditBaseline || !draft) return;
    const next = patchBaseline(
      draft.source.permissions,
      draft.legacyPatch,
      values,
    );
    if (JSON.stringify(next) === JSON.stringify(draft.legacyPatch)) return;
    setDraft({
      ...draft,
      legacyPatch: next,
      areas: Object.hasOwn(values, "visible_areas")
        ? authorizationAreas({ ...draft.source.permissions, ...next })
        : draft.areas,
      history: [
        ...draft.history,
        {
          policy: draft.policy,
          legacyPatch: draft.legacyPatch,
          areas: draft.areas,
        },
      ].slice(-30),
    });
  };
  const applyAreas = (areas: AuthorizationAreaSelection) => {
    if (!canEdit || management?.canManageAreas === false || !draft) return;
    if (JSON.stringify(areas) === JSON.stringify(draft.areas)) return;
    const next = patchBaseline(draft.source.permissions, draft.legacyPatch, {
      visible_areas: areas.mode === "all" ? [] : [...areas.ids].sort(),
    });
    setDraft({
      ...draft,
      areas,
      legacyPatch: next,
      history: [
        ...draft.history,
        {
          policy: draft.policy,
          legacyPatch: draft.legacyPatch,
          areas: draft.areas,
        },
      ].slice(-30),
    });
  };
  const save = useMutation({
    mutationFn: async () => {
      if (!draft || concurrent || areasIncomplete)
        throw new Error(
          "I permessi sono cambiati. Ricarica e confronta le modifiche.",
        );
      if (orderIssues.length)
        throw new Error(
          t(
            "Completa la consultazione delle commesse prima di salvare queste autorizzazioni.",
          ),
        );
      if (ledgerIssues.length)
        throw new Error(
          t(
            "Completa la consultazione della prima nota prima di salvare queste autorizzazioni.",
          ),
        );
      if (variationIssues.length)
        throw new Error(
          t(
            "La gestione dei lavori extra richiede anche la modifica completa delle commesse.",
          ),
        );
      if (billingIssues.length)
        throw new Error(
          t(
            "Completa la consultazione della fatturazione prima di salvare queste autorizzazioni.",
          ),
        );
      return saveAuthorizationUser(draft.source, draft.legacyPatch, changes);
    },
    onSuccess: async (result) => {
      cache.setQueryData(queryKey, result.workspace);
      setDraft(newDraft(result.workspace));
      void cache.invalidateQueries({
        queryKey: ["staff-permissions", userId, companyId],
      });
      void cache.invalidateQueries({
        queryKey: ["staff-permissions", "view-as", userId, companyId],
        exact: true,
      });
      void cache.invalidateQueries({ queryKey: ["authorization-snapshot"] });
      toast({
        title: t(
          result.changed ? "Permessi salvati" : "Nessuna modifica da salvare",
        ),
      });
      // Keep the role/preset editor's source current as well. Invalidation
      // retains the mounted page and the busy guard lasts until it settles.
      await Promise.all([
        cache.invalidateQueries({ queryKey: queryKeys.users.detail(userId) }),
        cache.invalidateQueries({ queryKey: queryKeys.users.companyUsers }),
      ]);
    },
    onError: async (error) => {
      // Una revisione superata richiede il confronto, mai un nuovo salvataggio automatico.
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      if (code === "PT409") {
        await cache.invalidateQueries({ queryKey, exact: true });
      }
      toast({
        title: t("Permessi non salvati"),
        description: code === "55P03"
          ? t("Un altro salvataggio è in corso. La tua bozza è conservata. Riprova tra poco.")
          : messaggioErrorePersone(error, t("Ricarica e confronta le modifiche.")),
        variant: "destructive",
      });
    },
  });
  useEffect(() => {
    onDirtyChange?.(dirty || organizationDirty || save.isPending);
    return () => onDirtyChange?.(false);
  }, [dirty, organizationDirty, save.isPending, onDirtyChange]);
  if (workspace.isError && !draft)
    return (
      <Alert variant="destructive">
        <AlertDescription>
          {t("Non è stato possibile caricare i permessi della persona.")}{" "}
          <Button variant="link" onClick={() => void workspace.refetch()}>
            {t("Riprova")}
          </Button>
        </AlertDescription>
      </Alert>
    );
  if (!draft || bindings.isPending)
    return (
      <Card>
        <CardContent className="space-y-3 p-5">
          <p role="status">{t("Caricamento delle autorizzazioni…")}</p>
        </CardContent>
      </Card>
    );
  if (bindings.isError)
    return (
      <Alert>
        <AlertDescription>
          {t("Non è stato possibile verificare le attività disponibili.")}{" "}
          <Button variant="link" onClick={() => void bindings.refetch()}>
            {t("Riprova")}
          </Button>
        </AlertDescription>
      </Alert>
    );
  const fieldIds = fieldModel === "capo" ? [1,2,3,4,5,6] : [1,2,3,6];
  const modelActions = fieldIds.map(n => "trasversale.5." + n);
  const modelAvailable = modelActions.every(id => canEditAction(id) &&
    bindings.data?.[id]?.ready && positiveScopes(id).includes("assigned") &&
    draft.policy.actions[id]?.decision !== "deny");
  const sensitive = (id: string) => /^(can_view_(costs|margins|employees|order_amounts|bank_balances|billing)|can_export_|can_manage_purchasing)/.test(id) ||
    /esporta|stipend|retribuzion|tariffa|eliminare/i.test(AUTHORIZATION_ACTION_BY_ID.get(id)?.label ?? "");
  const previewOpen = canPreview && previewFor === previewKey && !consultationIssues.length;
  return (
    <section
      className="space-y-4"
      aria-label={t("Autorizzazioni di {nome}", { nome: userName })}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            {t("Attività e ambiti di accesso")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t(
              "Ogni attività conserva la configurazione attuale finché scegli una modifica.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">
            {changeCount} {t(changeCount === 1 ? "modifica in bozza" : "modifiche in bozza")}
          </Badge>
          {canPreview && (
            <Button type="button" variant="outline" size="sm"
              disabled={consultationIssues.length > 0}
              aria-expanded={previewOpen}
              aria-controls={previewOpen ? "authorization-preview" : undefined}
              onClick={() => setPreviewFor(previewOpen ? null : previewKey)}>
              <Eye className="mr-2 h-4 w-4" />
              {t(previewOpen ? "Chiudi anteprima" : "Anteprima utente")}
            </Button>
          )}
        </div>
      </div>
      {previewOpen && bindings.data && management && (
        <AuthorizationPreview key={previewKey + String(dirty)} name={userName} role={role}
          source={draft.source.permissions} patch={draft.legacyPatch}
          saved={baseline} draft={draft.policy} bindings={bindings.data}
          editable={management.editableActions} group={group} dirty={dirty}
          onEdit={(id) => {
            setSearch("");
            setFilter("all");
            setGroup(id);
            setPanel("activities");
            setPreviewFor(null);
          }}
        />
      )}
      {concurrent && (
        <Alert variant="destructive">
          <AlertDescription>
            {t(
              "Un’altra persona ha aggiornato questi permessi. La bozza è conservata: confronta gli aggiornamenti prima di salvare.",
            )}{" "}
            <Button variant="link" onClick={() => setPanel("review")}>
              {t("Confronta")}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {orderIssues.length > 0 && (
        <Alert variant="destructive">
          <AlertDescription>
            {t(
              "Completa la consultazione delle commesse prima di salvare queste autorizzazioni.",
            )}
            <span className="mt-1 block text-sm">
              {orderIssues
                .map((id) => t(AUTHORIZATION_ACTION_BY_ID.get(id)!.label))
                .join(", ")}
            </span>
            {consultationShortcut("can_view_orders.1")}
          </AlertDescription>
        </Alert>
      )}
      {["trasversale.5.2", "trasversale.5.4"].map((requiredId) => {
        const issues = fieldIssues.filter(
          (issue) => issue.requiredId === requiredId,
        );
        if (!issues.length) return null;
        const activity = t(AUTHORIZATION_ACTION_BY_ID.get(requiredId)!.label);
        return (
          <Alert key={requiredId} variant="destructive">
            <AlertDescription>
              {t(
                "Queste autorizzazioni richiedono che «{attivita}» non sia negato. Eredita mantiene le regole attuali.",
                { attivita: activity },
              )}
              <span className="mt-1 block text-sm">
                {issues
                  .map(({ actionId }) =>
                    t(AUTHORIZATION_ACTION_BY_ID.get(actionId)!.label),
                  )
                  .join(", ")}
              </span>
              {canEditAction(requiredId) &&
                bindings.data?.[requiredId]?.ready &&
                positiveScopes(requiredId).includes("assigned") && (
                  <Button
                    variant="link"
                    onClick={() => apply([requiredId], "allow", "assigned")}
                  >
                    {t("Consenti sulle lavorazioni assegnate")}
                  </Button>
                )}
            </AlertDescription>
          </Alert>
        );
      })}
      {[
        { requiredId: "can_view_marketing_email.1", issues: marketingIssues },
        {
          requiredId: "can_view_giornale_lavori.5",
          issues: reportDecisionIssues,
        },
      ].map(
        ({ requiredId, issues }) =>
          issues.length > 0 && (
            <Alert key={requiredId} variant="destructive">
              <AlertDescription>
                {t(
                  "Queste autorizzazioni richiedono che «{attivita}» non sia negato. Eredita mantiene le regole attuali.",
                  {
                    attivita: t(
                      AUTHORIZATION_ACTION_BY_ID.get(requiredId)!.label,
                    ),
                  },
                )}
                <span className="mt-1 block text-sm">
                  {issues
                    .map((id) => t(AUTHORIZATION_ACTION_BY_ID.get(id)!.label))
                    .join(", ")}
                </span>
                {consultationShortcut(requiredId)}
              </AlertDescription>
            </Alert>
          ),
      )}
      {ledgerIssues.length > 0 && (
        <Alert variant="destructive">
          <AlertDescription>
            {t(
              "Completa la consultazione della prima nota prima di salvare queste autorizzazioni.",
            )}
            <span className="mt-1 block text-sm">
              {ledgerIssues
                .map((id) => t(AUTHORIZATION_ACTION_BY_ID.get(id)!.label))
                .join(", ")}
            </span>
            {consultationShortcut("can_view_prima_nota.1")}
          </AlertDescription>
        </Alert>
      )}
      {billingIssues.length > 0 && (
        <Alert variant="destructive">
          <AlertDescription>
            {t(
              "Completa la consultazione della fatturazione prima di salvare queste autorizzazioni.",
            )}
            <span className="mt-1 block text-sm">
              {billingIssues
                .map((id) => t(AUTHORIZATION_ACTION_BY_ID.get(id)!.label))
                .join(", ")}
            </span>
            {consultationShortcut("can_view_billing.1")}
          </AlertDescription>
        </Alert>
      )}
      {variationIssues.length > 0 && (
        <Alert variant="destructive">
          <AlertDescription>
            {t(
              "La gestione dei lavori extra richiede anche la modifica completa delle commesse.",
            )}
            {canEditBaseline && (
              <Button variant="link" onClick={() => setPanel("baseline")}>
                {t("Dati, limiti e modelli")}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {targetIsAdministrator && (
        <Alert>
          <AlertDescription>
            {t(
              "Questo tipo di accesso mantiene pieni poteri nell’azienda. Per configurare attività limitate, scegli un tipo di accesso diverso.",
            )}
          </AlertDescription>
        </Alert>
      )}
      {nothingReady && !targetIsAdministrator && (
        <Alert>
          <AlertDescription>
            {availablePanels.some(([id]) => id === "baseline")
              ? t("Le scelte per singola attività non sono ancora attive: usa «Dati, limiti e modelli».")
              : t("Le scelte per singola attività non sono ancora attive.")}
          </AlertDescription>
        </Alert>
      )}
      <nav
        className="flex gap-1 overflow-x-auto rounded-xl border bg-card p-1"
        aria-label={t("Sezioni dei permessi")}
      >
        {availablePanels.map(([id, label, Icon]) => (
          <Button
            key={id}
            size="sm"
            variant={activePanel === id ? "secondary" : "ghost"}
            className="shrink-0 gap-2"
            onClick={() => setPanel(id)}
          >
            <Icon className="h-4 w-4" />
            {t(label)}
          </Button>
        ))}
      </nav>
      {activePanel === "baseline" && role === "employee" && canEditBaseline && (
        <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
          <label className="block font-medium">{t("Modello per cantieri assegnati")}
            <select className="mt-2 block h-10 w-full rounded-lg border bg-background px-2"
              value={fieldModel} onChange={e => setFieldModel(e.target.value)}>
              <option value="">{t("Scegli un modello")}</option>
              <option value="operaio">{t("Operaio")}</option>
              <option value="capo">{t("Capocantiere")}</option>
            </select>
          </label>
          {fieldModel && <>
            <p>{t("Il modello abilita solo le attività elencate nei cantieri assegnati. Conserva gli altri accessi e non sostituisce i divieti espliciti.")}</p>
            <ul className="list-inside list-disc">
              {modelActions.map(id => <li key={id}>{t(AUTHORIZATION_ACTION_BY_ID.get(id)!.label)}</li>)}
            </ul>
            {!modelAvailable && <p role="status">{t("Controlla i divieti e gli ambiti disponibili prima di applicare il modello.")}</p>}
            <Button type="button" disabled={!modelAvailable || save.isPending} onClick={() => {
              apply(modelActions, "allow", "assigned");
              setFieldModel("");
              setPanel("review");
            }}>{t("Applica alla bozza")}</Button>
          </>}
        </div>
      )}
      {activePanel === "baseline" && management?.mode === "administrator" && (
        <AuthorizationBaselinePanel
          companyId={companyId}
          userId={userId}
          source={draft.source.permissions}
          patch={draft.legacyPatch}
          role={role}
          disabled={!canEditBaseline || save.isPending}
          onChange={applyBaseline}
          onFindPurchasing={() => {
            setGroup("acquisti");
            setSearch("");
            setPanel("activities");
          }}
        />
      )}
      {activePanel === "activities" && (
        <div className="grid items-start gap-4 xl:grid-cols-[230px_minmax(0,1fr)]">
          <aside className="hidden rounded-xl border bg-card p-2 xl:sticky xl:top-4 xl:block">
            <div className="max-h-[70vh] space-y-3 overflow-y-auto">
              {Array.from(new Set(ACTION_GROUPS.map((row) => row[2]))).map(
                (category) => (
                  <div key={category}>
                    <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {t(category)}
                    </p>
                    {ACTION_GROUPS.filter((row) => row[2] === category).map(
                      ([id, label]) => (
                        <button
                          type="button"
                          key={id}
                          aria-pressed={group === id}
                          onClick={() => {
                            setGroup(id);
                            setSearch("");
                            setSelection([]);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-sm ${group === id ? "bg-orange-50 font-semibold text-orange-900" : "hover:bg-muted"}`}
                        >
                          <span>{t(label)}</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      ),
                    )}
                  </div>
                ),
              )}
            </div>
          </aside>
          <div className="min-w-0 space-y-3">
            <select
              aria-label={t("Gruppo di attività")}
              value={group}
              onChange={(event) => {
                setGroup(event.target.value as ActionGroupId);
                setSearch("");
                setSelection([]);
              }}
              className="h-10 w-full rounded-lg border bg-background px-3 xl:hidden"
            >
              {ACTION_GROUPS.map(([id, label]) => (
                <option key={id} value={id}>
                  {t(label)}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-2">
              <div className="relative min-w-48 flex-1">
                <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  type="search"
                  aria-label={t("Cerca un permesso")}
                  className="pl-9"
                  placeholder={t("Cerca un’attività, un modulo o email…")}
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setSelection([]);
                  }}
                />
              </div>
              <select
                aria-label={t("Filtra attività")}
                value={filter}
                onChange={(event) => {
                  setFilter(event.target.value);
                  setSelection([]);
                }}
                className="h-10 rounded-lg border bg-background px-3 text-sm"
              >
                {[
                  ["all", "Tutte"],
                  ["read", "Visualizzazione"],
                  ["write", "Operazioni"],
                  ["changed", "Modificate"],
                ].map(([value, label]) => (
                  <option key={value} value={value}>
                    {t(label)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
              <span className="mr-auto text-sm">
                {selection.length} {t("selezionate")}
              </span>
              <select
                aria-label={t("Selezione rapida")}
                value=""
                className="h-9 min-w-0 rounded-lg border bg-background px-2 text-sm"
                disabled={!canEdit}
                onChange={(event) =>
                  setSelection(
                    rows
                      .filter(
                        (action) =>
                          event.target.value !== "clear" &&
                          (event.target.value === "all" ||
                            (event.target.value === "read" &&
                              !action.mutation) ||
                            (event.target.value === "write" &&
                              action.mutation)) &&
                          bindings.data?.[action.id]?.ready &&
                          canEditAction(action.id),
                      )
                      .map((action) => action.id),
                  )
                }
              >
                <option value="" disabled>
                  {t("Selezione rapida")}
                </option>
                <option value="all">{t("Tutte le attività visibili")}</option>
                <option value="read">{t("Seleziona letture")}</option>
                <option value="write">{t("Seleziona operazioni")}</option>
                <option value="clear">{t("Svuota selezione")}</option>
              </select>
              {(["allow", "deny", "inherit"] as const).map((decision) => (
                <Button
                  key={decision}
                  variant="outline"
                  size="sm"
                  disabled={
                    !canEdit ||
                    !selection.length ||
                    (decision === "inherit" &&
                      management?.canRestoreInheritance === false)
                  }
                  onClick={() => apply(selection, decision)}
                >
                  {t(
                    decision === "inherit"
                      ? "Ripristina eredità"
                      : DECISION_LABELS[decision],
                  )}
                </Button>
              ))}
            </div>
            {sections.map((resource) => (
              <Card key={resource}>
                <CardContent className="p-0">
                  <div className="flex items-center justify-between gap-3 border-b bg-muted/25 px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Checkbox
                        aria-label={t(
                          "Seleziona le attività visibili di {gruppo}",
                          { gruppo: t(actionSection(resource)) },
                        )}
                        disabled={
                          !rows.some(
                            (action) =>
                              action.resource === resource &&
                              bindings.data?.[action.id]?.ready &&
                              canEditAction(action.id),
                          )
                        }
                        checked={(() => {
                          const ids = rows
                            .filter(
                              (action) =>
                                action.resource === resource &&
                                bindings.data?.[action.id]?.ready &&
                                canEditAction(action.id),
                            )
                            .map((action) => action.id);
                          return ids.length &&
                            ids.every((id) => selection.includes(id))
                            ? true
                            : ids.some((id) => selection.includes(id))
                              ? "indeterminate"
                              : false;
                        })()}
                        onCheckedChange={(checked) => {
                          const ids = rows
                            .filter(
                              (action) =>
                                action.resource === resource &&
                                bindings.data?.[action.id]?.ready &&
                                canEditAction(action.id),
                            )
                            .map((action) => action.id);
                          setSelection((previous) =>
                            checked
                              ? [...new Set([...previous, ...ids])]
                              : previous.filter((id) => !ids.includes(id)),
                          );
                        }}
                      />
                      <h3 className="font-semibold">
                        {t(actionSection(resource))}
                      </h3>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {
                        rows.filter((action) => action.resource === resource)
                          .length
                      }{" "}
                      {t("attività")}
                    </span>
                  </div>
                  {(resource === "Sedi HR e GPS" ||
                    resource === "Codici QR aziendali") && (
                    <p className="border-b bg-slate-50 px-4 py-3 text-xs text-muted-foreground">
                      {t(
                        "Le modifiche autorizzate includono la lettura dei soli campi interessati.",
                      )}
                    </p>
                  )}
                  {resource === "Codici QR aziendali" && (
                    <p className="border-b bg-slate-50 px-4 py-3 text-xs text-muted-foreground">
                      {t(
                        "Gestire codici QR imposta le modifiche predefinite: le singole azioni prevalgono. I QR pubblicati restano accessibili dal loro link.",
                      )}
                    </p>
                  )}
                  {(resource === "Ordini e Commesse" ||
                    resource === "Elimina Ordini") && (
                    <p className="border-b bg-slate-50 px-4 py-3 text-xs text-muted-foreground">
                      {t(
                        "Per modificare, chiudere, cambiare cliente, assegnare o cestinare una commessa serve anche «Consultare elenco e dettaglio».",
                      )}
                    </p>
                  )}
                  {resource === "Prima Nota e Contabilità" && (
                    <p className="border-b bg-slate-50 px-4 py-3 text-xs text-muted-foreground">
                      {t(
                        "Per registrare, modificare, stornare o eliminare movimenti serve anche la consultazione della prima nota.",
                      )}
                    </p>
                  )}
                  {resource === "Fatturazione" && (
                    <p className="border-b bg-slate-50 px-4 py-3 text-xs text-muted-foreground">
                      {t(
                        "Le operazioni sui documenti richiedono anche la consultazione della fatturazione. Esportazione e fonti contabili mantengono i propri permessi.",
                      )}
                    </p>
                  )}
                  {rows
                    .filter((action) => action.resource === resource)
                    .map((action) => {
                      const rule = draft.policy.actions[action.id];
                      const binding = bindings.data?.[action.id];
                      const moduleAllowed = currentModule(action);
                      const changed = changedIds.includes(action.id);
                      return (
                        <div
                          key={action.id}
                          className={`grid items-center gap-3 border-b p-4 last:border-b-0 md:grid-cols-[minmax(0,1fr)_150px_170px] ${changed ? "bg-amber-50/60" : ""}`}
                        >
                          <label className="flex items-start gap-3">
                            <Checkbox
                              className="mt-0.5"
                              checked={selection.includes(action.id)}
                              disabled={
                                !canEditAction(action.id) || !binding?.ready
                              }
                              onCheckedChange={(checked) =>
                                setSelection((current) =>
                                  checked
                                    ? [...new Set([...current, action.id])]
                                    : current.filter((id) => id !== action.id),
                                )
                              }
                            />
                            <span>
                              <span className="block text-sm font-medium">
                                {t(action.label)}
                              </span>
                              <span className="mt-1 block text-xs text-muted-foreground">
                                {t(
                                  action.mutation
                                    ? "Operazione"
                                    : "Visualizzazione",
                                )}{" "}
                                ·{" "}
                                {t(
                                  moduleAllowed === undefined
                                    ? "Secondo incarichi e risorse autorizzate"
                                    : moduleAllowed
                                      ? "Modulo attualmente abilitato"
                                      : "Modulo attualmente non abilitato",
                                )}
                              </span>
                              {binding?.ready &&
                                canEditAction(action.id) &&
                                !positiveScopes(action.id).length && (
                                  <span className="mt-1 block text-xs text-amber-800">
                                    {t(
                                      "La concessione non è disponibile con il tipo di accesso o i limiti attuali della persona.",
                                    )}
                                  </span>
                                )}
                            </span>
                          </label>
                          <select
                            aria-label={`${t(action.label)}${REPEATED_ACTION_LABELS.has(action.label) ? ` (${t(action.resource)})` : ""} · ${t("Autorizzazione")}`}
                            value={rule?.decision ?? "inherit"}
                            disabled={
                              !canEditAction(action.id) || !binding?.ready
                            }
                            onChange={(event) =>
                              apply(
                                [action.id],
                                event.target.value as AuthorizationDecision,
                              )
                            }
                            className="h-10 min-w-0 rounded-lg border bg-background px-2 text-sm"
                          >
                            {Object.entries(DECISION_LABELS).map(
                              ([value, label]) => (
                                <option
                                  key={value}
                                  value={value}
                                  disabled={
                                    (value === "inherit" &&
                                      management?.canRestoreInheritance ===
                                        false) ||
                                    (value === "allow" &&
                                      !positiveScopes(action.id).length)
                                  }
                                >
                                  {t(value === "inherit" ? "Eredita" : label)}
                                </option>
                              ),
                            )}
                          </select>
                          {rule?.decision === "allow" ? (
                            <select
                              aria-label={`${t(action.label)}${REPEATED_ACTION_LABELS.has(action.label) ? ` (${t(action.resource)})` : ""} · ${t("Ambito")}`}
                              value={rule.scope}
                              disabled={
                                !canEditAction(action.id) || !binding?.ready
                              }
                              onChange={(event) =>
                                apply(
                                  [action.id],
                                  "allow",
                                  event.target.value as AuthorizationScope,
                                )
                              }
                              className="h-10 min-w-0 rounded-lg border bg-background px-2 text-sm"
                            >
                              {positiveScopes(action.id).map((scope) => (
                                <option key={scope} value={scope}>
                                  {t(SCOPE_LABELS[scope])}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              {t(
                                rule?.decision === "deny"
                                  ? "Accesso negato a questa attività"
                                  : "Mantiene diritti e ambiti attuali",
                              )}
                            </span>
                          )}
                        </div>
                      );
                    })}
                </CardContent>
              </Card>
            ))}
            {!rows.length && (
              <p className="rounded-xl border bg-card p-8 text-center text-muted-foreground">
                {t("Nessuna attività corrisponde alla ricerca.")}
              </p>
            )}
          </div>
        </div>
      )}
      <div
        hidden={activePanel !== "organization" && activePanel !== "delegation"}
      >
        <AuthorizationOrganizationPanel
          companyId={companyId}
          userId={userId}
          areas={draft.areas}
          onAreasChange={applyAreas}
          enabled={
            activePanel === "organization" || activePanel === "delegation"
          }
          mode={activePanel === "delegation" ? "delegation" : "organization"}
          bindings={bindings.data ?? {}}
          readOnly={
            !canEdit || management?.canManageAreas === false || save.isPending
          }
          onDirtyChange={setOrganizationDirty}
          onOpenPerson={onOpenPerson}
        />
      </div>
      {activePanel === "commercial" && commercial}
      {activePanel === "review" && (
        <Card>
          <CardContent className="space-y-4 p-5">
            <h3 className="font-semibold">
              {t("Confronto prima del salvataggio")}
            </h3>
            <p className="text-sm text-muted-foreground">
              {t(
                "Vengono salvate soltanto le modifiche elencate qui. Gli altri accessi conservano la configurazione attuale.",
              )}
            </p>
            {areasIncomplete && (
              <p role="alert" className="text-sm text-amber-800">
                {t(
                  "Seleziona almeno un’area oppure scegli esplicitamente tutte le aree prima di salvare.",
                )}
              </p>
            )}
            {(changedIds.some(sensitive) || baselineChangedIds.some(sensitive)) && (
              <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                {t("Stai modificando accessi sensibili. Controlla importi, dati personali, esportazioni e operazioni irreversibili prima di salvare.")}
              </p>
            )}
            {draft.history.length > 0 && !concurrent && canEdit && (
              <details className="rounded-lg border p-3 text-sm">
                <summary className="cursor-pointer font-medium">{t("Cronologia della bozza")} · {draft.history.length}</summary>
                <p className="my-2">{t("Ultimi 30 passaggi di questa sessione. Il ripristino prepara una bozza e non salva.")}</p>
                {draft.history.map((entry, index) => {
                  const next = draft.history[index + 1] ?? draft;
                  const ids = Object.keys(diffActionPolicies(entry.policy, next.policy));
                  return <div key={index} className="flex flex-wrap items-center justify-between gap-2 border-t py-2">
                    <span>{index + 1} · {ids.length ? t(AUTHORIZATION_ACTION_BY_ID.get(ids[0])!.label) : t("Dati, limiti e aree")}
                      {ids.length > 1 && " +" + (ids.length - 1)}</span>
                    <Button type="button" variant="outline" size="sm" disabled={save.isPending}
                      onClick={() => setDraft({ ...draft, ...entry, history: draft.history.slice(0, index) })}>
                      {t("Torna a prima del passaggio")} {index + 1}
                    </Button>
                  </div>;
                }).reverse()}
              </details>
            )}
            {!changedIds.length && (
              <p>{t("Nessuna modifica alle attività.")}</p>
            )}
            {changedIds.map((id) => (
              <div
                key={id}
                className="grid gap-2 rounded-lg border p-3 md:grid-cols-[minmax(0,1fr)_1fr]"
              >
                <strong className="text-sm">
                  {sensitive(id) && <Badge variant="outline">{t("Sensibile")}</Badge>}{" "}
                  {t(
                    actionSection(AUTHORIZATION_ACTION_BY_ID.get(id)!.resource),
                  )}{" "}
                  · {t(AUTHORIZATION_ACTION_BY_ID.get(id)!.label)}
                </strong>
                <p className="text-sm">
                  {t(ruleLabel(baseline.actions[id]))} →{" "}
                  {t(ruleLabel(draft.policy.actions[id]))}
                </p>
                {concurrent && (
                  <p className="text-sm text-red-800 md:col-span-2">
                    {t("Ultima configurazione salvata")}:{" "}
                    {t(ruleLabel(remotePolicy.actions[id]))}
                  </p>
                )}
              </div>
            ))}
            {baselineReview.map(({ key, before, after, preservesAccess }) => (
              <div
                key={key}
                className="space-y-1 rounded-lg border p-3 text-sm"
              >
                <strong>{t(permissionLabel(key))}</strong>
                {preservesAccess ? (
                  <p>
                    {t(
                      "Accesso già ereditato: viene conservato esplicitamente separando visualizzazione e modifica.",
                    )}
                  </p>
                ) : (
                  <p>
                    {t(permissionValue(key, before, pipelineNames))} →{" "}
                    {t(permissionValue(key, after, pipelineNames))}
                  </p>
                )}
                {concurrent && (
                  <p className="text-red-800">
                    {t("Ultima configurazione salvata")}:{" "}
                    {t(
                      permissionValue(
                        key,
                        workspace.data?.permissions?.[key],
                        pipelineNames,
                      ),
                    )}
                  </p>
                )}
              </div>
            ))}
            {concurrent && (
              <div className="space-y-3 rounded-lg border border-red-200 p-4">
                <h4 className="font-medium">
                  {t("Configurazione aggiornata da un’altra persona")}
                </h4>
                <p className="text-sm">
                  {t(
                    "La tua bozza non è stata applicata. Per ripartire dall’ultima configurazione, scarta esplicitamente le modifiche in bozza.",
                  )}
                </p>
                <Button
                  variant="outline"
                  onClick={() => {
                    if (workspace.data) setDraft(newDraft(workspace.data));
                  }}
                >
                  {t("Scarta la bozza e carica gli aggiornamenti")}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
      {/* Da telefono il riquadro copriva mezza pagina anche senza niente da salvare: compare alla prima modifica. */}
      <div className={`sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-background/95 p-3 shadow-lg backdrop-blur lg:pr-24 ${changeCount || draft.history.length ? "" : "max-md:hidden"}`}>
        <p className="text-sm">
          <strong>{changeCount}</strong>{" "}
          {t(changeCount === 1 ? "modifica" : "attività e impostazioni modificate")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={!draft.history.length || save.isPending}
            onClick={() =>
              setDraft({
                ...draft,
                ...draft.history.at(-1)!,
                history: draft.history.slice(0, -1),
              })
            }
          >
            <Undo2 className="mr-1 h-4 w-4" />
            {t("Annulla ultima")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPanel("review")}
          >
            {t("Rivedi modifiche")}
          </Button>
          <Button
            size="sm"
            disabled={
              !canEdit ||
              !dirty ||
              concurrent ||
              !!areasIncomplete ||
              consultationIssues.length > 0 ||
              save.isPending
            }
            onClick={() => save.mutate()}
          >
            <Check className="mr-1 h-4 w-4" />
            {t(save.isPending ? "Salvataggio…" : "Salva permessi")}
          </Button>
        </div>
      </div>
    </section>
  );
}
