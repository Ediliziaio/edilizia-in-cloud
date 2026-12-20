import { eRiferimentoNudo, linkFileRiservato } from "../../../src/lib/storage/fileRiservati";
export { eRiferimentoNudo, linkFileRiservato };
export const SCADENZA_PREDEFINITA = 300;
// Nessuna cache di URL firmati condivisa tra utenti.
export async function linkFileRiservati(urls: (string|null)[]) {
  return Promise.all(urls.map(url => linkFileRiservato(url, 300)));
}
