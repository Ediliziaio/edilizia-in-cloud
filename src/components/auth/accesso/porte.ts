/**
 * Le porte d'ingresso: chi entra e cosa legge sul pannello accanto al modulo. Le icone che girano nella scena stanno
 * in `ScenaAccesso.tsx`, che si scarica dopo: qui solo testo, perché questo file arriva insieme al modulo.
 */
export type Porta = "azienda" | "lavori" | "clienti" | "commercialista" | "produttore" | "partner" | "admin";

export const PORTE: Record<Porta, { titolo: string; testo: string }> = {
  azienda: {
    titolo: "Dal preventivo al saldo, in un posto solo",
    testo: "Commesse, squadre, materiali, SAL e fatture: ufficio e cantiere lavorano sugli stessi dati.",
  },
  lavori: {
    titolo: "Il cantiere sul telefono",
    testo: "Timbri, compili il rapportino, mandi le foto e vedi dove lavori domani.",
  },
  clienti: {
    titolo: "Segui i tuoi lavori",
    testo: "Avanzamento, documenti, appuntamenti e pagamenti, aggiornati dall'impresa che lavora per te.",
  },
  commercialista: {
    titolo: "Le imprese che segui, tutte da qui",
    testo: "Fatture, prima nota, tesoreria e scadenze di ogni cliente, senza chiederle per email.",
  },
  produttore: {
    titolo: "La tua rete di rivenditori",
    testo: "Rivenditori, marchio e fatturazione, nello stesso posto.",
  },
  partner: {
    titolo: "I clienti che porti, le commissioni che maturi",
    testo: "Link, clienti attivati, commissioni e pagamenti della tua area partner.",
  },
  admin: {
    titolo: "Pannello di controllo",
    testo: "Riservato a chi amministra la piattaforma.",
  },
};
