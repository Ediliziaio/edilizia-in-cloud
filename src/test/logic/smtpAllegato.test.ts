// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { smtpSend } from "../../../supabase/functions/_shared/imapSmtpClient";

const cfg = {host:"smtp.example.invalid", port:465, secure:true, username:"test", password:"fixture"};
const file = Buffer.alloc(213891, 17).toString("base64");
const msg = {from:"a@example.invalid",to:["b@example.invalid"],subject:"Ordine",bodyHtml:"<p>È pronto</p>".repeat(600),
  attachments:[{filename:"ordine.pdf",mimeType:"application/pdf",contentBase64:file}]};

function server(max:number, finale="250 OK", quit=false) {
  const risposte=["220 OK","250 OK","334 user","334 pass","235 OK","250 OK","250 OK","354 OK"];
  const chunks:Buffer[]=[];
  const close=vi.fn();
  const ricevuto=()=>Buffer.concat(chunks).toString();
  vi.stubGlobal("Deno",{connectTls:async()=>({close,
    async write(bytes:Uint8Array){
      if(quit && Buffer.from(bytes).toString().startsWith("QUIT"))throw Error("closed");
      const n=Math.min(max,bytes.length);
      chunks.push(Buffer.from(bytes.subarray(0,n)));
      return n;
    },
    async read(buf:Uint8Array) {
      const line=risposte.shift() ?? (ricevuto().endsWith("\r\n.\r\n")?finale:null);
      if(!line) throw Error("smtp_timeout");
      const b=Buffer.from(line+"\r\n");buf.set(b);return b.length;
    }
  })});
  return {close,ricevuto};
}
afterEach(()=>vi.unstubAllGlobals());
it.each([17,4096,16384,500000])("invia il PDF completo anche con scritture da %i byte",async max=>{
 const s=server(max);
 await smtpSend(cfg,msg);
 const wire=s.ricevuto();
 expect(wire.replace(/\r\n/g,"")).toContain(file);
 expect(wire.match(/\r\n\.\r\n/g)).toHaveLength(1);
 expect(s.close).toHaveBeenCalledOnce();
});
it("non riprova dopo la conferma se il server chiude prima di QUIT",async()=>{
 server(16384,"250 OK",true);
 await expect(smtpSend(cfg,msg)).resolves.toHaveProperty("messageId");
});
it("interrompe una scrittura senza progresso",async()=>{
 const s=server(0);
 await expect(smtpSend(cfg,msg)).rejects.toThrow("mail_write_stalled");
 expect(s.close).toHaveBeenCalledOnce();
});
it("distingue la conferma mancante dal rifiuto esplicito",async()=>{
 server(16384,"");await expect(smtpSend(cfg,msg)).rejects.toThrow("smtp_acceptance_unknown");
 server(16384,"550 rejected");await expect(smtpSend(cfg,msg)).rejects.toThrow("smtp_unexpected");
});
