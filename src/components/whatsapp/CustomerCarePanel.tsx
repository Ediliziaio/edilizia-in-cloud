import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  automaticTopic,
  wantsStop,
  replies,
  detectTopic,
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
