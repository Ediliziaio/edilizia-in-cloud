export type BookingCustomField={key:string;label:string;type:'text'|'select'|'textarea';required:boolean;options?:string[]};
export type BookingSettings={version:1;published:boolean;capacity:number;site_slug?:string;sede_slug?:string;max_advance_days:number;cancel_notice_minutes:number;reschedule_notice_minutes:number;assignment_strategy:'round_robin'|'priority'|'first_available'|'least_loaded'|'specific'|'manual';external_busy_policy:'strict'|'cached'|'internal';busy_max_age_seconds:number;control_calendars:{connection_id:string;calendar_id:string}[];branding:{title?:string;description?:string;logo_url?:string;primary_color?:string;hero_image_url?:string;thank_you?:string};form_fields:BookingCustomField[];privacy:{required:boolean;text:string;url?:string;version:string};attribution_enabled:boolean;allow_site_change?:boolean;reminders?:number[]};
export const DEFAULT_BOOKING_SETTINGS:BookingSettings={version:1,published:false,capacity:1,max_advance_days:60,cancel_notice_minutes:120,reschedule_notice_minutes:120,assignment_strategy:'round_robin',external_busy_policy:'strict',busy_max_age_seconds:120,control_calendars:[],branding:{},form_fields:[],privacy:{required:true,text:'',version:'1'},attribution_enabled:false,allow_site_change:false,reminders:[1440,120]};
export function bookingRequestKey(slug:string,date:string,time:string,storage?:Pick<Storage,'getItem'|'setItem'>|null):string {
 const key=`eic:booking-request:${slug}:${date}:${time}`;try{storage=storage===undefined&&typeof window!=='undefined'?window.sessionStorage:storage;const existing=storage?.getItem(key);if(existing&&/^[a-f0-9-]{36}$/i.test(existing))return existing;}catch{/* Storage may be disabled in an embedded page. */}
 const value=crypto.randomUUID();try{storage?.setItem(key,value);}catch{/* Caller also retains this key across retries. */}return value;
}
export function forgetBookingRequestKey(slug:string,date:string,time:string,storage?:Pick<Storage,'removeItem'>|null):void {
 try{storage=storage===undefined&&typeof window!=='undefined'?window.sessionStorage:storage;storage?.removeItem(`eic:booking-request:${slug}:${date}:${time}`);}catch{/* The page also clears its in-memory retry key. */}
}
export function bookingAttribution(params:URLSearchParams,consented:boolean,landing:string,referrer:string):Record<string,string|boolean>{
 if(!consented)return {};const value:Record<string,string|boolean>={consent:true};for(const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','gclid','fbclid','campaign_id','adset_id','ad_id']){const field=params.get(key)?.trim();if(field){if(key==='fbclid'){if(field.length<=500)value.fbclid=field;}else value[({campaign_id:"meta_campaign_id",adset_id:"meta_adset_id",ad_id:"meta_ad_id"} as Record<string,string>)[key]??key]=field.slice(0,200);}}
 for(const [key,raw] of [['landing_url',landing],['referrer',referrer]]){try{const url=new URL(raw);if(['http:','https:'].includes(url.protocol))value[key]=`${url.origin}${url.pathname}`.slice(0,500);}catch{/* No source URL. */}}
 return value;
}
export function validateBookingCustomFields(fields:BookingCustomField[],values:Record<string,string>):boolean{return fields.every(field=>(!field.required||!!values[field.key]?.trim())&&(field.type!=='select'||!values[field.key]||(field.options??[]).includes(values[field.key])));}
export function calendarCivilInstant(date:string,time:string,timezone:string):Date|null {
 const base=Date.parse(`${date}T${time}:00Z`);if(!Number.isFinite(base))return null;let candidate=base;
 let fmt:Intl.DateTimeFormat;try{fmt=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});}catch{return null;}
 for(let i=0;i<4;i++){const parts=fmt.formatToParts(new Date(candidate));const get=(type:string)=>parts.find(p=>p.type===type)?.value;const actual=`${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:00Z`;const delta=base-Date.parse(actual);if(!delta)return new Date(candidate);candidate+=delta;}return null;
}

/** Prefer PostgreSQL's disambiguated instant; legacy endpoints keep civil fallback. */
export function authoritativeBookingInstant(startAt:string|null|undefined,date:string,time:string,timezone:string):Date|null {
 if(startAt!==undefined){if(typeof startAt!=='string')return null;const result=new Date(startAt);return Number.isFinite(result.getTime())?result:null;}
 return calendarCivilInstant(date,time,timezone);
}
export function validBookingFieldConfiguration(fields:BookingCustomField[]):boolean {
 return fields.every(field=>field.type!=='select'||Array.isArray(field.options)&&field.options.length>=1&&field.options.length<=50&&field.options.every(option=>typeof option==='string'&&option.trim().length>=1&&option.length<=2000));
}

/** Provider-owned receipts/meeting URLs do not queue another outbox version. */
export function bookingEditQueuesOutbox(original:Record<string,unknown>,update:Record<string,unknown>):boolean {
 const keys=['calendar_id','assigned_to','booking_reserved_user_id','appointment_date','appointment_time','appointment_end_time','title','description','formatted_address','address_line','address_city','address_postal_code','address_province','address_country','address_notes','lat','lng','place_id','appointment_type','contact_id','opportunity_id','order_id','meeting_provider'];
 const value=(key:string,x:unknown)=>{if(key==='appointment_time'||key==='appointment_end_time'){if(x==null)return null;const [hours,minutes,seconds='0']=String(x).split(':');return Number(hours)*3600+Number(minutes)*60+Number(seconds);}return x??null;};
 const cancelled=(x:unknown)=>['annullato','cancellato','cancelled','disdetto'].includes(String(x??''));
 return keys.some(key=>key in update&&value(key,update[key])!==value(key,original[key]))||('status'in update&&cancelled(update.status)!==cancelled(original.status));
}
