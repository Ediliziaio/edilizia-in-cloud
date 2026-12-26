/** La barra dell'area agenzia: stessa barra del gestionale (logo, scelta in alto, gruppi che si aprono, profilo in fondo). Sopra il lavoro dell'agenzia, sotto il menu del cliente scelto. */
import { useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2, LogOut, type LucideIcon } from "lucide-react";
import { SceltaCliente } from "@/components/agenzia/SceltaCliente";
import { CorniceMenu, GruppoMenu, RiquadroProfilo, TestataMenu, VoceMenu } from "@/components/layouts/MenuArea";
import { SheetTitle } from "@/components/ui/sheet";
import { Sidebar, SidebarContent, SidebarGroup, SidebarMenu, useSidebar } from "@/components/ui/sidebar";
import { useAuth } from "@/contexts/AuthContext";
import { useApriCliente } from "@/hooks/agenzia/useApriCliente";
import { useClienteScelto } from "@/hooks/agenzia/useClienteScelto";
import { GRUPPI, PRIME, sezioneAttiva, type Sezione } from "@/lib/agenzia/sezioni";
import { STRUMENTI } from "@/lib/agenzia/strumenti";
import ediliziaLogo from "@/assets/edilizia-in-cloud-logo.webp";

/** Solo il simbolo del marchio, per il telefono: il logo intero lì diventa illeggibile. */
export const Simbolo = () => <span aria-hidden="true" className="block h-8 w-[30px] shrink-0 overflow-hidden"><img src={ediliziaLogo} alt="" className="h-8 max-w-none" /></span>;

function Gruppo({ nome, icona, attivo = false, children }: { nome: string; icona: LucideIcon; attivo?: boolean; children: ReactNode }) {
  const [aperto, setAperto] = useState(true);
  return <GruppoMenu nome={nome} icona={icona} aperto={aperto} accesa={attivo} onToggle={() => setAperto(!aperto)}>{children}</GruppoMenu>;
}

export function BarraLaterale({ daFare, scelta, onScelta }: { daFare: number; scelta: boolean; onScelta: (a: boolean) => void }) {
  const { user, profile, signOut } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { isMobile: pannello, setOpenMobile } = useSidebar();
  const { scelto, aziende, verso } = useClienteScelto();
  const { apri, inApertura } = useApriCliente();
  const chiudi = () => { if (pannello) setOpenMobile(false); };
  const esci = async () => { await signOut(); navigate("/login"); };
  const nome = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || user?.email || "";

  const sezione = ({ a, nome: n, icona }: Sezione) => <VoceMenu key={a} a={verso(a)} nome={n} icona={icona} attiva={sezioneAttiva(pathname, a)} onClick={chiudi}
    conteggio={a === "/agenzia/attivita" ? daFare : 0} urgente dettaglio="da fare oggi o in ritardo" />;

  return (
    <Sidebar className="border-r print:hidden" pagina={pathname}>
      {pannello && <SheetTitle className="sr-only">Menu dell’area agenzia</SheetTitle>}
      <CorniceMenu>
        <TestataMenu a="/agenzia" nome="Edilizia in Cloud, area agenzia" onClick={chiudi}>
          {aziende.length > 0 && <SceltaCliente aperta={scelta} onAperta={onScelta} onScelto={chiudi} className="overflow-hidden px-[3px]" />}
        </TestataMenu>
        <SidebarContent className="gap-1 pt-2">
          {/* shrink-0: più voci dello schermo devono scorrere, non finire una sopra l'altra. */}
          <nav aria-label="Area agenzia" className="shrink-0 space-y-1">
            <SidebarGroup className="px-3 py-0"><SidebarMenu>{PRIME.map(sezione)}</SidebarMenu></SidebarGroup>
            <div className="mx-4 border-t border-sidebar-border/60" />
            {GRUPPI.map((g) => <Gruppo key={g.nome} nome={g.nome} icona={g.icona} attivo={g.voci.some((v) => sezioneAttiva(pathname, v.a))}>{g.voci.map(sezione)}</Gruppo>)}
          </nav>
          {aziende.length > 0 && <section aria-label="Menu del cliente" className="shrink-0 space-y-1 pb-2">
            <div className="mx-4 border-t border-sidebar-border/60" />
            {scelto ? <>
              <p className="menu-sfuma flex items-center gap-2 px-4 pt-1.5 text-xs text-sidebar-foreground/70"><span className="min-w-0 truncate">Dentro <b className="font-semibold text-sidebar-foreground">{scelto.nome}</b></span>{inApertura && <Loader2 role="status" aria-label={`Apro ${scelto.nome}`} className="size-3.5 shrink-0 animate-spin" />}</p>
              {STRUMENTI.map((g) => <Gruppo key={g.gruppo} nome={g.gruppo} icona={g.icona}>{g.voci.map(({ nome: n, pagina, icona }) =>
                <VoceMenu key={n} nome={n} icona={icona} disabled={inApertura !== null} onClick={() => void apri(scelto.id, pagina).then(chiudi)} />)}</Gruppo>)}
            </> : <div className="menu-sfuma menu-nota px-4 pt-1.5 text-xs text-sidebar-foreground/70"><p>Scegli un cliente per aprire contatti, opportunità, campagne ed email nella sua azienda.</p>
              <button type="button" className="mt-1 min-h-8 font-semibold text-sidebar-primary underline-offset-2 hover:underline" onClick={() => onScelta(true)}>Scegli il cliente</button></div>}
          </section>}
          <RiquadroProfilo nome={nome} ruolo="Area agenzia" iniziali={(nome || "?").split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase()} foto={profile?.avatar_url}
            azioni={[{ nome: "Torna al gestionale", icona: ArrowLeft, a: "/azienda", onClick: chiudi }, { nome: "Esci", icona: LogOut, onClick: () => void esci() }]} />
        </SidebarContent>
      </CorniceMenu>
    </Sidebar>
  );
}
