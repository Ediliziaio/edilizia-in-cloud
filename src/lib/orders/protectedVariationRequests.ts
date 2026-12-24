/** Varianti della commessa: il browser le legge dalla vista `ordini_variazione_visibili`, che ha le
 * stesse righe della tabella (security_invoker) ma dà l'importo, i prezzi scritti nella descrizione e
 * il link di firma solo a chi ha «Venduto e importi», e le note interne solo a chi lavora nell'azienda:
 * mai al cliente del portale. Sulla tabella grezza quelle colonne non sono leggibili (GRANT per colonna):
 * un `select("*")` o un embed `ordini_variazione(*)` lì fallirebbe per tutti.
 *
 * Si riscrivono le letture (GET/HEAD) e gli embed in ogni `select`, anche nel RETURNING di una
 * scrittura. Le scritture restano sulla tabella. Bozze (`order_variation_workspaces`) e documenti
 * (`order_variation_documents`) non hanno una vista: li dà solo la funzione `variante-commessa`.
 * Migrazioni `importi_varianti_protetti` e `importi_varianti_colonne` (24/12/2026); quali varianti riceve
 * il cliente lo decide `varianti_portale_cliente`.
 */
const TABELLE = ["ordini_variazione"];
const EMBED = new RegExp(`((?:^|[,(])\\s*)(?:(\\w+):)?(${TABELLE.join("|")})((?:![\\w]+)*)\\(`, "g");

export function protectedVariationSelect(select: string): string {
  return select.replace(EMBED, (_m, prima: string, alias: string | undefined, tabella: string, hint: string) =>
    `${prima}${alias ?? tabella}:${tabella}_visibili${hint}(`);
}

export function protectedVariationUrl(input: string, method = "GET"): string {
  if (!input.includes("/rest/v1/") || input.includes("/rest/v1/rpc/")) return input;
  const url = new URL(input);
  const tabella = url.pathname.split("/rest/v1/")[1];
  if (TABELLE.includes(tabella) && ["GET", "HEAD"].includes(method.toUpperCase())) url.pathname = `/rest/v1/${tabella}_visibili`;
  const select = url.searchParams.get("select");
  if (select) url.searchParams.set("select", protectedVariationSelect(select));
  return url.toString();
}
