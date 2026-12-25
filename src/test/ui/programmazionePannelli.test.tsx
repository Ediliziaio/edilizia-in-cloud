import { act,renderHook } from "@testing-library/react";
import { expect,it } from "vitest";
import { usePannelli } from "@/components/programmazione/usePannelli";

it("non trasferisce le preferenze fra aziende, utenti e dispositivi",()=>{
  const chiave="test.pannelli.A.1.desktop";
  localStorage.removeItem(chiave);
  const {result,rerender,unmount}=renderHook(({key,mobile})=>usePannelli(key,mobile),{initialProps:{key:chiave,mobile:false}});
  expect(result.current[0]).toEqual({date:true,risorse:true});
  act(()=>result.current[1]({date:false,risorse:false}));
  for(const key of ["test.pannelli.B.1.desktop","test.pannelli.A.2.desktop"]) {
    rerender({key,mobile:false});
    expect(result.current[0]).toEqual({date:true,risorse:true});
  }
  rerender({key:"test.pannelli.A.1.telefono",mobile:true});
  expect(result.current[0]).toEqual({date:false,risorse:false});
  rerender({key:chiave,mobile:false});
  expect(result.current[0]).toEqual({date:false,risorse:false});
  unmount();
  localStorage.removeItem(chiave);
});
