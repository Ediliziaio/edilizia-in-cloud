/** Used only by the explicit DEV copy; production keeps the original Supabase transport. */
export async function fetchCopiaLocale(input:RequestInfo|URL,init:RequestInit,supabaseUrl:string){
 const originale=new Request(input,init);const url=new URL(originale.url);
 if(url.origin!==new URL(supabaseUrl).origin||url.pathname.startsWith('/auth/'))return fetch(originale);
 if(!['127.0.0.1','localhost','[::1]'].includes(location.hostname))throw Error('La copia locale richiede localhost.');
 const locale=new URL(`/__ufficio-locale${url.pathname}${url.search}`,location.origin);
 return fetch(locale,{method:originale.method,headers:originale.headers,signal:originale.signal,
  ...(!['GET','HEAD'].includes(originale.method)?{body:await originale.arrayBuffer()}:{}),});
}
