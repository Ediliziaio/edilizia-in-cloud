import {ProvaAudio} from "./ProvaAudio";
import { AssistanceControl } from "./AssistanceControl";
import { useEffect, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { FishOnboardingWizard } from "@/components/agenti/FishOnboardingWizard";
import { FISH_FLOW_PRESETS } from "@/lib/fishFlows";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useVoiceLines, type VoiceLine } from "@/lib/centralinoLines";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useUnifiedAgents } from "@/hooks/useUnifiedAgents";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { FishNumberConnectionRequest } from "@/components/agenti/FishNumberConnectionRequest";
import { useSoftphoneOptional } from "./SoftphoneProvider";

const channels = {
  inbound: "Ingresso",
  transfer: "Passaggio a un collega",
  browser: "Uscita operatore",
  ai: "Uscita AI",
};
type Channel = keyof typeof channels;
type Check = {
  channel: Channel;
  passed: boolean;
  note: string;
  checked_at: string;
};
const riquadro = "min-w-0 space-y-3 rounded-xl border bg-card p-3 sm:p-4";
const selectStyle =
  "w-full min-w-0 h-10 rounded-lg border bg-background px-3 text-sm";

function LineTests({ line, company }: { line: VoiceLine; company: string }) {
  const t = useT();
  const { isAdmin, solaLettura } = usePermissions();
  const [channel, setChannel] = useState<Channel>("inbound");
  const [note, setNote] = useState("");
  const checks = useQuery({
    queryKey: ["centralino-checks", company, line.line_id, line.route],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("centralino_line_checks" as never)
        .select("channel,passed,checked_at,note")
        .eq("company_id", company)
        .eq("line_id", line.line_id)
        .eq("route", line.route)
        .order("checked_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data as unknown as Check[];
    },
  });
  const save = useMutation({
    // L'esito negativo ha già il suo messaggio qui sotto.
    meta: { silent: true },
    networkMode: "always",
    mutationFn: async (passed: boolean) => {
      const { error } = await supabase
        .from("centralino_line_checks" as never)
        .insert({
          company_id: company,
          line_id: line.line_id,
          route: line.route,
          channel,
          passed,
          note: note.trim(),
        } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      setNote("");
      void checks.refetch();
      toast.success(t("Esito salvato"));
    },
    onError: () =>
      toast.error(t("Impossibile registrare il collaudo. Aggiorna la linea.")),
  });
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {t(
          "Esiti inseriti dall’amministratore dopo una prova reale. Il registro non modifica le regole del gestore.",
        )}
      </p>
      {line.browser && <ProvaAudio/>}
      {checks.isError ? (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          {t("Registro non disponibile")}
          <Button
            size="sm"
            variant="outline"
            onClick={() => void checks.refetch()}
          >
            {t("Riprova")}
          </Button>
        </p>
      ) : checks.isPending ? (
        <p>{t("Caricamento…")}</p>
      ) : (
        <div className="divide-y border-y">
          {(Object.keys(channels) as Channel[]).map((key) => {
            const check = checks.data.find((c) => c.channel === key);
            const scaduta=check?.passed && Date.parse(check.checked_at)<checks.dataUpdatedAt-30*86400000;
            return (
              <div key={key} className="py-1.5 text-sm">
                <div className="flex flex-wrap justify-between gap-2">
                  <strong className="font-medium">{t(channels[key])}</strong>
                  <span
                    className={
                      check?.passed && !scaduta
                        ? "text-emerald-700 dark:text-emerald-300"
                        : check
                          ? "text-orange-800 dark:text-orange-300"
                          : "text-muted-foreground"
                    }
                  >
                    {check
                      ? t(scaduta ? "Da ripetere · oltre 30 giorni" : check.passed ? "Superato" : "Non superato")
                      : t("Da provare")}
                  </span>
                </div>
                {check && (
                  <p className="break-words text-xs text-muted-foreground">
                    {new Date(check.checked_at).toLocaleString("it-IT")} ·{" "}
                    {check.note}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
      {isAdmin && !solaLettura && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            {t("Registra una prova")}
          </summary>
          <fieldset disabled={save.isPending} className="mt-3 space-y-3">
            <select
              aria-label={t("Tipo di prova")}
              className={selectStyle}
              value={channel}
              onChange={(e) => setChannel(e.target.value as Channel)}
            >
              {Object.entries(channels).map(([k, v]) => (
                <option key={k} value={k}>
                  {t(v)}
                </option>
              ))}
            </select>
            <textarea
              aria-label={t("Esito della prova")}
              className="w-full rounded-lg border bg-background p-3 text-sm"
              maxLength={250}
              placeholder={t("Rete provata e risultato, senza dati personali")}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              {[true, false].map((pass) => (
                <Button
                  key={String(pass)}
                  disabled={!note.trim()}
                  variant={pass ? "default" : "outline"}
                  onClick={() => {
                    if (!save.isPending) save.mutate(pass);
                  }}
                >
                  {t(pass ? "Superato" : "Non superato")}
                </Button>
              ))}
            </div>
          </fieldset>
        </details>
      )}
    </div>
  );
}

export function CentralinoLines() {
  const t = useT();
  const company = useEffectiveCompanyId();
  const lines = useVoiceLines();
  const agents = useUnifiedAgents();
  const { isAdmin, solaLettura } = usePermissions();
  const [flow, setFlow] = useState("");
  const navigate = useNavigate();
  const [lineId, pickLine] = useState("");
  const [agentId, pickAgent] = useState("");
  const voice = (agents.data || []).filter(
    (a) => ["vocale", "campagna"].includes(a.tipo) && a.stato !== "archiviato",
  );
  const fish = voice.filter(
    (a) => a.tools_config?.voice_provider === "fish_audio",
  );
  const agent = fish.find((a) => a.id === agentId) || fish[0];
  const line = lines.data?.find((l) => l.line_id === lineId) || lines.data?.[0];
  const modelli = (
    <div className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
      {FISH_FLOW_PRESETS.map((f) => (
        <button
          key={f.id}
          type="button"
          className="block w-full rounded-lg border bg-card px-3 py-2 text-left text-sm hover:bg-muted"
          onClick={() => setFlow(f.id)}
        >
          <strong className="font-medium">{t(f.title)}</strong>
          <span className="block text-xs text-muted-foreground">
            {t(f.description)}
          </span>
        </button>
      ))}
    </div>
  );
  return (
    <div className="grid items-start gap-3 xl:grid-cols-2">
      <section className={riquadro}>
        <h2 className="font-semibold">{t("Usa il tuo numero")}</h2>
        {agents.isError ? (
          <p role="alert" className="flex flex-wrap items-center gap-2 text-sm">
            {t("Assistenti non disponibili")}
            <Button
              size="sm"
              variant="outline"
              onClick={() => void agents.refetch()}
            >
              {t("Riprova")}
            </Button>
          </p>
        ) : agents.isPending ? (
          <p>{t("Caricamento…")}</p>
        ) : agent && company ? (
          <>
            <label className="block text-sm">
              {t("Assistente vocale")}
              <select
                className={selectStyle}
                value={agent.id}
                onChange={(e) => pickAgent(e.target.value)}
              >
                {fish.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nome}
                  </option>
                ))}
              </select>
            </label>
            <FishNumberConnectionRequest
              key={company + agent.id}
              companyId={company}
              agentId={agent.id}
            />
          </>
        ) : (
          <p className="text-sm">
            Per usare il numero che hai già, crea prima un assistente vocale.
          </p>
        )}
        {isAdmin &&
          !solaLettura &&
          agents.data &&
          (agent ? (
            <details className="border-t pt-3">
              <summary className="cursor-pointer text-sm font-medium">
                Crea un altro assistente
              </summary>
              <div className="mt-2">{modelli}</div>
            </details>
          ) : (
            <div className="space-y-2 border-t pt-3">
              <h3 className="text-sm font-semibold">{t("Crea assistente")}</h3>
              {modelli}
            </div>
          ))}
        {flow && (
          <FishOnboardingWizard
            open
            initialFlowId={flow}
            onClose={() => setFlow("")}
            onSuccess={(id) => navigate("/azienda/agenti-ai/" + id)}
          />
        )}
        <Button size="sm" variant="outline" asChild>
          <Link to="/azienda/agenti-ai">{t("Gestisci assistenti AI")}</Link>
        </Button>
      </section>
      <div className="min-w-0 space-y-3">
        <section className={riquadro}>
          <h2 className="font-semibold">{t("Linee e collaudi")}</h2>
          {lines.isError ? (
            <Button variant="outline" onClick={() => void lines.refetch()}>
              {t("Riprova a caricare le linee")}
            </Button>
          ) : lines.isPending ? (
            <p>{t("Caricamento…")}</p>
          ) : line && company ? (
            <>
              <select
                aria-label={t("Linea da verificare")}
                className={selectStyle}
                value={line.line_id}
                onChange={(e) => pickLine(e.target.value)}
              >
                {lines.data.map((l) => (
                  <option key={l.line_id} value={l.line_id}>
                    {l.numero} ·{" "}
                    {voice.find((a) => a.id === l.agent_id)?.nome ||
                      t("Linea aziendale")}
                  </option>
                ))}
              </select>
              <p className="text-sm">
                {t("Uscita configurata")} ·{" "}
                {[
                  line.browser && t("Browser"),
                  (line.fish || line.eleven) && t("Assistente vocale"),
                ]
                  .filter(Boolean)
                  .join(" · ") || t("Nessuna")}
              </p>
              <LineTests key={line.route} line={line} company={company} />
            </>
          ) : (
            <p className="text-sm">
              {solaLettura
                ? "Con l’accesso in sola lettura le linee non si vedono."
                : "Nessuna linea attiva: per chiamare e ricevere da qui, attiva o collega un numero nella pagina della telefonia."}
            </p>
          )}
          <Button
            size="sm"
            variant={
              lines.data && !line && isAdmin && !solaLettura
                ? "default"
                : "outline"
            }
            asChild
          >
            <Link to="/azienda/agenti-ai?tab=telefonia">
              {lines.data && !line && isAdmin && !solaLettura
                ? "Attiva un numero"
                : t("Gestione avanzata")}
            </Link>
          </Button>
        </section>
        {company &&
          isAdmin &&
          !solaLettura &&
          fish
            .filter(
              (a) =>
                (a.tools_config?.fish as { flow_id?: string } | undefined)
                  ?.flow_id === "support_appointment",
            )
            .map((a) => (
              <AssistanceControl
                key={company + a.id}
                company={company}
                agent={a.id}
                name={a.nome}
              />
            ))}
        {voice.length > 0 && <section className="rounded-xl border bg-card p-3 sm:p-4">
          <h2 className="font-semibold">{t("Assistenti vocali")}</h2>
          {voice.map((a) => (
            <Link
              className="flex items-center justify-between gap-3 border-t py-1.5 text-sm first-of-type:mt-2 hover:underline max-md:min-h-11"
              key={a.id}
              to={"/azienda/agenti-ai/" + a.id}
            >
              <span className="min-w-0 break-words">{a.nome}</span>
              <span className="shrink-0 text-muted-foreground">
                {t(a.stato)}
              </span>
            </Link>
          ))}
        </section>}
      </div>
    </div>
  );
}

export function BrowserLine() {
  const t = useT();
  const api = useSoftphoneOptional();
  const { solaLettura } = usePermissions();
  const lines = useVoiceLines();
  const available = lines.data?.filter((l) => l.browser) || [];
  const chosen = available.find((l) => l.line_id === api?.chosen);
  // Con una sola linea non c'è niente da scegliere.
  const sola =
    api && !chosen && !api.listening && api.status === "idle"
      ? available.length === 1
        ? available[0].line_id
        : ""
      : "";
  const choose = api?.choose;
  useEffect(() => {
    if (sola) choose?.(sola);
  }, [sola, choose]);
  if (!api) return null;
  return (
    <div className="mb-4 space-y-2">
      <label className="block text-sm font-medium">
        {t("Numero di uscita")}
        <select
          className={selectStyle}
          disabled={api.listening || api.status !== "idle"}
          value={chosen?.line_id || ""}
          onChange={(e) => api.choose(e.target.value)}
        >
          <option value="">{t("Scegli una linea")}</option>
          {available.map((l) => (
            <option value={l.line_id} key={l.line_id}>
              {l.numero}
            </option>
          ))}
        </select>
      </label>
      {lines.isError ? (
        <Button variant="outline" onClick={() => void lines.refetch()}>
          {t("Riprova")}
        </Button>
      ) : (
        !lines.isPending &&
        !available.length && (
          solaLettura ? (
            <p className="text-xs text-muted-foreground">Con l’accesso in sola lettura le linee non si vedono.</p>
          ) : (
            <>
              <Link className="block text-sm underline max-md:hidden" to="?tab=linee">
                {t("Configura una linea voce")}
              </Link>
              <p className="text-xs text-muted-foreground md:hidden">Nessuna linea attiva. Si configura dal computer.</p>
            </>
          )
        )
      )}
      <Button
        className="w-full"
        variant="outline"
        disabled={api.status !== "idle" || (!chosen && !api.listening)}
        onClick={() =>
          api.listening ? api.stop() : chosen && api.listen(chosen)
        }
      >
        {t(api.listening ? "Disattiva ricezione" : "Ricevi nel browser")}
      </Button>
      <p className="text-xs text-muted-foreground">
        Per ricevere qui, il numero deve essere già inoltrato a questa postazione.
        Tieni aperta la pagina. Per chiamare, disattiva prima la ricezione.
      </p>
    </div>
  );
}
