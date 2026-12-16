import { UniformSelect } from "@/components/ui/uniform-select";
import { PianoPbx } from "./PianoPbx";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Clock3, Save, Headset } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useVoiceLines, type VoiceLine } from "@/lib/centralinoLines";
import { useUnifiedAgents } from "@/hooks/useUnifiedAgents";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { toast } from "sonner";

type Rule = {
  office: string;
  mode: string;
  starts: number;
  ends: number;
  ring_seconds: number;
  weekdays: number[];
  holidays: string[];
  missed_task: boolean;
  updated_at?: string;
  route?: string;
};
const initial: Rule = {
  office: "",
  mode: "always",
  starts: 540,
  ends: 1080,
  weekdays: [1, 2, 3, 4, 5],
  holidays: [],
  ring_seconds: 20,
  missed_task: false,
};
const modes = [
  ["always", "Sempre"],
  ["office", "Durante l’orario di apertura"],
  ["closed", "Fuori orario"],
  ["overflow", "Dopo una mancata risposta"],
  ["paused", "Sospendi le risposte AI"],
];
const days = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];
const time = (n: number) =>
  [Math.floor(n / 60), n % 60].map((v) => String(v).padStart(2, "0")).join(":");
const field = "mt-1 h-11 w-full rounded-lg border bg-background px-3 text-sm";

