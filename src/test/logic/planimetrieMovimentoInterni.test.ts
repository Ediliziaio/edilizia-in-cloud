import { expect, it } from "vitest";
import { BoxGeometry, Group, Mesh } from "three";
import { movimentoInterni } from "@/components/planimetrie/tred/movimentoInterni";
import type { PiantaPer3D } from "@/lib/planimetrie/tred";

function stanza() {
  const gruppo = new Group();
  const anta = new Mesh(new BoxGeometry(.825,2,.04).translate(2,1,0));
  anta.userData.id="ante-porta:p";
  const maniglia = new Mesh();
  maniglia.userData.id="ferramenta-porta:p";
  const tenda = new Mesh(new BoxGeometry(1,2,.02).translate(1,1,3));
  tenda.userData = { materiale:"lino_tenda", riferimento:"t" };
  gruppo.add(anta,maniglia,tenda);
  const pianta: PiantaPer3D = {
    muri:[{id:"m",a:{x:0,y:0},b:{x:400,y:0},spessore:10,altezza:270,stato:"esistente"}],
    aperture:[{id:"p",tipo:"porta",muroId:"m",larghezza:90,posizione:200,altezza:210,davanzale:0,stato:"esistente",latoApertura:"destra"}],
    locali:[{id:"c",nome:"Camera",destinazione:"camera",altezza:270,contorno:[{x:0,y:5},{x:400,y:5},{x:400,y:400},{x:0,y:400}]}],
    elementi:[{id:"t",tipo:"tenda",rotazione:0,centro:{x:100,y:300},localeId:"c"}],
  };
  return {pianta, gruppo, anta, maniglia, tenda};
}
it("ruota ferramenta e anta attorno alla cerniera, lascia fermo il binario e torna alla posa originale",()=>{
  const {pianta,gruppo,anta,maniglia,tenda}=stanza();
  const posa=movimentoInterni(gruppo,pianta,"c","fatto")!;
  const pos=tenda.geometry.getAttribute("position");
  const prima=pos.array.slice();
  posa(.5);
  expect(anta.rotation.y).toBeLessThan(0);
  expect(maniglia.matrix.equals(anta.matrix)).toBe(true);
  expect(pos.array).not.toEqual(prima);
  for(let i=0;i<pos.count;i++) if(pos.getY(i)===2) expect(pos.getZ(i)).toBe(prima[3*i+2]);
  posa(0);
  expect(pos.array).toEqual(prima);
  expect(anta.position.length()).toBeCloseTo(0);
});
it.each(["ostacolo","scorrevole","doppia","incerta"])("non muove porte incompatibili · %s",caso=>{
  const {pianta,gruppo,anta}=stanza();
  if(caso==="ostacolo"){
    const mobile=new Mesh(new BoxGeometry(.2,1,.2).translate(2,.5,.3));
    mobile.userData.id="elemento:mobile";
    gruppo.add(mobile);
  } else if(caso==="scorrevole") pianta.aperture[0].scorrevole=true;
  else if(caso==="doppia") pianta.aperture[0].ante=2;
  else delete pianta.aperture[0].latoApertura;
  movimentoInterni(gruppo,pianta,"c","fatto")!(1);
  expect(anta.rotation.y).toBe(0);
});
