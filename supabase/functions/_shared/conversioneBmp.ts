/** BMP RGB 24/32 bit non compressi → PNG, senza servizi esterni né perdita dell’originale. */
export function decodificaBmp(bytes: Uint8Array): {width:number;height:number;rgb:Uint8Array} {
  const invalido = () => new Error("BMP non leggibile: convertilo in PNG o JPEG e riprova");
  if(bytes.byteLength<54 || bytes[0]!==66 || bytes[1]!==77) throw invalido();
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const offset=view.getUint32(10,true), header=view.getUint32(14,true);
  const width=view.getInt32(18,true), signedHeight=view.getInt32(22,true),height=Math.abs(signedHeight);
  const depth=view.getUint16(28,true),compression=view.getUint32(30,true);
  if(header<40 || 14+header>bytes.length || offset<14+header || width<=0 || height<=0 || width*height>16_000_000 || view.getUint16(26,true)!==1 || ![24,32].includes(depth) || compression!==0) throw invalido();
  const stride=Math.ceil(width*depth/32)*4;
  if(offset+stride*height>bytes.length) throw invalido();
  const rgb=new Uint8Array(width*height*3),step=depth/8;
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const src=offset+(signedHeight>0?height-1-y:y)*stride+x*step,dst=(y*width+x)*3;
    rgb[dst]=bytes[src+2];rgb[dst+1]=bytes[src+1];rgb[dst+2]=bytes[src];
  }
  return {width,height,rgb};
}
function chunk(tipo: string, data: Uint8Array): Uint8Array {
  const out=new Uint8Array(data.length+12),view=new DataView(out.buffer);
  view.setUint32(0,data.length);out.set(new TextEncoder().encode(tipo),4);out.set(data,8);
  let crc=0xffffffff;
  for(let i=4;i<out.length-4;i++) {crc^=out[i];for(let b=0;b<8;b++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  view.setUint32(out.length-4,(crc^0xffffffff)>>>0);return out;
}
export async function bmpInPng(bytes: Uint8Array): Promise<Uint8Array> {
  const {width,height,rgb}=decodificaBmp(bytes),scan=new Uint8Array((width*3+1)*height);
  for(let y=0;y<height;y++)scan.set(rgb.subarray(y*width*3,(y+1)*width*3),y*(width*3+1)+1);
  const header=new Uint8Array(13),v=new DataView(header.buffer);v.setUint32(0,width);v.setUint32(4,height);header[8]=8;header[9]=2;
  const compressed=new Uint8Array(await new Response(new ReadableStream<BufferSource>({ start(c) { c.enqueue(scan); c.close(); } }).pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const parts=[new Uint8Array([137,80,78,71,13,10,26,10]),chunk("IHDR",header),chunk("IDAT",compressed),chunk("IEND",new Uint8Array())];
  const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let cursor=0;for(const p of parts){out.set(p,cursor);cursor+=p.length;}return out;
}
