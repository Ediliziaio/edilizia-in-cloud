import {it,expect,vi} from "vitest";
import {scriviRiparto} from "@/lib/orders/generali/salvaRiparto";

it.each([{data:"altra",error:null},{data:null,error:null},{data:"azienda",error:"rete"}])(
  "non invia la modifica se la sessione non corrisponde o fallisce il controllo (%j)",async esito=>{
    const rpc=vi.fn().mockResolvedValue(esito);
    await expect(scriviRiparto({rpc},"azienda","g","v",{},{terreno:"mq"})).rejects.toThrow("riallinea");
    expect(rpc.mock.calls).toEqual([["get_my_company_id"]]);
  });
it("trasmette versione e valori precedenti soltanto dopo la conferma della sessione",async()=>{
  const rpc=vi.fn().mockResolvedValueOnce({data:"azienda",error:null}).mockResolvedValueOnce({error:null});
  await scriviRiparto({rpc},"azienda","g","v",{terreno:"mq"},{terreno:"uguale"});
  expect(rpc.mock.calls[1]).toEqual(["generale_riparto_residui",{
    p_generale:"g",p_versione:"v",p_prima:{terreno:"mq"},p_criteri:{terreno:"uguale"}
  }]);
});
