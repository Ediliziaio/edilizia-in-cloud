import type { RstComputoVoce } from "@/types/ristrutturazione";
import type { SportId } from "./sportCatalog";

// Solo per anteprime e simulazioni. Le nuove bozze partono sempre vuote.
type Riga = [string, string, RstComputoVoce["unita_misura"], number, number];
export const esempiSport: Partial<Record<SportId, Riga[]>> = {
  "sport-padel": [
    ["Preparazione", "Rilievo e tracciamento del campo", "corpo", 1, 650],
    ["Preparazione", "Preparazione del fondo e realizzazione della platea", "mq", 200, 74],
    ["Campo", "Montaggio della struttura con vetri e pannelli in rete", "corpo", 1, 16800],
    ["Campo", "Fornitura e posa del manto sintetico con intaso", "mq", 200, 26],
    ["Campo", "Rete di gioco con sostegni", "cad", 1, 450],
    ["Consegna", "Controllo dei fissaggi e pulizia finale", "corpo", 1, 300],
  ],
  "sport-calcio-rinnovo": [
    ["Rimozioni", "Rimozione del manto usurato e raccolta del vecchio intaso", "mq", 800, 6],
    ["Fondo", "Ripristino delle sole zone avvallate individuate al rilievo", "mq", 85, 24],
    ["Manto", "Fornitura e posa del nuovo tappeto sintetico", "mq", 800, 29],
    ["Manto", "Distribuzione e spazzolatura del nuovo intaso", "mq", 800, 5],
    ["Consegna", "Tracciatura del campo e controllo delle giunzioni", "corpo", 1, 850],
  ],
  "sport-indoor": [
    ["Supporto", "Verifica dell’umidità e della planarità del supporto", "corpo", 1, 480],
    ["Supporto", "Rasatura del piano di posa", "mq", 600, 9],
    ["Pavimento", "Fornitura e posa del pavimento sportivo resiliente", "mq", 600, 48],
    ["Pavimento", "Finitura dei bordi perimetrali", "ml", 100, 14],
    ["Consegna", "Tracciatura in due colori per basket e pallavolo", "corpo", 1, 1350],
  ],
};
