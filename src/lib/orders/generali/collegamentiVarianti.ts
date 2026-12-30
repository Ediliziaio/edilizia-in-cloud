import type { VocePiano } from "./pianoConti";
import type { DatiVarianti, VarianteAcquirente } from "./varianti";

// Le note sono già versionate insieme alla voce. Il collegamento dichiara che
// l'importo è compreso in una voce dedicata, non modifica il suo budget.
export const riferimentoVariante = (id: string) => "[EIC:VARIANTE:" + id + "]";
export const idVariante = (v: VocePiano) => v.nota?.match(/\[EIC:VARIANTE:([a-z0-9-]+)\]/i)?.[1];
export const importoExtra = (v: VarianteAcquirente, tipo: VocePiano["tipo"]) =>
  tipo === "ricavo" ? v.importo : v.costoPrevisto;

export function compatibile(v: VocePiano, extra: VarianteAcquirente) {
  return !!v.mese && (!v.figliaId || v.figliaId === extra.orderId) && v.importo > 0
    && v.importo === importoExtra(extra, v.tipo);
}

export function extraFuoriPiano(d: DatiVarianti | null | undefined, voci: VocePiano[], residui = new Map<string,number>()) {
  if (!d?.permessi.importi) return null;
  let ricavo = 0, costo = 0, daCollegare = false, importiMancanti = false;
  const accettate = d.varianti.filter(v => v.stato === "accettata");
  const collegate = voci.filter(v => idVariante(v));
  for (const extra of accettate) {
    for (const tipo of ["ricavo", "costo"] as const) {
      if (tipo === "costo" && !d.permessi.costi) continue;
      const valore = residui.get(extra.id + tipo) ?? importoExtra(extra, tipo);
      if (valore == null) importiMancanti = true;
      const legami = collegate.filter(v => idVariante(v) === extra.id && v.tipo === tipo);
      if (legami.length) {
        // Un collegamento da verificare non deve far riapparire l'extra due volte.
        if (legami.length !== 1 || !compatibile(legami[0], extra)) importiMancanti = true;
      } else if (valore) {
        daCollegare = true;
        if (tipo === "ricavo") ricavo += Math.round(valore * 100);
        else costo += Math.round(valore * 100);
      }
    }
  }
  if (collegate.some(v => !accettate.some(a => a.id === idVariante(v)))) importiMancanti = true;
  return daCollegare || importiMancanti
    ? { ricavo: ricavo / 100, costo: costo / 100, daCollegare: true, importiMancanti } : null;
}

type Riga = import("./pianoConti").RigaReale;
const testo = (s:string) => s.trim().toLocaleLowerCase("it-IT").replace(/\s+/g," ");

// Una corrispondenza per importo da sola non è una prova. L'abbinamento è
// derivato a ogni lettura, senza cambiare fatture, pagamenti o versioni approvate.
export function riconciliaExtra(d: DatiVarianti | null | undefined, voci: VocePiano[], righe: Riga[]) {
  const accettate = d?.permessi.importi && d.permessi.costi ? d.varianti.filter(a => a.stato === "accettata") : [];
  const residui = new Map<string,number>();
  const diretti = new Map<string,Riga[]>();
  const automatiche = new Map<string,string>();
  const documenti = new Map<string,string>();
  const dubbi = new Set<string>();
  const assegnate = new Map<string, string>();
  for (const a of accettate) {
    for (const tipo of ["ricavo","costo"] as const) {
      const importo = importoExtra(a,tipo);
      if (!importo) continue;
      const specifica = (s:string) => s.includes("[EIC:VARIANTE:")
        ? s.includes(riferimentoVariante(a.id)) && s.split("[EIC:VARIANTE:").length === 2
        :
        (testo(a.titolo) !== "lavoro extra" && testo(a.titolo).length >= 5 && testo(s) === testo(a.titolo)
          && accettate.filter(x => x.orderId === a.orderId && testo(x.titolo) === testo(a.titolo)).length === 1);
      const manuali = voci.filter(v => v.tipo === tipo && idVariante(v) === a.id);
      const candidate = manuali.length ? manuali : voci.filter(v => v.tipo === tipo && v.figliaId === a.orderId
        && !idVariante(v) && compatibile(v,a) && specifica(v.descrizione));
      const documentate = righe.filter(r => r.tipo === tipo && r.orderId === a.orderId &&
        ["spesa","spesa_divisa","fattura","documento_fiscale"].includes(r.fonte) && specifica(r.descrizione));
      if (righe.some(r => r.tipo === tipo && r.orderId === a.orderId && !specifica(r.descrizione)
        && (r.descrizione.includes(riferimentoVariante(a.id)) || testo(r.descrizione) === testo(a.titolo)))) dubbi.add(a.titolo);
      if (!candidate.length && documentate.length && documentate.every(r => !r.voceId)) {
        const totale = documentate.reduce((s,r) => s + Math.round(r.importo*100),0);
        const previsto = Math.round(importo*100);
        if (totale * previsto < 0 || Math.abs(totale) > Math.abs(previsto)) dubbi.add(a.titolo);
        const coperto = Math.sign(previsto) * Math.max(0, Math.min(Math.abs(previsto), totale * Math.sign(previsto)));
        residui.set(a.id + tipo, (previsto - coperto)/100);
        diretti.set(a.id + tipo, documentate);
        continue;
      }
      if (candidate.length !== 1 || !compatibile(candidate[0],a)) {
        if (documentate.length || candidate.length > 1) dubbi.add(a.titolo);
        continue;
      }
      const voce = candidate[0];
      if (!manuali.length) {
        if (automatiche.has(voce.id)) { dubbi.add(a.titolo); continue; }
        automatiche.set(voce.id,a.id);
      }
      for (const r of documentate) {
        if ((r.voceId && r.voceId !== voce.id) || assegnate.has(r.id)) {
          dubbi.add(a.titolo);
          continue;
        }
        assegnate.set(r.id, voce.id);
      }
      documenti.set(voce.id, a.titolo);
    }
  }
  const effettive = voci.map(v => automatiche.has(v.id) ? {...v,nota:riferimentoVariante(automatiche.get(v.id)!)} : v);
  const attribuite = righe.map(r => assegnate.has(r.id) ? {...r,voceId:assegnate.get(r.id)!} : r);
  for (const [voceId, titolo] of documenti) {
    const voce = voci.find(v => v.id === voceId)!;
    const registrato = attribuite.filter(r => r.voceId === voceId);
    if (registrato.some(r => r.tipo !== voce.tipo || (voce.figliaId && r.orderId !== voce.figliaId))
      || Math.round(registrato.reduce((s,r)=>s+r.importo,0)*100) > Math.round(voce.importo*100)) dubbi.add(titolo);
  }
  return { automatiche, documenti, diretti, residui, dubbi:[...dubbi], righe:attribuite, extra:extraFuoriPiano(d,effettive,residui) };
}
