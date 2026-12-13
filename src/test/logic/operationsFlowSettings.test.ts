import { describe, expect, it, vi } from "vitest";
import { saveFlowSettings } from "@/lib/automations/saveFlowSettings";
const settings={company_id:"tenant-a",updated_at:"revision-1",version:7,config_json:{settings:{preserve:true}}};
function db(data: unknown = {id:"flow"}, error: unknown = null) {
  const q: any={ update:vi.fn(()=>q),eq:vi.fn(()=>q),select:vi.fn(()=>q),maybeSingle:vi.fn(async()=>({data,error})) };
  return {from:vi.fn(()=>q),q};
}
describe("Operations settings saved under tenant and revision",()=>{
  it("keeps legacy settings without changing definition version",async()=>{
    const database=db();await saveFlowSettings(database,"flow",settings,{timezone:"Europe/Rome"});
    expect(database.q.update).toHaveBeenCalledWith({timezone:"Europe/Rome"});
    expect(database.q.eq.mock.calls).toEqual([["id","flow"],["company_id","tenant-a"],["updated_at","revision-1"]]);
  });
  it("bumps the version on first opt-in and on subsequent settings edits",async()=>{
    const database=db();const config={...settings.config_json,operations_policy:{mode:"off"}};
    await saveFlowSettings(database,"flow",settings,{config_json:config});
    expect(database.q.update).toHaveBeenCalledWith({config_json:config,version:8});
    await saveFlowSettings(database,"flow",{...settings,config_json:config},{timezone:"Europe/Rome"});
    expect(database.q.update).toHaveBeenLastCalledWith({timezone:"Europe/Rome",version:8});
  });
  it("reports zero-row CAS conflict without automatic retry",async()=>{
    const database=db(null);await expect(saveFlowSettings(database,"flow",settings,{timezone:"Europe/Rome"})).rejects.toThrow("modificato altrove");
    expect(database.q.update).toHaveBeenCalledTimes(1);
  });
  it("does not write when current company or revision is missing",async()=>{
    const database=db();await expect(saveFlowSettings(database,"flow",undefined,{})).rejects.toThrow("non disponibile");
    expect(database.from).not.toHaveBeenCalled();
  });
  it("does not claim success after a permission error",async()=>{
    const database=db(null,new Error("RLS denied"));await expect(saveFlowSettings(database,"flow",settings,{})).rejects.toThrow("RLS denied");
  });
});
