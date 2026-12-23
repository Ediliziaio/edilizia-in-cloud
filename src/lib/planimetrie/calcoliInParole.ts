/**
 * «Calcoli impianti» detti come li direbbe chi sta in cantiere: che domanda risolve ogni calcolo, la risposta in una frase
 * e cosa vuol dire ogni campo. Prima ogni sezione si apriva con la formula («Q=P/(ρ·cp·ΔT)») e il risultato stava in fondo.
 * I numeri restano quelli di `calcolaDimensionamentoCasa`: qui non si calcola e non si suggerisce nessun valore.
 */
import type { ChiaveDimensionamento, RisultatoDimensionamento } from "../../../shared/planimetrie/dimensionamentoCasa";

/** La domanda a cui risponde la sezione e dove si trovano i dati che chiede. */
export const DOMANDE_CALCOLI: Record<ChiaveDimensionamento, { domanda: string; dati: string }> = {
  termico: { domanda: "Quanta potenza serve per scaldare la casa?",
    dati: "I metri quadri li prendi dal disegno. La potenza per metro quadro la dà il termotecnico." },
  raffrescamento: { domanda: "Quanta potenza serve per raffrescarla d’estate?",
    dati: "I metri quadri li prendi dal disegno. I due carichi li dà il termotecnico." },
  idronico: { domanda: "Quanta acqua deve girare, e quanto deve essere grande il tubo?",
    dati: "Ti servono la potenza del circuito e i dati del progetto termico." },
  acs: { domanda: "Quanto deve essere grande il serbatoio dell’acqua calda?",
    dati: "Ti servono le persone in casa, quanta acqua calda usano e le temperature di lavoro." },
  aria: { domanda: "Quanta aria deve muovere la ventilazione, e quanto è grande il canale?",
    dati: "Il volume lo prendi dal disegno. I ricambi d’aria li dà il progetto." },
  elettrico: { domanda: "Il cavo e l’interruttore reggono, anche con la ricarica dell’auto?",
    dati: "Ti servono i carichi, la lunghezza del cavo e la scheda del cavo." },
  fotovoltaico: { domanda: "Questi pannelli vanno bene per l’inverter scelto?",
    dati: "Ti servono la scheda del pannello e quella dell’inverter." },
};

/** Cosa vuol dire un campo, quando il suo nome da solo non basta. Chiave: `sezione/campo`. */
export const AIUTI_CALCOLI: Readonly<Record<string, string>> = {
  "termico/caricoSpecificoWmq": "I watt che servono per ogni metro quadro: dipendono da isolamento e zona.",
  "termico/potenzaGeneratoreKw": "Facoltativa. Dalla scheda della caldaia o della pompa di calore.",
  "termico/dispersioniPontiWK": "Il calore perso da angoli, balconi e davanzali.",
  "termico/ricambiOra": "Quante volte all’ora si cambia tutta l’aria della casa.",
  "termico/recuperoPercento": "Quanto calore recupera la ventilazione meccanica.",
  "raffrescamento/caricoSensibileWmq": "Il calore che alza la temperatura: sole, persone, apparecchi.",
  "raffrescamento/caricoLatenteWmq": "Il calore legato all’umidità dell’aria.",
  "idronico/deltaTK": "I gradi di differenza fra l’acqua che parte e quella che torna.",
  "idronico/velocitaMS": "Quanto corre l’acqua nel tubo: se corre troppo fa rumore.",
  "acs/litriPersonaGiorno": "Quanta acqua calda usa ogni persona in un giorno.",
  "acs/temperaturaUsoC": "A che temperatura esce dal rubinetto.",
  "acs/temperaturaAccumuloC": "A che temperatura si tiene il serbatoio.",
  "acs/ripristinoOre": "In quante ore il serbatoio deve tornare caldo.",
  "aria/ricambiOra": "Quante volte all’ora si cambia tutta l’aria.",
  "aria/velocitaMS": "Quanto corre l’aria nel canale: se corre troppo si sente.",
  "elettrico/contemporaneitaPercento": "Quanta parte dei carichi lavora nello stesso momento.",
  "elettrico/cosPhi": "Dalla scheda dell’apparecchio. Vale 1 per ciò che scalda soltanto.",
  "elettrico/resistivitaOperativaOhmMm2M": "Dalla scheda del cavo, alla temperatura di lavoro.",
  "elettrico/reattanzaOhmKm": "Dalla scheda del cavo.",
  "elettrico/portataAmmissibileA": "Quanti ampere regge il cavo posato così. Dalla scheda del cavo.",
  "elettrico/interruttoreA": "Il numero scritto sull’interruttore: per esempio 16 o 20.",
  "elettrico/cadutaMassimaPercento": "Quanta tensione si accetta di perdere lungo il cavo.",
  "fotovoltaico/moduliSerie": "Quanti pannelli collegati uno dopo l’altro.",
  "fotovoltaico/stringheParallelo": "Quante file uguali entrano nello stesso ingresso dell’inverter.",
  "fotovoltaico/vocV": "Tensione a vuoto, dalla scheda del pannello.",
  "fotovoltaico/vmpV": "Tensione di lavoro, dalla scheda del pannello.",
  "fotovoltaico/iscA": "Corrente di corto circuito, dalla scheda del pannello.",
  "fotovoltaico/impA": "Corrente di lavoro, dalla scheda del pannello.",
  "fotovoltaico/coeffVocPercentoC": "Quanto cambia la tensione a vuoto per ogni grado: è un numero negativo.",
  "fotovoltaico/coeffVmpPercentoC": "Quanto cambia la tensione di lavoro per ogni grado: è un numero negativo.",
  "fotovoltaico/mpptMinV": "Dalla scheda dell’inverter.",
  "fotovoltaico/mpptMaxV": "Dalla scheda dell’inverter.",
};

