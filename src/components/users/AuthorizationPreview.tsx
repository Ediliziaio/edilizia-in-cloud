import { useMemo, useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { mapDbRowToPermissions, senzaScritture, SOLO_LETTURA_PER_RUOLO } from "@/hooks/usePermissions";
import { costsMarginsAuthorization, COSTS_ACTIONS, MARGINS_ACTIONS } from "@/lib/authorization/costsMarginsAccess";
import { previewBaseline, type BaselinePatch } from "@/lib/authorization/baselineEditor";
import { AUTHORIZATION_ACTIONS } from "../../../shared/authorization/catalog";
import { actionGroup, actionSection, ACTION_GROUPS, type ActionGroupId } from "../../../shared/authorization/groups";
import { decideAction } from "../../../shared/authorization/policy";
import type { ActionBinding, ActionPolicy } from "../../../shared/authorization/types";

interface Props {
  name: string;
  role?: string;
  source: Record<string, unknown> | null;
  patch: BaselinePatch;
  saved: ActionPolicy;
  draft: ActionPolicy;
  bindings: Record<string, ActionBinding>;
  editable: string[] | null;
  group: ActionGroupId;
  dirty: boolean;
  onEdit: (id: ActionGroupId) => void;
}

const scopes = {
  legacy: "Ambito attuale",
  branch: "Proprio ramo",
  company: "Intera azienda",
  assigned: "Risorse assegnate",
  own: "Risorse proprie",
};

// Synthetic resource inside the selected person's scope. Never impersonate the
// subject or use this projection to authorize a request.
function project(role: string, source: Props["source"], patch: BaselinePatch, policy: ActionPolicy, bindings: Props["bindings"], editable: Props["editable"]) {
  const mapped = mapDbRowToPermissions({ ...previewBaseline(source, patch) });
  const p = SOLO_LETTURA_PER_RUOLO.includes(role) ? senzaScritture(mapped) : mapped;
  const values = p as unknown as Record<string, unknown>;
  const visible = editable && new Set(editable);
  const included = (id: string) => !visible || visible.has(id);
  const decide = (id: string, legacyAllowed: boolean) => decideAction(id, policy, {
    companyId: "demo", userId: "demo", blocked: false, role,
    legacyAllowed, readOnly: p.solaLettura,
  }, {
    companyId: "demo", ownerUserId: "demo", assignedUserIds: ["demo"],
    domainAllowed: true, legacyScopeAllowed: true,
  });
  const money = costsMarginsAuthorization(p, decide);
  const cards = [
    { label: "Costi complessivi", value: "1.200 €", show: money.costsAggregate, ids: [COSTS_ACTIONS.aggregate] },
    { label: "Costo del personale", value: "90 €", show: money.personnel, ids: Object.values(COSTS_ACTIONS) },
    { label: "Margine", value: "20 %", show: money.margins, ids: Object.values(MARGINS_ACTIONS) },
  ].filter(card => card.ids.every(id => included(id) && bindings[id]?.ready));
  const rows = AUTHORIZATION_ACTIONS.filter(a => included(a.id)).map(a => {
    const rule = policy.actions[a.id];
    const base = !!a.legacyView && values[a.legacyView] === true &&
      (!a.mutation || !a.legacyEdit || values[a.legacyEdit] === true);
    const result = decide(a.id, base);
    const state = !bindings[a.id]?.ready ? "Non simulabile"
      : rule?.decision === "deny" ? "Negata"
      : a.readOnlyBlocked && p.solaLettura ? "Sola lettura"
      : rule?.decision === "allow" ? "Consenti · " + scopes[rule.scope]
      : !a.legacyView || (!source && !Object.keys(patch).length) ? "Da verificare"
      : result.allowed ? "Abilitata dal profilo" : "Non abilitata dal profilo";
    return { action: a, group: actionGroup(a), state };
  });
  return { cards, rows };
}

export function AuthorizationPreview({ name, role, source, patch, saved, draft, bindings, editable, group, dirty, onEdit }: Props) {
  const t = useT();
  const [before, setBefore] = useState(false);
  const [selected, setSelected] = useState(group);
  const original = before && dirty;
  const { cards, rows } = useMemo(() =>
    project(role ?? "", source, original ? {} : patch, original ? saved : draft, bindings, editable),
    [role, source, original, patch, saved, draft, bindings, editable]);
  const groups = new Set(rows.map(r => r.group));
  const active = groups.has(selected) ? selected : rows[0]?.group;
  return (
    <section id="authorization-preview" aria-label={t("Anteprima utente")} className="space-y-4 rounded-xl border bg-muted/20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">{name} · {t(original || !dirty ? "Configurazione salvata" : "Bozza")}</h3>
        {dirty && <div className="flex gap-1 rounded-lg border bg-background p-1">
          {[true, false].map(value => <button key={String(value)} type="button" aria-pressed={before === value}
            className={before === value ? "rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground" : "px-3 py-2 text-sm"}
            onClick={() => setBefore(value)}>{t(value ? "Prima" : "Dopo")}</button>)}
        </div>}
      </div>
      <p className="text-sm text-muted-foreground">{t("Simulazione con dati di esempio in un ambito autorizzato. L’accesso reale dipende anche da aree, incarichi, deleghe, moduli e stato del documento.")}</p>
      {cards.length > 0 && source && <>
        <div className="grid gap-3 sm:grid-cols-3">
          {cards.map(card => <div key={card.label} className="rounded-lg border bg-background p-4">
            <p className="text-sm text-muted-foreground">{t(card.label)}</p>
            <strong className="text-lg">{card.show ? card.value : t("Nascosto")}</strong>
          </div>)}
        </div>
        <p className="text-xs text-muted-foreground">{t("Il costo del personale richiede anche costi aggregati e dettaglio. Il margine richiede tutte e tre le autorizzazioni sui margini.")}</p>
      </>}
      {active && <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_2fr]">
        <div className="space-y-3">
          <label className="block text-sm font-medium">{t("Esplora attività")}
            <select className="mt-1 h-10 w-full rounded-lg border bg-background px-2" value={active}
              onChange={e => setSelected(e.target.value as ActionGroupId)}>
              {ACTION_GROUPS.filter(([id]) => groups.has(id)).map(([id,label]) => <option key={id} value={id}>{t(label)}</option>)}
            </select>
          </label>
          <button type="button" className="text-sm font-medium text-primary underline" onClick={() => onEdit(active)}>{t("Apri gruppo nell’editor")}</button>
        </div>
        <div className="max-h-64 overflow-auto rounded-lg border bg-background" tabIndex={0}>
          {rows.filter(r => r.group === active).map(({action, state}) =>
            <div key={action.id} className="flex flex-wrap items-center justify-between gap-2 border-b p-3 text-sm">
              <span><span className="block text-xs text-muted-foreground">{t(actionSection(action.resource))}</span>{t(action.label)}</span>
              <strong className={state === "Negata" ? "text-destructive" : "font-medium"}>{t(state)}</strong>
            </div>)}
        </div>
      </div>}
    </section>
  );
}
