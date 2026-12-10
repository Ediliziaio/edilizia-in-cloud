import { completezzaInterventoEdilizio } from "../../../shared/planimetrie/interventiEdilizi";
import { misuraSuperficiFiniture, righeComputoSuperficiFiniture } from "../../../shared/planimetrie/superficiFiniture";
import { apertureDelLocale, areaPoligono, puntoNelPoligono } from "../../../shared/planimetrie/geometria";
import { eCamino } from "../../../shared/planimetrie/energiaVilla";
import { battiscopaEffettivo } from "../../../shared/planimetrie/battiscopa";
import { dotazioneCei } from "../../../shared/planimetrie/dotazioniElettriche";
import { eAmbienteInterno, origineMisura, scalaModelloDaVerificare, type Planimetria } from "../../../shared/planimetrie/modello";
import { materialiDelProgetto } from "../../../shared/planimetrie/materialiProgetto";
import { percorsiImpianti } from "../../../shared/planimetrie/impianti";
import { risultatiCalcoliCasa } from "./dimensionamentoCasa";

export interface ControlloDotazione {
  id: string; localeId?: string; ambiente: string; nome: string; dettaglio: string;
  stato: "presente" | "da_completare" | "da_verificare" | "opzionale";
  tipo?: string; azione?: "arredo" | "impianti" | "rilievo" | "calcoli" | "superfici" | "interventi";
}

