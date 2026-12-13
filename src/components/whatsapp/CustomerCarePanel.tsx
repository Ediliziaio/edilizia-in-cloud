import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  automaticTopic,
  wantsStop,
  replies,
  detectTopic,
  type Topic,
  type CareMode,
} from "../../../shared/whatsapp/customerCare";

const options = [
  ["off", "Spento", "Nessuna risposta o bozza dell’assistente."],
  ["review", "Solo bozze", "L’ufficio verifica e risponde dal CRM."],
  [
    "safe",
    "Risposte controllate",
    "Usa solo frasi predefinite. Poi lascia la richiesta all’ufficio.",
  ],
] as const;
const examples = [
  "Quanto costa rifare il bagno?",
  "Mi conferma il sopralluogo?",
  "È coperto da garanzia?",
  "Voglio fare un reclamo",
  "Sento odore di gas",
];
export function CustomerCarePanel({
  mode,
  onChange,
}: {
  mode: CareMode;
  onChange: (m: CareMode) => void;
}) {
  const t = useT();
  const [example, setExample] = useState(examples[0]);
  const detected = detectTopic(example);
  const topic = detected ?? "verifica";
  const stop = wantsStop(example);
  return (
    <section className="rounded-xl border bg-card p-5 space-y-4">
      <h2 className="flex items-center gap-2 font-semibold">
        <ShieldCheck className="size-5 text-emerald-600" />
        {t("Assistenza clienti su WhatsApp")}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t(
          "L’AI può classificare il messaggio. Non scrive liberamente al cliente, non consulta fatture e non conferma prezzi, appuntamenti o garanzie.",
        )}
      </p>
      <div className="grid gap-2 md:grid-cols-3">
        {options.map(([value, title, hint]) => (
          <label
            key={value}
            className={`rounded-lg border p-3 text-sm cursor-pointer ${mode === value ? "border-primary bg-primary/5" : ""}`}
          >
            <span className="flex items-center gap-2 font-medium">
              <input
                type="radio"
                name="care-mode"
                checked={mode === value}
                onChange={() => onChange(value)}
              />
              {t(title)}
            </span>
            <span className="block mt-1 text-muted-foreground">{t(hint)}</span>
          </label>
        ))}
      </div>
      <div className="rounded-lg bg-muted/50 p-4 space-y-3">
        <p className="text-sm font-medium">
          {t("Prova una conversazione · nessun invio")}
        </p>
        <div className="flex gap-2 flex-wrap">
          {examples.map((x) => (
            <button
              type="button"
              key={x}
              aria-pressed={x === example}
              className="min-h-11 border rounded-full px-3 py-2 text-xs bg-background aria-pressed:border-primary"
              onClick={() => setExample(x)}
            >
              {x}
            </button>
          ))}
        </div>
        <label className="block text-sm font-medium">
          {t("Prova un messaggio inventato, senza dati personali")}
          <textarea
            value={example}
            maxLength={700}
            onChange={(e) => setExample(e.target.value)}
            className="mt-1 block w-full rounded-md border bg-background p-3"
          />
        </label>
        <p className="text-xs text-muted-foreground">
          {t(
            "Simulazione locale del primo messaggio. Non usa l’AI e non tiene conto di ticket già aperti.",
          )}
        </p>
        <div aria-live="polite" className="space-y-2 text-sm">
          {!example.trim() ? (
            t("Scrivi un esempio per vedere il risultato.")
          ) : stop ? (
            t("STOP · nessuna risposta e revoca delle comunicazioni.")
          ) : mode === "off" ? (
            t("Assistente spento · nessuna risposta.")
          ) : (
            <div className="ml-auto bg-emerald-100 text-emerald-950 rounded-xl rounded-br-none p-3 max-w-[95%] w-fit">
              <div className="text-xs font-semibold mb-1">
                {mode === "safe" && automaticTopic(detected, example)
                  ? t("Risposta automatica prevista")
                  : t("Solo bozza · nessun invio automatico")}
              </div>
              {detected
                ? replies[topic]
                : t(
                    "Caso da verificare. L’AI potrà suggerire una categoria all’ufficio.",
                  )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
type Row = {
  ticket: string;
  contact: string;
  topic: Topic;
  urgent: boolean;
  state: string;
  received: string;
  last_id: string;
  ownership: "mine" | "other" | "free";
  subject: Topic;
};
type Action = "take" | "release" | "close";
async function queue(line: string, close?: Row, action?: Action) {
  const { data, error } = await (
    supabase.rpc as unknown as (
      name: string,
      args: Record<string, string>,
    ) => Promise<{ data: Row[]; error: unknown }>
  )("wa_assistenza_coda_admin", {
    p_line: line,
    ...(close
      ? { p_close: close.ticket, p_last: close.last_id, p_action: action! }
      : {}),
  });
  if (error) throw error;
  return data;
}
export function CustomerCareQueue({ line }: { line: string }) {
  const t = useT();
  const q = useQuery({
    queryKey: ["wa-assistenza", line],
    queryFn: () => queue(line),
    refetchInterval: 30000,
    retry: false,
  });
  const close = useMutation({
    mutationFn: ({ row, action }: { row: Row; action: Action }) =>
      queue(line, row, action),
    onSettled: () => q.refetch(),
  });
  return (
    <section className="rounded-xl border bg-card p-5 space-y-3 text-sm">
      <h2 className="font-semibold text-base">
        {t("Richieste da verificare")}
      </h2>
      {q.isLoading ? (
        t("Caricamento…")
      ) : q.isError ? (
        <button type="button" onClick={() => q.refetch()}>
          {t("Coda non disponibile. Riprova")}
        </button>
      ) : !q.data?.length ? (
        t("Nessuna richiesta aperta.")
      ) : (
        q.data.map((r) => (
          <article className="border-t pt-3 space-y-2" key={r.ticket}>
            <div className="flex gap-2 flex-wrap items-center">
              {r.urgent && (
                <strong className="text-destructive">
                  {t("Priorità alta")}
                </strong>
              )}
              <strong className="capitalize">{r.subject}</strong>
              <span className="rounded-full bg-muted px-2 py-1 text-xs">
                {r.ownership === "mine"
                  ? t("In carico a te")
                  : r.ownership === "other"
                    ? t("In carico a un collega")
                    : t("Da prendere in carico")}
              </span>{" "}
              · {new Date(r.received).toLocaleString("it-IT")} ·{" "}
              {r.state === "sent"
                ? t("Risposta inviata")
                : r.state === "failed" || r.state === "pending"
                  ? t("Verificare l’invio")
                  : t("Bozza da verificare")}
            </div>
            <p className="text-muted-foreground">
              {r.subject !== r.topic && (
                <strong>
                  {t("Ultimo messaggio")} · {r.topic} —{" "}
                </strong>
              )}
              {replies[r.topic]}
            </p>
            <div className="flex flex-wrap gap-4">
              <Link
                className="inline-flex items-center min-h-11 text-primary underline"
                to={"/azienda/marketing/contatti/" + r.contact}
              >
                {t("Apri contatto")}
              </Link>
              {r.ownership !== "other" && (
                <>
                  <button
                    type="button"
                    className="min-h-11 font-medium"
                    disabled={close.isPending}
                    onClick={() =>
                      close.mutate({
                        row: r,
                        action: r.ownership === "mine" ? "release" : "take",
                      })
                    }
                  >
                    {r.ownership === "mine"
                      ? t("Rimetti in coda")
                      : t("Prendi in carico")}
                  </button>
                  <button
                    type="button"
                    className="min-h-11"
                    disabled={close.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          t(
                            "Segnare la richiesta come risolta? Nessun messaggio verrà inviato.",
                          ),
                        )
                      )
                        close.mutate({ row: r, action: "close" });
                    }}
                  >
                    {t("Segna come risolta")}
                  </button>
                </>
              )}
            </div>
          </article>
        ))
      )}
      {q.data?.length === 50 && <p>{t("Prime 50 richieste per priorità.")}</p>}
      {close.isError && (
        <p role="alert">
          {t(
            "Operazione non riuscita. Controlla la coda aggiornata e riprova.",
          )}
        </p>
      )}
    </section>
  );
}
