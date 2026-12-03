import { calcolaRiga, calcolaTotaliDocumento } from "./calcoli";
import { arrotondaCentesimi } from "@/lib/numberUtils";
import { nomeCliente } from "./clienteSnapshot";
import type { DocumentoFiscale, RigaDocumento } from "@/types/fatturazione";

const fiscale = (d: DocumentoFiscale) => (d.cliente_snapshot.partita_iva || d.cliente_snapshot.codice_fiscale || "").replace(/\s/g, "").toUpperCase();
const identita = (d: DocumentoFiscale) => d.anagrafica_id || fiscale(d);

/** Solo riepilogo: autorizzazione, disponibilità e calcolo definitivo sono ricontrollati nell'RPC. */
export function riepilogoFatturaDdt(documenti: DocumentoFiscale[], tipo: "fattura" | "fattura_riepilogativa") {
  const errori: string[] = [], avvisi: string[] = [];
  const primo = documenti[0];
  if (!primo) errori.push("Seleziona almeno un DDT.");
  if (documenti.length > 100) errori.push("Puoi fatturare fino a 100 DDT insieme.");
  if (new Set(documenti.map(d => d.id)).size !== documenti.length) errori.push("La selezione contiene DDT duplicati.");
  if (documenti.some(d => !identita(d))) errori.push("Completa il cliente dei DDT prima di fatturarli.");
  if (new Set(documenti.map(identita)).size > 1 || new Set(documenti.map(fiscale).filter(Boolean)).size > 1)
    errori.push("I documenti appartengono a clienti o intestatari fiscali diversi. Seleziona i DDT di un solo cliente.");
  if (new Set(documenti.map(d => d.company_id)).size > 1) errori.push("I DDT devono appartenere alla stessa azienda.");
  if (tipo === "fattura_riepilogativa" && new Set(documenti.map(d => d.data_emissione?.slice(0, 7))).size > 1)
    errori.push("Per la fattura differita seleziona DDT dello stesso mese.");
  const righe: RigaDocumento[] = [];
  for (const d of documenti) {
    if (d.tipo !== "ddt" || d.deleted_at || d.stato === "annullata") errori.push(`${d.numero}: DDT non disponibile.`);
    if (!d.ddt_fattura_id) {
      if (d.stato === "bozza" || !d.numero || !d.data_emissione) errori.push(`${d.numero || "DDT"}: emetti il DDT prima di fatturarlo.`);
      if ((d.ddt_causale_trasporto || "").trim().toLowerCase() !== "vendita") errori.push(`${d.numero}: la causale non è una vendita. Verifica prima il documento.`);
    }
    if (d.ddt_fatturato && !d.ddt_fattura_id) errori.push(`${d.numero}: risulta già fatturato, verifica il collegamento.`);
    if (!d.righe.length) errori.push(`${d.numero}: nessuna riga da fatturare.`);
    const calcolate = d.righe.map(calcolaRiga);
    let base = arrotondaCentesimi(calcolate.reduce((s, r) => s + r.imponibile, 0));
    let residuo = arrotondaCentesimi(d.sconto_globale_percentuale ? base * d.sconto_globale_percentuale / 100 : d.sconto_globale_valore || 0);
    if (residuo < 0 || residuo > base) errori.push(`${d.numero}: sconto non valido.`);
    for (const [i, r] of calcolate.entries()) {
      const quota = residuo && base > 0 ? Math.min(r.imponibile, arrotondaCentesimi(residuo * r.imponibile / base)) : 0;
      const haScontoGlobale = !!(d.sconto_globale_percentuale || d.sconto_globale_valore);
      residuo = arrotondaCentesimi(residuo - quota); base = arrotondaCentesimi(base - r.imponibile);
      righe.push(calcolaRiga({ ...r, id: `${d.id}:${i + 1}`, numero_linea: righe.length + 1,
        ...(haScontoGlobale ? {sconto_percentuale: 0, sconto_valore: r.quantita * r.prezzo_unitario - r.imponibile + quota} : {}),
        origine_ddt_id: d.id, origine_ddt_riga: i + 1, origine_ddt_quantita: r.quantita,
        origine_ordine_id: d.ordine_id, prezzo_unitario: r.prezzo_unitario ?? 0,
        prezzo_da_definire: r.prezzo_da_definire === true || r.prezzo_unitario == null,
      }));
    }
  }
  const mancanti = righe.filter(r => r.prezzo_da_definire).length;
  if (mancanti) avvisi.push(`${mancanti} prezzi da definire: potrai completarli nella bozza. Il totale è parziale.`);
  const pagamentiCompatibili = new Set(documenti.map(d => JSON.stringify([d.metodo_pagamento_codice || null, d.iban_pagamento || null]))).size <= 1;
  if (!pagamentiCompatibili) avvisi.push("Condizioni di pagamento diverse: definiscile nella bozza.");
  const commesse = new Set(documenti.map(d => d.ordine_id).filter(Boolean));
  if (commesse.size > 1) avvisi.push("DDT di commesse diverse: i riferimenti vengono conservati. Conferma le quote economiche nella fattura.");
  if (documenti.some(d => d.ddt_fattura_id)) avvisi.push("Alcuni DDT hanno già una fattura collegata: verrà aperta quella esistente se copre l’intera selezione.");
  const totali = calcolaTotaliDocumento(righe, {});
  if (!mancanti && documenti.every(d => Number.isFinite(d.iva_totale)) && Math.abs(arrotondaCentesimi(documenti.reduce((sum,d) => sum + d.iva_totale,0)) - totali.iva_totale) >= 0.01)
    avvisi.push("L’IVA viene ricalcolata sul totale della fattura per aliquota: può differire di qualche centesimo dalla somma dei DDT.");
  return { errori: [...new Set(errori)], avvisi, righe, mancanti, pagamentiCompatibili,
    cliente: primo ? nomeCliente(primo.cliente_snapshot) : "", totali };
}
