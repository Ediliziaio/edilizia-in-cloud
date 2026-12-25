/** I risultati della ricerca nelle impostazioni: il nome e, sotto, dove si trova («Soldi › Banca»). */
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import type { VoceRicercabile } from "@/lib/impostazioni/indiceImpostazioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function RisultatiImpostazioni({ voci, comodi, onScelta }: { voci: VoceRicercabile[]; comodi?: boolean; onScelta?: () => void }) {
  const t = useT();
  return (
    <ul aria-label={t("Risultati della ricerca")} className="space-y-0.5">
      {voci.map((v) => (
        <li key={v.url}>
          <Link to={v.url} onClick={onScelta} className={cn("block rounded-lg px-3 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary", comodi ? "py-2.5" : "py-1.5")}>
            <span className={cn("block font-semibold leading-snug", comodi ? "text-sm" : "text-[13px]")}>{t(v.title)}</span>
            <span className="block text-[11px] leading-snug text-muted-foreground">{v.percorso.map((p) => t(p)).join(" › ")}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
