import {expect,it} from "vitest";
import {supabaseRequestTimeout} from "@/integrations/supabase/requestTimeout";
it.each(["ddt-ai-extract","ai-ddt-analyzer","oda-leggi-documento","ai-fattura-ricevuta-ocr"])("il browser aspetta la rilettura server di %s senza interromperla a60secondi",nome=>{
 expect(supabaseRequestTimeout(`https://example.test/functions/v1/${nome}`,"POST")).toBe(155000);
});
it("lo smart importer attende classificazione+lettura e i job asincroni restano rapidi",()=>{
 expect(supabaseRequestTimeout("https://example.test/functions/v1/ai-document-analyzer","POST")).toBe(240000);
 expect(supabaseRequestTimeout("https://example.test/functions/v1/ddt-documenti-processa","POST")).toBe(60000);
 expect(supabaseRequestTimeout("https://example.test/rest/v1/orders","GET")).toBe(25000);
});
