/** These views enforce row visibility and field projection in PostgreSQL.
 * Routing is for compatibility; direct requests to the base tables are denied
 * independently of this client code. Aliases keep existing result shapes intact.
 *
 * ATTENZIONE: qui si riscrivono TUTTI i metodi, non solo GET e HEAD — al
 * contrario di protectedPhaseRequests/protectedSalRequests/protectedBankRequests,
 * che prendono il metodo e mandano alla vista solo le letture. Non è una
 * dimenticanza: su queste cinque relazioni le scritture passano dalla vista
 * grazie al trigger INSTEAD OF `office_projection_write`, che controlla i
 * permessi colonna per colonna e rifiuta con un messaggio leggibile.
 *
 * Non aggiungere un controllo sul metodo per «uniformare»: dal 02/12/2026 su
 * `public.orders` le 20 colonne protette (importi, stato dei pagamenti, costo
 * della finanziaria) non sono più leggibili dalla tabella grezza — GRANT per
 * colonna, migrazione 20290801170000. Mandando le scritture alla tabella, ogni
 * `.insert(...).select()` o `.update(...).select("*")` fallirebbe per TUTTI,
 * amministratori compresi, perché il RETURNING chiede le colonne protette.
 * Lo controlla src/test/logic/protectedOrderColumns.test.ts.
 */
const relations = ["orders", "order_installments", "order_employees", "campo_rapportini", "employees"];
// Lo spazio dopo la virgola fa parte dei select scritti a mano («id, order:orders!inner(…)»):
// senza accettarlo la riscrittura saltava e la lettura finiva sulla tabella grezza, che la
// regola restrittiva nega a chi non ha importi, costi e margini (25/11/2026: i cantieri
// sparivano dall’area operaio).
const embed = new RegExp(`((?:^|[,(])\\s*)(?:(\\w+):)?(${relations.join("|")})((?:![\\w]+)*)\\(`, "g");
export function protectedOrderSelect(select: string) {
  return select.replace(embed, (_match, before: string, alias: string | undefined, relation: string, hints: string) =>
    `${before}${alias ?? relation}:${relation}_visibili${hints}(`);
}
export function protectedOrderUrl(input: string) {
  if (!input.includes("/rest/v1/") || input.includes("/rest/v1/rpc/")) return input;
  const url = new URL(input);
  const relation = url.pathname.split("/rest/v1/")[1];
  if (relations.includes(relation)) url.pathname = `/rest/v1/${relation}_visibili`;
  const select = url.searchParams.get("select");
  if (select) url.searchParams.set("select", protectedOrderSelect(select));
  return url.toString();
}
