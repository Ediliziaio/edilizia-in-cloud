import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { leggiProntezzaOperativa } from "@/lib/operations/readReadiness";
import { fontiNonVerificate, giornoOperativoValido, UUID_OPERATIVO, valutaProntezza, type ProntezzaCommessa } from "@/lib/operations/readiness";
export interface ProntezzaScope { companyId:string|null; giorno:string; orderIds:string[]; enabled?:boolean; revisionKey?:string|number }
export function useProntezzaOperativa({companyId,giorno,orderIds,enabled=true,revisionKey}:ProntezzaScope){
  const auth=useAuth(),permissions=usePermissions();
  const ids=[...new Set(orderIds)].sort();
  const identityPending=!auth.user?.id||!companyId||permissions.isLoading;
  const valid=!!companyId&&UUID_OPERATIVO.test(companyId)&&giornoOperativoValido(giorno)&&ids.every(id=>UUID_OPERATIVO.test(id));
  const sameCompany=auth.effectiveCompany?.id===companyId;
  const allowed=!!permissions.canViewOrders&&sameCompany;
  const queryKey=["operations-readiness",companyId,auth.user?.id,auth.viewAsUserId,auth.viewAsRole,auth.role,JSON.stringify(permissions),giorno,ids,revisionKey];
  const scopeKey=JSON.stringify(queryKey);
  const query=useQuery({queryKey,
    enabled:enabled&&valid&&!identityPending&&!permissions.loadError&&allowed,
    queryFn:({signal})=>leggiProntezzaOperativa({companyId:companyId!,giorno,orderIds:ids,signal,permessi:{programma:allowed,risorse:!!permissions.canViewOperai&&!!permissions.canEditOrders&&!permissions.solaLettura,mezzi:!!permissions.canViewMezzi,materiali:!!(permissions.isAdmin||permissions.canManagePurchasing)}}),
    staleTime:0,gcTime:0,retry:false,refetchInterval:60_000,refetchIntervalInBackground:false,refetchOnMount:"always",refetchOnWindowFocus:"always",refetchOnReconnect:"always",
  });
  const state=identityPending||query.isFetching?"loading":!allowed?"denied":permissions.loadError||query.isError||!valid?"error":"unknown";
  const readAt=query.data?.evaluatedAt?Date.parse(query.data.evaluatedAt):NaN;
  const [clock,setClock]=useState(()=>Date.now());
  useEffect(()=>{
    const refresh=setTimeout(()=>setClock(Date.now()),0);
    const expiry=Number.isFinite(readAt)?setTimeout(()=>setClock(Date.now()),Math.max(0,readAt+120001-Date.now())):null;
    return()=>{clearTimeout(refresh);if(expiry!==null)clearTimeout(expiry);};
  },[readAt]);
  useEffect(()=>{
    if(!query.isFetching)return;
    // A very slow request must not expose an expired snapshot for even its first render.
    const deadline=setTimeout(()=>setClock(Date.now()),120001);
    return()=>clearTimeout(deadline);
  },[query.isFetching,scopeKey]);
  const freshRead=Number.isFinite(readAt)&&readAt<=clock+5000&&clock-readAt<=120_000;
  const confirmed=freshRead&&enabled&&allowed&&valid&&!identityPending&&!permissions.loadError&&!query.isError&&!query.isFetching&&!!query.data;
  const byOrder:Record<string,ProntezzaCommessa>=confirmed?Object.fromEntries(ids.map(id=>[id,query.data!.byOrder[id]?valutaProntezza(query.data!.byOrder[id],clock):valutaProntezza({companyId:companyId!,orderId:id,giorno,evaluatedAt:null,fonti:fontiNonVerificate(),motivi:[]},clock)]))
    :Object.fromEntries(ids.map(id=>[id,valutaProntezza({companyId:companyId??"",orderId:id,giorno,evaluatedAt:null,fonti:fontiNonVerificate(state),motivi:[]},clock)]));
  return {byOrder,programmaConfermato:confirmed?query.data!.programmaConfermato:null,orderIdsConfermati:confirmed?query.data!.orderIdsConfermati:[],ordiniConfermati:confirmed?query.data!.ordiniConfermati:{},isPending:enabled&&(identityPending||query.isFetching),error:permissions.loadError??query.error,refetch:async()=>{if(enabled&&allowed&&valid&&!identityPending&&!permissions.loadError&&!query.isFetching)return query.refetch();}};
}
