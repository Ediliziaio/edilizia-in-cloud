import { giorniTra, type ChecklistDocumenti } from "./documenti";
import { prezzoConVarianti, unitaVive, type ElencoUnita } from "./unita";
import { pagamentiUnita } from "./unitaConti";

export function verificheVendite(elenco: ElencoUnita, oggi: string, documenti?: ChecklistDocumenti | null) {
  const archivio = new Map(documenti?.figlie.flatMap(f => f.caselle.map(c => [c.orderId + "/" + f.voce.id, c] as const)));
  return unitaVive(elenco.unita).map(u => {
    const azioni: string[] = [];
    const prezzo = prezzoConVarianti(u);
    const pagato = pagamentiUnita(u).pagato;
    const saldo = elenco.permessi.importi && prezzo != null && pagato != null ? Math.round((prezzo - pagato) * 100) / 100 : null;
    const documento = (chiave: string, nome: string) => {
      const c = archivio.get(u.orderId + "/" + chiave);
      if (c && (c.stato === "mancante" || c.stato === "scaduto")) azioni.push("Verifica " + nome);
    };
    if (elenco.permessi.importi) {
      const base = u.rogito ?? u.trattato ?? u.listino;
      if (base == null || base <= 0) azioni.push("Verifica prezzo netto");
      if (base != null && u.minimo != null && base < u.minimo) azioni.push("Prezzo sotto il minimo");
      if (u.stato === "compromesso" && u.trattato == null) azioni.push("Inserisci prezzo del preliminare");
    }
    if (u.stato === "libera" && u.movimenti.length) azioni.push("Controlla i movimenti su unità libera");
    if (u.stato !== "libera" && !u.acquirenteId && !u.acquirente) azioni.push("Completa acquirente");
    if (u.stato === "prenotata") {
      const giorni = u.dataPrenotazione ? giorniTra(u.dataPrenotazione, oggi) : null;
      if (giorni == null || !Number.isFinite(giorni) || giorni < 0) azioni.push("Verifica data prenotazione");
      else if (giorni >= 30) azioni.push("Ricontatta il cliente · prenotazione da " + giorni + " giorni");
    }
    if (u.stato === "compromesso") {
      if (!u.dataCompromesso) azioni.push("Completa data preliminare");
      if (!u.rogitoPrevisto) azioni.push("Pianifica il rogito");
      else {
        const tra = giorniTra(oggi, u.rogitoPrevisto);
        if (tra < 0) azioni.push("Rogito previsto superato · verifica rinvio o stipula");
        else if (tra <= 14) azioni.push(tra === 0 ? "Rogito previsto oggi" : "Prepara il rogito tra " + tra + " giorni");
      }
      documento("preliminare", "preliminare");
    }
    if (u.stato === "rogitata") {
      if (!u.dataRogito || u.dataRogito > oggi) azioni.push("Verifica data dell’atto");
      documento("rogito", "atto di vendita");
      if (elenco.permessi.importi && (u.rogito == null || u.rogito <= 0 || saldo == null)) azioni.push("Verifica prezzo e incassi al rogito");
      if (saldo != null && saldo > 0) azioni.push("Controlla saldo da incassare");
    }
    if (saldo != null && saldo < 0) azioni.push("Versamenti e permute superiori al prezzo");
    const rogito = u.stato === "compromesso" && u.rogitoPrevisto ? giorniTra(oggi,u.rogitoPrevisto) : null;
    const attesa = u.stato === "prenotata" && u.dataPrenotazione ? giorniTra(u.dataPrenotazione,oggi) : null;
    const priorita = rogito != null && rogito <= 0 ? 0
      : u.stato === "rogitata" && saldo != null && saldo > 0 ? 1
      : rogito != null && rogito <= 14 ? 2 : attesa != null && attesa >= 30 ? 3 : 4;
    return { priorita, giorni: rogito ?? -(attesa ?? 0), id: u.orderId, nome: [u.edificio, u.sigla].filter(Boolean).join(" · "), stato: u.stato, azioni, saldo };
  });
}