/** Completezza del modello: le dotazioni proposte dipendono da quanto è rappresentato nel piano. */
export function completezzaProgetto(doc: Planimetria, livelloId: string, propostaId?: string): ControlloDotazione[] {
  const piano = doc.livelli.find(l => l.id === livelloId);
  const proposta = propostaId ? piano?.proposte.find(p => p.id === propostaId) : undefined;
  const stato = propostaId ? proposta : piano?.fatto;
  if (!piano || !stato) return [];
  const righe: ControlloDotazione[] = [];
  const pavimentoComune = materialiDelProgetto(doc, propostaId ? "progetto:" + propostaId : "fatto").pavimento;
  const elementi = stato.elementi.filter(e => e.stato !== "da_demolire");
  const reti=percorsiImpianti(stato);
  const scalaDaVerificare = scalaModelloDaVerificare(piano) || (!piano.riscontroScala && !piano.ricalco?.calibrata && stato.locali.some(l => origineMisura(l, "contorno") === "stimata"));
  righe.push({ id: "scala", ambiente: piano.nome, nome: "Misure del piano", azione: "rilievo",
    stato: !stato.muri.length ? "da_completare" : scalaDaVerificare ? "da_verificare" : "presente",
    dettaglio: !stato.muri.length ? "Disegna le pareti per verificare le misure." : scalaDaVerificare ? "Riscontra il disegno con le misure del rilievo." : "Scala senza segnalazioni aperte sul riferimento del piano." });
  for (const locale of stato.locali.filter(eAmbienteInterno)) {
    if (/\b(scala|scale|ascensore)\b/i.test(locale.nome)) continue;
    const nelLocale = elementi.filter(e => e.localeId ? e.localeId === locale.id : puntoNelPoligono(e.posizione, locale.contorno));
    const ha = (tipi: string[]) => nelLocale.some(e => tipi.includes(e.tipo));
    const aggiungi = (nome: string, tipi: string[], opzionale = false) => righe.push({
      id: locale.id + "-" + tipi[0], localeId: locale.id, ambiente: locale.nome, nome, tipo: tipi[0], azione: "arredo",
      stato: ha(tipi) ? "presente" : opzionale ? "opzionale" : "da_completare",
      dettaglio: ha(tipi) ? "Rappresentato nel progetto." : opzionale ? "Da scegliere se previsto per questa stanza." : "Dotazione della stanza da completare.",
    });
    const proposta = dotazioneCei(locale.destinazione, areaPoligono(locale.contorno) / 10000);
    for (const [tipo, nome, attesi] of [["presa", "Prese", proposta.prese], ["punto_luce", "Punti luce", proposta.luci]] as const) {
      const presenti = nelLocale.filter(e => e.tipo === tipo).length;
      righe.push({ id: locale.id + "-" + tipo, localeId: locale.id, ambiente: locale.nome, nome, tipo, azione: "impianti",
        stato: presenti >= attesi ? "presente" : "da_completare",
        dettaglio: presenti + " disegnati · dotazione proposta " + attesi + ". Verificare usi e posizioni." });
    }
    if (ha(["punto_luce"])) aggiungi("Comando luci", ["interruttore"]);
    if (["bagno", "cucina", "lavanderia"].includes(locale.destinazione)) {
      const finestra = apertureDelLocale(locale, stato).some(a =>
        a.stato !== "da_demolire" && ["finestra", "portafinestra"].includes(a.tipo) && a.sistema !== "fisso" && a.manovra !== "nessuna");
      const vmcCollegata=reti.percorsi.some(r=>r.linea==="vmc_estrazione" && nelLocale.some(e=>e.id===r.daId) &&
        reti.percorsi.some(x=>x.linea==="vmc_presa_aria" && x.aId===r.aId) && reti.percorsi.some(x=>x.linea==="vmc_espulsione" && x.daId===r.aId));
      righe.push({ id: locale.id + "-aerazione", localeId: locale.id, ambiente: locale.nome, nome: "Aerazione e ricambio aria", azione: "impianti",
        stato: vmcCollegata || finestra ? "presente" : "da_verificare",
        dettaglio: vmcCollegata ? "Bocchetta collegata alla VMC con presa ed espulsione esterne. Portate e bilanciamento da verificare."
          : ha(["vmc","bocchetta_vmc_estrazione"]) ? "La VMC o la bocchetta è rappresentata, ma i collegamenti all’esterno restano da completare."
          : finestra ? "Apertura rappresentata. Verificare superficie apribile e ricambio effettivo."
          : "Non risulta una finestra apribile o una VMC in questa stanza. Definire la soluzione di aerazione." });
    }
    if (locale.destinazione === "bagno") {
      aggiungi("WC", ["wc"]); aggiungi("Lavabo", ["lavabo"]);
      aggiungi("Doccia o vasca", ["doccia", "vasca"], true); aggiungi("Specchio", ["specchio_parete"], true);
      aggiungi("Portarotolo", ["portarotolo"], true); aggiungi("Asciugamani", ["scaldasalviette", "portasciugamani"], true);
      if (ha(["doccia"])) aggiungi("Cestello o nicchia doccia", ["cestello_doccia", "nicchia_doccia"], true);
      aggiungi("Sensore di allagamento", ["sensore_allagamento"], true);
    }
    if (locale.destinazione === "cucina" || ha(["cucina", "cucina_lineare", "cucina_angolare", "isola_cucina"])) {
      aggiungi("Cucina attrezzata", ["cucina", "cucina_lineare", "cucina_angolare"]);
      aggiungi("Cappa", ["cappa", "cappa_integrata"], true); aggiungi("Frigorifero", ["frigorifero"], true);
      aggiungi("Lavastoviglie", ["lavastoviglie"], true);
    }
    if (locale.destinazione === "lavanderia") aggiungi("Lavatrice", ["lavatrice"], true);
    if (locale.destinazione === "camera") { aggiungi("Letto", ["letto_matrimoniale", "letto_singolo"]); aggiungi("Armadio", ["armadio"], true); }
    if (locale.destinazione === "soggiorno") { aggiungi("Divano", ["divano", "divano_angolare"]); aggiungi("Tavolo", ["tavolo", "tavolo_rotondo"], true); }
    const profilo = battiscopaEffettivo(locale);
    righe.push({ id: locale.id + "-battiscopa", localeId: locale.id, ambiente: locale.nome, nome: "Battiscopa",
      azione: "arredo", stato: profilo ? "presente" : "opzionale",
      dettaglio: profilo ? "Profilo definito · h " + profilo.altezza + " cm." : "Assente per scelta o per rivestimento a pavimento." });
    if (!locale.finiture?.pavimento && !pavimentoComune) righe.push({ id: locale.id + "-pavimento", localeId: locale.id, ambiente: locale.nome,
      nome: "Materiale del pavimento", stato: "da_verificare", azione: "arredo", dettaglio: "Scegli il materiale dalla scheda della stanza per completare le lavorazioni." });
  }
  for (const nome of reti.mancano) righe.push({ id: "rete-" + nome, ambiente: piano.nome, nome: "Collegamento impianto",
    stato: "da_verificare", azione: "impianti", dettaglio: "Riferimento da individuare: " + nome.replaceAll("_", " ") + "." });
  for (const [tipo, nome] of [["pompa_calore", "Pompa di calore"], ["caldaia", "Caldaia"], ["wallbox", "Ricarica auto"], ["camino", "Camino"]] as const) {
    const presente = elementi.some(e => tipo === "camino" ? eCamino(e.tipo) : e.tipo === tipo);
    righe.push({ id: "energia-" + tipo, ambiente: piano.nome, nome, tipo, azione: "impianti",
      stato: presente ? "presente" : "opzionale", dettaglio: presente ? "Apparecchio rappresentato. Verificare potenza e collegamenti." : "Da prevedere in base alla soluzione scelta." });
  }
  const haImpianto = (...tipi: string[]) => elementi.some(e => tipi.includes(e.tipo));
  const riscaldamento = haImpianto("pompa_calore", "caldaia", "termosifone") || !!stato.pavimentoRadiante?.length;
  if (riscaldamento) righe.push({ id: "termoregolazione", ambiente: piano.nome, nome: "Regolazione del riscaldamento", tipo: "termostato", azione: "impianti",
    stato: haImpianto("termostato") ? "presente" : "da_completare",
    dettaglio: haImpianto("termostato") ? "Termostato rappresentato. Definire zone e collegamenti al generatore o collettore." : "Il riscaldamento è previsto: aggiungi la regolazione e definisci le zone." });
  if (stato.locali.some(l => ["bagno", "cucina", "lavanderia"].includes(l.destinazione))) righe.push({
    id: "acqua-sanitaria", ambiente: piano.nome, nome: "Produzione acqua calda sanitaria", tipo: "bollitore", azione: "impianti",
    stato: haImpianto("bollitore") ? "presente" : "da_verificare",
    dettaglio: haImpianto("bollitore") ? "Bollitore rappresentato. Verificare capacità, sorgente e collegamenti."
      : "Definisci il produttore ACS: accumulo, caldaia combinata o apparecchio esistente. La sola pompa di calore disegnata non conferma la produzione sanitaria." });
  for (const [tipo, nome] of [["rilevatore_fumo", "Rilevazione fumo"], ["sensore_allagamento", "Rilevazione perdite acqua"]] as const) {
    righe.push({ id: "sicurezza-" + tipo, ambiente: piano.nome, nome, tipo, azione: "arredo",
      stato: haImpianto(tipo) ? "presente" : "opzionale", dettaglio: "Dotazione da scegliere con il progetto; verificare posizione, copertura e alimentazione." });
  }
  if (haImpianto("caldaia", "camino_legna", "camino_pellet", "camino_gas")) righe.push({
    id: "sicurezza-rilevatore_co", ambiente: piano.nome, nome: "Rilevazione monossido di carbonio", tipo: "rilevatore_co", azione: "arredo",
    stato: haImpianto("rilevatore_co") ? "presente" : "opzionale", dettaglio: "È rappresentato un generatore a combustione. Valutare il rilevatore e la sua posizione in base all’apparecchio." });
  for (const locale of stato.locali.filter(l => ["terrazzo", "balcone", "giardino"].includes(l.destinazione))) {
    const scarico = elementi.some(e => ["pozzetto", "scarico"].includes(e.tipo) &&
      (e.localeId ? e.localeId === locale.id : puntoNelPoligono(e.posizione, locale.contorno)));
    righe.push({ id: locale.id + "-esterno", localeId: locale.id, ambiente: locale.nome, nome: "Acque meteoriche e finiture esterne", azione: "arredo", stato: "da_verificare",
      dettaglio: scarico ? "Raccolta acqua rappresentata. Verificare pendenze, recapito, impermeabilizzazione e raccordi."
        : "Definire raccolta e recapito dell’acqua, pendenze, finitura e raccordi. Su terrazzi e balconi verificare anche impermeabilizzazione e protezioni del bordo." });
  }
  if (piano.tetto?.fotovoltaico) righe.push({ id: "fv-inverter", ambiente: piano.nome, nome: "Inverter del fotovoltaico",
    stato: elementi.some(e => e.tipo === "inverter") ? "presente" : "da_completare", tipo: "inverter", azione: "impianti",
    dettaglio: "Campo sul tetto previsto. Verificare inverter, accumulo e collegamenti al quadro." });
  if(propostaId){
    const calcoli=risultatiCalcoliCasa(doc,livelloId,propostaId);
    const tipi=new Set(elementi.map(e=>e.tipo));
    const richiesti=calcoli.sezioni.filter(s=>s.id==="termico"||s.id==="idronico"?riscaldamento:
      s.id==="raffrescamento"?tipi.has("split")||tipi.has("unita_canalizzata"):
      s.id==="acs"?stato.locali.some(l=>l.destinazione==="bagno"):
      s.id==="aria"?tipi.has("vmc")||tipi.has("unita_canalizzata"):
      s.id==="fotovoltaico"?!!piano.tetto?.fotovoltaico:tipi.has("quadro_elettrico"));
    for(const c of richiesti)righe.push({id:"calcolo-"+c.id,ambiente:piano.nome,nome:c.nome,azione:"calcoli",
      stato:calcoli.scaduti||c.stato==="da_rivedere"?"da_verificare":c.stato==="calcolato"?"presente":"da_completare",
      dettaglio:calcoli.scaduti?"Il disegno è cambiato: riesamina i dati e i risultati.":c.problemi[0]??
        (c.mancanti.length?"Dati mancanti: "+c.mancanti.join(", "):"Calcolo disponibile per le ipotesi salvate; verifiche tecniche e scelta degli apparecchi restano da confermare.")});
  }
  const quantitaSuperfici = righeComputoSuperficiFiniture(stato.superficiFiniture ?? [], stato);
  for (const m of misuraSuperficiFiniture(stato.superficiFiniture ?? [], stato)) {
    const sospese = quantitaSuperfici.filter(r => r.superficieId === m.id && r.quantita === undefined);
    const mancanti = [...new Set([...m.avvisi, ...(!m.spessoreCompleto ? ["Spessori della stratigrafia da completare"] : []),
      ...sospese.flatMap(r => r.datiMancanti.filter(d => !d.startsWith("Prezzo")))])];
    righe.push({ id: `superficie-${m.id}`, ambiente: piano.nome, nome: m.nome, azione: "superfici",
      stato: mancanti.length || sospese.length ? "da_verificare" : "presente",
      dettaglio: [...mancanti, `Superficie netta ${m.superficieNettaMq.toLocaleString("it-IT")} m²`].join(" · ") });
  }
  for (const i of proposta?.interventiEdilizi ?? []) {
    const c = completezzaInterventoEdilizio(i, stato);
    righe.push({ id: `intervento-${i.id}`, ambiente: piano.nome, nome: i.titolo, azione: "interventi",
      stato: c.stato === "bozza" ? "da_verificare" : "presente", dettaglio: [c.stato, ...c.mancanti, ...c.chiusuraMancante].join(" · ") });
  }
  return righe;
}
