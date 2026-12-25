/**
 * PuntiPareteInput — il campo «punti su parete»: un tocco sul tipo aggiunge un punto, poi parete,
 * distanza dallo spigolo sinistro e altezza dal pavimento. Pensato per il telefono in cantiere:
 * tendine native (si aprono col selettore del telefono) e tastiera numerica per i centimetri.
 * Dati e convenzione delle pareti: lib/surveys/puntiParete.ts.
 */
import { Plus, Trash2 } from "lucide-react";
import type { FieldDefinition } from "@/types/surveys";
import {
  ETICHETTA_STATO_PUNTO, PARETI_PUNTO, STATI_PUNTO, leggiPuntiParete, nuovoPuntoParete,
  type PareteDelPunto, type PuntoParete, type StatoDelPunto,
} from "@/lib/surveys/puntiParete";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

const CAMPO = "h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm max-md:h-11 max-md:text-base";

export function PuntiPareteInput({ field, value, onChange }: {
  field: FieldDefinition;
  value: unknown;
  onChange: (punti: PuntoParete[]) => void;
}) {
  const t = useT();
  const punti = leggiPuntiParete(value);
  const tipi = field.options ?? [];
  const nomeTipo = (tipo: string) => t(tipi.find((o) => o.value === tipo)?.label ?? tipo);
  const cambia = (i: number, patch: Partial<PuntoParete>) =>
    onChange(punti.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const cm = (testo: string): number | null => {
    const n = Number(testo.replace(",", "."));
    return testo.trim() === "" || !Number.isFinite(n) || n < 0 ? null : n;
  };
  const parete = (p: PareteDelPunto) =>
    p === "pavimento" ? t("Pavimento") : p === "soffitto" ? t("Soffitto") : t("Parete {lettera}", { lettera: p });

  return (
    <div className="space-y-2">
      {punti.length > 0 && (
        <ul className="space-y-2">
          {punti.map((p, i) => {
            const nome = `${nomeTipo(p.tipo)} ${i + 1}`;
            return (
              <li key={i} className="rounded-md border bg-background p-2">
                <div className="flex items-center gap-2">
                  <p className="min-w-0 flex-1 break-words text-sm font-semibold leading-tight">{nomeTipo(p.tipo)}</p>
                  <select
                    aria-label={t("{punto}: stato", { punto: nome })}
                    value={p.stato}
                    onChange={(e) => cambia(i, { stato: e.target.value as StatoDelPunto })}
                    className={cn(CAMPO, "w-auto shrink-0")}
                  >
                    {STATI_PUNTO.map((s) => <option key={s} value={s}>{t(ETICHETTA_STATO_PUNTO[s])}</option>)}
                  </select>
                  <button
                    type="button"
                    aria-label={t("Togli {punto}", { punto: nome })}
                    onClick={() => onChange(punti.filter((_, j) => j !== i))}
                    className="flex h-10 w-10 shrink-0 max-md:h-11 max-md:w-11 items-center justify-center rounded-md text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <label className="min-w-0 space-y-1">
                    <span className="block truncate text-[10px] text-muted-foreground">{t("Parete")}</span>
                    <select
                      aria-label={t("{punto}: parete", { punto: nome })}
                      value={p.parete ?? ""}
                      onChange={(e) => cambia(i, { parete: (e.target.value || null) as PareteDelPunto | null })}
                      className={CAMPO}
                    >
                      <option value="">—</option>
                      {PARETI_PUNTO.map((x) => <option key={x} value={x}>{parete(x)}</option>)}
                    </select>
                  </label>
                  <label className="min-w-0 space-y-1">
                    <span className="block truncate text-[10px] text-muted-foreground">{t("Da sinistra (cm)")}</span>
                    <input
                      type="number" inputMode="decimal" min={0}
                      aria-label={t("{punto}: distanza dallo spigolo sinistro in cm", { punto: nome })}
                      value={p.distanza ?? ""}
                      onChange={(e) => cambia(i, { distanza: cm(e.target.value) })}
                      className={CAMPO}
                    />
                  </label>
                  <label className="min-w-0 space-y-1">
                    <span className="block truncate text-[10px] text-muted-foreground">{t("Altezza (cm)")}</span>
                    <input
                      type="number" inputMode="decimal" min={0}
                      aria-label={t("{punto}: altezza dal pavimento in cm", { punto: nome })}
                      value={p.altezza ?? ""}
                      onChange={(e) => cambia(i, { altezza: cm(e.target.value) })}
                      className={CAMPO}
                    />
                  </label>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div role="group" aria-label={t("Aggiungi un punto")} className="flex flex-wrap gap-1.5">
        {tipi.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange([...punti, nuovoPuntoParete(o.value)])}
            className="flex min-h-10 max-md:min-h-11 items-center gap-1 rounded-full border border-dashed border-orange-300 px-3 text-xs font-medium hover:bg-orange-50"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            {t(o.label)}
          </button>
        ))}
      </div>
    </div>
  );
}
