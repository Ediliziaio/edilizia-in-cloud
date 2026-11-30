/** Session-only entry. All writes stay on the existing guarded product routes. */
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  HardHat,
  Home,
  LayoutGrid,
  Wallet,
  TrendingUp,
  ClipboardList,
  FileText,
  Receipt,
  ArrowUpRight,
  Layers,
  CalendarDays,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { supabase } from "@/integrations/supabase/client";
import { resolveRouteAccessRole } from "@/lib/auth/multiCompany";
import {
  Button,
  Empty,
  Heading,
  Notice,
  Progress,
  Row,
  Section,
  Spinner,
  Tag,
} from "./ui";
import "./mobile.css";

export default function MobileLive() {
  const {
      user,
      profile,
      effectiveCompany,
      role,
      multiCompanyAccesses,
      selectedMultiCompanyId,
    } = useAuth(),
    p = usePermissions(),
    navigate = useNavigate(),
    location = useLocation();
  const companyId = effectiveCompany?.id ?? profile?.company_id;
  const accessRole = resolveRouteAccessRole({
    globalRole: role,
    accesses: multiCompanyAccesses ?? [],
    selectedCompanyId: selectedMultiCompanyId,
  });
  const isField = accessRole === "employee" || accessRole === "subcontractor";
  const crm = useFeatureAccess("crm_modulo"),
    quotes = useFeatureAccess("preventivi_crm"),
    finance = useFeatureAccess("tesoreria"),
    billing = useFeatureAccess("documenti");
  const canOrders = isField || p.canViewOrders;
  const canFinance =
    p.canViewTesoreria &&
    p.canViewBankBalances &&
    finance.accessLevel === "enabled";
  const canSales =
    (p.canViewMarketingOpportunities && crm.accessLevel === "enabled") ||
    (p.canViewPreventivi && quotes.accessLevel === "enabled");
  const [section, id, area] = location.pathname
    .replace(/^\/mobile\/?/, "")
    .split("/");
  const orders = useQuery({
    queryKey: [
      "mobile-v1-live-orders",
      companyId,
      user?.id,
      accessRole,
      p.onlyAssigned,
    ],
    enabled: !!companyId && !!user && !p.isLoading && !p.loadError && canOrders,
    staleTime: 30_000,
    queryFn: async () => {
      // RLS is authoritative, in particular for assigned workers. Never select money fields here.
      const { data, error } = await supabase
        .from("orders")
        .select(
          "id,description,order_code,indirizzo_lavori,status,percentuale_avanzamento,work_start_date,work_end_date",
        )
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data ?? [];
    },
  });
  const selected = orders.data?.find((o) => o.id === id);
  const phases = useQuery({
    queryKey: ["mobile-v1-live-phases", companyId, user?.id, accessRole, id],
    enabled: !!selected && !!companyId,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_work_phases")
        .select("id,name,status,percentuale,notes,start_date,end_date")
        .eq("company_id", companyId!)
        .eq("order_id", id)
        .order("position");
      if (error) throw error;
      return data ?? [];
    },
  });
  const go = (url: string) => navigate(url);
  const orderUrl = selected
    ? isField
      ? `/campo/lavoro/${selected.id}`
      : `/azienda/ordini/${selected.id}`
    : isField
      ? "/campo"
      : "/azienda/ordini";
  const cards = orders.data?.map((o) => (
    <button
      key={o.id}
      className="mv-site-card"
      onClick={() => go(`/mobile/cantieri/${o.id}/panoramica`)}
    >
      <div className="mv-inline">
        <span className="mv-building">
          <Building2 />
        </span>
        <Tag>{o.status ?? "In lavorazione"}</Tag>
      </div>
      <h3>{o.description || o.order_code}</h3>
      <p>{o.indirizzo_lavori || "Indirizzo da completare"}</p>
      <Progress
        value={o.percentuale_avanzamento}
        label="Avanzamento dal gestionale"
      />
    </button>
  ));
  const menu = (
    <div className="mv-card">
      {canOrders && (
        <Row
          icon={<HardHat />}
          title="Cantieri"
          detail="Dati della tua azienda"
          onClick={() => go("/mobile/cantieri")}
        />
      )}
      {isField && (
        <Row
          icon={<ClipboardList />}
          title="Rapportini, foto e invii"
          detail="Bozze, coda offline e avanzamento"
          onClick={() => go("/campo")}
        />
      )}
      {p.canViewCosts && (
        <Row
          icon={<Receipt />}
          title="Costi"
          detail="Registrazione e associazione alla commessa"
          onClick={() => go("/azienda/costi")}
        />
      )}
      {p.canViewBilling && billing.accessLevel === "enabled" && (
        <Row
          icon={<FileText />}
          title="Fatture"
          detail="Documenti reali, associazioni ed esiti"
          onClick={() => go("/azienda/documenti")}
        />
      )}
      {p.canViewMarketingOpportunities && crm.accessLevel === "enabled" && (
        <Row
          icon={<TrendingUp />}
          title="Opportunità"
          detail="Pipeline e automazioni esistenti"
          onClick={() => go("/azienda/marketing/opportunita")}
        />
      )}
      {p.canViewPreventivi && quotes.accessLevel === "enabled" && (
        <Row
          icon={<FileText />}
          title="Preventivi"
          detail="Bozze e generazione documenti"
          onClick={() => go("/azienda/marketing/preventivi")}
        />
      )}
      {canFinance && (
        <Row
          icon={<Wallet />}
          title="Conti e liquidità"
          detail="Banche collegate e ultimo aggiornamento"
          onClick={() => go("/azienda/tesoreria")}
        />
      )}
      {p.canViewScadenzario && (
        <Row
          icon={<CalendarDays />}
          title="Scadenze"
          detail="Incassi e pagamenti"
          onClick={() => go("/azienda/scadenzario")}
        />
      )}
      <Row
        icon={<LayoutGrid />}
        title="Tutte le funzioni"
        detail="Apri il tuo ambiente abituale"
        onClick={() => go(isField ? "/campo" : "/azienda/attivita")}
      />
    </div>
  );
  return (
    <div className="mv1">
      <header className="mv-top">
        <button className="mv-brand" onClick={() => go("/mobile")}>
          <span className="mv-brandmark">
            <Building2 size={21} />
          </span>
          <span>
            edilizia<span>in cloud</span>
          </span>
        </button>
        <Tag tone="green">Sessione autenticata</Tag>
      </header>
      <main className="mv-main">
        {p.isLoading ? (
          <Spinner />
        ) : p.loadError ? (
          <Notice error>
            Permessi non disponibili. Riapri la sessione prima di proseguire.
          </Notice>
        ) : !companyId ? (
          <Empty
            title="Seleziona un’azienda"
            action={
              <Button onClick={() => go("/seleziona-azienda")}>
                Scegli azienda
              </Button>
            }
          />
        ) : (
          <>
            {!section ? (
              <>
                <div className="mv-greeting">
                  <div>
                    <p className="mv-eyebrow">
                      {effectiveCompany?.name ?? "La tua azienda"}
                    </p>
                    <h1>
                      Ciao, {profile?.first_name ?? "benvenuto"}
                      <span className="mv-orange-dot">.</span>
                    </h1>
                    <p>Le operazioni di oggi, con i dati del gestionale.</p>
                  </div>
                </div>
                <Notice>
                  Nuovo ingresso mobile V1. I cantieri sono letti dai servizi
                  effettivi. Le operazioni aprono i percorsi esistenti con i
                  relativi permessi, controlli e conferme.
                </Notice>
                {canOrders && (
                  <Section title="I tuoi cantieri">
                    {orders.isLoading ? (
                      <Spinner />
                    ) : orders.isError ? (
                      <Notice error>
                        Non è stato possibile leggere i cantieri.{" "}
                        <button
                          className="mv-link"
                          onClick={() => orders.refetch()}
                        >
                          Riprova
                        </button>
                      </Notice>
                    ) : (
                      <div className="mv-sites-grid">{cards}</div>
                    )}
                  </Section>
                )}
                <Section title="Operazioni disponibili">{menu}</Section>
              </>
            ) : section === "cantieri" && canOrders ? (
              <>
                {selected ? (
                  <>
                    <Heading
                      title={
                        selected.description ||
                        selected.order_code ||
                        "Cantiere"
                      }
                      subtitle={selected.indirizzo_lavori ?? undefined}
                      back={() => go("/mobile/cantieri")}
                    />
                    <nav className="mv-tabs" aria-label="Aree del cantiere">
                      {["panoramica", "lavorazioni", "diario", "documenti"].map(
                        (tab) => (
                          <button
                            key={tab}
                            className={
                              (area ?? "panoramica") === tab ? "active" : ""
                            }
                            onClick={() => go(`/mobile/cantieri/${id}/${tab}`)}
                          >
                            {tab[0].toUpperCase() + tab.slice(1)}
                          </button>
                        ),
                      )}
                    </nav>
                    {area === "lavorazioni" ? (
                      <>
                        <Notice>
                          Quantità e correzioni si registrano nel percorso
                          originale: gli avanzamenti usano il registro movimenti
                          del prodotto.
                        </Notice>
                        {phases.isLoading ? (
                          <Spinner />
                        ) : phases.isError ? (
                          <Notice error>
                            Non è stato possibile leggere le lavorazioni.
                          </Notice>
                        ) : (
                          <div className="mv-card">
                            {phases.data?.map((f) => (
                              <Row
                                key={f.id}
                                icon={<Layers />}
                                title={f.name}
                                detail={`${f.status} · ${f.percentuale}%`}
                                onClick={() =>
                                  go(
                                    `${orderUrl}${isField ? "" : "?tab=cantiere&vista_cantiere=lavorazioni"}`,
                                  )
                                }
                              />
                            ))}
                          </div>
                        )}
                        <Button
                          onClick={() =>
                            go(
                              isField
                                ? `/campo/avanzamento?order_id=${id}`
                                : `${orderUrl}?tab=cantiere&vista_cantiere=lavorazioni`,
                            )
                          }
                        >
                          Apri lavorazioni e avanzamento
                          <ArrowUpRight />
                        </Button>
                      </>
                    ) : area === "diario" ? (
                      <>
                        <Button
                          onClick={() =>
                            go(
                              isField
                                ? `/campo/lavoro/${id}/rapportino`
                                : `${orderUrl}/diario`,
                            )
                          }
                        >
                          <ClipboardList />
                          {isField
                            ? "Nuovo rapportino"
                            : "Apri diario e rapportini"}
                        </Button>
                        <Notice>
                          La compilazione usa protocollo invio, allegati e
                          approvazione già presenti nel gestionale.
                        </Notice>
                      </>
                    ) : area === "documenti" ? (
                      <Button
                        onClick={() =>
                          go(
                            isField
                              ? `/campo/cantieri/${id}?tab=documenti`
                              : `${orderUrl}?tab=documenti`,
                          )
                        }
                      >
                        <FileText />
                        Apri documenti riservati
                        <ArrowUpRight />
                      </Button>
                    ) : (
                      <div className="mv-card mv-padding">
                        <Tag>{selected.status ?? "In lavorazione"}</Tag>
                        <Progress
                          value={selected.percentuale_avanzamento}
                          label="Avanzamento operativo"
                        />
                        <div className="mv-meta">
                          <span>
                            Codice<b>{selected.order_code}</b>
                          </span>
                          <span>
                            Inizio previsto
                            <b>
                              {selected.work_start_date ?? "Da pianificare"}
                            </b>
                          </span>
                          <span>
                            Fine prevista
                            <b>{selected.work_end_date ?? "Da pianificare"}</b>
                          </span>
                        </div>
                        <Button
                          onClick={() =>
                            go(
                              isField
                                ? `/campo/lavoro/${id}/rapportino`
                                : orderUrl,
                            )
                          }
                        >
                          {isField ? <ClipboardList /> : <HardHat />}
                          {isField
                            ? "Nuovo rapportino"
                            : "Apri operatività del cantiere"}
                        </Button>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <Heading
                      title="Cantieri"
                      subtitle="Visibili secondo sessione, azienda e assegnazioni."
                      back={() => go("/mobile")}
                    />
                    {orders.isLoading ? (
                      <Spinner />
                    ) : orders.isError ? (
                      <Notice error>
                        Errore nel caricamento.{" "}
                        <button
                          className="mv-link"
                          onClick={() => orders.refetch()}
                        >
                          Riprova
                        </button>
                      </Notice>
                    ) : id ? (
                      <Empty title="Cantiere non accessibile" />
                    ) : orders.data?.length ? (
                      <div className="mv-sites-grid">{cards}</div>
                    ) : (
                      <Empty title="Nessun cantiere disponibile" />
                    )}
                  </>
                )}
              </>
            ) : (
              <>
                <Heading
                  title="Il tuo spazio"
                  subtitle="Operazioni abilitate al tuo utente."
                  back={() => go("/mobile")}
                />
                {menu}
              </>
            )}
          </>
        )}
      </main>
      <nav
        className="mv-bottom-nav"
        aria-label="Navigazione principale"
        style={{
          gridTemplateColumns: `repeat(${2 + Number(canOrders) + Number(canFinance) + Number(canSales)},1fr)`,
        }}
      >
        <button
          onClick={() => go("/mobile")}
          aria-current={!section ? "page" : undefined}
        >
          <Home />
          <small>Oggi</small>
        </button>
        {canOrders && (
          <button
            onClick={() => go("/mobile/cantieri")}
            aria-current={section === "cantieri" ? "page" : undefined}
          >
            <HardHat />
            <small>Cantieri</small>
          </button>
        )}
        {canFinance && (
          <button onClick={() => go("/azienda/tesoreria")}>
            <Wallet />
            <small>Conti</small>
          </button>
        )}
        {canSales && (
          <button
            onClick={() =>
              go(
                p.canViewMarketingOpportunities && crm.accessLevel === "enabled"
                  ? "/azienda/marketing/opportunita"
                  : "/azienda/marketing/preventivi",
              )
            }
          >
            <TrendingUp />
            <small>Vendite</small>
          </button>
        )}
        <button
          onClick={() => go("/mobile/menu")}
          aria-current={section === "menu" ? "page" : undefined}
        >
          <LayoutGrid />
          <small>Menu</small>
        </button>
      </nav>
    </div>
  );
}
