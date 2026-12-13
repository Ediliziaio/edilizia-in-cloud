/**
 * La scelta della vista del magazzino: quattro gruppi in alto, le sotto-viste
 * del gruppo scelto nella riga sotto (src/lib/magazzino/vistaMagazzino.ts).
 * Prima erano undici schede in fila (29/10/2026).
 */
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ViewMode } from "@/hooks/useWarehouseData";
import type { Gruppo, GruppoMagazzino } from "@/lib/magazzino/vistaMagazzino";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function MagazzinoVisteSwitch({
  gruppi,
  gruppoAttivo,
  vista,
  onGruppo,
  onVista,
}: {
  gruppi: Gruppo[];
  gruppoAttivo: GruppoMagazzino;
  vista: ViewMode;
  onGruppo: (gruppo: GruppoMagazzino) => void;
  onVista: (vista: ViewMode) => void;
}) {
  const t = useT();
  const sottoViste = gruppi.find((g) => g.key === gruppoAttivo)?.viste ?? [];
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
      <Tabs value={gruppoAttivo} onValueChange={(v) => onGruppo(v as GruppoMagazzino)} className="min-w-0">
        {/* Telefono: tutte su una riga, colonne uguali (prima due colonne: con tre gruppi il
            terzo andava a capo — collaudo 23/11/2026). */}
        <TabsList className="flex h-auto w-full max-w-full flex-wrap justify-start gap-1 rounded-none bg-transparent p-0 sm:w-fit">
          {gruppi.map((g) => (
            <TabsTrigger key={g.key} value={g.key} className="shrink-0 rounded-none border-b-2 border-transparent px-3 py-2 text-sm data-[state=active]:border-blue-600 data-[state=active]:bg-transparent data-[state=active]:text-blue-700 data-[state=active]:shadow-none max-sm:px-2">
              {t(g.label)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {sottoViste.length > 1 && (
        <div role="group" aria-label={t("Vista")} className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
          {sottoViste.map((v) => (
            <Button
              key={v.key}
              size="sm"
              variant={vista === v.key ? "outline" : "ghost"}
              aria-pressed={vista === v.key}
              className="h-7 px-2.5 text-xs"
              onClick={() => onVista(v.key)}
            >
              {t(v.label)}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
