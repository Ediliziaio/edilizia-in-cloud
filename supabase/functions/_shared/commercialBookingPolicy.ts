const encoder=new TextEncoder();
const hex=(bytes:ArrayBuffer)=>[...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
export const bookingHash=async(value:string)=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(value)));
function canonical(value:any):any{if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));return value;}
export const bookingRequestDigest=(value:unknown)=>bookingHash(JSON.stringify(canonical(value)));
export function bookingOrigin(){return 'https://app.ediliziaincloud.com';}
export function bookingSlug(value:string){return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,72);}
async function sign(secret:string,text:string){const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',key,encoder.encode(text)));}
export async function bookingNonce(secret:string,calendar:string,ip:string,now=Date.now()){const body=[calendar,await bookingHash(ip),String(now),crypto.randomUUID()].join(':');return `${btoa(body)}.${await sign(secret,body)}`;}
export async function verifyBookingNonce(secret:string,token:unknown,calendar:string,ip:string,now=Date.now()){
 if(typeof token!=='string'||token.length>600)return false;const parts=token.split('.');if(parts.length!==2)return false;let body:string;try{body=atob(parts[0]);}catch{return false;}
 const [id,owner,stamp]=body.split(':');const at=Number(stamp);if(id!==calendar||owner!==await bookingHash(ip)||!Number.isFinite(at)||at>now||now-at>900000)return false;
 const expected=await sign(secret,body);if(expected.length!==parts[1].length)return false;let diff=0;for(let i=0;i<expected.length;i++)diff|=expected.charCodeAt(i)^parts[1].charCodeAt(i);return diff===0;
}
export function publicBookingSettings(settings:any){return {version:1,published:settings.published===true,capacity:settings.capacity,max_advance_days:settings.max_advance_days,cancel_notice_minutes:settings.cancel_notice_minutes,reschedule_notice_minutes:settings.reschedule_notice_minutes,assignment_strategy:settings.assignment_strategy,allow_site_change:settings.allow_site_change===true,branding:Object.fromEntries(['title','description','logo_url','primary_color','hero_image_url','thank_you'].filter(k=>typeof settings.branding?.[k]==='string').map(k=>[k,settings.branding[k]])),privacy:{required:settings.privacy?.required===true,text:settings.privacy?.text,url:settings.privacy?.url,version:settings.privacy?.version},form_fields:(settings.form_fields??[]).map((f:any)=>({key:f.key,label:f.label,type:f.type,required:f.required===true,options:f.options})),attribution_enabled:settings.attribution_enabled===true};}
export function bookingCustomer(body:any){const first_name=String(body.first_name??'').trim().slice(0,80),last_name=String(body.last_name??'').trim().slice(0,80),email=String(body.email??'').trim().toLowerCase().slice(0,160),phone=String(body.phone??'').replace(/[^0-9]/g,'');if(!first_name||(!email&&!phone)||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))||(phone&&!/^[0-9]{8,15}$/.test(phone)))throw new Error('Inserisci recapiti validi');return {first_name,last_name,email,phone,notes:String(body.notes??'').trim().slice(0,2000)};}
export function bookingAttribution(value:any,enabled:boolean){if(!enabled||value?.consent!==true)return {};const out:Record<string,string|boolean>={consent:true};for(const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','meta_campaign_id','meta_adset_id','meta_ad_id','fbclid','fbc','fbp','gclid','wbraid','gbraid','landing_url','referrer'])if(typeof value[key]==='string')out[key]=value[key].slice(0,500);for(const [alias,key] of [['campaign_id','meta_campaign_id'],['adset_id','meta_adset_id'],['ad_id','meta_ad_id'],['landing_page','landing_url']])if(typeof value[alias]==='string'&&!out[key])out[key]=value[alias].slice(0,500);return out;}
/** Enrich only after computing the request digest. A retry retains the first stored fbc. */
export function bookingAttributionForStorage(attribution:Record<string,string|boolean>,observedAt=Date.now()):Record<string,string|boolean>{
 if(attribution.consent!==true)return {};
 if(typeof attribution.fbclid==='string'&&attribution.fbclid&&!attribution.fbc)return {...attribution,fbc:`fb.1.${Math.trunc(observedAt)}.${attribution.fbclid}`};
 return attribution;
}
