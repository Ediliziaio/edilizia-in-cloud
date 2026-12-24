import { numeroScritto } from "@/lib/parseDecimalIT";

/** La risposta non va registrata se il prezzo non è stato salvato. */
export async function salvaPrezzoRdo({
  raw,
  precedente,
  salva,
  registraRisposta,
}: {
  raw: string;
  precedente: number | null;
  salva: (value: number | null) => Promise<unknown>;
  registraRisposta?: () => Promise<unknown>;
}) {
  const value = numeroScritto(raw);
  if (Number.isNaN(value))
    throw new Error(
      "Il prezzo deve essere positivo o zero, oppure vuoto se non disponibile.",
    );
  if (value === precedente) return;
  await salva(value);
  if (value != null && registraRisposta) await registraRisposta();
}
