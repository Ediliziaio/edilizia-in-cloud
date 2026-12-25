import { PianoPbx } from "./PianoPbx";
import { useRef, useState, useSyncExternalStore } from "react";
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Clock3, Save, Headset, Undo2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useVoiceLines, type VoiceLine } from "@/lib/centralinoLines";
import { useAuth } from "@/contexts/AuthContext";
import { useUnifiedAgents } from "@/hooks/useUnifiedAgents";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
};
type SavedRule = Rule & { updated_at: string; route: string };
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
const field =
  "mt-1 h-10 w-full min-w-0 rounded-lg border bg-background px-3 text-sm";
const avviso =
  "space-y-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-100";

/** Solo i campi della regola: la riga del database porta con sé altro. */
const soloRegola = (r: Rule): Rule => ({
  office: r.office,
  mode: r.mode,
  starts: r.starts,
  ends: r.ends,
  ring_seconds: r.ring_seconds,
  weekdays: [...r.weekdays].sort(),
  holidays: [...r.holidays].sort(),
  missed_task: r.missed_task,
});
const uguali = (a: Rule, b: Rule) =>
  JSON.stringify(soloRegola(a)) === JSON.stringify(soloRegola(b));

/**
 * Bozze non salvate. Vivono fuori dal componente perché cambiare scheda o
 * linea lo smonta. La chiave contiene utente, azienda, linea e configurazione:
 * una bozza non può comparire, né essere salvata, da un'altra parte.
 * `versione` è quella che si aveva davanti quando si è iniziato a scrivere.
 */
type Bozza = { regola: Rule; versione: string | null };
const bozze = new Map<string, Bozza>();
const ascoltatori = new Set<() => void>();
const avvisaUscita = (evento: BeforeUnloadEvent) => evento.preventDefault();
function scriviBozza(chiave: string, bozza: Bozza | null) {
  if (bozza) bozze.set(chiave, bozza);
  else bozze.delete(chiave);
  // Chiudere o ricaricare la pagina perderebbe la bozza: il browser chiede conferma.
  window.removeEventListener("beforeunload", avvisaUscita);
  if (bozze.size) window.addEventListener("beforeunload", avvisaUscita);
  ascoltatori.forEach((avvisa) => avvisa());
}
function ascoltaBozze(avvisa: () => void) {
  ascoltatori.add(avvisa);
  return () => {
    ascoltatori.delete(avvisa);
  };
}

type Problema = "conflitto" | "attivita" | "accesso" | "linea" | "altro";
/** Il testo del database serve solo a riconoscere il caso, non si mostra. */
function problemaDi(errore: unknown): Problema {
  const { message = "", code = "" } = (errore || {}) as {
    message?: string;
    code?: string;
  };
  if (message.includes("Configurazione modificata")) return "conflitto";
  if (message.includes("Permesso attività")) return "attivita";
  if (message.includes("Accesso negato") || code === "42501") return "accesso";
  if (code === "P0002" || message.includes("returned no rows")) return "linea";
  return "altro";
}
const spiegazioni: Record<Exclude<Problema, "conflitto">, string> = {
  attivita:
    "Per creare un’attività a ogni chiamata persa serve il permesso di modificare le commesse. Togli quella spunta oppure chiedi il permesso, poi salva di nuovo.",
  accesso:
    "Non hai il permesso di cambiare le regole di questa linea. Chiedi a un amministratore dell’azienda.",
  linea:
    "Questa linea è stata cambiata o disattivata. Aggiorna i dati e controlla la linea prima di salvare.",
  altro:
    "Regole non salvate. Controlla la connessione e riprova: quello che hai scritto è ancora qui.",
};

type Invio = {
  chiave: string;
  company: string;
  line: VoiceLine;
  regola: Rule;
  versione: string | null;
};


