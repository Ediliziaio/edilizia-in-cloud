import { useId, useState } from "react";
import { toast } from "sonner";
import { useSalvaUnita } from "@/hooks/useGeneraleUnita";
import { messaggioGenerale } from "@/hooks/useCommesseGenerali";
import { euroPreciso as euro, inCampo, leggiCampo } from "./aspetto";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Salvataggio esplicito: uscire dalla cella o premere Esc non modifica gli importi. */
export function PrezzoUnitaCella({ generaleId, orderId, sigla, campo, valore, etichetta }: {
  generaleId: string; orderId: string; sigla: string;
  campo: "prezzo_listino" | "prezzo_trattato" | "prezzo_rogito";
  valore: number | null; etichetta: string;
}) {
  const t = useT();
  const erroreId = useId();
  const salva = useSalvaUnita(generaleId);
  const [bozza, setBozza] = useState<string | null>(null);
  const numero = bozza === null ? valore : leggiCampo(bozza);
  const invalido = numero !== null && (!Number.isFinite(numero) || numero < 0);
  const nome = `${t(etichetta)} · ${sigla}`;
  if (bozza === null) return <button type="button" className="w-full rounded px-1 text-right hover:bg-muted hover:underline"
    aria-label={nome} onClick={() => setBozza(inCampo(valore))}>{euro(valore)}</button>;
  return <form className="flex flex-wrap justify-end gap-1" aria-busy={salva.isPending} onSubmit={ev => {
    ev.preventDefault();
    if (invalido || salva.isPending) return;
    if (numero === valore) { setBozza(null); return; }
    salva.mutate({ orderId, dati: { [campo]: numero } }, {
      onSuccess: () => { setBozza(null); toast.success(t("{sigla} salvata", { sigla })); },
      onError: e => toast.error(messaggioGenerale(e, "l'unità")),
    });
  }}>
    <input autoFocus inputMode="decimal" aria-label={nome} aria-invalid={invalido || undefined} aria-describedby={invalido ? erroreId : undefined}
      className="w-28 rounded border bg-background px-2 py-1 text-right tabular-nums"
      value={bozza} disabled={salva.isPending} onChange={ev => setBozza(ev.target.value)}
      onKeyDown={ev => { if (ev.key === "Escape" && !salva.isPending) { ev.preventDefault(); setBozza(null); } }} />
    <button type="submit" className="rounded border px-2 py-1 text-xs disabled:opacity-50" disabled={invalido || salva.isPending}>{t("Salva")}</button>
    <button type="button" className="rounded border px-2 py-1 text-xs" disabled={salva.isPending} onClick={() => setBozza(null)}>{t("Annulla")}</button>
    {invalido && <span id={erroreId} role="alert" className="w-full whitespace-normal text-xs text-destructive">{t("Controlla i campi numerici evidenziati.")}</span>}
  </form>;
}
