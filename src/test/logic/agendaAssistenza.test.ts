import {it,expect} from "vitest";
import {conflittoVisita,codeAgenda,istanteRoma} from "@/lib/manutenzione/agenda";
import type {TicketListItem} from "@/types/tickets";
it("usa l'ora italiana e rifiuta orari inesistenti o doppi",()=>{
 expect(istanteRoma("2027-01-01T10:00")).toBe("2027-01-01T09:00:00.000Z");
 expect(istanteRoma("2027-08-01T10:00")).toBe("2027-08-01T08:00:00.000Z");
 expect(istanteRoma("2027-03-28T02:30")).toBeNull();
 expect(istanteRoma("2027-10-31T02:30")).toBeNull();
});
it("separa interventi, arretrati e fatture senza ricontare quelle collegate",()=>{
 const r={status:"aperto",priority:"urgente",assigned_to:"tecnico",data_intervento_prevista:"2026-12-31T23:10Z"} as TicketListItem;
 const fattura={...r,status:"da_fatturare" as const};
 const c=codeAgenda([r,{...r,status:"annullato"},fattura,{...fattura,documento_fiscale_id:"doc"},{...r,assigned_to:null,data_intervento_prevista:"2026-12-28T08:00Z"}],"tecnico","2026-12-31");
 expect(c.oggi).toHaveLength(0);
 expect(c.domani).toEqual([r]);
 expect(c.miei).toEqual([r]);
 expect(c.arretrati).toEqual(c.liberi);
 expect(c.fatture).toEqual([fattura]);
});

it("avvisa se le durate si sovrappongono ma consente turni consecutivi",()=>{
 const r={id:"1",assigned_to:"a",status:"aperto",data_intervento_prevista:"2027-01-01T10:00Z",durata_ore:2} as TicketListItem;
 expect(conflittoVisita([r],"2","a","2027-01-01T11:30Z",1)).toBe(r);
 expect(conflittoVisita([r],"2","a","2027-01-01T12:00Z",1)).toBeUndefined();
 expect(conflittoVisita([r],"1","a","2027-01-01T11:30Z",1)).toBeUndefined();
});
