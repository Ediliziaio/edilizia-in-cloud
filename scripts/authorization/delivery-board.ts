/** Read-only accounting of the complete catalog. No product or database writes. */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { AUTHORIZATION_ACTIONS } from "../../shared/authorization/catalog";
import { ACTION_GROUPS, actionGroup } from "../../shared/authorization/groups";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const plan = JSON.parse(
  readFileSync(resolve(root, "docs/authorization/delivery-plan.json"), "utf8"),
) as {
  activeBlock: string;
  blocks: {
    id: string;
    order: number;
    label: string;
    groups: string[];
    deliverable: string;
  }[];
};
const registry = JSON.parse(
  readFileSync(
    resolve(root, "shared/authorization/resource-contracts.json"),
    "utf8",
  ),
) as {
  contracts: {
    id: string;
    actions: string[];
    migration: string;
    surfaces: string[];
    checks: string[];
  }[];
};
const covered = new Map(
  registry.contracts.flatMap((contract) =>
    contract.actions.map((id) => [id, contract.id] as const),
  ),
);
const groups = ACTION_GROUPS.map(([id, label]) => {
  const owners = plan.blocks.filter((block) => block.groups.includes(id));
  if (owners.length !== 1) throw Error(`Every group needs one block: ${id}`);
  const actions = AUTHORIZATION_ACTIONS.filter(
    (action) => actionGroup(action) === id,
  );
  return {
    id,
    label,
    block: owners[0].id,
    total: actions.length,
    verified: actions.filter((a) => covered.has(a.id)).length,
  };
});
const resources = [
  ...new Set(AUTHORIZATION_ACTIONS.map((action) => action.resource)),
].map((resource) => {
  const actions = AUTHORIZATION_ACTIONS.filter((a) => a.resource === resource),
    group = actionGroup(actions[0]);
  return {
    resource,
    group,
    block: groups.find((g) => g.id === group)!.block,
    total: actions.length,
    verified: actions.filter((a) => covered.has(a.id)).length,
    actions: actions.map((action) => ({
      id: action.id,
      label: action.label,
      state: covered.has(action.id) ? "verified" : "pending",
      contract: covered.get(action.id) ?? null,
    })),
  };
});
const blocks = plan.blocks.map((block) => ({
  ...block,
  total: groups
    .filter((g) => g.block === block.id)
    .reduce((n, g) => n + g.total, 0),
  verified: groups
    .filter((g) => g.block === block.id)
    .reduce((n, g) => n + g.verified, 0),
}));
const board = {
  version: 1,
  activeBlock: plan.activeBlock,
  totalActions: AUTHORIZATION_ACTIONS.length,
  totalResources: resources.length,
  verifiedActions: covered.size,
  pendingActions: AUTHORIZATION_ACTIONS.length - covered.size,
  blocks,
  groups,
  resources,
};
if (
  groups.reduce((n, g) => n + g.total, 0) !== board.totalActions ||
  blocks.reduce((n, b) => n + b.total, 0) !== board.totalActions
)
  throw Error("The board must cover every action exactly once");
const json = JSON.stringify(board, null, 2) + "\n";
const markdown = [
  "# Stato verificabile del piano permessi",
  "",
  `Catalogo: **${board.totalActions} azioni, ${board.totalResources} risorse**. Contratti certificati: **${board.verifiedActions}/${board.totalActions}**.`,
  "",
  "Generato da catalogo e registro dei contratti. «In bozza» comprende anche codice già scritto e testato ma con superfici ancora aperte.",
  "",
  "| Blocco | Azioni | Certificate |",
  "| --- | ---: | ---: |",
  ...blocks
    .filter((b) => b.total)
    .map((b) => `| ${b.order}. ${b.label} | ${b.total} | ${b.verified} |`),
  "",
  "| Area | Azioni | Certificate |",
  "| --- | ---: | ---: |",
  ...groups.map((g) => `| ${g.label} | ${g.total} | ${g.verified} |`),
  "",
  "## Risorse da chiudere",
  "",
  "| Risorsa | Azioni | Stato |",
  "| --- | ---: | --- |",
  ...resources.map(
    (r) =>
      `| ${r.resource} | ${r.total} | ${r.verified === r.total ? "Certificata" : `In bozza (${r.verified}/${r.total})`} |`,
  ),
  "",
].join("\n");
if (process.argv.includes("--check")) {
  if (
    readFileSync(
      resolve(root, "docs/authorization/delivery-board.json"),
      "utf8",
    ) !== json ||
    readFileSync(
      resolve(root, "docs/authorization/delivery-board.md"),
      "utf8",
    ) !== markdown
  )
    throw Error(
      "Delivery board is stale: run bun scripts/authorization/delivery-board.ts",
    );
} else {
  writeFileSync(resolve(root, "docs/authorization/delivery-board.json"), json);
  writeFileSync(
    resolve(root, "docs/authorization/delivery-board.md"),
    markdown,
  );
}
console.log(
  JSON.stringify({
    actions: board.totalActions,
    resources: board.totalResources,
    verified: board.verifiedActions,
    pending: board.pendingActions,
    activeBlock: board.activeBlock,
  }),
);
