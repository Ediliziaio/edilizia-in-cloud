import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { OfficeProfileSelector } from "./OfficeProfileSelector";
import { OrderDataPermissions } from "./OrderDataPermissions";
import { OfficeAccessSummary } from "./OfficeAccessSummary";
import { MagazzinoCampoPermission } from "./MagazzinoCampoPermission";
import { AuthorizationLegacyModules } from "./AuthorizationLegacyModules";
import { PipelineVisibilitySelector } from "./PipelineVisibilitySelector";
import { fetchAuthorizationPipelines } from "@/lib/authorization/api";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  baselinePermissions,
  baselineModelChanges,
  previewBaseline,
  type BaselinePatch,
} from "@/lib/authorization/baselineEditor";

export function AuthorizationBaselinePanel({
  source,
  companyId,
  userId,
  patch,
  role,
  disabled,
  onChange,
  onFindPurchasing,
}: {
  source: Record<string, unknown> | null;
  companyId: string;
  userId: string;
  patch: BaselinePatch;
  role?: string;
  disabled: boolean;
  onChange: (changes: BaselinePatch) => void;
  onFindPurchasing: () => void;
}) {
  const t = useT(),
    id = useId();
  const permissions = baselinePermissions(source, patch);
  const effective = previewBaseline(source, patch);
  const pipelines = useQuery({
    queryKey: ["authorization-pipelines", companyId, userId],
    queryFn: ({ signal }) => fetchAuthorizationPipelines(companyId, signal),
    staleTime: 30_000,
    retry: false,
  });
  const field = role === "employee" || role === "subcontractor";
  const toggles = [
    [
      "only_assigned",
      "Solo il portafoglio CRM assegnato",
      "Limita contatti, opportunità e attività commerciali. Non sostituisce le assegnazioni di commessa o di fase.",
    ],
    [
      "only_my_warehouse",
      "Solo i magazzini assegnati",
      "Mantiene il filtro sui magazzini assegnati e sulle commesse collegate.",
    ],
    [
      "sola_lettura",
      "Sola lettura dei dati aziendali",
      "Blocca le modifiche aziendali previste dalle regole attuali. Controlla il confronto prima di salvare questa scelta.",
    ],
  ] as const;
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-4 p-5">
          <div>
            <h3 className="font-semibold">{t("Dati e limiti comuni")}</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {t(
                "Queste scelte si applicano alle aree autorizzate. Nessun valore cambia quando apri la scheda; ogni scelta entra nella stessa bozza delle attività.",
              )}
            </p>
          </div>
          <OrderDataPermissions
            permissions={effective}
            disabled={disabled}
            onChange={(key, value) => onChange({ [key]: value })}
            onFindPurchasing={onFindPurchasing}
          />
          <div className="space-y-2">
            {toggles.map(([key, label, note]) => (
              <div
                key={key}
                className="flex items-center justify-between gap-4 rounded-lg border p-3"
              >
                <div>
                  <Label htmlFor={`${id}-${key}`}>{t(label)}</Label>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t(note)}
                  </p>
                </div>
                <Switch
                  id={`${id}-${key}`}
                  checked={!!permissions[key]}
                  disabled={disabled}
                  onCheckedChange={(value) => onChange({ [key]: value })}
                />
              </div>
            ))}
          </div>
          {role === "employee" && (
            <MagazzinoCampoPermission
              value={permissions.magazzino_campo}
              readOnly={disabled}
              soloLettura={permissions.sola_lettura}
              onChange={(value) => onChange({ magazzino_campo: value })}
            />
          )}
          <OfficeAccessSummary permissions={effective} fieldAccess={field} />
        </CardContent>
      </Card>
      <AuthorizationLegacyModules
        permissions={permissions}
        effective={effective}
        disabled={disabled}
        onChange={onChange}
      />
      {pipelines.isError ? (
        <div role="status" className="space-y-2 rounded-lg border p-4 text-sm">
          <p>
            {t(
              "Impossibile caricare le pipeline. Il filtro salvato resta invariato; puoi continuare a modificare gli altri permessi.",
            )}
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={pipelines.isFetching}
            onClick={() => void pipelines.refetch()}
          >
            {t("Riprova elenco pipeline")}
          </Button>
        </div>
      ) : (
        <PipelineVisibilitySelector
          preserveUnavailable
          pipelines={pipelines.data ?? []}
          selected={permissions.pipeline_visibili ?? []}
          disabled={disabled || pipelines.isPending}
          onChange={(ids) => onChange({ pipeline_visibili: ids })}
        />
      )}
      {role === "company_staff" && (
        <OfficeProfileSelector
          permissions={permissions}
          disabled={disabled}
          onChange={(next) => onChange(baselineModelChanges(permissions, next))}
        />
      )}
      <p className="rounded-lg border bg-muted/20 p-3 text-xs text-muted-foreground">
        {t(
          "Il modello prepara le autorizzazioni di partenza. Le scelte specifiche sulle singole attività restano prevalenti; organigramma, deleghe e assegnazioni non vengono riscritti.",
        )}
      </p>
    </div>
  );
}
