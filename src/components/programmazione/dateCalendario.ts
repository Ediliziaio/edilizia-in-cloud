export function inizioMese(g:string,delta=0){
  const d=new Date(g.slice(0,7)+"-01T12:00:00Z");
  d.setUTCMonth(d.getUTCMonth()+delta);
  return d.toISOString().slice(0,10);
}
