type Pending={id:string;content:string;source_hash:string};
type VectorRow=Omit<Pending,"content">&{embedding:number[]};

export async function indicizzaDrive(
  pending:()=>Promise<Pending[]>,
  embed:(input:string[])=>Promise<number[][]>,
  save:(rows:VectorRow[])=>Promise<number>,
){
  let processed=0;
  // Bounded work per invocation. Resume from the first still missing row.
  for(let page=0;page<10;page++){
    const queue=await pending();
    if(!queue.length)return {processed,more:false};
    const batch=queue.slice(0,32);
    const vectors=await embed(batch.map(r=>r.content));
    if(vectors.length!==batch.length)throw Error("incomplete_embeddings");
    const rows=batch.map(({id,source_hash},i)=>{
      const embedding=vectors[i];
      if(!Array.isArray(embedding)||embedding.length!==1536||!embedding.every(Number.isFinite)||!embedding.some(Boolean))throw Error("invalid_embedding");
      return {id,source_hash,embedding};
    });
    const saved=await save(rows);
    processed+=saved;
    if(saved===0)break;
    if(queue.length<=32 && saved===rows.length)return {processed,more:false};
  }
  return {processed,more:(await pending()).length>0};
}
