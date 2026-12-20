import { expect,it } from "vitest";
import { creaDisegnoTetto,disponiModuliAutomaticamente } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { svgVistaTetto } from "../../../supabase/functions/_shared/fvRenderCommerciale";
const casi=(["due_falde","singola","elle"] as const).flatMap(tipo=>[0,1,2,3].flatMap(lato=>(["antracite","tegole"] as const).map(copertura=>({tipo,lato,copertura}))));
it.each(casi)("vista illustrativa $tipo, lato $lato, $copertura",({tipo,lato,copertura})=>{
  const piano=disponiModuliAutomaticamente(creaDisegnoTetto(tipo),16),prima=JSON.stringify(piano);
  const svg=svgVistaTetto(piano,lato,copertura),doc=new DOMParser().parseFromString(svg,"image/svg+xml");
  expect(doc.querySelector("parsererror")).toBeNull();
  expect(doc.querySelectorAll('polygon[fill="url(#fv-render-black)"]')).toHaveLength(piano.pannelli.length);
  expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  expect(svg).toContain("quote e pendenze da confermare");
  expect(JSON.stringify(piano)).toBe(prima);
});

it("distingue il capannone dalla casa senza spostare i moduli",()=>{
 const p=disponiModuliAutomaticamente(creaDisegnoTetto("due_falde"),12);
 const casa=svgVistaTetto(p,0,"tegole"),industria=svgVistaTetto(p,0,"lamiera",true);
 expect(casa).toContain('fill="url(#fv-glass)"');
 expect(industria).not.toContain('fill="url(#fv-glass)"');
 expect(industria).toContain('data-fv-material="lamiera"');
 const moduli=(s:string)=>s.match(/<polygon points="[^"]+" fill="url\(#fv-render-black\)"/g);
 expect(moduli(industria)).toHaveLength(12);
 expect(moduli(industria)).toEqual(moduli(casa));
});
