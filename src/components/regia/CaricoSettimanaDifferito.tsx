import { useMemo } from "react";
import { CaricoSettimana, caricoSettimana } from "@/components/regia/CaricoSettimana";
import type { EventoAgenda } from "@/lib/regia/agendaOperativa";

/** This module (and its chart library) is loaded only after explicit expansion. */
export default function CaricoSettimanaDifferito({ eventi }: { eventi: EventoAgenda[] }) {
  const giorni = useMemo(() => caricoSettimana(eventi), [eventi]);
  return <CaricoSettimana giorni={giorni} />;
}
