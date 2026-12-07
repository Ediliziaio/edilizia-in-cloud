/** Shared finite CRM transport. NULL alone selects the native path; errors and
 * malformed replies never become a retry through weaker legacy authority. */
export interface CrmReply { data: unknown; error: { code?: string; message?: string } | null }
export interface CrmClient { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<CrmReply> }
export async function crmCommand<T>(client: CrmClient, name: string, args: Record<string, unknown>, native: () => Promise<T>): Promise<T> {
  const { data, error } = await client.rpc(name, args);
  if (error) throw error;
  if (data === null) return native();
  if (typeof data !== 'object' || Array.isArray(data)) throw new Error('CRM command response unavailable');
  return data as T;
}
export const contactAssignmentField = (field: string): boolean => ['assigned_to','call_center_id','follower_id'].includes(field);
export const contactMutationName = (patch: Record<string, unknown>): string => {
  const fields = Object.keys(patch);
  if(fields.some(contactAssignmentField) && fields.some((f) => !contactAssignmentField(f))) throw new Error('CRM assignment must be a separate operation');
  return fields.some(contactAssignmentField) ? 'authorization_crm_contact_assign' : 'authorization_crm_modify';
};
