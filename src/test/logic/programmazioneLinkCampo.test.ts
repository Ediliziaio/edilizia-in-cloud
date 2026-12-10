import {describe,it,expect} from "vitest";
import {agendaDaLink} from "@/lib/programmazione/linkCampo";
describe("Contesto dei link Campo",()=>{
 it.each([["cantieri=assegnati",{vista:"assegnati"}],["programma=2026-12-03",{vista:"domani",giorno:"2026-12-03"}],["programma=2026-12-02",{vista:"oggi",giorno:"2026-12-02"}],["programma=2026-12-14",{vista:"prossimi",giorno:"2026-12-14"}],["programma=2026-12-01",{vista:"assegnati",giorno:"2026-12-01"}],["programma=2026-02-30",{vista:"oggi"}],["programma=2099-01-01",{vista:"oggi"}],["cantieri=superadmin&company_id=altra",{vista:"oggi"}]])("interpreta %s senza autorizzazioni implicite",(query,expected)=>expect(agendaDaLink(new URLSearchParams(query),"2026-12-02")).toEqual(expected));
 it("non somma un filtro generico a una data esplicita incoerente",()=>expect(agendaDaLink(new URLSearchParams("cantieri=assegnati&programma=2026-12-03"),"2026-12-02")).toEqual({vista:"assegnati"}));
 it("mantiene date civili al cambio dell'ora",()=>expect(agendaDaLink(new URLSearchParams("programma=2026-03-29"),"2026-03-28")).toEqual({vista:"domani",giorno:"2026-03-29"}));
});
