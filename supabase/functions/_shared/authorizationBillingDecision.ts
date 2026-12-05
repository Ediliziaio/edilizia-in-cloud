export type FiscalDocumentAction = "send" | "recover" | "export";
const actions = { send: "can_view_billing.5", recover: "can_view_billing.6", export: "can_view_billing.9" } as const;
interface CheckResponse { data: unknown; error: unknown }
type Check = (company: string, document: string, action: string) => PromiseLike<CheckResponse>;
/** NULL is the server's inherited path. Caller-provided JSON never supplies the
 * legacy decision; each endpoint obtains it from its existing native check. */
export async function fiscalDocumentAction(check: Check, company: string, document: string, action: FiscalDocumentAction, native: boolean): Promise<boolean> {
 const {data,error}=await check(company,document,actions[action]);
 return !error && (data === null ? native : data === true);
}
export async function fiscalExportAction(check:()=>PromiseLike<CheckResponse>,native:boolean):Promise<boolean>{
 const {data,error}=await check();
 return !error&&(data===null?native:data===true);
}
