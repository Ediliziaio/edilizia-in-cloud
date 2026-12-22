import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Una lettura fallita non si traveste da valore: al posto delle scelte c'è scritto che non si leggono. */
export function ScelteNonLette({ onRiprova, bozzaTenuta }: { onRiprova: () => void; /** La rilettura è fallita ma la pagina resta aperta, con quello che si stava scrivendo. */ bozzaTenuta?: boolean }) {
  const t = useT();
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
      {bozzaTenuta ? t("Non riesco a rileggere i dati. Quello che hai scritto è ancora qui.") : t("Non riesco a leggere queste scelte. Non è cambiato niente.")}
      <Button type="button" size="sm" variant="outline" onClick={onRiprova}>{t("Riprova")}</Button>
    </div>
  );
}