function RuleEditor({
  company,
  line,
  saved,
  fish,
  aggiorna,
}: {
  company: string;
  line: VoiceLine;
  saved: SavedRule | null;
  fish: boolean;
  aggiorna: () => Promise<{ data?: SavedRule | null; isError: boolean }>;
}) {
  const t = useT();
  const cache = useQueryClient();
  const { user } = useAuth();
  const { isAdmin, solaLettura } = usePermissions();
  const chiave = [user?.id, company, line.line_id, line.route].join("|");
  const bozza = useSyncExternalStore(ascoltaBozze, () => bozze.get(chiave));
  const partenza = saved?.route === line.route ? saved : initial;
  const attuale = saved?.updated_at ?? null;
  const draft = bozza?.regola ?? partenza;
  const versione = bozza ? bozza.versione : attuale;
  const superata = !!bozza && bozza.versione !== attuale;
  // La conferma vale per ciò che si è visto: se cambia qualcosa, decade.
  const impronta = JSON.stringify([soloRegola(draft), versione]);
  const [confermata, setConfermata] = useState("");
  const confirm = confermata === impronta;
  const inviando = useRef(false);

  const patch = (change: Partial<Rule>) => {
    save.reset();
    const regola = soloRegola({ ...draft, ...change });
    scriviBozza(
      chiave,
      !superata && uguali(regola, partenza) ? null : { regola, versione },
    );
  };
  const save = useMutation({
    mutationKey: ["centralino-rule-save", chiave],
    meta: { silent: true },
    networkMode: "always",
    // Azienda, linea e regola viaggiano insieme: durante l'attesa si può
    // cambiare scheda o azienda senza che la richiesta cambi destinazione.
    mutationFn: async (invio: Invio) => {
      const { data, error } = await supabase.rpc(
        "centralino_save_rule" as never,
        {
          p_company: invio.company,
          p_line: invio.line.line_id,
          p_route: invio.line.route,
          p_rule: invio.regola,
          p_version: invio.versione,
        } as never,
      );
      if (error) throw error;
      return data as unknown as SavedRule | null;
    },
    onSuccess: (riga, invio) => {
      const elenco = ["centralino-rule", invio.company, invio.line.line_id];
      if (riga?.updated_at) cache.setQueryData(elenco, riga);
      scriviBozza(invio.chiave, null);
      void cache.invalidateQueries({ queryKey: elenco });
      toast.success(t("Regole salvate") + " · " + invio.line.numero);
    },
    onError: (errore, invio) => {
      const problema = problemaDi(errore);
      if (problema === "conflitto") {
        // Anche senza modifiche: resta visibile ciò che si voleva salvare.
        scriviBozza(invio.chiave, {
          regola: invio.regola,
          versione: invio.versione,
        });
        void cache.invalidateQueries({
          queryKey: ["centralino-rule", invio.company, invio.line.line_id],
        });
      }
      if (problema === "linea")
        void cache.invalidateQueries({
          queryKey: ["centralino-lines", invio.company],
        });
    },
    onSettled: () => {
      inviando.current = false;
    },
  });
  // Conta anche un salvataggio partito prima di cambiare scheda e tornare.
  const occupato =
    useIsMutating({ mutationKey: ["centralino-rule-save", chiave] }) > 0;
  const problema = save.isError ? problemaDi(save.error) : null;
  const conflitto = superata || problema === "conflitto";

  const [riprendo, setRiprendo] = useState(false);
  const [nonLette, setNonLette] = useState(false);
  async function risolvi(tieni: boolean) {
    setRiprendo(true);
    setNonLette(false);
    const mia = draft;
    const { data, isError } = await aggiorna();
    setRiprendo(false);
    if (isError) {
      setNonLette(true);
      return;
    }
    const nuova = data ?? null;
    const base = nuova?.route === line.route ? nuova : initial;
    save.reset();
    scriviBozza(
      chiave,
      tieni && !uguali(mia, base)
        ? { regola: mia, versione: nuova?.updated_at ?? null }
        : null,
    );
  }

  const needsHours = fish && ["office", "closed"].includes(draft.mode);
  const overflow = fish && draft.mode === "overflow";
  const orariValidi = draft.weekdays.length > 0 && draft.starts !== draft.ends;
  const squilloValido =
    Number.isInteger(draft.ring_seconds) &&
    draft.ring_seconds >= 5 &&
    draft.ring_seconds <= 90;
  const modificabile = isAdmin && !solaLettura;
  const manca = conflitto
    ? "Scegli prima quale versione delle regole tenere."
    : needsHours && !draft.weekdays.length
      ? "Scegli almeno un giorno di apertura."
      : needsHours && draft.starts === draft.ends
        ? "L’ora di apertura e quella di chiusura devono essere diverse."
        : overflow && !squilloValido
          ? "Indica da 5 a 90 secondi di squillo."
          : !confirm
            ? "Per salvare, spunta la conferma qui sopra."
            : "";

  function invia() {
    if (manca || occupato || inviando.current || !modificabile) return;
    inviando.current = true;
    save.mutate({
      chiave,
      company,
      line,
      versione,
      // I campi nascosti dalla scelta attuale non devono bloccare il salvataggio.
      regola: soloRegola({
        ...draft,
        ...(!needsHours && !orariValidi
          ? {
              weekdays: initial.weekdays,
              starts: initial.starts,
              ends: initial.ends,
            }
          : {}),
        ...(!overflow && !squilloValido
          ? { ring_seconds: initial.ring_seconds }
          : {}),
      }),
    });
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        invia();
      }}
    >
      {saved && saved.route !== line.route && (
        <p role="alert" className={avviso}>
          {t("La linea è cambiata. Verifica e salva di nuovo le regole.")}
        </p>
      )}
      {conflitto && (
        <div role="alert" className={avviso}>
          <p>
            Un collega ha cambiato queste regole nel frattempo. Quello che hai
            scritto è ancora qui e non è stato salvato.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={riprendo}
              onClick={() => void risolvi(false)}
            >
              Usa le regole del collega
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={riprendo}
              onClick={() => void risolvi(true)}
            >
              Tieni le mie
            </Button>
          </div>
          {nonLette && (
            <p>Non riesco a leggere le regole aggiornate. Riprova tra poco.</p>
          )}
        </div>
      )}
      <fieldset
        className="min-w-0 space-y-3 text-sm"
        disabled={!modificabile || occupato || riprendo}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block min-w-0">
            {t("Sede o reparto")}
            <Input
              className="mt-1 h-10"
              maxLength={80}
              value={draft.office}
              onChange={(e) => patch({ office: e.target.value })}
            />
          </label>
          {fish && (
            <label className="block min-w-0">
              Quando risponde l’assistente vocale
              <select
                className={field}
                value={draft.mode}
                onChange={(e) => patch({ mode: e.target.value })}
              >
                {modes.map(([id, text]) => (
                  <option key={id} value={id}>
                    {t(text)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {fish ? (
          <>
            {needsHours && (
              <>
                <div className="flex flex-wrap gap-1">
                  {days.map((day, i) => {
                    const scelto = draft.weekdays.includes(i + 1);
                    return (
                      <Button
                        type="button"
                        size="sm"
                        className={
                          "min-w-10 px-2 " +
                          (scelto
                            ? "centralino-scelto"
                            : "")
                        }
                        key={day}
                        aria-pressed={scelto}
                        variant="outline"
                        onClick={() =>
                          patch({
                            weekdays: scelto
                              ? draft.weekdays.filter((d) => d !== i + 1)
                              : [...draft.weekdays, i + 1],
                          })
                        }
                      >
                        {t(day)}
                      </Button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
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
                  <label className="min-w-0 max-sm:col-span-2">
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
                            ],
                          });
                      }}
                    />
                  </label>
                </div>
                {draft.holidays.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {draft.holidays.map((d) => {
                      const data = d.split("-").reverse().join("/");
                      return (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          key={d}
                          aria-label={"Togli la chiusura del " + data}
                          onClick={() =>
                            patch({
                              holidays: draft.holidays.filter((h) => h !== d),
                            })
                          }
                        >
                          {data} ×
                        </Button>
                      );
                    })}
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Ora di Roma. Una chiusura prima dell’apertura indica un turno notturno.",
                  )}
                </p>
              </>
            )}
            {overflow && (
              <label className="block">
                {t("Secondi da impostare sul centralino")}
                <Input
                  type="number"
                  className="mt-1 h-10 sm:max-w-40"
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
            <p className="rounded-lg border bg-muted/60 px-3 py-2 text-xs leading-5">
              L’assistente vocale accetta o rifiuta le chiamate che gli arrivano
              dal tuo centralino. Prima di attivare la regola, imposta sul
              centralino quanto far squillare, gli interni e il numero di
              riserva.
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
            className="mt-0.5 size-4 shrink-0"
            checked={draft.missed_task}
            onChange={(e) => patch({ missed_task: e.target.checked })}
          />
          {t(
            "Per ogni chiamata persa con numero visibile crea un’attività per chi salva la regola.",
          )}
        </label>
        {modificabile && (
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0"
              checked={confirm}
              onChange={(e) => setConfermata(e.target.checked ? impronta : "")}
            />
            <span>
              {t("Confermo la configurazione della linea")} {line.numero}
            </span>
          </label>
        )}
      </fieldset>
      {modificabile ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              disabled={!!manca || occupato || riprendo}
              aria-describedby={manca ? "regole-manca" : undefined}
            >
              <Save className="size-4" />
              {occupato ? "Salvataggio…" : t("Salva regole")}
            </Button>
            {bozza && !conflitto && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={occupato}
                  onClick={(evento) => {
                    // Il pulsante sparisce: il fuoco torna al primo campo della regola.
                    evento.currentTarget.form?.querySelector<HTMLElement>("input,select")?.focus();
                    save.reset();
                    scriviBozza(chiave, null);
                  }}
                >
                  <Undo2 className="size-4" />
                  {t("Annulla modifiche")}
                </Button>
                <span className="rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-xs text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-100">
                  {t("Modifiche non salvate")}
                </span>
              </>
            )}
          </div>
          {manca && !occupato && (
            <p id="regole-manca" className="text-xs text-muted-foreground">
              {manca}
            </p>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Solo un amministratore dell’azienda può cambiare queste regole.
        </p>
      )}
      {problema && problema !== "conflitto" && (
        <p role="alert" className={avviso}>
          {spiegazioni[problema]}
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
  const [scelta, setScelta] = useState({ company, id: "" });
  // Cambiando azienda la scelta precedente non vale più.
  const id = scelta.company === company ? scelta.id : "";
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
      return data as unknown as SavedRule | null;
    },
  });
  const fish =
    agents.data?.some(
      (a) =>
        a.id === line?.agent_id &&
        a.tools_config?.voice_provider === "fish_audio",
    ) === true;
  return (
    <div className="grid items-start gap-3 lg:grid-cols-[1.4fr_1fr]">
      <section className="min-w-0 space-y-3 rounded-xl border bg-card p-3 sm:p-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <Clock3 aria-hidden="true" className="size-4 text-orange-700 dark:text-orange-300" />
          {t("Regole di risposta")}
        </h2>
        {lines.isPending ? (
          t("Caricamento…")
        ) : lines.isError ? (
          <div role="alert" className={avviso}>
            <p>Non riesco a leggere le linee dell’azienda.</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void lines.refetch()}
            >
              {t("Riprova")}
            </Button>
          </div>
        ) : !lines.data.length ? (
          <p className="text-sm">
            {solaLettura ? (
              "Con l’accesso in sola lettura le linee non si vedono."
            ) : (
              <>
                {t("Nessuna linea attiva.")}{" "}
                <Link className="underline" to="?tab=linee">
                  {t("Configura una linea voce")}
                </Link>
              </>
            )}
          </p>
        ) : (
          <>
            <select
              aria-label={t("Linea aziendale")}
              className={field}
              value={line?.line_id || ""}
              onChange={(e) => setScelta({ company, id: e.target.value })}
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
            </select>
            {(rule.isError && rule.data === undefined) ||
            (agents.isError && !agents.data) ? (
              <div role="alert" className={avviso}>
                <p>Non riesco a leggere le regole di questa linea.</p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (agents.isError) void agents.refetch();
                    if (rule.isError) void rule.refetch();
                  }}
                >
                  {t("Riprova")}
                </Button>
              </div>
            ) : !line ? (
              <p className="text-sm">{t("Scegli una linea")}</p>
            ) : company && !rule.isPending && !agents.isPending ? (
              <RuleEditor
                key={company + line.line_id + line.route}
                line={line}
                fish={fish}
                company={company}
                saved={rule.data}
                aggiorna={rule.refetch}
              />
            ) : (
              t("Caricamento…")
            )}
          </>
        )}
      </section>
      <aside className="min-w-0 space-y-3 rounded-xl border bg-card p-3 text-sm sm:p-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <Headset aria-hidden="true" className="size-4 text-orange-700 dark:text-orange-300" />
          {t("Prima di attivare")}
        </h2>
        <ol className="list-decimal space-y-1.5 pl-5">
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
