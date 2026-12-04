import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import type { StaffPermissions } from "./PermissionsDialog";
import {
  CRUSCOTTO_SECTIONS,
  CANTIERI_SECTIONS,
  FINANZA_SECTIONS,
  PERSONE_SECTIONS,
  MARKETING_SECTIONS,
  AUTOMAZIONI_SECTIONS,
  IMPOSTAZIONI_SECTIONS,
  TEAM_VISIBILITY_SECTIONS,
  OPERATIONAL_EDIT_PAIRS,
  isBlockedBySolaLettura,
  sezioniConPermessiDistinti,
  type PermissionSectionDef,
} from "./permissionsDefaults";
import { PermessiDistintiToggle } from "./PermessiDistintiToggle";
import {
  baselineDetailedModeChanges,
  baselineModuleChanges,
  type BaselinePatch,
} from "@/lib/authorization/baselineEditor";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const additional: PermissionSectionDef[] = [
  {
    label: "Approvazione commesse",
    viewKey: "can_approve_orders",
    editKey: null,
    description:
      "Mantiene l’autorizzazione attuale alle approvazioni delle commesse.",
  },
  {
    label: "Gestione articoli di magazzino",
    viewKey: "can_manage_warehouse_items",
    editKey: null,
    description:
      "Mantiene le operazioni attuali sugli articoli di magazzino; non assegna magazzini aggiuntivi.",
  },
  {
    label: "Messaggi esterni",
    viewKey: "can_view_messaggi_esterni",
    editKey: null,
    description:
      "Accesso attuale ai messaggi esterni, entro i relativi limiti di visibilità.",
  },
];
const groups = [
  ["Cruscotto", CRUSCOTTO_SECTIONS],
  ["Cantieri e lavori", CANTIERI_SECTIONS],
  ["Finanza", FINANZA_SECTIONS],
  ["Persone", PERSONE_SECTIONS],
  ["Marketing e vendita", MARKETING_SECTIONS],
  ["Automazioni e AI", AUTOMAZIONI_SECTIONS],
  ["Impostazioni", IMPOSTAZIONI_SECTIONS],
  ["Visibilità sul team", TEAM_VISIBILITY_SECTIONS],
  ["Altre autorizzazioni attuali", additional],
] as const;
// These fields have a single editor above, with their actual dependencies.
const economic = new Set([
  "can_view_order_amounts",
  "can_view_order_payment_status",
  "can_view_costs",
  "can_view_margins",
]);

export function AuthorizationLegacyModules({
  permissions,
  effective,
  disabled,
  onChange,
}: {
  permissions: StaffPermissions;
  effective: StaffPermissions;
  disabled: boolean;
  onChange: (patch: BaselinePatch) => void;
}) {
  const id = useId(),
    t = useT();
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase("it");
  const visible = groups
    .map(([label, sections]) => ({
      label,
      sections: sezioniConPermessiDistinti(sections, permissions).filter(
        (section) =>
          !economic.has(section.viewKey) &&
          (!query ||
            `${t(label)} ${t(section.label)} ${t(section.description ?? "")}`
              .toLocaleLowerCase("it")
              .includes(query)),
      ),
    }))
    .filter((group) => group.sections.length);
  return (
    <section
      className="space-y-4 rounded-lg border p-5"
      aria-label={t("Moduli della configurazione attuale")}
    >
      <div>
        <h3 className="font-semibold">
          {t("Moduli della configurazione attuale")}
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {t(
            "Gestisci qui gli accessi generali già in uso. Le attività specifiche possono restringerli o ampliarli solo dove il relativo controllo server è disponibile. Ogni modifica entra nella bozza comune.",
          )}
        </p>
      </div>
      <PermessiDistintiToggle
        id={`${id}-detailed`}
        checked={!!permissions.permessi_dettagliati}
        disabled={disabled}
        onCheckedChange={(enabled) =>
          onChange(baselineDetailedModeChanges(effective, enabled))
        }
      />
      <Label htmlFor={`${id}-search`} className="sr-only">
        {t("Cerca un modulo attuale")}
      </Label>
      <Input
        id={`${id}-search`}
        placeholder={t("Cerca un modulo attuale…")}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {!visible.length && (
        <p className="text-sm text-muted-foreground">
          {t("Nessun modulo corrisponde alla ricerca.")}
        </p>
      )}
      {visible.map((group) => (
        <details
          key={group.label}
          open={!!query || undefined}
          className="rounded-lg border"
        >
          <summary className="cursor-pointer p-3 font-medium">
            {t(group.label)}{" "}
            <span className="ml-2 text-xs text-muted-foreground">
              {
                group.sections.filter((section) => !!effective[section.viewKey])
                  .length
              }
              /{group.sections.length}
            </span>
          </summary>
          <div className="divide-y border-t">
            {group.sections.map((section) => {
              const viewBlocked =
                !!permissions.sola_lettura &&
                isBlockedBySolaLettura(section.viewKey);
              const editBlocked =
                !!permissions.sola_lettura || !effective[section.viewKey];
              const pairedEdit =
                OPERATIONAL_EDIT_PAIRS.find(
                  ([view]) => view === section.viewKey,
                )?.[1] ?? section.editKey;
              return (
                <div
                  key={section.viewKey}
                  className="flex flex-wrap items-start justify-between gap-3 p-3"
                >
                  <div className="min-w-0 flex-1 basis-52">
                    <Label htmlFor={`${id}-${section.viewKey}`}>
                      {t(section.label)}
                    </Label>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t(section.description ?? "")}
                    </p>
                    {viewBlocked && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t("Bloccato dalla sola lettura dei dati aziendali.")}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-4">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        {t(section.editKey ? "Visualizza" : "Abilita")}
                      </span>
                      <Switch
                        id={`${id}-${section.viewKey}`}
                        checked={!!effective[section.viewKey]}
                        disabled={disabled || viewBlocked}
                        onCheckedChange={(value) =>
                          onChange(
                            baselineModuleChanges(
                              section.viewKey,
                              pairedEdit,
                              value,
                            ),
                          )
                        }
                      />
                    </div>
                    {section.editKey && (
                      <div className="flex items-center gap-2">
                        <Label
                          className="text-xs"
                          htmlFor={`${id}-${section.editKey}`}
                        >
                          {t("Modifica")}
                        </Label>
                        <Switch
                          id={`${id}-${section.editKey}`}
                          aria-label={`${t(section.label)} · ${t("Modifica")}`}
                          checked={!!effective[section.editKey]}
                          disabled={disabled || editBlocked}
                          onCheckedChange={(value) =>
                            onChange({ [section.editKey!]: value })
                          }
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </details>
      ))}
    </section>
  );
}
