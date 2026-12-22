/** Nomi e regole dei tipi di richiesta, uguali per ufficio, dipendente e telefono. */
import type { RichiestaTipo } from "@/types/hr";
import { TIPI_RICHIESTA_ASSENZA } from "./assenzeUnite";

export const NOME_TIPO_RICHIESTA: Record<RichiestaTipo, string> = {
  ferie: "Ferie", permesso: "Permesso", rol: "ROL", malattia: "Malattia", infortunio: "Infortunio",
  legge_104: "Legge 104", maternita: "Maternità", paternita: "Paternità", lutto: "Lutto",
  congedo_studio: "Congedo studio", sciopero: "Sciopero",
  straordinario: "Straordinario", cambio_turno: "Cambio turno", smart_working: "Smart Working",
  trasferta: "Trasferta", formazione: "Formazione",
  rettifica_timbratura: "Rettifica timbratura", rimborso: "Rimborso", segnalazione: "Segnalazione", altro: "Altro",
};

export const GRUPPI_TIPO_RICHIESTA: { titolo: string; tipi: RichiestaTipo[] }[] = [
  { titolo: "Assenze", tipi: ["ferie", "permesso", "rol", "malattia", "infortunio", "legge_104", "maternita", "paternita", "lutto", "congedo_studio", "sciopero"] },
  { titolo: "Lavoro", tipi: ["straordinario", "cambio_turno", "smart_working", "trasferta", "formazione"] },
  { titolo: "Altre richieste", tipi: ["rettifica_timbratura", "rimborso", "segnalazione", "altro"] },
];

export const nomeTipoRichiesta = (tipo: string) => NOME_TIPO_RICHIESTA[tipo as RichiestaTipo] ?? tipo.replaceAll("_", " ");

export const eAssenza = (tipo: string) => (TIPI_RICHIESTA_ASSENZA as readonly string[]).includes(tipo);

const TIPI_A_ORE: readonly string[] = ["ferie", "permesso", "rol", "legge_104", "sciopero", "congedo_studio", "straordinario"];
/** Le ore valgono per un giorno solo: su più giorni servirebbe una richiesta per ogni giorno. */
export const oreAmmesse = (tipo: string, dal: string, al: string) => TIPI_A_ORE.includes(tipo) && !!dal && dal === al;

/** Per gli altri tipi (malattia, 104, lutto…) i giorni non si scelgono: proporne altri non ha senso. Come nel database. */
const TIPI_ALTRE_DATE: readonly string[] = ["ferie", "permesso", "rol", "congedo_studio", "smart_working", "trasferta", "formazione", "cambio_turno"];
export const siPropongonoAltreDate = (tipo: string) => TIPI_ALTRE_DATE.includes(tipo);

const TIPI_CON_DOCUMENTO: readonly string[] = ["malattia", "infortunio", "legge_104", "maternita", "paternita", "lutto", "permesso", "congedo_studio", "rimborso"];
export const chiedeDocumento = (tipo: string) => TIPI_CON_DOCUMENTO.includes(tipo);
