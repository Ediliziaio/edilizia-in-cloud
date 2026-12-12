/** Un confronto di impronte non verifica la firma o la conformità del servizio. */
export function confrontaRicevute(input: unknown, documenti: readonly {
  id:string; origin:string; xml_sha256?:string|null; numero_fattura?:string; numero?:string;
}[]) {
  if (!Array.isArray(input) || !input.length || input.length>10000) throw Error("Elenco non valido");
  const docs=new Map(documenti.map(d=>[d.origin+"/"+d.id,d]));
  const visti=new Set<string>();
  return input.map(r=>{
    if (!r || typeof r!=="object" ||
        !["documento","origine","pacchetto","ricevuta","data","esito","sha256"].every(k=>typeof r[k]==="string" && r[k].trim()) ||
        !["acquisti","vendite"].includes(r.origine) || !["accettato","rifiutato"].includes(r.esito)
        || !/^[a-f0-9]{64}$/i.test(r.sha256) || !/^\d{4}-\d{2}-\d{2}$/.test(r.data)
        || !Number.isFinite(Date.parse(r.data)) || new Date(r.data).toISOString().slice(0,10)!==r.data)
      throw Error("Controllare i campi della ricevuta");
    const key=r.origine+"/"+r.documento;
    const doc=docs.get(key);
    const evento=JSON.stringify([key,r.pacchetto,r.ricevuta]);
    if (visti.has(evento)) throw Error("Ricevuta ripetuta per lo stesso documento");
    visti.add(evento);
    const stato = !doc ? "Documento non trovato" : r.esito==="rifiutato" ? "Rifiutato"
      : !doc.xml_sha256 ? "Impronta originale non disponibile"
      : doc.xml_sha256.toLowerCase()===r.sha256.toLowerCase() ? "Impronta coincidente, firma da verificare" : "Impronta diversa";
    return {chiave:evento,numero:doc?.numero_fattura || doc?.numero || r.documento as string,
      data:String(r.data),pacchetto:String(r.pacchetto),ricevuta:String(r.ricevuta),stato};
  });
}
