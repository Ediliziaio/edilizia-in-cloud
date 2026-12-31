/** Articoli, movimenti e matricole: il browser li legge dalle viste `*_visibili`, che hanno le stesse righe della
 * tabella (security_invoker) ma danno il costo d'acquisto solo a chi vede i costi o gestisce gli acquisti.
 *
 * Si riscrivono le letture (GET/HEAD) e gli embed in ogni `select`, anche nel RETURNING di una scrittura.
 * Le scritture restano sulle tabelle: lì un `.select()` vuoto o con "*" va evitato, si usano colonne esplicite.
 * Migrazione 20300212090000.
 */
const TABELLE = ["warehouse_stock", "warehouse_movements", "stock_units"];
const EMBED = new RegExp(`((?:^|[,(])\\s*)(?:(\\w+):)?(${TABELLE.join("|")})((?:![\\w]+)*)\\s*\\(`, "g");

export function selectSenzaCostiMagazzino(select: string): string {
  return select.replace(EMBED, (_m, prima: string, alias: string | undefined, tabella: string, hint: string) =>
    `${prima}${alias ?? tabella}:${tabella}_visibili${hint}(`);
}

export function urlCostiMagazzino(input: string, method = "GET"): string {
  if (!input.includes("/rest/v1/") || input.includes("/rest/v1/rpc/")) return input;
  if (!TABELLE.some((t) => input.includes(t))) return input;
  const url = new URL(input);
  const tabella = url.pathname.split("/rest/v1/")[1];
  if (TABELLE.includes(tabella) && ["GET", "HEAD"].includes(method.toUpperCase())) url.pathname = `/rest/v1/${tabella}_visibili`;
  const select = url.searchParams.get("select");
  if (select) url.searchParams.set("select", selectSenzaCostiMagazzino(select));
  return url.toString();
}

/** Colonne di una matricola, per il RETURNING di una scrittura: tutte tranne il prezzo d'acquisto. */
export const COLONNE_MATRICOLA =
  "id,company_id,stock_item_id,serial_number,lotto_id,status,warehouse_id,section_id,supplier_id,purchase_ddt_ricezione_id,purchase_date," +
  "reserved_order_id,reserved_order_item_id,delivered_shipment_id,delivered_at,delivered_to_order_id,delivered_order_item_id,warranty_start_date," +
  "warranty_months,warranty_expires_at,manufacturer_warranty_code,installed_at,installed_at_location,installed_by_user_id,created_by,created_at,updated_at,notes";
