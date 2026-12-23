/**
 * Il dominio da quello che si scrive o si incolla davvero: «https://www.azienda.it/contatti»,
 * «www.azienda.it», «info@azienda.it» diventano «azienda.it». Prima la pagina chiedeva di scriverlo
 * senza https:// né www., e un «www.azienda.it» incollato finiva registrato così.
 */
export function pulisciDominio(scritto: string): string {
  return scritto
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/^mailto:/, "")
    .replace(/[/?#].*$/, "")
    .replace(/^.*@/, "")
    .replace(/[>,;]+$/, "")
    .replace(/:\d*$/, "")
    .replace(/\.$/, "")
    .replace(/^www\.(?=.*\.)/, "");
}

/** La stessa forma che chiede `manage-email-domain`. */
export function dominioValido(dominio: string): boolean {
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(dominio);
}

/** Le caselle PEC dei gestori: come gmail.com, il dominio non è dell'azienda. */
export function eDominioPec(dominio: string): boolean {
  return /(^|\.)(pec|legalmail|arubapec|postecert|pecimprese|casellapec)\.(it|com)$/.test(dominio) && dominio.split(".").length === 2;
}
