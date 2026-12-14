import { expect, it } from "vitest";
import { verificaInvioEmail } from "@/lib/email/esitoInvio";

it.each(["smtp_timeout","mail_write_timeout","mail_write_stalled","smtp_connection_closed",
  "smtp_acceptance_unknown","smtp_rcpt_rejected: indirizzo privato","smtp_unexpected: 535 password privata",
  "max_attempts_exceeded","Fonte email non autorizzata","oauth_connection_id missing","internal_error"])(
  "mostra il motivo sicuro anche con risposta HTTP non riuscita %s", async error=>{
    const risposta = {message:"Edge Function returned a non-2xx status code", context:{json:async()=>({error})}};
    const e=await verificaInvioEmail(null,risposta).catch(e=>e);
    expect(e).toBeInstanceOf(Error);
    expect(e.message).not.toMatch(/Edge Function|privat|internal_error/);
    if(error==="smtp_timeout") expect(e.message).toMatch(/connessione/);
    if(error==="max_attempts_exceeded") expect(e.message).toMatch(/Tre tentativi/);
  });
it.each([null, {}, {ok:false}, {commercial_delivery_unknown:true,error:"smtp_timeout"}])("non conferma esiti ambigui %j",async data=>{
 await expect(verificaInvioEmail(data,null)).rejects.toThrow("verificare");
});
it("accetta un esito confermato",async()=>{await expect(verificaInvioEmail({ok:true},null)).resolves.toBeUndefined()});
