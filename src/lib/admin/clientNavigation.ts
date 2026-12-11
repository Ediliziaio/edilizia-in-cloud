export type ClientView = "all" | "follow" | "trial";

export function clientView(params: URLSearchParams): ClientView | null {
  const status = params.get("status") || "all";
  const health = params.get("health") || "all";
  if (status === "all" && health === "all") return "all";
  if (status === "all" && health === "attenzione") return "follow";
  if (status === "trial" && health === "all") return "trial";
  return null;
}

export function changeClientView(params: URLSearchParams, view: ClientView) {
  const next = new URLSearchParams(params);
  next.delete("status"); next.delete("health");
  if (view === "trial") next.set("status", "trial");
  if (view === "follow") next.set("health", "attenzione");
  return next;
}

export function clientDetailHref(id: string, search: string) {
  const params = new URLSearchParams();
  if (search) params.set("list", search);
  return `/admin/aziende/${encodeURIComponent(id)}${params.size ? `?${params}` : ""}`;
}

export function clientListHref(search: string | null) {
  if (!search || search.length > 8000) return "/admin/aziende";
  const params = new URLSearchParams(search);
  // The destination is always the local client list, never a supplied URL.
  return `/admin/aziende?${params}`;
}
