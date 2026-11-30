import {expect,it} from "vitest";
import {inflateSync} from "node:zlib";
import {bmpInPng,decodificaBmp} from "../../../supabase/functions/_shared/conversioneBmp";
function bmp(topDown=false,depth=24) {
 const b=new Uint8Array(54+8*2),v=new DataView(b.buffer);b[0]=66;b[1]=77;v.setUint32(10,54,true);v.setUint32(14,40,true);v.setInt32(18,2,true);v.setInt32(22,topDown?-2:2,true);v.setUint16(26,1,true);v.setUint16(28,depth,true);
 // Due righe distinte: rosso+verde e blu+bianco, con padding BMP.
 b.set([0,0,255,0,255,0,0,0],54);b.set([255,0,0,255,255,255,0,0],62);return b;
}
it("BMP bottom-up e top-down conservano colore, proporzioni e orientamento",async()=>{
 expect([...decodificaBmp(bmp()).rgb.slice(0,6)]).toEqual([0,0,255,255,255,255]);expect([...decodificaBmp(bmp(true)).rgb.slice(0,6)]).toEqual([255,0,0,0,255,0]);
 const original=bmp(),copy=original.slice(),png=await bmpInPng(original);expect([...png.slice(0,8)]).toEqual([137,80,78,71,13,10,26,10]);expect(original).toEqual(copy);
 const n=new DataView(png.buffer).getUint32(33);expect(new TextDecoder().decode(png.slice(37,41))).toBe("IDAT");
 expect([...inflateSync(png.slice(41,41+n))].slice(0,7)).toEqual([0,0,0,255,255,255,255]);
});
it.each(["compresso","enorme","troncato","offset"])("rifiuta BMP %s prima dell’allocazione",tipo=>{
 const b=bmp(),v=new DataView(b.buffer);if(tipo==="compresso")v.setUint32(30,1,true);if(tipo==="enorme")v.setInt32(18,20_000_000,true);if(tipo==="offset")v.setUint32(10,1,true);
 expect(()=>decodificaBmp(tipo==="troncato"?b.slice(0,60):b)).toThrow(/BMP non leggibile/);
});
