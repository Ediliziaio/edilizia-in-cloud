import { useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

function lines(text: string) {
  return text.split("\n").map(line => line.trim()).filter(Boolean);
}

// Mantiene anche gli spazi e gli a capo in corso di digitazione. Il modello
// riceve sempre le righe pulite, anche se si salva prima di uscire dal campo.
export function PassiPreventivo({ value, onChange }: {
  value?: string[] | null;
  onChange: (value: string[] | null) => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const saved = (value ?? []).join("\n");
  const current = draft !== null && lines(draft).join("\n") === saved ? draft : saved;
  return <Textarea aria-label={t("Passi (uno per riga)")} value={current} rows={5}
    onChange={event => {
      const text = event.target.value;
      setDraft(text);
      const next = lines(text);
      if (next.join("\n") !== saved) onChange(next.length ? next : null);
    }}
    onBlur={() => setDraft(null)}
    placeholder={"Chiarisci eventuali dubbi tecnici o commerciali\nConferma misure, finiture e condizioni definitive\nControlla il totale e le modalità di pagamento\nSegui le indicazioni dell’offerta per confermare l’ordine"}
  />;
}
