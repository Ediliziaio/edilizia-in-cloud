import { lazy, Suspense, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { silvioInternoAuthorization } from "@/lib/authorization/chatSilvioAccess";
import { areaAssistita } from "@/lib/silvio/controlliPagina";
import { AssistenteVisivo } from "./AssistenteVisivo";

const RisorsePagina = lazy(() => import("./RisorsePagina"));

type Props = { guide?: ReactNode; testata?: HTMLElement | null };

function CursoreAzienda({ guide, testata }: Props) {
  const p = usePermissions();
  const posizione = useLocation();
  if (p.isLoading || p.loadError || !silvioInternoAuthorization(p).apri) return null;
  return <AssistenteVisivo testata={testata} navigazione={posizione.key} risorse={guide && <Suspense fallback={null}><RisorsePagina pagina={posizione.pathname} /></Suspense>} guide={guide} pagina={posizione.pathname} ricerca={posizione.search} avvio={posizione.state?.silvioPassi} disponibile />;
}

export default function CursoreModuli({ guide, testata }: Props) {
  const { user, role, effectiveCompany } = useAuth();
  const { pathname, key, search } = useLocation();
  if (!user || !role || !areaAssistita(pathname)) return null;
  const identita = [user.id,role,effectiveCompany?.id,key,pathname].join("/");
  if (pathname.split("/")[1] === "azienda") return effectiveCompany ? <CursoreAzienda testata={testata} guide={guide} key={identita} /> : null;
  return <AssistenteVisivo testata={testata} navigazione={key} key={identita} pagina={pathname} ricerca={search} disponibile />;
}
