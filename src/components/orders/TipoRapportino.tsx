import { useId } from "react";
import { Hammer, Truck } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { TipoRapportinoUfficio } from "@/lib/campo/rapportiniUfficio";
import { cn } from "@/lib/utils";

export function TipoRapportino({ tipo, onChange, trasporti, rendiconto }: {
  tipo: TipoRapportinoUfficio;
  onChange: (tipo: TipoRapportinoUfficio) => void;
  trasporti: boolean;
  rendiconto?: boolean;
}) {
  const t = useT();
  const gruppo = useId();
  const opzioni = [
    { valore: "lavori", nome: rendiconto ? t("Lavori") : t("Rapportino lavori"), titolo: t("Lavori"), Icona: Hammer,
      testo: t("Lavori, ore, mezzi e materiali della giornata") },
    { valore: "trasporti", nome: rendiconto ? t("Solo trasporti") : t("Rapportino trasporti"), titolo: t("Solo trasporti"), Icona: Truck,
      testo: trasporti ? t("Ogni giorno un viaggio: carico, scarico, mezzo, DDT, km") : t("Serve il permesso Costi o Acquisti") },
  ] as const;
  return (
    <fieldset className="min-w-0">
      <legend className="sr-only">{rendiconto ? t("Che cosa scrivi") : t("Tipo di rapportino")}</legend>
      <div className="inline-flex max-w-full items-center rounded-md bg-slate-100 p-1">
        {opzioni.map(({ valore, nome, titolo, Icona, testo }) => (
          <label key={valore} className={cn("relative flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded px-3 text-sm font-medium has-[:focus-visible]:ring-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60",
            tipo === valore ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900")}>
            <Icona aria-hidden className="h-4 w-4 shrink-0" />
            {titolo}
            <span id={gruppo + valore} className="sr-only">{testo}</span>
            <input type="radio" name={gruppo} aria-describedby={gruppo + valore} aria-label={nome} aria-checked={tipo === valore}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed" checked={tipo === valore}
              disabled={valore === "trasporti" && !trasporti} onChange={() => onChange(valore)} />
          </label>
        ))}
      </div>
      {!trasporti && <p className="mt-1 text-xs text-muted-foreground">{t("Solo trasporti")} · {opzioni[1].testo}</p>}
    </fieldset>
  );
}
