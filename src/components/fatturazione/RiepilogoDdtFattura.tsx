import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { percorsoDocumentoGenerale, useAspettoOperativo } from "@/components/orders/generali/design/ContestoOperativo";
import { messaggioSalvataggio } from "@/lib/fatturazione/salvataggioFattura";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const db = supabase as unknown as {
  rpc(nome: string, args: { p_fattura: string }): PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

const motiviPrezzo: Record<string, string> = {
  fornitore: "Verifica l’anagrafica del fornitore e i suoi dati fiscali.",
  xml: "Senza XML il prezzo si conferma sul DDT.",
  divisa: "La valuta richiede una verifica manuale.",
  sconto_documento: "Verifica come ripartire lo sconto o la maggiorazione della fattura.",
  riferimento_ddt: "La fattura non dice numero e data del DDT: collegalo a mano.",
  ddt_mancante: "Il DDT citato non è in casa: collegalo o crealo dalla fattura.",
  ddt_ambiguo: "Controlla quali DDT corrispondono ai riferimenti della fattura.",
  ddt_da_collegare: "Conferma il collegamento al DDT.",
  riferimento_riga: "Indica a quale DDT appartiene la voce della fattura.",
  quantita_prezzo: "Controlla quantità, unità di misura e importo IVA esclusa.",
  articolo: "Conferma quale articolo del DDT corrisponde alla voce della fattura.",
  fattura_concorrente: "Controlla le altre fatture collegate allo stesso DDT.",
  ripartizione_manuale: "Controlla la ripartizione delle quantità già salvata.",
  consegna: "Controlla la consegna confermata e associa il materiale alla commessa.",
  consegna_da_confermare: "La bolla non è ancora confermata: conferma la consegna sul DDT e il prezzo segue.",
  valorizzazione_precedente: "Controlla il prezzo o la quantità registrati in precedenza.",
  altre_consegne: "Completa i prezzi degli altri DDT per aggiornare il prezzo in commessa.",
  automatico_disattivato: "L’azienda richiede la conferma del confronto prezzi.",
  verifica_fallita: "La verifica automatica richiede un controllo.",
};

const motiviCollegamento = ["riferimento_ddt", "ddt_mancante", "ddt_da_collegare", "ddt_ambiguo"];
const verificaConsegna = (motivo?: string) => motivo === "consegna" || motivo === "consegna_da_confermare" || motivo === "altre_consegne";
// L4b (07/12/2026): i motivi per cui la bolla che la fattura cita non c'è, e si può creare da lei.
const motiviBollaDaCreare = ["ddt_mancante"];

interface BolleDallaFattura { creati: Array<{ id: string; numero: string; righe: number }>; collegati: Array<{ id: string; numero: string }> }

export interface RiepilogoDdt {
  ddt: Array<{ id: string | null; numero: string; data: string | null; ddt_id: string | null;
    esito: "mancante" | "non_disponibile" | "fornitore_da_verificare" | "senza_destinazione" | "piu_destinazioni" | "collegato";
    destinazioni: Array<{ tipo: "commessa" | "magazzino"; id: string; codice: string | null; valida: boolean }> }>;
  completo: boolean; motivo: string; automatico: boolean; senza_costo: boolean; allineata: boolean; manuale: boolean; gestita_altrove: boolean;
  prezzi?: {
    stato: "in_verifica" | "aggiornata" | "confermata" | "pronta" | "parziale" | "da_verificare";
    motivo?: string;
    ddt_id?: string;
    riga?: number;
    riferimento?: string;
    confermate?: number;
    ddt_totali?: number;
    ddt_valorizzati?: number;
    ddt_pendenti?: Array<{ posizione: number; numero?: string; data?: string; motivo: string; ddt_id?: string; riga?: number }>;
    attesa_materiale?: string | null;
  } | null;
}

export function RiepilogoDdtFattura({ companyId, fatturaId, puoModificare, onCollegaDdt }: {
  companyId: string; fatturaId: string; puoModificare: boolean; onCollegaDdt?: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const aspetto = useAspettoOperativo();
  const q = useQuery({
    queryKey: ["fattura-ddt-riepilogo", companyId, fatturaId],
    queryFn: async () => {
      // RPC con controllo dell'azienda e dei permessi, anche quando il documento originale non è leggibile.
      const { data, error } = await db.rpc("fattura_ddt_riepilogo", { p_fattura: fatturaId });
      if (error) throw error;
      return data as unknown as RiepilogoDdt | null;
    },
    refetchInterval: ({ state }) => state.data?.prezzi?.stato === "in_verifica" ? 12_000 : false,
  });
  const allinea = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("fattura_ddt_allinea_commesse", { p_fattura: fatturaId });
      if (error) throw error;
      return data as string | null;
    },
    onSuccess: esito => {
      if (esito === "allineata") toast.success(t("Commesse aggiornate dai DDT"));
      else toast.info(t("Controlla le destinazioni e le quote della fattura"));
      refreshFinancialQueries(qc);
    },
    onError: e => toast.error(t("Commesse non aggiornate"), { description: messaggioSalvataggio(e) }),
  });
  // Con le bolle tutte caricate e l'interruttore spento, o una divisione fatta a mano che non torna:
  // il costo si divide come le bolle con un clic, e il clic è la conferma (23/11/2026).
  const comeLeBolle = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("fattura_ddt_applica_bolle", { p_fattura: fatturaId });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Costo diviso come le bolle"));
      refreshFinancialQueries(qc);
      void qc.invalidateQueries({ queryKey: ["fattura-ddt-riepilogo", companyId, fatturaId] });
      void qc.invalidateQueries({ queryKey: ["commessa-fatture-fornitori"] });
    },
    onError: e => toast.error(t("Costo non diviso"), { description: messaggioSalvataggio(e) }),
  });
  // La bolla che la fattura cita e che nessuno ha caricato: la crea la fattura, con le sue righe
  // di merce e i suoi prezzi. La merce entra solo quando si conferma la consegna sulla bolla.
  const creaBolle = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("fattura_crea_bolle", { p_fattura: fatturaId });
      if (error) throw error;
      return data as BolleDallaFattura;
    },
    onSuccess: esito => {
      const creati = esito?.creati ?? [];
      const collegati = esito?.collegati ?? [];
      const prima = creati[0] ?? collegati[0];
      const descrizione = [
        creati.length > 0 && t("Create: {elenco}.", { elenco: creati.map(c => c.numero).join(", ") }),
        collegati.length > 0 && t("Già in casa, collegate: {elenco}.", { elenco: collegati.map(c => c.numero).join(", ") }),
        creati.length > 0 && t("La merce entra quando confermi la consegna sulla bolla."),
      ].filter(Boolean).join(" ");
      toast.success(creati.length > 0 ? t("{n} bolle create dalla fattura", { n: creati.length }) : t("Bolle collegate alla fattura"), {
        description: descrizione,
        action: prima ? { label: t("Apri DDT"), onClick: () => navigate(percorsoDocumentoGenerale(`/azienda/ddt/${prima.id}`, aspetto?.generaleId)) } : undefined,
      });
      void qc.invalidateQueries({ queryKey: ["fattura-ddt-riepilogo", companyId, fatturaId] });
      void qc.invalidateQueries({ queryKey: ["ddt-ricezione"] });
      refreshFinancialQueries(qc);
    },
    onError: e => toast.error(t("Bolla non creata"), { description: messaggioSalvataggio(e) }),
  });
  const bottoneCreaBolle = puoModificare && (
    <button type="button" className="text-primary underline underline-offset-2 disabled:opacity-50" disabled={creaBolle.isPending}
      title={t("Crea le bolle che la fattura cita, con le sue righe di merce e i suoi prezzi. La merce entra solo quando confermi la consegna.")}
      onClick={() => { if (window.confirm(t("Creo dalla fattura le bolle che mancano, con le sue righe di merce e i suoi prezzi. Trasporto, sconti e spese restano fuori. La merce entra solo quando confermi la consegna. Continuare?"))) creaBolle.mutate(); }}>
      {creaBolle.isPending ? t("Creo le bolle…") : t("Crea la bolla dalla fattura")}
    </button>
  );
  const bottoneBolle = (sostituisce: boolean) => puoModificare && (
    <Button variant="link" size="sm" className="h-auto p-0 text-xs" disabled={comeLeBolle.isPending}
      onClick={() => { if (!sostituisce || window.confirm(t("Le quote scelte a mano vengono sostituite da quelle delle bolle. Continuare?"))) comeLeBolle.mutate(); }}>
      {comeLeBolle.isPending ? t("Divido…") : t("Dividi come le bolle")}
    </Button>
  );
  if (q.isError) return <p role="alert" className="basis-full text-xs text-destructive">{t("Verifica DDT non disponibile.")} <button className="underline" onClick={() => void q.refetch()}>{t("Riprova")}</button></p>;
  const p = q.data;
  const ddt = p?.ddt ?? [];
  if (!p || (!ddt.length && !p.prezzi)) return null;
  const mancanti = ddt.filter(d => d.esito === "mancante");
  const senzaDestinazione = ddt.filter(d => d.esito === "senza_destinazione");
  const daVerificare = ddt.filter(d => ["non_disponibile", "fornitore_da_verificare", "piu_destinazioni"].includes(d.esito));
  const trovati = ddt.filter(d => d.ddt_id && d.esito !== "non_disponibile").length;
  const destinazioni = [...new Map(ddt.flatMap(d => d.destinazioni).map(d => [`${d.tipo}:${d.id}`, d])).values()];
  const nomi = (righe: RiepilogoDdt["ddt"]) => righe.map(d => `${d.numero}${d.data ? ` (${d.data.split("-").reverse().join("/")})` : ""}`).join(", ");
  const prezzi = p.prezzi;
  const pendenti = prezzi?.ddt_pendenti ?? [];
  const mancantiSenzaAvvisoPrezzi = mancanti.filter(d => !pendenti.some(r => r.numero === d.numero && (r.data ?? null) === d.data));
  const consegnaDaControllare = verificaConsegna(prezzi?.motivo);
  const ddtPrezzi = prezzi?.ddt_id ?? ddt.find(d => d.ddt_id && d.esito !== "non_disponibile")?.ddt_id;
  const percorsoBolla = (id: string, motivo?: string) => percorsoDocumentoGenerale(
    `/azienda/ddt/${id}${verificaConsegna(motivo) ? "" : `?fatturaPrezzi=${encodeURIComponent(fatturaId)}`}`,
    aspetto?.generaleId,
  );
  const percorsoPrezzi = ddtPrezzi && percorsoBolla(ddtPrezzi, prezzi?.motivo);
  const contestoPrezzi = [
    prezzi?.riferimento && `DDT ${prezzi.riferimento}`,
    prezzi?.riga && t("riga {n} della fattura", { n: prezzi.riga }),
  ].filter(Boolean).join(" · ");
  return <div className="basis-full space-y-1.5 pt-1 text-xs [overflow-wrap:anywhere]" aria-label={t("Verifica DDT e commesse")}>
    {ddt.length > 0 && <details className="text-muted-foreground">
      <summary className="cursor-pointer">{t("{trovati} di {n} DDT collegati", { trovati, n: ddt.length })}</summary>
      {puoModificare && ddt.some(d => d.ddt_id && d.esito !== "non_disponibile") &&
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">{ddt.filter(d => d.ddt_id && d.esito !== "non_disponibile").map(d =>
          <Link key={d.id ?? d.ddt_id} className="text-primary underline underline-offset-2" to={percorsoBolla(d.ddt_id!, "consegna")}>
            {t("Apri DDT")} {d.numero}
          </Link>)}</div>}
    </details>}
    {mancantiSenzaAvvisoPrezzi.length > 0 && (mancantiSenzaAvvisoPrezzi.length > 3
      ? <details role="alert" className="text-amber-800 dark:text-amber-300">
          <summary className="cursor-pointer">{t("{n} DDT da collegare", { n: mancantiSenzaAvvisoPrezzi.length })}</summary>
          <p className="mt-0.5">{nomi(mancantiSenzaAvvisoPrezzi)}.</p>
        </details>
      : <p role="alert" className="text-amber-800 dark:text-amber-300">{t("{n} DDT da collegare: {elenco}.", { n: mancantiSenzaAvvisoPrezzi.length, elenco: nomi(mancantiSenzaAvvisoPrezzi) })}</p>)}
    {mancantiSenzaAvvisoPrezzi.length > 0 && !(prezzi && motiviBollaDaCreare.includes(prezzi.motivo ?? "")) && !pendenti.length && bottoneCreaBolle}
    {senzaDestinazione.length > 0 && <p role="alert" className="text-amber-800 dark:text-amber-300">{t("{n} DDT senza cantiere o magazzino: {elenco}.", { n: senzaDestinazione.length, elenco: nomi(senzaDestinazione) })}</p>}
    {daVerificare.length > 0 && <p role="alert" className="text-amber-800 dark:text-amber-300">{t("Verifica fornitore e destinazione dei DDT: {elenco}.", { elenco: nomi(daVerificare) })}</p>}
    {destinazioni.length > 0 && <p className="flex flex-wrap gap-x-3 gap-y-1"><span className="text-muted-foreground">{t("Destinazioni DDT:")}</span>{destinazioni.map(d =>
      d.tipo === "commessa" && d.valida ? <Link key={d.id} className="underline underline-offset-2" to={percorsoDocumentoGenerale(`/azienda/ordini/${d.id}`, aspetto?.generaleId)}>{d.codice || t("Commessa")}</Link>
        : <span key={`${d.tipo}:${d.id}`}>{d.tipo === "magazzino" ? t("Magazzino") : t("Commessa non disponibile")}</span>)}</p>}
    {ddt.length > 0 && !p.completo && !mancanti.length && !senzaDestinazione.length && !daVerificare.length && <p role="alert" className="text-amber-800 dark:text-amber-300">{p.motivo}</p>}
    {p.completo && <>
      {p.allineata ? <p className="text-muted-foreground">{t("Costi assegnati alle destinazioni dei DDT.")}</p>
        : p.gestita_altrove ? <p className="text-muted-foreground">{t("Il costo è gestito separatamente: verifica le quote nella sezione Commesse.")}</p>
          : p.manuale ? <div role="alert" className="flex flex-wrap items-baseline gap-x-2 text-amber-800 dark:text-amber-300">{t("Le commesse sono state scelte manualmente e non corrispondono ai DDT.")}{bottoneBolle(true)}</div>
            : p.senza_costo ? <p className="text-muted-foreground">{t("Destinazioni riconosciute. Il costo verrà ripartito dopo la contabilizzazione.")}</p>
              : !p.automatico ? <div className="flex flex-wrap items-baseline gap-x-2 text-muted-foreground">{t("Tutte le bolle sono caricate.")}{bottoneBolle(false)}</div>
                : puoModificare && <Button variant="link" size="sm" className="h-auto p-0 text-xs" disabled={allinea.isPending} onClick={() => allinea.mutate()}>{allinea.isPending ? t("Aggiornamento…") : t("Aggiorna commesse dai DDT")}</Button>}
    </>}
    {prezzi?.stato === "in_verifica" && <p role="status" className="text-muted-foreground">{t("Verifica automatica dei prezzi in corso.")}</p>}
    {prezzi?.stato === "aggiornata" && <p role="status" className="text-muted-foreground">{t("Prezzi aggiornati automaticamente in commessa.")}</p>}
    {prezzi?.stato === "confermata" && <p className="text-muted-foreground">{t("Prezzi confermati manualmente.")}</p>}
    {!!prezzi?.ddt_valorizzati && <p role="status" className="text-muted-foreground">{t("{ddt_valorizzati} di {ddt_totali} DDT valorizzati.", { ddt_valorizzati: String(prezzi.ddt_valorizzati ?? ""), ddt_totali: String(prezzi.ddt_totali ?? "") })}</p>}
    {prezzi?.attesa_materiale && <p className="text-muted-foreground">
      {t("Prezzo medio in attesa degli altri DDT del materiale.")}{" "}
      <Link className="underline underline-offset-2" to={percorsoBolla(prezzi.attesa_materiale, "altre_consegne")}>{t("Apri DDT")}</Link>
    </p>}
    {pendenti.length > 0 && (
      <div className="space-y-1 rounded-md border border-amber-500/30 bg-amber-500/5 px-2 py-1.5">
        <p role="alert" className="font-semibold text-amber-900 dark:text-amber-200">{t("{n} DDT da confermare", { n: pendenti.length })}</p>
        <ul className="space-y-1">
          {pendenti.map(r => <li key={r.posizione}>
            <span className="font-medium">{r.numero ? `DDT ${r.numero}` : t("Riferimento {posizione}", { posizione: String(r.posizione ?? "") })}</span>{" "}
            {r.riga ? <span className="text-muted-foreground">· {t("Riga {riga}", { riga: String(r.riga ?? "") })} ·{" "}</span> : "· "}
            {t(motiviPrezzo[r.motivo] ?? motiviPrezzo.verifica_fallita)}{" "}
            {r.ddt_id && <Link className="text-primary underline underline-offset-2" to={percorsoBolla(r.ddt_id, r.motivo)}>
              {verificaConsegna(r.motivo) ? t("Apri DDT") : t("Verifica sul DDT")}
            </Link>}
          </li>)}
        </ul>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {puoModificare && onCollegaDdt && pendenti.some(r => motiviCollegamento.includes(r.motivo)) && (
            <button type="button" className="text-primary underline underline-offset-2" onClick={onCollegaDdt}>{t("Collega DDT")}</button>
          )}
          {pendenti.some(r => motiviBollaDaCreare.includes(r.motivo)) && bottoneCreaBolle}
        </div>
      </div>
    )}
    {prezzi && pendenti.length === 0 && (prezzi.stato === "da_verificare" || prezzi.stato === "pronta") && (
      <div className="space-y-1 rounded-md border border-amber-500/30 bg-amber-500/5 px-2 py-1.5">
        <p role="status" className="text-amber-900 dark:text-amber-200">
          <strong>{t("Prezzi in commessa da confermare.")}</strong>{" "}
          {prezzi.stato === "pronta" ? t("Controlla e conferma il confronto sul DDT.") : t(motiviPrezzo[prezzi.motivo ?? ""] ?? motiviPrezzo.verifica_fallita)}
          {contestoPrezzi && <> ({contestoPrezzi})</>}
        </p>
        {!!prezzi.confermate && <p className="text-muted-foreground">{t("Righe confermate manualmente: {confermate}.", { confermate: String(prezzi.confermate ?? "") })}</p>}
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {puoModificare && motiviCollegamento.includes(prezzi.motivo ?? "") && onCollegaDdt && (
            <button type="button" className="text-primary underline underline-offset-2" onClick={onCollegaDdt}>{t("Collega DDT")}</button>
          )}
          {motiviBollaDaCreare.includes(prezzi.motivo ?? "") && bottoneCreaBolle}
          {percorsoPrezzi && prezzi.motivo !== "fornitore" && (
            <Link className="text-primary underline underline-offset-2" to={percorsoPrezzi}>
              {consegnaDaControllare ? t("Apri DDT") : t("Verifica prezzi sul DDT")}
            </Link>
          )}
        </div>
      </div>
    )}
  </div>;
}
