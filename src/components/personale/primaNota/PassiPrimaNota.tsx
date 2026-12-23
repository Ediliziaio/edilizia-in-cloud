import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { PassoPrimaNota } from "@/lib/paghe/spiegaBlocchi";

export type StatoPasso = "fatto" | "da_fare" | "neutro";

/**
 * I cinque passi della prima nota del consulente. Uno per schermata: si va avanti e indietro
 * liberamente, e il pallino dice se il passo è a posto. La conferma c'è solo per chi può registrare.
 */
export function PassiPrimaNota({
  passo,
  onPasso,
  stati,
  conConferma,
}: {
  passo: PassoPrimaNota;
  onPasso: (passo: PassoPrimaNota) => void;
  stati: Partial<Record<PassoPrimaNota, StatoPasso>>;
  conConferma: boolean;
}) {
  const t = useT();
  const passi: [PassoPrimaNota, string][] = [
    ["PDF", t("Carica il file")],
    ["Voci", t("Controlla le voci")],
    ["Conti", t("Associa i conti")],
    ["Mastrini", t("Anteprima dei mastrini")],
    ...(conConferma ? [["Conferma", t("Conferma")] as [PassoPrimaNota, string]] : []),
  ];
  return (
    <nav aria-label={t("Passi della prima nota")}>
      <ol className="flex flex-wrap gap-0.5 sm:gap-1">
        {passi.map(([chiave, etichetta], i) => {
          const attivo = chiave === passo;
          const stato = stati[chiave] ?? "neutro";
          return (
            <li key={chiave}>
              <button
                type="button"
                aria-current={attivo ? "step" : undefined}
                onClick={() => onPasso(chiave)}
                className={
                  "flex items-center gap-2 rounded-md px-1.5 py-2 text-sm sm:px-3 " +
                  (attivo
                    ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300"
                    : "text-slate-700 hover:bg-muted")
                }
              >
                <span
                  aria-hidden="true"
                  className={
                    "flex h-5 w-5 items-center justify-center rounded-full text-xs tabular-nums " +
                    (stato === "fatto"
                      ? "bg-emerald-600 text-white"
                      : stato === "da_fare"
                        ? "bg-amber-600 text-white"
                        : attivo
                          ? "bg-white text-slate-900"
                          : "bg-slate-200 text-slate-700")
                  }
                >
                  {stato === "fatto" ? "✓" : i + 1}
                </span>
                <span className="sr-only sm:not-sr-only">
                  {etichetta}
                </span>
                {stato === "da_fare" && (
                  <span className="sr-only"> · {t("da completare")}</span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      {/* Sul telefono i passi sono solo numeri: il nome di quello aperto sta sotto. */}
      <p aria-hidden="true" className="mt-1 font-medium sm:hidden">
        {passi.findIndex(([c]) => c === passo) + 1}.{" "}
        {passi.find(([c]) => c === passo)?.[1]}
      </p>
    </nav>
  );
}
