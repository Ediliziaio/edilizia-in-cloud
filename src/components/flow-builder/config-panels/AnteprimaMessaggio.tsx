import { conSegnaposto } from "@/lib/automations/fraseAutomazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const ESEMPI: Record<string, string> = {
  first_name: "Maria", nome: "Maria", last_name: "Rossi", cognome: "Rossi", full_name: "Maria Rossi", nome_completo: "Maria Rossi",
  email: "maria.rossi@esempio.it", phone: "333 1234567", telefono: "333 1234567", city: "Verona", province: "VR",
};

/** Come lo legge chi lo riceve: i dati della persona con un esempio, gli altri per nome fra parentesi quadre. */
export function AnteprimaMessaggio({ testo }: { testo: unknown }) {
  const t = useT();
  const grezzo = String(testo ?? "").trim();
  if (!grezzo) return null;
  const pieno = conSegnaposto(grezzo.replace(/\{\{\s*(?:contatto|contact|cliente)\.(\w+)\s*\}\}/g, (tutto, campo) => ESEMPI[campo] ?? tutto), t);
  return (
    <figure className="space-y-1">
      <figcaption className="text-xs text-muted-foreground">{t("Così lo legge chi lo riceve, con dati di esempio")}</figcaption>
      <p className="whitespace-pre-wrap break-words rounded-lg bg-muted px-3 py-2 text-sm">{pieno}</p>
    </figure>
  );
}
