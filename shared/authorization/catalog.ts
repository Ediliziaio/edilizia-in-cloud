import data from "./catalog-data.json";
import type { ActionDefinition } from "./types";

export const AUTHORIZATION_CATALOG_VERSION = 1;
export const AUTHORIZATION_ACTIONS: readonly ActionDefinition[] = data;
export const AUTHORIZATION_ACTION_BY_ID = new Map(
  AUTHORIZATION_ACTIONS.map((action) => [action.id, action]),
);

if (AUTHORIZATION_ACTION_BY_ID.size !== AUTHORIZATION_ACTIONS.length) {
  throw new Error(
    "Il catalogo delle autorizzazioni contiene identificativi duplicati.",
  );
}
