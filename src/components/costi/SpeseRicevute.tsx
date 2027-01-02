import { sincronizzazioneSpese } from "@/lib/costi/sincronizzazioneSpese";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { AzioniSpesa } from "./AzioniSpesa";
import { RimborsiCosti } from "./RimborsiCosti";
import { useControlliSpese } from "./useControlliSpese";
import { doppioni, totaleSpese, normalizzaSpesa } from "@/lib/costi/controlliSpese";
import { FotoSpesa } from "./FotoSpesa";
import { personeSpese } from "@/lib/costi/personeSpese";
import { ArchivioSpese } from "./ArchivioSpese";
import { useState } from "react";
import { Link } from "react-router-dom";
import { addMonths, format, startOfMonth } from "date-fns";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, SlidersHorizontal, ListChecks, ArrowLeft, WalletCards } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { puoModificareCosti } from "@/lib/permessi/modificaSegueVisibilita";
import { refreshExpenseQueries, refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { euro } from "@/lib/campo/spese";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { ambitoSpesa, type VoceArchivio } from "@/lib/costi/speseRicevute";
import { AllegatiFattura } from "@/components/fatturazione/AllegatiFattura";
import { SpeseCantiereUfficio } from "@/components/personale/SpeseCantiereUfficio";
import { MonthPicker } from "./MonthPicker";
import { AcquisizioneSpese } from "./AcquisizioneSpese";
import type { EsitoSpesa } from "./NuovaSpesaRapida";
import "./speseRicevute.css";

const filtri = [
  ["tutte", "Tutte"],
  ["generale", "Spese generali"],
  ["commessa", "Commesse"],
  ["mezzo", "Automezzi"],
] as const;
type Filtro = (typeof filtri)[number][0];

export default function SpeseRicevute({
  company,
  month,
  onMonth,
}: {
  company: string;
  month: Date;
  onMonth: (d: Date) => void;
}) {
  const t = useT();
  const client = useQueryClient();
  const p = usePermissions();
  const { user, profile } = useAuth();
  const modifica = !p.isLoading && !p.solaLettura && puoModificareCosti(p);
  const proprio = profile?.company_id === company && !p.studioDelegato;
  const approva = modifica && p.isAdmin && p.canViewPersone && !p.studioDelegato;
  const [vista, apri] = useState<"elenco" | "nuova" | "verifica">("elenco");
  const [filtro, filtra] = useState<Filtro>("tutte");
  const [cerca, cercaPer] = useState("");
  const [limite, mostra] = useState(30);
  const [aperto, espandi] = useState<string>();
  const [esito, conferma] = useState<EsitoSpesa>();
  const dal = format(startOfMonth(month), "yyyy-MM-dd");
  const al = format(addMonths(startOfMonth(month), 1), "yyyy-MM-dd");
  const prima = format(addMonths(startOfMonth(month), -1), "yyyy-MM-dd");
  const carica = (inizio: string, fine: string) =>
    tutteLePagine<VoceArchivio>((da, a) =>
      supabase
        .from("company_costs")
        .select(
          "id,name,amount,vat_rate,order_id,mezzo_id,allocations,category,due_date,documento_data,is_paid,payment_method,paid_date,documento_riferimento,notes,updated_at,supplier_id,allegato_path",
        )
        .eq("company_id", company)
        .eq("senza_fattura", true)
        .is("annullato_il", null)
        .or(
          `and(documento_data.gte.${inizio},documento_data.lt.${fine}),and(documento_data.is.null,due_date.gte.${inizio},due_date.lt.${fine})`,
        )
        .order("documento_data", { ascending: false, nullsFirst: false })
        .order("id")
        .range(da, a),
    );
  const elenco = useQuery({
    ...sincronizzazioneSpese,
    queryKey: ["spese-ricevute", company, dal, user?.id],
    queryFn: () => carica(dal, al),
  });
  const precedente = useQuery({
    queryKey: ["spese-ricevute", company, prima, user?.id],
    queryFn: () => carica(prima, dal),
  });
  const [soloMese, limitaMese] = useState(false);
  const [rimborsi, apriRimborsi] = useState(false);
  const vuoti = { persona: "", categoria: "", ordine: "", stato: "", da: "", a: "" };
  const [filtriExtra, imposta] = useState(vuoti);
  const [extra, altri] = useState(false);
  const cambiaFiltro = (k: keyof typeof vuoti, v: string) => {
    imposta({ ...filtriExtra, [k]: v });
    mostra(30);
  };
  const ordini = useQuery({
    queryKey: ["spese-commesse", company, user?.id],
    enabled: p.canViewOrders,
    queryFn: async () =>
      (
        await tutteLePagine<{ id: string; order_code: string | null; description: string | null }>((da, a) =>
          supabase
            .from("orders")
            .select("id,order_code,description")
            .eq("company_id", company)
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
            .order("id")
            .range(da, a),
        )
      ).map((o) => ({
        id: o.id,
        nome: [o.order_code, o.description].filter(Boolean).join(" · ") || o.id.slice(0, 8),
      })),
  });
  const flotta = useQuery({
    queryKey: ["spese-mezzi", company, user?.id],
    enabled: p.canViewMezzi,
    queryFn: async () =>
      (
        await tutteLePagine<{ id: string; nome: string; targa: string | null }>((da, a) =>
          supabase
            .from("mezzi")
            .select("id,nome,targa")
            .eq("company_id", company)
            .is("deleted_at", null)
            .order("nome")
            .order("id")
            .range(da, a),
        )
      ).map((m) => ({ id: m.id, nome: [m.nome, m.targa].filter(Boolean).join(" · ") })),
  });
  const commesse = p.canViewOrders ? (ordini.data ?? []) : [];
  const mezzi = p.canViewMezzi ? (flotta.data ?? []) : [];
  const nomi = new Map([...commesse, ...mezzi].map((x) => [x.id, x.nome]));
  const dove = (r: VoceArchivio) => {
    if (r.order_id) return nomi.get(r.order_id) || t("Commessa");
    if (Array.isArray(r.allocations) && r.allocations.length)
      return r.allocations.map((q) => nomi.get(q?.order_id) || t("Commessa")).join(" · ");
    return r.mezzo_id ? nomi.get(r.mezzo_id) || t("Automezzo") : t("Spese generali");
  };
  const righe = elenco.data ?? [];
  const ids = righe.map((r) => r.id);
  const autorizzato = p.canViewPersone && !p.studioDelegato;
  const persone = useQuery({
    queryKey: ["persone-spese", company, user?.id, dal, ids],
    enabled: autorizzato && ids.length > 0,
    queryFn: () => personeSpese(company, ids),
  });
  const chi = autorizzato ? persone.data : undefined;
  const {
    richieste,
    documenti: files,
    fornitori,
  } = useControlliSpese(company, user?.id, dal, al, approva, p.canViewTesoreria, p.canViewBilling, ids, proprio);
  const note = approva || proprio ? (richieste.data ?? []) : [];
  const pratiche = new Map(note.map((r) => [r.company_cost_id, r]));
  const forn = new Map(fornitori.map((f) => [f.id, f.name]));
  const doppi = doppioni(righe);
  const infoRiga = (r: VoceArchivio) => {
    const a = pratiche.get(r.id);
    const personale = r.category === "spese_cantiere";
    const path = p.canViewBilling ? files.data?.[r.id] : undefined;
    return {
      fornitore: forn.get(r.supplier_id ?? "") ?? "",
      origine: personale ? "Personale" : path !== undefined ? "Con allegato" : "Archivio costi",
      rimborso: a?.pagata_con === "soldi_miei" ? a.esito : "",
      foto:
        approva && a?.foto_path
          ? { bucket: "campo-spese", path: a.foto_path }
          : path
            ? { bucket: "fatture-allegati", path }
            : undefined,
      manca: !!(
        p.canViewBilling &&
        files.isSuccess &&
        !r.allegato_path &&
        path === undefined &&
        (!personale || (approva && a && !a.foto_path))
      ),
      doppia: doppi.has(r.id),
    };
  };
  const persona = (r: VoceArchivio) => chi?.[r.id]?.dipendente || chi?.[r.id]?.registrataDa || "";
  const f = filtriExtra;
  const trovate = righe.filter((r) => {
    const i = infoRiga(r),
      giorno = r.documento_data || r.due_date;
    return (
      (filtro === "tutte" || ambitoSpesa(r) === filtro) &&
      (!f.persona || persona(r) === f.persona) &&
      (!f.categoria || r.category === f.categoria) &&
      (!f.ordine ||
        r.order_id === f.ordine ||
        (Array.isArray(r.allocations) && r.allocations.some((q) => q.order_id === f.ordine))) &&
      (!f.da || giorno >= f.da) &&
      (!f.a || giorno <= f.a) &&
      (!f.stato ||
        (f.stato === "manca"
          ? i.manca
          : f.stato === "simili"
            ? i.doppia
            : f.stato === "pagata"
              ? r.is_paid
              : f.stato === "aperta"
                ? !r.is_paid
                : i.rimborso === f.stato)) &&
      normalizzaSpesa(
        [
          r.name,
          r.category,
          r.documento_riferimento,
          dove(r),
          persona(r),
          chi?.[r.id]?.registrataDa,
          i.fornitore,
        ].join(" "),
      ).includes(normalizzaSpesa(cerca))
    );
  });
  const azzera = () => {
    imposta(vuoti);
    filtra("tutte");
    cercaPer("");
    mostra(30);
  };
  const differenza = totaleSpese(righe) - totaleSpese(precedente.data ?? []);
  const residuo = note.reduce(
    (n, r) => n + (r.pagata_con === "soldi_miei" && r.esito === "Da rimborsare" ? Math.round(r.importo * 100) : 0),
    0,
  );
  const opzioni = (v: string[]) =>
    [...new Set(v.filter(Boolean))].sort().map((x) => (
      <option key={x} value={x}>
        {x === "spese_cantiere" ? "Dal personale" : x}
      </option>
    ));
  function salvata(s: EsitoSpesa) {
    azzera();
    apriRimborsi(false);
    conferma(s);
    apri("elenco");
    onMonth(startOfMonth(new Date(s.data + "T12:00:00")));
    espandi(undefined);
    if (s.personale) void refreshExpenseQueries(client);
    for (const k of ["fattura-allegati", "fattura-allegati-conteggi"])
      void client.invalidateQueries({ queryKey: [k] });
    refreshFinancialQueries(client);
  }
  const erroreScelte = (p.canViewOrders && ordini.isError) || (p.canViewMezzi && flotta.isError);
  const documenti = (id: string) =>
    p.canViewBilling && (
      <AllegatiFattura companyId={company} madre={{ costoId: id }} sola_lettura={!modifica} scegliTipo={false} />
    );
  const telefono = useIsMobile();
  const [posto, setPosto] = useState<HTMLDivElement | null>(null);
  const indicatori = filtri.map(([id, nome]) => ({
    label: t(nome),
    valore: euro(totaleSpese(id === "tutte" ? righe : righe.filter((r) => ambitoSpesa(r) === id)) / 100),
    attivo: filtro === id,
    onClick: () => {
      filtra(id);
      mostra(30);
    },
  }));
  const periodo = (
    <MonthPicker
      month={month}
      onChange={(d) => {
        onMonth(d);
        azzera();
        conferma(undefined);
      }}
    />
  );
  const confronto = (
    <button
      className="sr-confronto"
      onClick={() => {
        azzera();
        conferma(undefined);
        onMonth(addMonths(month, -1));
      }}
    >
      <span>{t("Mese precedente")}</span>
      <span>
        {precedente.data
          ? euro(totaleSpese(precedente.data) / 100) +
            " (" +
            (differenza > 0 ? "+" : "") +
            euro(differenza / 100) +
            ")"
          : "—"}
      </span>
    </button>
  );
  const nFiltri = Object.values(f).filter(Boolean).length;
  const inVerifica = vista === "verifica";
  const verifica = () => {
    limitaMese(false);
    apri(inVerifica ? "elenco" : "verifica");
  };
  const comandi = approva && (
    <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={verifica}>
      {inVerifica ? <ArrowLeft /> : <ListChecks />}
      {t(inVerifica ? "Torna all’archivio" : "Da verificare")}
    </Button>
  );
  return (
    <section className="spese-ricevute">
      {erroreScelte && (
        <button
          className="sr-btn"
          onClick={() => {
            if (ordini.isError) void ordini.refetch();
            if (flotta.isError) void flotta.refetch();
          }}
        >
          {t("Commesse o mezzi non disponibili. Riprova")}
        </button>
      )}
      {vista === "nuova" && modifica && user ? (
        <AcquisizioneSpese
          key={company + user.id}
          company={company}
          user={user.id}
          personale={proprio}
          allegati={p.canViewBilling}
          commesse={commesse}
          mezzi={mezzi}
          fornitori={fornitori}
          storia={[...righe, ...(precedente.data ?? [])]}
          salvata={salvata}
          chiudi={() => apri("elenco")}
        />
      ) : (
        <>
          <ComandiPagina
            azioni={comandi}
            nuovo={
              modifica && user
                ? {
                    etichetta: t("Nuova spesa"),
                    breve: t("Nuova"),
                    onClick: () => {
                      conferma(undefined);
                      apri("nuova");
                    },
                  }
                : undefined
            }
          />
          {telefono && inVerifica && comandi}
          {esito && (
            <div role="status" className="sr-avviso">
              {t(
                esito.personale
                  ? "Anticipo inviato per la verifica. Il costo sarà registrato dopo l’approvazione."
                  : esito.allegatoMancante
                    ? "Costo salvato. Carica di nuovo solo la ricevuta qui sotto."
                    : "Spesa registrata nei costi.",
              )}
              {esito.allegatoMancante && documenti(esito.id)}
            </div>
          )}
          {vista === "verifica" && approva ? (
            <>
              {soloMese && (
                <div className="sr-testa">
                  <MonthPicker month={month} onChange={onMonth} />
                  <button className="sr-btn" onClick={() => limitaMese(false)}>
                    Tutti i mesi
                  </button>
                </div>
              )}
              <SpeseCantiereUfficio periodo={soloMese ? { dal, al } : undefined} />
            </>
          ) : (
            <>
              {elenco.isError ? (
                <button className="sr-btn" onClick={() => void elenco.refetch()}>
                  {t("Archivio non disponibile. Riprova")}
                </button>
              ) : elenco.isLoading ? (
                <p role="status">{t("Caricamento spese…")}</p>
              ) : (
                <>
                  {telefono ? (
                    <>
                      <div className="sr-periodo">
                        {periodo}
                        {confronto}
                      </div>
                      <KpiMobili voci={indicatori} />
                    </>
                  ) : (
                    <OperationalSummary
                      label={t("Spese e ricevute")}
                      title={t("Riepilogo")}
                      icon={WalletCards}
                      destra={periodo}
                    >
                      {indicatori.map((i) => (
                        <OperationalSummaryMetric
                          key={i.label}
                          label={i.label}
                          value={i.valore}
                          active={i.attivo}
                          onClick={i.onClick}
                        />
                      ))}
                    </OperationalSummary>
                  )}
                  {files.isError && p.canViewBilling && (
                    <button className="sr-btn" onClick={() => void files.refetch()}>
                      Controllo allegati non disponibile. Riprova
                    </button>
                  )}
                  {rimborsi &&
                    (approva || proprio) &&
                    (richieste.isError ? (
                      <button onClick={() => void richieste.refetch()}>Rimborsi non disponibili. Riprova</button>
                    ) : richieste.isLoading ? (
                      <p>Caricamento…</p>
                    ) : (
                      <RimborsiCosti
                        righe={note}
                        tesoreria={p.canViewTesoreria}
                        apri={(id) => {
                          azzera();
                          espandi(id);
                        }}
                        visibili={ids}
                      />
                    ))}
                  <BarraElenco
                    label={t("Spese e ricevute")}
                    destra={!telefono ? <div ref={setPosto} className="contents" /> : undefined}
                    sotto={
                      <>
                        <div className="sr-indici">
                          {!telefono && confronto}
                          {(approva || proprio) && (
                            <button aria-pressed={rimborsi} onClick={() => apriRimborsi(!rimborsi)}>
                              {approva ? "Rimborsi" : "I miei anticipi"}
                              {p.canViewTesoreria &&
                              richieste.isSuccess &&
                              !note.some(
                                (r) => r.pagata_con === "soldi_miei" && r.esito === "Stato non disponibile",
                              )
                                ? " · " + euro(residuo / 100)
                                : ""}
                            </button>
                          )}
                          {approva && (
                            <button
                              onClick={() => {
                                limitaMese(true);
                                apri("verifica");
                              }}
                            >
                              In verifica ·{" "}
                              {richieste.isSuccess ? note.filter((a) => a.stato === "inviata").length : "—"}
                            </button>
                          )}
                          {p.canViewBilling && (
                            <button
                              disabled={!files.isSuccess}
                              aria-pressed={f.stato === "manca"}
                              onClick={() => cambiaFiltro("stato", f.stato === "manca" ? "" : "manca")}
                            >
                              Senza allegato ·{" "}
                              {files.isSuccess ? righe.filter((r) => infoRiga(r).manca).length : "—"}
                            </button>
                          )}
                          <button
                            aria-pressed={f.stato === "simili"}
                            onClick={() => cambiaFiltro("stato", f.stato === "simili" ? "" : "simili")}
                          >
                            Possibili doppioni · {doppi.size}
                          </button>
                        </div>
                        {extra && (
                          <div className="sr-filtri">
                            <label>
                              Persona
                              <select value={f.persona} onChange={(e) => cambiaFiltro("persona", e.target.value)}>
                                <option value="">Tutte le persone</option>
                                {opzioni(righe.map(persona))}
                              </select>
                            </label>
                            <label>
                              Categoria
                              <select
                                value={f.categoria}
                                onChange={(e) => cambiaFiltro("categoria", e.target.value)}
                              >
                                <option value="">Tutte le categorie</option>
                                {opzioni(righe.map((r) => r.category ?? ""))}
                              </select>
                            </label>
                            <label>
                              Commessa
                              <select value={f.ordine} onChange={(e) => cambiaFiltro("ordine", e.target.value)}>
                                <option value="">Tutte le commesse</option>
                                {commesse.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.nome}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              Stato
                              <select value={f.stato} onChange={(e) => cambiaFiltro("stato", e.target.value)}>
                                <option value="">Tutti gli stati</option>
                                <option value="pagata">Pagata</option>
                                <option value="aperta">Da pagare</option>
                                <option>Da rimborsare</option>
                                <option>Rimborsata</option>
                                <option value="simili">Possibili doppioni</option>
                                <option value="manca">Senza allegato</option>
                              </select>
                            </label>
                            <label>
                              Dal
                              <input
                                type="date"
                                min={dal}
                                max={f.a || format(addMonths(month, 1).setDate(0), "yyyy-MM-dd")}
                                value={f.da}
                                onChange={(e) => cambiaFiltro("da", e.target.value)}
                              />
                            </label>
                            <label>
                              Al
                              <input
                                type="date"
                                min={f.da || dal}
                                max={format(addMonths(month, 1).setDate(0), "yyyy-MM-dd")}
                                value={f.a}
                                onChange={(e) => cambiaFiltro("a", e.target.value)}
                              />
                            </label>
                          </div>
                        )}
                      </>
                    }
                  >
                    <div className={RICERCA_ELENCO}>
                      <Search
                        aria-hidden
                        className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                      />
                      <Input
                        type="search"
                        className="h-8 pl-8 text-xs"
                        aria-label={t("Cerca spesa")}
                        placeholder={t("Cerca spesa, persona o commessa")}
                        value={cerca}
                        onChange={(e) => {
                          cercaPer(e.target.value);
                          mostra(30);
                        }}
                      />
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className={BOTTONE_SECONDARIO}
                      aria-expanded={extra}
                      onClick={() => altri(!extra)}
                    >
                      <SlidersHorizontal />
                      {t("Filtri")}
                      {nFiltri > 0 ? " · " + nFiltri : ""}
                    </Button>
                    {(nFiltri > 0 || cerca || filtro !== "tutte") && (
                      <Button size="sm" variant="ghost" className={BOTTONE_SECONDARIO} onClick={azzera}>
                        {t("Azzera")}
                      </Button>
                    )}
                  </BarraElenco>
                  <div className="sr-archivio">
                    <h3 className="sr-only">
                      {t("Archivio del mese")} · {trovate.length}
                    </h3>
                    {!trovate.length && <p>{t("Nessuna spesa per questa selezione.")}</p>}
                    {autorizzato && persone.isError && (
                      <button className="sr-btn" onClick={() => void persone.refetch()}>
                        {t("Nomi non disponibili. Riprova")}
                      </button>
                    )}
                    {!!trovate.length && (
                      <ArchivioSpese
                        posto={posto}
                        righe={trovate}
                        limite={limite}
                        dove={dove}
                        aperto={aperto}
                        espandi={espandi}
                        chiave={company + "-" + user?.id}
                        infoRiga={infoRiga}
                        persone={chi}
                        foto={(r) => (
                          <FotoSpesa
                            key={r.id}
                            company={company}
                            user={user?.id}
                            costo={r.id}
                            personale={approva && r.category === "spese_cantiere"}
                            allegati={p.canViewBilling}
                          />
                        )}
                        dettagli={(r) => (
                          <>
                            <AzioniSpesa
                              key={r.id}
                              company={company}
                              r={r}
                              commesse={commesse}
                              fatture={p.canViewBilling}
                              modifica={modifica}
                              storico={p.isAdmin}
                              chiudi={() => espandi(undefined)}
                            />
                            {documenti(r.id)}
                            <Link
                              className={"sr-apri-costo " + BOTTONE_NUOVO}
                              to={`/azienda/costi?tab=spese-variabili&costo=${r.id}`}
                            >
                              {t("Apri costo")}
                            </Link>
                          </>
                        )}
                      />
                    )}
                    {limite < trovate.length && (
                      <button className="sr-btn" onClick={() => mostra(limite + 30)}>
                        {t("Carica altre spese")}
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
