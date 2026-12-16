import {useEffect,useState} from "react";
import {useAuth} from "@/contexts/AuthContext";
import {toast} from "sonner";
export const tones = {Blu:"bg-blue-50 text-blue-800",Verde:"bg-emerald-50 text-emerald-800",Ambra:"bg-amber-50 text-amber-900",Rosso:"bg-red-50 text-red-800"};
export type Mark={label?:string;tone?:keyof typeof tones;until?:number;follow?:boolean;last?:string};
export function useMailMarks(){
 const {user,effectiveCompany}=useAuth();
 const key=user?.id&&effectiveCompany?.id?"mail-marks:"+effectiveCompany.id+":"+user.id:"";
 const [now,tick]=useState(Date.now);
 useEffect(()=>{
   const refresh=()=>tick(Date.now());
   const timer=setInterval(refresh,30000);
   window.addEventListener("mail-marks",refresh); window.addEventListener("storage",refresh);
   return ()=>{clearInterval(timer);window.removeEventListener("mail-marks",refresh);window.removeEventListener("storage",refresh);};
 },[]);
 function read():Record<string,Mark>{
   try{return key?JSON.parse(localStorage.getItem(key)||"{}")??{}:{};}catch{return {};}
 }
 function change(id:string,mark:Mark){
   if(!key)return false;
   try{
     const all=read();
     if(!mark.label&&!mark.until)delete all[id];else all[id]=mark;
     localStorage.setItem(key,JSON.stringify(all));window.dispatchEvent(new Event("mail-marks"));return true;
   }catch{toast.error("Impossibile salvare su questo dispositivo");return false;}
 }
 return {marks:read(),change,now};
}
export function reminder(mark:Mark|undefined,last:string,now:number){
 if(!mark?.until || (mark.follow && mark.last && Date.parse(last)>Date.parse(mark.last)))return null;
 return mark.until<=now?"Da seguire":mark.follow?"In attesa":"Posticipata";
}
