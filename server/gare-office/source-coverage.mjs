export function sourceCoverage(sources,texts,run){
 return sources.map(doc=>{
  const text=texts.find(item=>item.document_id===doc.id&&item.sha256===doc.sha256);
  const structured=/\.xml$/i.test(doc.name)&&run?.snapshot?.sources?.some(item=>item.id===doc.id&&item.sha256===doc.sha256)&&run?.result?.dgue_inventory?.some(item=>item.source_id===doc.id&&item.questions>0);
  return {id:doc.id,name:doc.name,sha256:doc.sha256,version:doc.version,kind:doc.document_kind,coverage:text?.coverage||null,structured:!!structured,complete:!!structured||!!text&&text.coverage?.reader_revision===2&&text.coverage?.status==='complete'&&!text.coverage?.partial};
 });
}
