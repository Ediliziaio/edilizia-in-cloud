/** «Da fare adesso» dell'Operativo: quello che aspetta una decisione, in ordine di quanto ferma il lavoro. */
import type { RigaDaGuardare } from "@/components/dashboard/PezziCruscotti";

type Traduci = (testo: string, valori?: Record<string, string | number>) => string;

/** `null` = dato non letto o non accessibile: non è uno zero, e non fa una riga. */
export interface NumeriDaFare {
  approvazioni: number | null;
  consegneInRitardo: number | null;
  /** Chi è in ritardo, già scritto: «Rossi (dal 12 dic) · Bianchi (dal 15 dic)». */
  fornitori: string;
  cantieriInRitardo: number | null;
  documenti: number | null;
  assistenze: number | null;
}

export function daFareAdesso(n: NumeriDaFare, t: Traduci): RigaDaGuardare[] {
  const righe: RigaDaGuardare[] = [];
  if (n.approvazioni) {
    righe.push({
      id: "approvare", gravita: "urgente", url: "/azienda/attivita",
      titolo: t("{n} da approvare dal cantiere", { n: n.approvazioni }),
      dettaglio: t("Rapportini, correzioni di timbratura e bolle in attesa"),
    });
  }
  if (n.consegneInRitardo) {
    righe.push({
      id: "merce", gravita: "urgente", url: "/azienda/ordini-acquisto",
      titolo: t(n.consegneInRitardo === 1 ? "{n} ordine fornitore in ritardo" : "{n} ordini fornitore in ritardo", { n: n.consegneInRitardo }),
      dettaglio: n.fornitori,
    });
  }
  if (n.cantieriInRitardo) {
    righe.push({
      id: "ritardo", gravita: "attenzione", url: "/azienda/ordini",
      titolo: t(n.cantieriInRitardo === 1 ? "{n} cantiere oltre la fine lavori" : "{n} cantieri oltre la fine lavori", { n: n.cantieriInRitardo }),
      dettaglio: t("Aggiorna la fase o sposta la data"),
    });
  }
  if (n.documenti) {
    righe.push({
      id: "documenti", gravita: "attenzione", url: "/azienda/email/documenti",
      titolo: t(n.documenti === 1 ? "{n} documento dalle email da confermare" : "{n} documenti dalle email da confermare", { n: n.documenti }),
      dettaglio: t("Fatture e bolle lette dagli allegati"),
    });
  }
  if (n.assistenze) {
    righe.push({
      id: "ticket", gravita: "attenzione", url: "/azienda/assistenza",
      titolo: t(n.assistenze === 1 ? "{n} richiesta di assistenza aperta" : "{n} richieste di assistenza aperte", { n: n.assistenze }),
      dettaglio: t("Clienti in attesa di una risposta"),
    });
  }
  return righe;
}
