/** Richiede solo i riepiloghi, in ordine stabile anche a parità di data. */
export async function pagineArchivio<T>(leggi:(da:number,a:number)=>PromiseLike<{data:T[]|null;error:unknown}>) {
  const righe:T[]=[];
  for (;;) {
    const {data,error}=await leggi(righe.length,righe.length+199);
    if(error) throw error;
    if(!data?.length) return righe;
    righe.push(...data);
    if(data.length<200) return righe;
  }
}
