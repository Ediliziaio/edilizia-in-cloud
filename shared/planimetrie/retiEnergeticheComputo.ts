/** Tratte dedicate. La quantità misura il percorso del cavo o del canale, con sfrido;
 * numero di conduttori, sezione e potenza richiedono il progetto impiantistico. */
export const RETI_ENERGETICHE_COMPUTO = [
  { linea: "vmc_mandata", soggetto: "ventilazione", misura: "mandata_vmc_ml", descrizione: "Canali VMC aria nuova", fase: "Ventilazione meccanica", utenze: ["bocchetta_vmc_mandata"], mancante: "vmc" },
  { linea: "vmc_estrazione", soggetto: "ventilazione", misura: "estrazione_vmc_ml", descrizione: "Canali VMC estrazione", fase: "Ventilazione meccanica", utenze: ["bocchetta_vmc_estrazione"], mancante: "vmc" },
  { linea: "vmc_presa_aria", soggetto: "ventilazione", misura: "presa_aria_vmc_ml", descrizione: "Canale VMC presa aria esterna", fase: "Ventilazione meccanica", utenze: ["vmc"], mancante: "presa_aria_esterna" },
  { linea: "vmc_espulsione", soggetto: "ventilazione", misura: "espulsione_vmc_ml", descrizione: "Canale VMC espulsione", fase: "Ventilazione meccanica", utenze: ["vmc"], mancante: "espulsione_aria" },
  { linea: "fotovoltaica_dc", soggetto: "fotovoltaico", misura: "linea_dc_ml", descrizione: "Linea DC dal campo fotovoltaico all’inverter", fase: "Impianti fotovoltaici", utenze: ["campo_fotovoltaico"], mancante: "inverter" },
  { linea: "accumulo_dc", soggetto: "fotovoltaico", misura: "accumulo_dc_ml", descrizione: "Linea DC di accumulo", fase: "Impianti fotovoltaici", utenze: ["batteria_accumulo"], mancante: "inverter" },
  { linea: "alimentazione_ac", soggetto: "elettrico", misura: "linea_ac_ml", descrizione: "Linea AC dedicata a inverter e wallbox", fase: "Impianti elettrici", utenze: ["inverter", "wallbox"], mancante: "quadro_elettrico" },
  { linea: "aria_mandata", soggetto: "clima", misura: "mandata_aria_ml", descrizione: "Canali aria di mandata", fase: "Impianti di climatizzazione", utenze: ["bocchetta_mandata"], mancante: "unita_canalizzata" },
  { linea: "aria_ripresa", soggetto: "clima", misura: "ripresa_aria_ml", descrizione: "Canali aria di ripresa", fase: "Impianti di climatizzazione", utenze: ["bocchetta_ripresa"], mancante: "unita_canalizzata" },
  { linea: "fumi", soggetto: "camino", misura: "condotto_fumi_ml", descrizione: "Condotto di evacuazione fumi", fase: "Impianti fumari", utenze: ["camino_legna", "camino_gas", "camino_pellet"], mancante: "terminale_fumi" },
] as const;
