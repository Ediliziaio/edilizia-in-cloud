// No environment variables or hosted connection: only the local database lab is reachable.
const vietato=()=>{throw new Error('Collaudo isolato: collegamenti esterni disattivati');};
export const supabase={from:vietato,rpc:async(fn:string,args:Record<string,unknown>)=>{
 const response=await fetch('/__conversazioni/rpc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({fn,args})});return response.json();
},functions:{invoke:vietato},auth:{getSession:vietato},storage:{from:vietato},channel:vietato};