/** Un campo si può lasciare vuoto senza fermare il calcolo. */
export const campoFacoltativo = (c: { campo: string; nome: string }) => c.campo === "potenzaGeneratoreKw" || /facoltativ/i.test(c.nome);

const scrivi = (n: number, decimali = 0) => n.toLocaleString("it-IT", { maximumFractionDigits: decimali });

/** La risposta in una frase, oppure niente finché mancano dati. */
export function rispostaInParole(s: Pick<RisultatoDimensionamento, "id" | "risultati" | "problemi">): string | null {
  const v = (nome: string) => s.risultati.find((r) => r.nome === nome)?.valore;
  const conMargine = (margine: number | undefined, chi: string) => margine === undefined ? ""
    : margine >= 0 ? ` ${chi} basta: avanzano ${scrivi(margine, 1)} kW.` : ` ${chi} non basta: mancano ${scrivi(-margine, 1)} kW.`;
  if (!s.risultati.length) return null;
  const daRivedere = s.problemi.length > 0;
  switch (s.id) {
    case "termico": {
      const kw = v("Carico termico preliminare");
      return kw === undefined ? null : `Per scaldarla servono circa ${scrivi(kw, 1)} kW.${conMargine(v("Margine del generatore dichiarato"), "Il generatore scelto")}`;
    }
    case "raffrescamento": {
      const kw = v("Carico frigorifero totale");
      return kw === undefined ? null : `Per raffrescarla servono circa ${scrivi(kw, 1)} kW.${conMargine(v("Margine frigorifero dichiarato"), "La macchina scelta")}`;
    }
    case "idronico": {
      const litri = v("Portata acqua"), mm = v("Diametro interno equivalente");
      return litri === undefined || mm === undefined ? null
        : `Devono girare ${scrivi(litri)} litri all’ora: il tubo vuole circa ${scrivi(Math.ceil(mm))} mm di diametro interno.`;
    }
    case "acs": {
      const litri = v("Accumulo ideale equivalente"), kw = v("Potenza ideale per ripristino");
      return litri === undefined || kw === undefined ? null
        : `Serve un serbatoio di almeno ${scrivi(Math.ceil(litri))} litri; per scaldarlo nel tempo scelto ci vogliono ${scrivi(kw, 1)} kW.`;
    }
    case "aria": {
      const aria = v("Portata di ricambio"), mm = v("Diametro interno equivalente");
      return aria === undefined || mm === undefined ? null
        : `Vanno mossi ${scrivi(aria)} metri cubi d’aria all’ora: il canale vuole circa ${scrivi(Math.ceil(mm))} mm di diametro.`;
    }
    case "elettrico": {
      const ampere = v("Corrente di impiego"), persa = v("Caduta relativa");
      return ampere === undefined || persa === undefined ? null
        : `Nel cavo passano ${scrivi(ampere, 1)} A e si perde il ${scrivi(persa, 1)}% della tensione: ${daRivedere ? "così non va." : "con questi dati cavo e interruttore vanno bene."}`;
    }
    case "fotovoltaico": {
      const moduli = v("Moduli collegati al MPPT"), kw = v("Potenza DC nominale");
      return moduli === undefined || kw === undefined ? null
        : `${scrivi(moduli)} pannelli, ${scrivi(kw, 2)} kWp: ${daRivedere ? "così non vanno bene per questo inverter." : "con questi dati stanno nei limiti dell’inverter."}`;
    }
  }
}
