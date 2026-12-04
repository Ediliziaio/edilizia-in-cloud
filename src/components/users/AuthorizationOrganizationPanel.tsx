import { descendantAccountPeople } from "@/lib/authorization/organization";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { OrgTreeView } from "@/components/hr/OrgTreeView";
import { buildOrgTree } from "@/lib/personale/organizzazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { queryKeys } from "@/lib/queryKeys";
import { useToast } from "@/hooks/use-toast";
import { messaggioErrorePersone } from "@/lib/users/erroriPersone";
import {
  fetchAuthorizationOrganization,
  saveAuthorizationDelegation,
  saveAuthorizationUser,
  type AuthorizationDelegation,
  type AuthorizationUserWorkspace,
  type AuthorizationOrganization,
  type AuthorizationOrgPerson,
} from "@/lib/authorization/api";
import { AUTHORIZATION_ACTIONS } from "../../../shared/authorization/catalog";
import {
  ACTION_GROUPS,
  actionGroup,
  type ActionGroupId,
} from "../../../shared/authorization/groups";
import type { ActionBinding } from "../../../shared/authorization/types";

const AREAS = [
  ["cantiere", "Cantiere"],
  ["commerciale", "Commerciale"],
  ["amministrazione", "Amministrazione"],
  ["tecnico", "Tecnico"],
] as const;
const savedAreas = (workspace: AuthorizationUserWorkspace) =>
  Array.from(
    new Set(
      Array.isArray(workspace.permissions?.visible_areas)
        ? workspace.permissions.visible_areas.filter(
            (area): area is string => typeof area === "string",
          )
        : [],
    ),
  ).sort();
const localDate = (iso: string | null) => {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
};

