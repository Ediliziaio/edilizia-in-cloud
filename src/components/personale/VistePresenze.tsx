/** Le viste di Presenze accanto al titolo: il calendario del mese, le giornate, i cantieri, le timbrature. Gli indirizzi sono quelli di sempre. */
import { useSearchParams } from "react-router-dom";
import { CalendarDays, Clock, HardHat, Navigation, Table2 } from "lucide-react";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { AccantoPagina } from "@/components/shared/PaginaAzienda";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type VistaPresenze = "mensile" | "hr" | "cantieri" | "timbrature" | "gps-percorsi";
const VISTE = [
  { id: "mensile", nome: "Calendario", icona: Table2 },
  { id: "hr", nome: "Giornate", icona: CalendarDays },
  { id: "cantieri", nome: "Ore per cantiere", icona: HardHat },
  { id: "timbrature", nome: "Timbrature", icona: Clock },
  { id: "gps-percorsi", nome: "GPS Percorsi", icona: Navigation },
] as const;
/** Valgono solo per il collegamento che le ha portate: cambiando vista si riparte dall'elenco normale. */
const DA_TOGLIERE = ["filtro", "chiudi_mese", "ore_giorno", "ore_persona", "ore_commessa", "hr_giorno", "hr_profilo"];

export function VistePresenze({ valore, conGps }: { valore: VistaPresenze; conGps?: boolean }) {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const cambia = (vista: VistaPresenze) => {
    const next = new URLSearchParams(params);
    for (const campo of DA_TOGLIERE) next.delete(campo);
    if (vista === "timbrature" || vista === "gps-percorsi") next.set("tab", vista);
    else { next.set("tab", "presenze"); next.set("vista_presenze", vista); }
    setParams(next, { replace: true });
  };
  return (
    <AccantoPagina>
      <VisteElenco label={t("Presenze da consultare")} valore={valore} onCambia={cambia}
        viste={VISTE.filter((v) => v.id !== "gps-percorsi" || conGps).map(({ id, nome, icona }) => ({ id, nome: t(nome), icona }))} />
    </AccantoPagina>
  );
}
