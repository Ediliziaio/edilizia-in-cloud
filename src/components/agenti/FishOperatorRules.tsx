import { UniformSelect } from "@/components/ui/uniform-select";
import { useQuery } from "@tanstack/react-query";
import { callFishAgent } from "@/lib/fishAgentProxy";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
export type OperatorRules = {
  routingRetry: boolean;
  routingTicketOwner: boolean;
  routingStrategy: string;
  routingExtensions: Record<string, string>;
  routingDepartment: string;
  routingSelection: string;
  routingMembers: string[];
  routingHoursEnabled: boolean;
  routingDays: number[];
  routingStart: string;
  routingEnd: string;
};
type Operator = { id: string; name: string; phone: string; available: boolean };
export function FishOperatorRules({
  companyId,
  agentId,
  value,
  onChange,
  disabled,
}: {
  companyId: string;
  agentId: string;
  value: OperatorRules;
  onChange: (patch: Partial<OperatorRules>) => void;
  disabled: boolean;
}) {
  const t = useT();
  const operators = useQuery({
    queryKey: ["fish-operator-choices", companyId, agentId],
    enabled: !disabled,
    retry: false,
    queryFn: () =>
      callFishAgent<{ operators: Operator[] }>(
        companyId,
        agentId,
        "operator_choices",
      ),
  });
  const rows = operators.data?.operators ?? [];
  const move = (index: number, delta: number) => {
    const members = [...value.routingMembers];
    [members[index], members[index + delta]] = [
      members[index + delta],
      members[index],
    ];
    onChange({ routingMembers: members });
  };
  return (
    <div
      className="space-y-5 border-t pt-4"
      aria-label={t("Reparto e orari del passaggio")}
    >
      <div>
        <div className="mb-4 divide-y rounded-lg border px-3">
          <div className="flex items-center justify-between gap-4 py-3">
            <div>
              <Label htmlFor="ticket-owner">
                Prima il responsabile del ticket
              </Label>
              <p className="text-xs text-muted-foreground">
                Se la pratica è verificata e il responsabile è libero nel
                reparto, ha precedenza. Un interno richiesto resta vincolante.
              </p>
            </div>
            <Switch
              id="ticket-owner"
              checked={value.routingTicketOwner}
              disabled={disabled}
              onCheckedChange={(routingTicketOwner) =>
                onChange({ routingTicketOwner })
              }
            />
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <div>
              <Label htmlFor="routing-retry">Prova un secondo collega</Label>
              <p className="text-xs text-muted-foreground">
                Solo se il primo segna la chiamata come persa entro due minuti e
                il cliente accetta. Mai per un interno specifico.
              </p>
            </div>
            <Switch
              id="routing-retry"
              checked={value.routingRetry}
              disabled={disabled}
              onCheckedChange={(routingRetry) => onChange({ routingRetry })}
            />
          </div>
        </div>
        <Label htmlFor="fish-department">{t("Nome del reparto")}</Label>
        <Input
          id="fish-department"
          value={value.routingDepartment}
          onChange={(e) => onChange({ routingDepartment: e.target.value })}
          maxLength={50}
          placeholder={t("Per esempio Assistenza")}
          disabled={disabled}
        />
      </div>
      <div>
        <Label>{t("Chi fa parte del reparto?")}</Label>
        <Select
          value={value.routingSelection}
          onValueChange={(selection) =>
            onChange({ routingSelection: selection })
          }
          disabled={disabled}
        >
          <SelectTrigger aria-label={t("Operatori del reparto")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {t("Tutti gli operatori configurati")}
            </SelectItem>
            <SelectItem value="selected">
              {t("Solo gli operatori scelti")}
            </SelectItem>
          </SelectContent>
        </Select>
        {value.routingSelection === "selected" && (
          <div className="mt-3 space-y-2">
            {operators.isError ? (
              <p role="alert" className="text-xs">
                {t("Non riesco a leggere gli operatori. Ricarica la pagina.")}
              </p>
            ) : operators.isLoading ? (
              <p className="text-xs">{t("Carico gli operatori…")}</p>
            ) : !operators.data?.operators.length ? (
              <p className="text-xs leading-5 text-muted-foreground">
                {t("Configura prima i numeri degli operatori nel centralino.")}
              </p>
            ) : (
              operators.data.operators.map((operator) => (
                <label
                  key={operator.id}
                  className="flex items-start gap-2 rounded-lg border p-3 text-xs"
                >
                  <input
                    type="checkbox"
                    aria-label={t("Includi {name}", {
                      name: String(operator.name ?? ""),
                    })}
                    checked={value.routingMembers.includes(operator.id)}
                    onChange={(e) =>
                      onChange({
                        routingMembers: e.target.checked
                          ? [...value.routingMembers, operator.id]
                          : value.routingMembers.filter(
                              (id) => id !== operator.id,
                            ),
                      })
                    }
                    disabled={disabled}
                  />
                  <span>
                    {operator.name}
                    <span className="mt-1 block text-muted-foreground">
                      {operator.phone} ·{" "}
                      {operator.available
                        ? t("Libero adesso")
                        : t("Non disponibile adesso")}
                    </span>
                  </span>
                </label>
              ))
            )}
          </div>
        )}
      </div>
      {value.routingSelection === "selected" &&
        value.routingMembers.length > 0 && (
          <div className="space-y-3">
            <Label htmlFor="routing-strategy">Quando chiedono il reparto</Label>
            <UniformSelect
              id="routing-strategy"
              className="w-full rounded-md border bg-background p-2 text-sm"
              disabled={disabled}
              value={value.routingStrategy}
              onChange={(event) =>
                onChange({ routingStrategy: event.target.value })
              }
            >
              <option value="rotation">
                Rotazione · chi aspetta da più tempo
              </option>
              <option value="priority">
                Priorità · primo libero in elenco
              </option>
            </UniformSelect>
            <p className="text-xs text-muted-foreground">
              Assegna un codice vocale da 2 a 5 cifre, per esempio 201. Se il
              cliente chiede quel codice, l’assistente cerca solo quel collega.
              Se è occupato propone un richiamo.
            </p>
            <ol className="space-y-2">
              {value.routingMembers.map((id, i) => {
                const op = rows.find((o) => o.id === id);
                const name = op?.name || "Operatore " + (i + 1);
                const code = value.routingExtensions[id] ?? "";
                const duplicate =
                  code &&
                  value.routingMembers.some(
                    (other) =>
                      other !== id && value.routingExtensions[other] === code,
                  );
                return (
                  <li
                    key={id}
                    className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm"
                  >
                    <span className="min-w-24 flex-1">
                      {i + 1}. {name}
                    </span>
                    <Input
                      className="w-24"
                      aria-label={"Interno di " + name}
                      inputMode="numeric"
                      maxLength={5}
                      value={code}
                      disabled={disabled}
                      placeholder="Interno"
                      onChange={(e) =>
                        onChange({
                          routingExtensions: {
                            ...value.routingExtensions,
                            [id]: e.target.value.trim(),
                          },
                        })
                      }
                    />
                    {value.routingStrategy === "priority" && (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          className="size-9 rounded border disabled:opacity-30"
                          aria-label={"Alza priorità di " + name}
                          disabled={disabled || i === 0}
                          onClick={() => move(i, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="size-9 rounded border disabled:opacity-30"
                          aria-label={"Abbassa priorità di " + name}
                          disabled={
                            disabled || i === value.routingMembers.length - 1
                          }
                          onClick={() => move(i, 1)}
                        >
                          ↓
                        </button>
                      </div>
                    )}
                    {!op && operators.isSuccess && (
                      <button
                        type="button"
                        disabled={disabled}
                        className="underline"
                        onClick={() =>
                          onChange({
                            routingMembers: value.routingMembers.filter(
                              (item) => item !== id,
                            ),
                          })
                        }
                      >
                        Rimuovi membro non disponibile
                      </button>
                    )}
                    {code && (duplicate || !/^[1-9][0-9]{1,4}$/.test(code)) && (
                      <p
                        role="alert"
                        className="w-full text-xs text-destructive"
                      >
                        {duplicate
                          ? "Interno già assegnato."
                          : "Usa da 2 a 5 cifre senza zero iniziale."}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      {rows.some((op, i) =>
        rows.some((other, j) => i !== j && op.phone === other.phone),
      ) && (
        <p role="alert" className="text-sm text-destructive">
          Recapiti condivisi. Verifica i numeri prima di pubblicare.
        </p>
      )}
      <div>
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="fish-routing-hours">{t("Orari del reparto")}</Label>
          <Switch
            id="fish-routing-hours"
            checked={value.routingHoursEnabled}
            onCheckedChange={(enabled) =>
              onChange({ routingHoursEnabled: enabled })
            }
            disabled={disabled}
          />
        </div>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          {t(
            "Fuori orario l’assistente raccoglie un richiamo. Gli orari seguono il fuso dell’agente.",
          )}
        </p>
        {value.routingHoursEnabled && (
          <div className="mt-3 space-y-3">
            <div className="flex flex-wrap gap-2">
              {["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"].map(
                (day, index) => (
                  <label key={day} className="flex items-center gap-1 text-xs">
                    <input
                      type="checkbox"
                      aria-label={t("Passaggio {day}", {
                        day: String(day ?? ""),
                      })}
                      checked={value.routingDays.includes(index + 1)}
                      onChange={(e) =>
                        onChange({
                          routingDays: e.target.checked
                            ? [...value.routingDays, index + 1]
                            : value.routingDays.filter((d) => d !== index + 1),
                        })
                      }
                      disabled={disabled}
                    />
                    {day}
                  </label>
                ),
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="fish-routing-start">{t("Dalle")}</Label>
                <Input
                  id="fish-routing-start"
                  type="time"
                  value={value.routingStart}
                  onChange={(e) => onChange({ routingStart: e.target.value })}
                  disabled={disabled}
                />
              </div>
              <div>
                <Label htmlFor="fish-routing-end">{t("Alle")}</Label>
                <Input
                  id="fish-routing-end"
                  type="time"
                  value={value.routingEnd}
                  onChange={(e) => onChange({ routingEnd: e.target.value })}
                  disabled={disabled}
                />
              </div>
            </div>
            {value.routingEnd < value.routingStart && (
              <p className="text-xs text-muted-foreground">
                {t("Il turno termina il giorno successivo.")}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
