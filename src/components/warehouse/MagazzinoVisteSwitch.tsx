/**
 * Le sotto-viste del gruppo aperto (src/lib/magazzino/vistaMagazzino.ts), a destra nella barra dell'elenco.
 * I quattro gruppi sono le schede della pagina (23/12/2026: erano tutti insieme in un riquadro).
 */
import { VisteElenco } from "@/components/orders/BarraElenco";
import type { ViewMode } from "@/hooks/useWarehouseData";
import type { Gruppo, GruppoMagazzino } from "@/lib/magazzino/vistaMagazzino";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function MagazzinoVisteSwitch({ gruppi, gruppoAttivo, vista, onVista }: {
  gruppi: Gruppo[];
  gruppoAttivo: GruppoMagazzino;
  vista: ViewMode;
  onVista: (vista: ViewMode) => void;
}) {
  const t = useT();
  const viste = gruppi.find((g) => g.key === gruppoAttivo)?.viste ?? [];
  if (viste.length < 2) return null;
  return <VisteElenco label={t("Vista")} valore={vista} onCambia={onVista} viste={viste.map((v) => ({ id: v.key, nome: t(v.label) }))} />;
}
