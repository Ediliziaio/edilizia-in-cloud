import { EyeOff } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

export interface VoceLegenda {
  id: string;
  nome: string;
  /** Uno, o più di uno quando il colore dipende dalla commessa, dalla squadra o dal calendario. */
  colori: string[];
  acceso: boolean;
  spiega?: string;
  onCambia?: (acceso: boolean) => void;
}

/**
 * Cosa vuol dire ogni colore. I tipi spenti restano scritti, barrati: si vede che manca qualcosa e si riaccende con
 * un tocco. Se i filtri nascondono impegni, lo dice con il numero.
 */
export function LegendaCalendario({ voci, nascosti = 0, onMostraTutto, className }: {
  voci: VoceLegenda[];
  nascosti?: number;
  onMostraTutto?: () => void;
  className?: string;
}) {
  const t = useT();
  return (
    <div role="group" aria-label={t("Legenda degli eventi")} className={cn("flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs", className)}>
      {voci.map(({ id, nome, colori, acceso, spiega, onCambia }) => {
        const dentro = (
          <>
            <span className={cn("flex -space-x-1", !acceso && "opacity-30 grayscale")} aria-hidden="true">
              {colori.map((c) => <span key={c} className="size-2.5 rounded-full ring-1 ring-background" style={{ backgroundColor: c }} />)}
            </span>
            <span className={cn(!acceso && "line-through")}>{nome}</span>
          </>
        );
        const classi = cn("flex h-7 items-center gap-1.5 rounded-md px-2", acceso ? "text-foreground" : "text-muted-foreground");
        return onCambia ? (
          <button key={id} type="button" aria-pressed={acceso} onClick={() => onCambia(!acceso)}
            title={spiega ?? (acceso ? t("Nascondi {tipo}", { tipo: nome }) : t("Mostra {tipo}", { tipo: nome }))}
            className={cn(classi, "hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-orange-500")}>{dentro}</button>
        ) : <span key={id} title={spiega} className={classi}>{dentro}</span>;
      })}
      {nascosti > 0 && (
        <span role="status" className="ml-auto flex items-center gap-1.5 px-2 font-medium text-orange-800 dark:text-orange-300 max-md:ml-0">
          <EyeOff className="size-3.5" aria-hidden="true" />
          {nascosti === 1 ? t("I filtri nascondono 1 impegno") : t("I filtri nascondono {n} impegni", { n: nascosti })}
          {onMostraTutto && <button type="button" onClick={onMostraTutto} className="font-semibold underline underline-offset-2 hover:no-underline">{t("Mostra tutto")}</button>}
        </span>
      )}
    </div>
  );
}
