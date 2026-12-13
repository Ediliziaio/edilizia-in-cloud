import { useEffect,useRef } from 'react';
import { useSearchParams } from 'react-router-dom';

export function usePortfolioQuery(){
 const [params,setParams]=useSearchParams();
 const latest=useRef(params);
 useEffect(()=>{latest.current=params;},[params]);
 const update=(change:(next:URLSearchParams)=>void)=>{
  const next=new URLSearchParams(latest.current);change(next);latest.current=next;
  setParams(next,{replace:true});
 };
 const set=(key:string,value:string)=>update(next=>{if(value)next.set(key,value);else next.delete(key);});
 const clear=(keys:string[])=>update(next=>keys.forEach(key=>next.delete(key)));
 return {params,set,clear};
}
