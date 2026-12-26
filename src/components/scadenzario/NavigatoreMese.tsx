import { useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DateDelPeriodo } from "./FiltriScadenzario";
import { cn } from "@/lib/utils";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** «mese:2026-11» → {anno: 2026, mese: 11}; null per ogni altro periodo. */
export function leggiMese(preset: string): { anno: number; mese: number } | null {
  const m = /^mese:(\d{4})-(\d{2})$/.exec(preset);
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? { anno: Number(m[1]), mese: Number(m[2]) } : null;
}
export const presetMese = (anno: number, mese: number) => `mese:${anno}-${String(mese).padStart(2, "0")}`;

const nomeMese = (anno: number, mese: number, formato: "long" | "short" = "long") => {
  const s = new Date(anno, mese - 1, 1).toLocaleDateString(intlCampo(), formato === "long" ? { month: "long", year: "numeric" } : { month: "short" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const dataIt = (d: string) => d.split("-").reverse().join("/");

interface Props {
  preset: string;
  /** Anno scelto, o «all». Vale quando il periodo non è un mese preciso. */
  anno: string;
  /** L'anno della striscia dei mesi: è quello di «Tutto il …». */
  annoVista: number;
  dal: string;
  al: string;
  onPeriodo: (preset: string, anno: string) => void;
  onDate: (dal: string, al: string) => void;
  className?: string;
  /** Al posto del nome del periodo (es. «Arretrato al 31/10/2026»). */
  etichettaFissa?: string;
}

/** Il periodo in un bottone solo: dice cosa si sta guardando e apre date e scelte rapide. I mesi stanno nella striscia. */
export function ScegliPeriodo({ preset, anno, annoVista, dal, al, onPeriodo, onDate, className, etichettaFissa }: Props) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const mese = leggiMese(preset);
  const oggi = new Date();
  const etichetta = etichettaFissa ?? (mese ? nomeMese(mese.anno, mese.mese)
    : preset === "oggi" ? t("Oggi")
    : preset === "settimana" ? t("Questa settimana")
    : preset === "30gg" ? t("Prossimi 30 gg")
    : preset === "custom" ? (dal && al ? `${dataIt(dal)} – ${dataIt(al)}` : dal ? t("Dal {dal} in poi", { dal: dataIt(dal) }) : al ? t("Fino al {al}", { al: dataIt(al) }) : t("Scegli le date"))
    : anno === "all" ? t("Tutti gli anni") : t("Tutto il {anno}", { anno }));
  const rapide: Array<[string, string, string]> = [
    [t("Questo mese"), presetMese(oggi.getFullYear(), oggi.getMonth() + 1), String(oggi.getFullYear())],
    [t("Prossimi 30 gg"), "30gg", anno],
    [t("Tutto il {anno}", { anno: String(annoVista) }), "", String(annoVista)],
    [t("Tutti gli anni"), "", "all"],
  ];
  return (
    <Popover open={aperto} onOpenChange={setAperto}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className={cn("h-8 gap-1.5 px-2.5 text-sm font-semibold max-md:h-11 md:max-lg:text-xs", className)}
          aria-label={t("Scegli il periodo: {periodo}", { periodo: etichetta })}>
          <CalendarDays aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />{etichetta}<ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[90vw] space-y-3 p-3">
        <div className="grid grid-cols-2 gap-1.5">
          {rapide.map(([nome, p, a]) => {
            const scelta = !etichettaFissa && preset === p && (p !== "" || anno === a);
            return <Button key={nome} type="button" size="sm" variant={scelta ? "scelta" : "outline"} aria-pressed={scelta} className="h-8 text-xs max-lg:h-10"
              onClick={() => { onPeriodo(p, a); setAperto(false); }}>{nome}</Button>;
          })}
        </div>
        <div className="space-y-1.5 border-t pt-2.5">
          <p className="text-xs font-medium text-muted-foreground">{t("Da una data all'altra")}</p>
          <DateDelPeriodo dal={dal} al={al} cambia={onDate} />
        </div>
      </PopoverContent>
    </Popover>
  );
}
