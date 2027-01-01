import { X } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";

type Filtro = [string, () => void] | false | undefined | null;
export function FiltriInUso({ filtri, azzera }: { filtri: Filtro[]; azzera: () => void }) {
  const t = useT();
  const attivi = filtri.filter((v): v is [string, () => void] => !!v);
  if (!attivi.length) return null;
  return <div role="group" aria-label={t("Filtri attivi")} className="flex flex-wrap items-center gap-1.5 print:hidden">
    {attivi.map(([nome, rimuovi], i) => <Button key={nome + i} type="button" size="sm" variant="scelta"
      className="max-w-full rounded-full px-3 text-xs max-sm:min-h-11" onClick={rimuovi}
      title={nome} aria-label={t("Rimuovi") + " " + nome}>
      <span className="truncate">{nome}</span><X aria-hidden="true" />
    </Button>)}
    {attivi.length > 1 && <Button type="button" variant="ghost" size="sm" className="text-xs max-sm:min-h-11" onClick={azzera}>{t("Azzera filtri")}</Button>}
  </div>;
}
