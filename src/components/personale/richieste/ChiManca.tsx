import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { chiMancaPerGiorno, type AssenzaCollega } from "@/lib/personale/richieste";
import { cn } from "@/lib/utils";
import { periodoRichiesta } from "./testiRichiesta";

/** Chi altro manca nei giorni chiesti. Più giorni: una riga per ogni tratto con le stesse persone. */
export function ChiManca({ dal, al, assenti, giorni }: { dal: string; al: string; assenti: AssenzaCollega[]; giorni?: string[] | null }) {
  const t = useT();
  const righe = chiMancaPerGiorno(dal, al, assenti, giorni).filter((r, _i, tutte) => tutte.length > 1 || r.nomi.length);
  if (!righe.some((r) => r.nomi.length)) return <p className="text-xs text-muted-foreground">{t("Nessun altro risulta assente in quei giorni.")}</p>;
  if (righe.length === 1) return <p className="text-orange-800"><span className="font-medium">{t("Già assenti in quei giorni:")}</span> {righe[0].nomi.join(", ")}</p>;
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted-foreground">{t("Chi manca, giorno per giorno")}</p>
      <ul className="divide-y rounded-lg border">
        {righe.map((r) => (
          <li key={r.dal} className={cn("flex gap-3 px-3 py-1.5", r.nomi.length ? "bg-orange-50 text-orange-900" : "text-muted-foreground")}>
            <span className="w-32 shrink-0 tabular-nums">{periodoRichiesta({ data_inizio: r.dal, data_fine: r.al })}</span>
            <span className="min-w-0 break-words">{r.nomi.length ? r.nomi.join(", ") : t("Nessuno")}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
