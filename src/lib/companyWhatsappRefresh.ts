import type { QueryClient } from "@tanstack/react-query";

/** An initial history read may still be in flight when a fast send succeeds.
 * Cancel that older snapshot before reloading the persisted provider record. */
export async function refreshCompanyWhatsappConversations(client: QueryClient, companyId: string) {
  const filters = [
    ...["company-openwa-threads", "company-openwa-thread-messages", "company-openwa-context-history"].map(key => ({queryKey: [key, companyId]})),
    {predicate: (q: {queryKey: readonly unknown[]}) => q.queryKey[0] === "unified_wa_locale" && q.queryKey[2] === companyId},
  ];
  await Promise.all(filters.map(async filter => {
    await client.cancelQueries(filter);
    await client.invalidateQueries(filter);
  }));
}