function RuleEditor({
  company,
  line,
  saved,
  fish,
  refresh,
}: {
  company: string;
  line: VoiceLine;
  saved: Rule | null;
  fish: boolean;
  refresh: () => void;
}) {
  const t = useT();
  const { isAdmin, solaLettura } = usePermissions();
  const [draft, setDraft] = useState<Rule>(
    saved?.route === line.route ? saved : initial,
  );
  const [confirm, setConfirm] = useState(false);
  const patch = (change: Partial<Rule>) => {
    setDraft({ ...draft, ...change });
    setConfirm(false);
  };
  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc(
        "centralino_save_rule" as never,
        {
          p_company: company,
          p_line: line.line_id,
          p_route: line.route,
          p_rule: draft,
          p_version: saved?.updated_at ?? null,
        } as never,
      );
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Regole salvate"));
      refresh();
    },
  });
  const needsHours = ["office", "closed"].includes(draft.mode);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!save.isPending && confirm) save.mutate();
      }}
    >
      {saved && saved.route !== line.route && (
        <p
          role="alert"
          className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
        >
          {t("La linea è cambiata. Verifica e salva di nuovo le regole.")}
        </p>
      )}
      <fieldset
        className="space-y-4 text-sm"
        disabled={!isAdmin || solaLettura || save.isPending}
      >
        <label className="block">
          {t("Sede o reparto")}
          <input
            className={field}
            maxLength={80}
            value={draft.office}
            onChange={(e) => patch({ office: e.target.value })}
          />
        </label>
        {fish ? (
          <>
            <label className="block">
              {t("Quando risponde Fish")}
              <UniformSelect
                className={field}
                value={draft.mode}
                onChange={(e) => patch({ mode: e.target.value })}
              >
                {modes.map(([id, text]) => (
                  <option key={id} value={id}>
                    {t(text)}
                  </option>
                ))}
              </UniformSelect>
            </label>
            {needsHours && (
              <>
                <div className="flex flex-wrap gap-1">
                  {days.map((day, i) => (
                    <Button
                      type="button"
                      className="min-h-11 min-w-11 px-2"
                      key={day}
                      aria-pressed={draft.weekdays.includes(i + 1)}
                      variant={
                        draft.weekdays.includes(i + 1) ? "default" : "outline"
                      }
                      onClick={() =>
                        patch({
                          weekdays: draft.weekdays.includes(i + 1)
                            ? draft.weekdays.filter((d) => d !== i + 1)
                            : [...draft.weekdays, i + 1],
                        })
                      }
                    >
                      {t(day)}
                    </Button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {(["starts", "ends"] as const).map((key) => (
                    <label key={key} className="min-w-0">
                      {t(key === "starts" ? "Apertura" : "Chiusura")}
                      <input
                        type="time"
                        required
                        className={field}
                        value={time(draft[key])}
                        onChange={(e) => {
                          if (e.target.value)
                            patch({ [key]: e.target.valueAsNumber / 60000 });
                        }}
                      />
                    </label>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Ora di Roma. Una chiusura prima dell’apertura indica un turno notturno.",
                  )}
                </p>
                <label className="block">
                  {t("Giorni di chiusura")}
                  <input
                    type="date"
                    className={field}
                    value=""
                    onChange={(e) => {
                      if (e.target.value)
                        patch({
                          holidays: [
                            ...new Set([...draft.holidays, e.target.value]),
                          ].sort(),
                        });
                    }}
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  {draft.holidays.map((d) => (
                    <Button
                      type="button"
                      variant="outline"
                      key={d}
                      onClick={() =>
                        patch({
                          holidays: draft.holidays.filter((h) => h !== d),
                        })
                      }
                    >
                      {d.split("-").reverse().join("/")} ×
                    </Button>
                  ))}
                </div>
              </>
            )}
            {draft.mode === "overflow" && (
              <label className="block">
                {t("Secondi da impostare sul centralino")}
                <input
                  type="number"
                  className={field}
                  min={5}
                  max={90}
                  required
                  value={draft.ring_seconds || ""}
                  onChange={(e) =>
                    patch({ ring_seconds: Number(e.target.value) })
                  }
                />
              </label>
            )}
            <p className="rounded-lg border bg-muted/40 p-3">
              {t(
                "Fish può accettare o rifiutare le chiamate inoltrate. Imposta squillo, interni e destinazione alternativa sul centralino prima di attivare la regola.",
              )}
            </p>
          </>
        ) : (
          <p>
            {t("Per questa linea gli orari si gestiscono presso il gestore.")}
          </p>
        )}
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-1 size-4 shrink-0"
            checked={draft.missed_task}
            onChange={(e) => patch({ missed_task: e.target.checked })}
          />
          {t(
            "Per ogni chiamata persa con numero visibile crea un’attività per chi salva la regola.",
          )}
        </label>
        {isAdmin && !solaLettura && (
          <>
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                className="size-4 shrink-0"
                required
                checked={confirm}
                onChange={(e) => setConfirm(e.target.checked)}
              />
              {t("Confermo la configurazione della linea")} {line.numero}
            </label>
            <Button
              type="submit"
              disabled={
                !confirm ||
                !draft.weekdays.length ||
                draft.starts === draft.ends
              }
            >
              <Save className="size-4" />
              {t("Salva regole")}
            </Button>
          </>
        )}
      </fieldset>
      {save.isError && (
        <p role="alert">
          {t(
            "Salvataggio non riuscito. Ricarica la configurazione prima di riprovare.",
          )}{" "}
          <Button type="button" variant="outline" onClick={refresh}>
            {t("Ricarica")}
          </Button>
        </p>
      )}
    </form>
  );
}

export function CentralinoRules() {
  const t = useT();
  const { canViewAutomazioni, isAdmin, solaLettura } = usePermissions();
  const company = useEffectiveCompanyId();
  const lines = useVoiceLines();
  const agents = useUnifiedAgents();
  const [id, setId] = useState("");
  const line =
    lines.data?.find((l) => l.line_id === id) ||
    (!id ? lines.data?.[0] : undefined);
  const rule = useQuery({
    queryKey: ["centralino-rule", company, line?.line_id],
    enabled: !!company && !!line,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("centralino_rules" as never)
        .select("*")
        .eq("company_id", company!)
        .eq("line_id", line!.line_id)
        .maybeSingle();
      if (error) throw error;
      return data as unknown as Rule | null;
    },
  });
  const fish =
    agents.data?.some(
      (a) =>
        a.id === line?.agent_id &&
        a.tools_config?.voice_provider === "fish_audio",
    ) === true;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1.4fr_1fr]">
      <section className="min-w-0 space-y-4 rounded-xl border bg-card p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <Clock3 className="size-5 text-primary" />
          {t("Regole di risposta")}
        </h2>
        {lines.isPending ? (
          t("Caricamento…")
        ) : lines.isError ? (
          <Button onClick={() => void lines.refetch()}>{t("Riprova")}</Button>
        ) : !lines.data.length ? (
          <Link className="text-sm underline" to="?tab=linee">
            {t("Configura una linea voce")}
          </Link>
        ) : (
          <>
            <UniformSelect
              aria-label={t("Linea aziendale")}
              className={field}
              value={line?.line_id || ""}
              onChange={(e) => setId(e.target.value)}
            >
              <option value="" disabled>
                {t("Scegli una linea")}
              </option>
              {lines.data.map((l) => (
                <option key={l.line_id} value={l.line_id}>
                  {l.numero} ·{" "}
                  {agents.data?.find((a) => a.id === l.agent_id)?.nome ||
                    t("Linea aziendale")}
                </option>
              ))}
            </UniformSelect>
            {rule.isError || agents.isError ? (
              <Button
                onClick={() => {
                  void agents.refetch();
                  void rule.refetch();
                }}
              >
                {t("Riprova")}
              </Button>
            ) : company && line && !rule.isPending && !agents.isPending ? (
              <RuleEditor
                key={company + line.route + rule.data?.updated_at}
                line={line}
                fish={fish}
                company={company}
                saved={rule.data}
                refresh={() => void rule.refetch()}
              />
            ) : (
              t("Caricamento…")
            )}
          </>
        )}
      </section>
      <aside className="space-y-4 rounded-xl border bg-card p-5 text-sm">
        <h2 className="flex items-center gap-2 font-semibold">
          <Headset className="size-5 text-primary" />
          {t("Prima di attivare")}
        </h2>
        <ol className="list-decimal space-y-3 pl-5">
          <li>
            <Link className="underline" to="?tab=linee">
              {t("Usa il tuo numero")}
            </Link>
          </li>
          <li>
            {t(
              "Prova l’inoltro e il ritorno a un interno diretto. Evita di rinviare la chiamata allo stesso numero.",
            )}
          </li>
          <li>
            <Link className="underline" to="?tab=telefono">
              {t("Disponibilità operatori")}
            </Link>
          </li>
          <li>
            <Link className="underline" to="?tab=linee">
              {t("Registra una prova")}
            </Link>
          </li>
        </ol>
        {canViewAutomazioni && (
          <Link className="block underline" to="/azienda/automazioni">
            {t(
              "Configura conferme SMS o WhatsApp per gli appuntamenti solo con consenso",
            )}
          </Link>
        )}
        {isAdmin && !solaLettura && company && <PianoPbx key={company} />}
      </aside>
    </div>
  );
}
