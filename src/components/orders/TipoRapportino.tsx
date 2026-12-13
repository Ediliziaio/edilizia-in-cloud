import { useId } from "react";
import { Hammer, Truck } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { TipoRapportinoUfficio } from "@/lib/campo/rapportiniUfficio";
import { cn } from "@/lib/utils";

export function TipoRapportino({ tipo, onChange, trasporti }: {
  tipo: TipoRapportinoUfficio;
  onChange: (tipo: TipoRapportinoUfficio) => void;
  trasporti: boolean;
}) {
  const t = useT();
  const gruppo = useId();
  const opzioni = [
    { valore: "lavori", nome: t("Rapportino lavori"), titolo: t("Lavori"), Icona: Hammer,
      testo: t("Lavori, ore, mezzi e materiali della giornata") },
    { valore: "trasporti", nome: t("Rapportino trasporti"), titolo: t("Solo trasporti"), Icona: Truck,
      testo: trasporti ? t("Ogni giorno un viaggio: carico, scarico, mezzo, DDT, km") : t("Serve il permesso Costi o Acquisti") },
  ] as const;
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-medium">{t("Tipo di rapportino")}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {opzioni.map(({ valore, nome, titolo, Icona, testo }) => (
          <label key={valore} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-[:focus-visible]:ring-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-70",
            tipo === valore ? "border-blue-600 bg-blue-50 text-blue-950" : "border-slate-200 hover:bg-slate-50")}>
            <Icona aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="flex-1 text-sm font-semibold">{titolo}
              <span id={gruppo + valore} className="mt-1 block text-xs font-normal text-slate-600">{testo}</span>
            </span>
            <input type="radio" name={gruppo} aria-describedby={gruppo + valore} aria-label={nome} aria-checked={tipo === valore}
              className="mt-0.5 h-4 w-4 shrink-0 accent-blue-700" checked={tipo === valore}
              disabled={valore === "trasporti" && !trasporti} onChange={() => onChange(valore)} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
