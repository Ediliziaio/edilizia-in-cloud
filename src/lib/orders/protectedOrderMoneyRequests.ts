/** Routing only: PostgreSQL independently protects raw and projected reads. */
let projected = false;
export function setOrderMoneyProjection(required: boolean): void { projected = required; }
const relations = ["order_items", "order_items_senza_prezzi"];
const embed = new RegExp(`((?:^|[,(])\\s*)(?:(\\w+):)?(${relations.join("|")})((?:![\\w]+)*)\\(`, "g");
export function protectedOrderMoneyUrl(input: string, method = "GET"): string {
  if (!projected || !input.includes("/rest/v1/") || input.includes("/rest/v1/rpc/") || !["GET", "HEAD"].includes(method.toUpperCase())) return input;
  const url = new URL(input), relation = url.pathname.split("/rest/v1/")[1];
  if (relations.includes(relation)) url.pathname = "/rest/v1/authorization_order_items";
  const select = url.searchParams.get("select");
  if (select) url.searchParams.set("select", select.replace(embed, (_all, before: string, alias: string | undefined, source: string, hints: string) =>
    `${before}${alias ?? source}:authorization_order_items${hints}(`));
  return url.toString();
}
