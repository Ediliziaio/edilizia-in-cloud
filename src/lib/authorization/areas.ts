export interface AuthorizationAreaSelection {
  mode: "all" | "selected";
  ids: string[];
}
export function authorizationAreas(
  permissions: Record<string, unknown> | null,
): AuthorizationAreaSelection {
  const ids = Array.from(
    new Set(
      Array.isArray(permissions?.visible_areas)
        ? permissions.visible_areas.filter(
            (area): area is string => typeof area === "string",
          )
        : [],
    ),
  ).sort();
  return { mode: ids.length ? "selected" : "all", ids };
}
