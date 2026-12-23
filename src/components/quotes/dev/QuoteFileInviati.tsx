import { FileText } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { nomiBreviFile } from "@/lib/preventivi/nomiBreviFile";

/** Un invio è un messaggio solo, anche con quattro file: i nomi stanno in fila, corti. */
export function QuoteFileInviati({ nomi }: { nomi: readonly string[] }) {
  const t = useT();
  const brevi = nomiBreviFile(nomi);
  return <>
    <p>{nomi.length === 1 ? t("Leggi questa tavola") : t("Leggi queste {n} tavole", { n: nomi.length })}</p>
    <ul className="quote-file-inviati">{nomi.map((nome, i) => <li key={`${i}:${nome}`} title={nome}><FileText size={13} aria-hidden="true" /><span>{brevi[i]}</span></li>)}</ul>
  </>;
}