export function AuthorizationOrganizationPanel({
  companyId,
  userId,
  workspace,
  enabled,
  mode,
  bindings,
  readOnly,
  onDirtyChange,
  onOpenPerson,
}: {
  companyId: string;
  userId: string;
  workspace: AuthorizationUserWorkspace;
  enabled: boolean;
  mode: "organization" | "delegation";
  bindings: Record<string, ActionBinding>;
  readOnly: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onOpenPerson?: (id: string) => void;
}) {
  const t = useT();
  const [areasDirty, setAreasDirty] = useState(false);
  const [delegationDirty, setDelegationDirty] = useState(false);
  const organization = useQuery({
    queryKey: ["authorization-organization", companyId],
    queryFn: ({ signal }) => fetchAuthorizationOrganization(companyId, signal),
    enabled,
    staleTime: 30_000,
    retry: 1,
  });
  const tree = useMemo(
    () => buildOrgTree(organization.data?.people ?? []),
    [organization.data?.people],
  );
  useEffect(() => {
    onDirtyChange(areasDirty || delegationDirty);
    return () => onDirtyChange(false);
  }, [areasDirty, delegationDirty, onDirtyChange]);
  const target = organization.data?.people.find(
    (person) => person.user_id === userId,
  );
  const recipientPeople = useMemo(
    () => descendantAccountPeople(organization.data?.people ?? [], userId),
    [organization.data, userId],
  );
  return (
    <div className="space-y-4">
      <div hidden={mode !== "organization"} className="space-y-4">
        <AreasEditor
          workspace={workspace}
          readOnly={readOnly}
          onDirtyChange={setAreasDirty}
        />
        <Card>
          <CardContent className="space-y-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold">{t("Organigramma aziendale")}</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t(
                    "La posizione nell’albero definisce il ramo della persona. Le attività consentite e il potere di concederle si configurano separatamente.",
                  )}
                </p>
              </div>
              {target && (
                <Badge variant="outline">
                  {target.nome} {target.cognome}
                </Badge>
              )}
            </div>
            {organization.isError ? (
              <div role="alert">
                {t("Organigramma non disponibile.")}{" "}
                <Button
                  variant="link"
                  onClick={() => void organization.refetch()}
                >
                  {t("Riprova")}
                </Button>
              </div>
            ) : organization.isPending ? (
              <p role="status">{t("Caricamento organigramma…")}</p>
            ) : tree.length ? (
              <OrgTreeView
                tree={tree}
                onNodeClick={(node) => {
                  if (node.user_id) onOpenPerson?.(node.user_id);
                }}
              />
            ) : (
              <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
                {t(
                  "Nessuna relazione organizzativa configurata nel Personale.",
                )}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
      <div hidden={mode !== "delegation"}>
        {organization.data ? (
          <DelegationEditor
            companyId={companyId}
            userId={userId}
            current={organization.data.delegations.find(
              (delegation) => delegation.delegate_user_id === userId,
            )}
            canManage={organization.data.canManageDelegations && !readOnly}
            bindings={bindings}
            recipients={recipientPeople}
            onDirtyChange={setDelegationDirty}
          />
        ) : (
          <p>
            {t(
              organization.isError
                ? "Deleghe non disponibili. Riprova."
                : "Caricamento deleghe…",
            )}
          </p>
        )}
      </div>
    </div>
  );
}

function AreasEditor({
  workspace,
  readOnly,
  onDirtyChange,
}: {
  workspace: AuthorizationUserWorkspace;
  readOnly: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useT();
  const cache = useQueryClient();
  const { toast } = useToast();
  const [source, setSource] = useState(workspace);
  const [areas, setAreas] = useState(() => savedAreas(workspace));
  const [mode, setMode] = useState<"all" | "selected">(() =>
    savedAreas(workspace).length ? "selected" : "all",
  );
  const payload = mode === "all" ? [] : [...areas].sort();
  const incomplete = mode === "selected" && !areas.length;
  const dirty =
    incomplete ||
    JSON.stringify(payload) !== JSON.stringify(savedAreas(source));
  if (workspace.revision !== source.revision && !dirty) {
    setSource(workspace);
    setAreas(savedAreas(workspace));
    setMode(savedAreas(workspace).length ? "selected" : "all");
  }
  const save = useMutation({
    mutationFn: () =>
      saveAuthorizationUser(source, { visible_areas: payload }, {}),
    onSuccess: async (result) => {
      setSource(result.workspace);
      setAreas(savedAreas(result.workspace));
      setMode(savedAreas(result.workspace).length ? "selected" : "all");
      cache.setQueryData(
        ["authorization-user", source.companyId, source.userId],
        result.workspace,
      );
      void cache.invalidateQueries({
        queryKey: ["staff-permissions", source.userId, source.companyId],
      });
      toast({ title: t("Aree aggiornate") });
      await cache.invalidateQueries({
        queryKey: queryKeys.users.detail(source.userId),
      });
    },
    onError: (error) =>
      toast({
        title: t("Aree non salvate"),
        description: messaggioErrorePersone(
          error,
          t("Ricarica e confronta le modifiche."),
        ),
        variant: "destructive",
      }),
  });
  useEffect(() => {
    onDirtyChange(dirty || save.isPending);
    return () => onDirtyChange(false);
  }, [dirty, save.isPending, onDirtyChange]);
  const options = [
    ...AREAS.map(([id, label]) => ({ id, label })),
    ...areas
      .filter((id) => !AREAS.some((area) => area[0] === id))
      .map((id) => ({ id, label: id })),
  ];
  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div>
          <h3 className="font-semibold">{t("Aree aziendali")}</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {t(
              "Scegli quali reparti compaiono nel calendario e nelle assegnazioni.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-4">
          {[
            ["all", "Tutte le aree"],
            ["selected", "Solo aree selezionate"],
          ].map(([value, label]) => (
            <label key={value} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={`areas-${source.userId}`}
                checked={mode === value}
                disabled={readOnly}
                onChange={() => setMode(value as "all" | "selected")}
              />
              {t(label)}
            </label>
          ))}
        </div>
        {mode === "selected" && (
          <div className="grid gap-2 sm:grid-cols-2">
            {options.map((area) => (
              <label
                key={area.id}
                className="flex items-center gap-3 rounded-lg border p-3 text-sm"
              >
                <Checkbox
                  checked={areas.includes(area.id)}
                  disabled={readOnly}
                  onCheckedChange={(checked) =>
                    setAreas((current) =>
                      checked
                        ? [...new Set([...current, area.id])]
                        : current.filter((id) => id !== area.id),
                    )
                  }
                />
                {t(area.label)}
              </label>
            ))}
          </div>
        )}
        {incomplete && (
          <p role="status" className="text-sm text-amber-800">
            {t(
              "Seleziona almeno un’area oppure scegli esplicitamente tutte le aree.",
            )}
          </p>
        )}
        {dirty && (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={readOnly || incomplete || save.isPending}
              onClick={() => save.mutate()}
            >
              {t("Salva aree")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setAreas(savedAreas(source));
                setMode(savedAreas(source).length ? "selected" : "all");
              }}
            >
              {t("Annulla")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DelegationEditor({
  companyId,
  userId,
  current,
  canManage,
  bindings,
  recipients,
  onDirtyChange,
}: {
  companyId: string;
  userId: string;
  current?: AuthorizationDelegation;
  canManage: boolean;
  bindings: Record<string, ActionBinding>;
  recipients: readonly AuthorizationOrgPerson[];
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useT();
  const cache = useQueryClient();
  const { toast } = useToast();
  const [group, setGroup] = useState<ActionGroupId>("commesse");
  const [source, setSource] = useState(current);
  const [actions, setActions] = useState(current?.action_ids ?? []);
  const [active, setActive] = useState(current?.active ?? false);
  const [expires, setExpires] = useState(() =>
    localDate(current?.expires_at ?? null),
  );
  const [maxScope, setMaxScope] = useState<
    AuthorizationDelegation["max_scope"]
  >(current?.max_scope ?? "branch");
  const [recipientMode, setRecipientMode] = useState<
    AuthorizationDelegation["recipient_mode"]
  >(current?.recipient_mode ?? "branch");
  const [recipientIds, setRecipientIds] = useState<string[]>(
    current?.recipient_user_ids ?? [],
  );
  const dirty =
    JSON.stringify([...actions].sort()) !==
      JSON.stringify([...(source?.action_ids ?? [])].sort()) ||
    active !== (source?.active ?? false) ||
    expires !== localDate(source?.expires_at ?? null) ||
    maxScope !== (source?.max_scope ?? "branch") ||
    recipientMode !== (source?.recipient_mode ?? "branch") ||
    JSON.stringify([...recipientIds].sort()) !==
      JSON.stringify([...(source?.recipient_user_ids ?? [])].sort());
  if (current?.revision !== source?.revision && !dirty) {
    setSource(current);
    setActions(current?.action_ids ?? []);
    setActive(current?.active ?? false);
    setExpires(localDate(current?.expires_at ?? null));
    setMaxScope(current?.max_scope ?? "branch");
    setRecipientMode(current?.recipient_mode ?? "branch");
    setRecipientIds(current?.recipient_user_ids ?? []);
  }
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
  const save = useMutation({
    mutationFn: (revoke: boolean) =>
      saveAuthorizationDelegation(
        companyId,
        userId,
        source?.revision ?? 0,
        revoke ? [] : actions,
        expires ? new Date(expires).toISOString() : null,
        revoke ? false : active,
        { maxScope, recipientMode, recipientUsers: revoke ? [] : recipientIds },
      ),
    onSuccess: (result) => {
      cache.setQueryData<AuthorizationOrganization>(
        ["authorization-organization", companyId],
        (previous) =>
          previous
            ? {
                ...previous,
                delegations: [
                  ...previous.delegations.filter(
                    (delegation) => delegation.delegate_user_id !== userId,
                  ),
                  result.delegation,
                ],
              }
            : previous,
      );
      setSource(result.delegation);
      setActions(result.delegation.action_ids);
      setActive(result.delegation.active);
      setExpires(localDate(result.delegation.expires_at));
      setMaxScope(result.delegation.max_scope);
      setRecipientMode(result.delegation.recipient_mode);
      setRecipientIds(result.delegation.recipient_user_ids);
      void cache.invalidateQueries({
        queryKey: ["authorization-organization", companyId],
      });
      toast({ title: t("Delega aggiornata") });
    },
    onError: (error) =>
      toast({
        title: t("Delega non salvata"),
        description: messaggioErrorePersone(
          error,
          t("Ricarica e confronta le modifiche."),
        ),
        variant: "destructive",
      }),
  });
  const rows = AUTHORIZATION_ACTIONS.filter(
    (action) =>
      actionGroup(action) === group &&
      bindings[action.id]?.ready &&
      bindings[action.id]?.delegable,
  );
  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div>
          <h3 className="font-semibold">
            {t("Potere di concedere autorizzazioni")}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {t(
              "La persona può gestire solo le attività selezionate sui collaboratori del proprio ramo. Non può concedere più di ciò che può fare, modificare amministratori o conferire altre deleghe.",
            )}
          </p>
        </div>
        <label className="flex items-center gap-3 rounded-lg border p-3 text-sm font-medium">
          <Checkbox
            checked={active}
            disabled={!canManage}
            onCheckedChange={(value) => setActive(value === true)}
          />
          {t("Può gestire i permessi dei collaboratori")}
        </label>
        <label className="block space-y-1 text-sm">
          <span>{t("Scadenza della delega")}</span>
          <Input
            type="datetime-local"
            aria-label={t("Scadenza della delega")}
            value={expires}
            disabled={!canManage}
            onChange={(event) => setExpires(event.target.value)}
          />
          <span className="block text-xs text-muted-foreground">
            {t(
              "Se vuota, la delega resta valida fino alla revoca. La revoca interrompe i futuri cambi di permessi; le configurazioni già approvate restano nel registro e non vengono riscritte.",
            )}
          </span>
        </label>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span>{t("Destinatari dei cambi di permessi")}</span>
            <select
              aria-label={t("Destinatari dei cambi di permessi")}
              className="h-10 w-full rounded-lg border bg-background px-2"
              value={recipientMode}
              disabled={!canManage}
              onChange={(event) =>
                setRecipientMode(
                  event.target
                    .value as AuthorizationDelegation["recipient_mode"],
                )
              }
            >
              {[
                ["direct", "Collaboratori diretti"],
                ["branch", "Intero ramo organizzativo"],
                ["selected", "Persone selezionate nel ramo"],
              ].map(([value, label]) => (
                <option key={value} value={value}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span>{t("Massimo ambito dati concedibile")}</span>
            <select
              aria-label={t("Massimo ambito dati concedibile")}
              className="h-10 w-full rounded-lg border bg-background px-2"
              value={maxScope}
              disabled={!canManage}
              onChange={(event) =>
                setMaxScope(
                  event.target.value as AuthorizationDelegation["max_scope"],
                )
              }
            >
              {[
                ["own", "Risorse proprie del destinatario"],
                ["assigned", "Risorse assegnate al destinatario"],
                ["branch", "Ramo del destinatario"],
                [
                  "company",
                  "Intera azienda, se già autorizzata alla persona delegata",
                ],
              ].map(([value, label]) => (
                <option key={value} value={value}>
                  {t(label)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {recipientMode === "selected" && (
          <div className="max-h-60 space-y-2 overflow-auto rounded-lg border p-3">
            {recipients.map((person) => (
              <label
                key={person.id}
                className="flex items-center gap-3 text-sm"
              >
                <Checkbox
                  checked={recipientIds.includes(person.user_id!)}
                  disabled={!canManage}
                  onCheckedChange={(checked) =>
                    setRecipientIds((previous) =>
                      checked
                        ? [...new Set([...previous, person.user_id!])]
                        : previous.filter((id) => id !== person.user_id),
                    )
                  }
                />
                {person.nome} {person.cognome}
              </label>
            ))}
            {!recipients.length && (
              <p className="text-sm text-muted-foreground">
                {t(
                  "Non ci sono collaboratori collegati a un account in questo ramo.",
                )}
              </p>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <select
            aria-label={t("Gruppo di attività delegabili")}
            value={group}
            onChange={(event) => setGroup(event.target.value as ActionGroupId)}
            className="h-10 rounded-lg border bg-background px-3 text-sm"
          >
            {ACTION_GROUPS.map(([id, label]) => (
              <option key={id} value={id}>
                {t(label)}
              </option>
            ))}
          </select>
          <Badge variant="outline">
            {actions.length} {t("attività delegabili selezionate")}
          </Badge>
        </div>
        <div className="max-h-96 divide-y overflow-y-auto rounded-lg border">
          {rows.map((action) => (
            <label
              key={action.id}
              className="flex items-start gap-3 p-3 text-sm"
            >
              <Checkbox
                checked={actions.includes(action.id)}
                disabled={!canManage}
                onCheckedChange={(checked) =>
                  setActions((previous) =>
                    checked
                      ? [...new Set([...previous, action.id])]
                      : previous.filter((id) => id !== action.id),
                  )
                }
              />
              <span>
                {t(action.resource)} · {t(action.label)}
              </span>
            </label>
          ))}
          {!rows.length && (
            <p className="p-4 text-sm text-muted-foreground">
              {t("Nessuna attività delegabile in questo gruppo.")}
            </p>
          )}
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={
                !dirty ||
                save.isPending ||
                (active &&
                  (!actions.length ||
                    (recipientMode === "selected" && !recipientIds.length)))
              }
              onClick={() => save.mutate(false)}
            >
              {t("Salva delega")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!source?.active || save.isPending}
              onClick={() => save.mutate(true)}
            >
              {t("Revoca delega")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
