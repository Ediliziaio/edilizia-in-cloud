import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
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
  const topic = detectTopic(example) ?? "verifica";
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
              className="border rounded-full px-3 py-2 text-xs bg-background aria-pressed:border-primary"
              onClick={() => setExample(x)}
            >
              {x}
            </button>
          ))}
        </div>
        <div aria-live="polite" className="space-y-2 text-sm">
          <div className="bg-background rounded-xl rounded-bl-none p-3 w-fit max-w-[90%]">
            {example}
          </div>
          <div className="ml-auto bg-emerald-100 text-emerald-950 rounded-xl rounded-br-none p-3 max-w-[90%] w-fit">
            <div className="text-xs font-semibold mb-1">
              {t("Esempio di risposta")}
            </div>
            {replies[topic]}
          </div>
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
};
async function queue(line: string, close?: Row) {
  const { data, error } = await (
    supabase.rpc as unknown as (
      name: string,
      args: Record<string, string>,
    ) => Promise<{ data: Row[]; error: unknown }>
  )("wa_assistenza_coda_admin", {
    p_line: line,
    ...(close ? { p_close: close.ticket, p_last: close.last_id } : {}),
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
    mutationFn: (r: Row) => queue(line, r),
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
              <strong className="capitalize">{r.topic}</strong> ·{" "}
              {new Date(r.received).toLocaleString("it-IT")} ·{" "}
              {r.state === "sent"
                ? t("Risposta inviata")
                : r.state === "failed" || r.state === "pending"
                  ? t("Verificare l’invio")
                  : t("Bozza da verificare")}
            </div>
            <p className="text-muted-foreground">{replies[r.topic]}</p>
            <div className="flex flex-wrap gap-4">
              <Link
                className="text-primary underline"
                to={"/azienda/marketing/contatti/" + r.contact}
              >
                {t("Apri contatto")}
              </Link>
              <button
                type="button"
                disabled={close.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      t(
                        "Segnare la richiesta come risolta? Nessun messaggio verrà inviato.",
                      ),
                    )
                  )
                    close.mutate(r);
                }}
              >
                {t("Segna come risolta")}
              </button>
            </div>
          </article>
        ))
      )}
      {q.data?.length === 50 && <p>{t("Prime 50 richieste per priorità.")}</p>}
      {close.isError && (
        <p role="alert">
          {t("Chiusura non riuscita. Controlla gli ultimi messaggi.")}
        </p>
      )}
    </section>
  );
}
