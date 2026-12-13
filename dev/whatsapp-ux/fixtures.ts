const session = { id: "demo-session", state: "connected", phone: "390000000001", profile_name: "Demo Azienda 2" };
type FixtureMessage = {id:string;session_id:string;chat_id:string;direction:string;body:string;status:string;created_at:string;media_path?:string|null;media_type?:string|null;mediaUrl?:string|null};
let messages: FixtureMessage[] = [
  { id: "m2", session_id: session.id, chat_id: "390000000002@c.us", direction: "inbound", body: "Buongiorno, possiamo fissare il sopralluogo per la ristrutturazione del bagno?", status: "received", created_at: "2026-12-03T15:40:00Z" },
  { id: "m1", session_id: session.id, chat_id: "390000000002@c.us", direction: "outbound", body: "Buongiorno! Le confermo che il preventivo è pronto. Resto a disposizione per qualsiasi chiarimento.", status: "delivered", created_at: "2026-12-03T15:30:00Z" },
  { id: "m3", session_id: session.id, chat_id: "390000000003@c.us", direction: "inbound", body: "Grazie, ho ricevuto il documento.", status: "received", created_at: "2026-12-03T14:00:00Z" },
];
export function useCompanyWhatsappLocale() { return { data: {enabled:true, suspended:false, history_allowed:true, sessions:[session]} }; }
export function usePermissions() { return new Proxy({}, {get:(_,key) => key !== "isLoading" && key !== "solaLettura"}); }
export async function companyWaInvoke(action: string, _company: string, params: Record<string, unknown> = {}) {
  if (action.startsWith("send_")) {
    await new Promise(resolve => setTimeout(resolve, 300));
    const mediaUrl = params.media_base64 ? URL.createObjectURL(new Blob([Uint8Array.from(atob(String(params.media_base64)), char => char.charCodeAt(0))], {type:String(params.media_type)})) : null;
    messages = [{media_path:mediaUrl ? "simulated-attachment" : null,media_type:mediaUrl ? String(params.media_type) : null,mediaUrl,id: crypto.randomUUID(), session_id:session.id, chat_id:String(params.to ?? "390000000002@c.us"), direction:"outbound",body:String(params.text),status:"sent",created_at:new Date().toISOString()}, ...messages];
    return {ok:true};
  }
  if (action === "media") return {url:messages.find(m=>m.id === params.message_id)?.mediaUrl ?? ""};
  if (action === "threads") return {threads: [...new Map(messages.slice().reverse().map(m=>[m.chat_id,m])).values()].sort((a,b)=>b.created_at.localeCompare(a.created_at)), next_cursor:null};
  return {messages:messages.filter(m=>m.chat_id === (params.chat_id ?? "390000000002@c.us")), next_cursor:null};
}

export function useT() { return (text: string) => text; }

export function useAuth() { return {effectiveCompany:{id:"demo",name:"Demo Azienda 2"},user:{id:"demo-user"}}; }
export const supabase = {
  from() { const q = {select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,maybeSingle:async()=>({data:null,error:null}),then:(resolve:(value:unknown)=>unknown)=>Promise.resolve({data:[],error:null}).then(resolve)}; return q; },
  functions:{invoke:async()=>({data:null,error:new Error("Gli invii esterni sono disabilitati nel collaudo grafico.")})},
};
