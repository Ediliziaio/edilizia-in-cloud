import {readFileSync} from "node:fs";
import ts from "typescript";
import {expect, it, vi} from "vitest";

const code=ts.transpileModule(readFileSync("supabase/functions/reset-customer-password/index.ts","utf8"),
  {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;

function localReset(ok:boolean,email="person@example.invalid") {
  let handler!:(request:Request)=>Promise<Response>;
  const events:string[]=[];
  const updateUserById=vi.fn(async()=>({error:null}));
  const sendEmailUnified=vi.fn(async()=>({ok}));
  const db={
    auth:{getUser:async()=>({data:{user:{id:"actor"}}}),admin:{updateUserById}},
    from:()=>({
      insert:async(row:{action:string})=>events.push(row.action),
      select:()=>({eq:(_:string,id:string)=>({
        data:[{role:id==="actor"?"super_admin":"staff"}],
        single:async()=>({data:{id,email,company_id:"demo"}}),
      })}),
    }),
  };
  const shared={
    createClient:()=>db,conMetriche:(_:string,fn:typeof handler)=>fn,
    getBrandingForCompany:async()=>({}),sendEmailUnified,
    generateSecurePassword:()=>"fake-only",clienteSenzaAccesso:async()=>false,
    emailCredenziali:()=>({}),jsonResponse:(value:unknown)=>Response.json(value),
  };
  new Function("require","exports","Deno",code)(()=>shared,{},{
    serve:(fn:typeof handler)=>{handler=fn;},env:{get:()=>"stub"},
  });
  const run=()=>handler(new Request("https://example.invalid",{method:"POST",headers:{authorization:"Bearer stub"},body:JSON.stringify({userId:"target"})}));
  return {run,events,updateUserById,sendEmailUnified};
}
it.each([true,false])("reset con servizio email simulato, accettazione %s",async ok=>{
  const mock=localReset(ok);
  const response=await (await mock.run()).json();
  expect(response).toMatchObject({success:true,emailStatus:"pending"});
  expect(JSON.stringify(response)).not.toContain("fake-only");
  await vi.waitFor(()=>expect(mock.events).toContain(ok?"reset_email_accepted":"reset_email_failed"));
  expect(mock.updateUserById).toHaveBeenCalledOnce();
  expect(mock.sendEmailUnified).toHaveBeenCalledOnce();
});
it("non modifica l'account senza un recapito",async()=>{
  const mock=localReset(false,"");
  expect((await mock.run()).status).toBe(400);
  expect(mock.updateUserById).not.toHaveBeenCalled();
  expect(mock.sendEmailUnified).not.toHaveBeenCalled();
});
