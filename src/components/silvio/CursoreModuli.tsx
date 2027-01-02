import { lazy, Suspense, useState, type ReactNode } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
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
  const daGuida = useNavigationType() === "PUSH" && posizione.state?.tourSezione === true;
  const [scelta, scegli] = useState<string>();
  if (p.isLoading || p.loadError || !silvioInternoAuthorization(p).apri) return null;
  const risorse = guide && <Suspense fallback={<p>Carico le guide…</p>}>
    <RisorsePagina pagina={posizione.pathname + posizione.search} scelta={scelta} scegli={scegli} />
  </Suspense>;
  if (scelta) return risorse;
  return <AssistenteVisivo key={posizione.key} testata={testata} navigazione={posizione.key} risorse={risorse} guide={guide} pagina={posizione.pathname} ricerca={posizione.search} daGuida={daGuida} avvio={posizione.state?.silvioPassi} disponibile />;
}

export default function CursoreModuli({ guide, testata }: Props) {
  const { user, role, effectiveCompany } = useAuth();
  const { pathname, key, search } = useLocation();
  if (!user || !role || !areaAssistita(pathname)) return null;
  const identita = [user.id,role,effectiveCompany?.id,key,pathname].join("/");
  if (pathname.split("/")[1] === "azienda") return effectiveCompany ? <CursoreAzienda testata={testata} guide={guide} key={[user.id,role,effectiveCompany.id].join("/")} /> : null;
  return <AssistenteVisivo testata={testata} navigazione={key} key={identita} pagina={pathname} ricerca={search} disponibile />;
}
