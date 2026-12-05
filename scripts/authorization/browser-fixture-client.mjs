import { join } from "node:path";

/** Synthetic Auth token, real production projection functions. Keep the same
 * ordering and Request semantics as integrations/supabase/client.ts. */
export function browserFixtureClient(root, token) {
  return `import{createClient}from'@supabase/supabase-js';
import{protectedOrderUrl}from${JSON.stringify(join(root, "src/lib/orders/protectedOrderRequests.ts"))};
import{protectedPhaseUrl}from${JSON.stringify(join(root, "src/lib/orders/protectedPhaseRequests.ts"))};
import{protectedSalUrl}from${JSON.stringify(join(root, "src/lib/orders/protectedSalRequests.ts"))};
import{protectedBankUrl}from${JSON.stringify(join(root, "src/lib/finance/protectedBankRequests.ts"))};
import{protectedOrderMoneyUrl}from${JSON.stringify(join(root, "src/lib/orders/protectedOrderMoneyRequests.ts"))};
import{letturaSenzaPrezzi,urlSenzaPrezzi}from${JSON.stringify(join(root, "src/lib/acquisti/letturaSenzaPrezzi.ts"))};
const token=${JSON.stringify(token)};
function projectedFetch(original,init){
 const method=init?.method??(original instanceof Request?original.method:'GET');
 const url=typeof original==='string'?original:original instanceof URL?original.toString():original.url;
 const projected=protectedBankUrl(protectedSalUrl(protectedPhaseUrl(protectedOrderUrl(url),method),method),method);
 const moneyProjected=protectedOrderMoneyUrl(projected,method);
 const compatible=letturaSenzaPrezzi()?urlSenzaPrezzi(moneyProjected,init?.method):moneyProjected;
 return fetch(original instanceof Request?new Request(compatible,original):compatible,init);
}
export const supabase=createClient(window.location.origin,token,{global:{fetch:projectedFetch},accessToken:async()=>token,auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});`;
}
