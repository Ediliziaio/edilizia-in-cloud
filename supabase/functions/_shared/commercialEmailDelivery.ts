/** A positive provider rejection is safe to retry; a lost POST result is not. */
export class CommercialEmailRejected extends Error {}
export function commercialEmailDeliveryUnknown(advanced:boolean,started:boolean,error:unknown):boolean {
 if(!advanced||!started||error instanceof CommercialEmailRejected)return false;
 const message=error instanceof Error?error.message:String(error);
 return !/^(?:smtp_rcpt_rejected:|smtp_unexpected:\s*[45]\d\d)/i.test(message);
}
