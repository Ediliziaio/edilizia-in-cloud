import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/usePermissions";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

export type PersonaWhatsApp = {
  chiave: string;
  nome: string;
  utente: string | null;
  profilo: string | null;
  telefono: string | null;
  stato: string;
  modo: string;
  ruolo?: string;
};
export type Linea = { id: string; da: string; locale: boolean; testo: string };
type Dettaglio = {
  cantieri: string[] | null;
  oltre: boolean;
  grants: string[];
  opzioni: Linea[];
  avvisi: { linea: string; stato: string }[];
};

async function api<T>(
  company_id: string,
  action: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  const { data, error } = await supabase.functions.invoke(
    "whatsapp-personale",
    { body: { company_id, action, ...params } },
  );
  if (error || !data) {
    throw new Error("Verifica i permessi e aggiorna la pagina.");
  }
  return data;
}
export const leggiRubrica = (azienda: string, page: number, search: string) =>
  api<{ persone: PersonaWhatsApp[]; oltre: boolean }>(azienda, "list", { page, search });

export async function numeroLibero(azienda:string,phone:string){
  return (await api<{available:boolean}>(azienda,"check-new",{phone})).available;
}

export async function invita(
  company: string,
  phone: string,
  linea: Linea,
  persona: { key: string } | { hr: string },
) {
  const { stato } = await api<{ stato: string }>(company, "invite", {
    ...persona,
    phone,
    line: linea.id,
    preview: linea.testo,
    sender: linea.da,
    confirm: true,
  });
  if (stato === "accettato") toast.success("Avviso accettato dal canale");
  else {toast.error(
      stato === "incerto"
        ? "Verifica l’esito sul telefono prima di riprovare"
        : "Avviso rifiutato dal canale",
    );}
}
export function Benvenuto(
  { azienda, onChange, value }: {
    azienda: string;
    value: Linea | null;
    onChange: (l: Linea | null) => void;
  },
) {
  const q = useQuery({
    queryKey: ["wa-linee", azienda],
    queryFn: () => api<{ opzioni: Linea[] }>(azienda, "setup"),
  });
  if (q.isError) {
    return <p>Avvisi non disponibili. Puoi comunque salvare il profilo.</p>;
  }
  if (!q.data) return <p>Verifica dei numeri operativi…</p>;
  return (
    <div className="space-y-2">
      <label>
        Benvenuto alla creazione
        <select
          className="block rounded-md border bg-background p-2 w-full"
          value={value?.id ?? ""}
          onChange={(e) =>
            onChange(
              q.data.opzioni.find((o) => o.id === e.target.value) ?? null,
            )}
        >
          <option value="">Non inviare</option>
          {q.data.opzioni.map((l) => (
            <option key={l.id} value={l.id}>
              Invia da {l.locale ? "QR Code" : "Meta"} +{l.da}
            </option>
          ))}
        </select>
      </label>
      {value && (
        <p className="rounded-lg bg-muted p-2">
          Al salvataggio verrà inviato questo messaggio — {value.testo}
        </p>
      )}
      {!q.data.opzioni.length && <Istruzioni />}
    </div>
  );
}
function Istruzioni() {
  return (
    <p className="text-sm text-muted-foreground">
      Collega un numero operativo e attiva Silvio. Per Meta serve il modello
      italiano approvato silvio_benvenuto, con il solo corpo e una variabile per
      il numero aziendale.
    </p>
  );
}

export function LinkWhatsAppPersonale() {
  const p = usePermissions(), azienda = useEffectiveCompanyId();
  if (!azienda || !p.isAdmin || p.isLoading || p.solaLettura) return null;
  return <Rubrica key={azienda} azienda={azienda} />;
}
function Rubrica({ azienda }: { azienda: string }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="my-3 rounded-xl border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <strong>WhatsApp operativo · Persone e permessi</strong>
          <p className="text-muted-foreground">
            Accessi condivisi tra WhatsApp e WhatsApp QR Code, anche senza account.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Chiudi" : "Chi può scrivere?"}
        </Button>
      </div>
      {open && <ElencoRubrica azienda={azienda} />}
    </section>
  );
}
/** L'elenco con la ricerca: nel riquadro delle pagine WhatsApp e nel pannello del Personale. */
export function ElencoRubrica({ azienda, hr = false, cerca = "", onScheda }: {
  azienda: string; hr?: boolean; cerca?: string; onScheda?: () => void;
}) {
  const [page, setPage] = useState(0),
    [search, setSearch] = useState(cerca),
    [input, setInput] = useState(cerca);
  const q = useQuery({
    queryKey: ["wa-rubrica", azienda, page, search],
    retry: false,
    queryFn: () => leggiRubrica(azienda, page, search),
  });
  return (
    <>
      <form
        className="my-3 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(0);
          setSearch(input.trim());
        }}
      >
        <Input
          className="w-56"
          placeholder="Nome o cognome"
          aria-label="Cerca persona"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <Button size="sm">Cerca</Button>
        {!hr && (
          <Link
            className="text-primary underline"
            to="/azienda/personale?tab=profili"
          >
            Gestisci personale
          </Link>
        )}
      </form>
      {q.isError
        ? (
          <button onClick={() => q.refetch()}>
            Rubrica non disponibile · Riprova
          </button>
        )
        : !q.data
        ? <p>Verifica in corso…</p>
        : (
          <>
            {!q.data.persone.length && <p>Nessuna persona trovata.</p>}
            {q.data.persone.map((r) => (
              <RigaPersonaWhatsApp
                key={[r.chiave, r.modo, r.telefono, r.stato].join("-")}
                r={r}
                azienda={azienda}
                onScheda={onScheda}
              />
            ))}
            <div className="flex items-center justify-end gap-3 pt-2">
              <Button
                size="sm"
                variant="outline"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              >
                Indietro
              </Button>
              {page + 1}
              <Button
                size="sm"
                variant="outline"
                disabled={!q.data.oltre}
                onClick={() => setPage(page + 1)}
              >
                Avanti
              </Button>
            </div>
          </>
        )}
      <p className="mt-2 text-xs text-muted-foreground">
        Stato del numero principale. Anche gli altri telefoni collegati
        seguono le restrizioni della persona. I permessi del gestionale
        restano validi.
      </p>
    </>
  );
}
export function RigaPersonaWhatsApp({ azienda, r, onScheda, senzaScheda }: {
  azienda: string; r: PersonaWhatsApp; onScheda?: () => void; senzaScheda?: boolean;
}) {
  const cache = useQueryClient();
  const [modo, setModo] = useState(r.modo), [open, apri] = useState(false);
  const key = r.chiave;
  const q = useQuery({
    queryKey: ["wa-persona", azienda, key, r.telefono, r.modo],
    enabled: open,
    retry: false,
    queryFn: () =>
      api<Dettaglio>(azienda, "detail", { key, phone: r.telefono }),
  });
  const m = useMutation({
    mutationFn: async (l: Linea | null) => {
      if (l) await invita(azienda, r.telefono!, l, { key });
      else await api(azienda, "mode", { key, mode: modo });
    },
    onError: () =>
      toast.error("Operazione non confermata. Aggiorna e verifica lo stato."),
    onSettled: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["wa-rubrica", azienda] }),
        cache.invalidateQueries({ queryKey: ["wa-persona", azienda, key] }),
      ]);
    },
  });
  const d = q.data;
  return (
    <article className="border-t py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-40 flex-1">
          <strong>{r.nome}</strong>
          <p className="text-xs text-muted-foreground">
            {r.telefono ? "+" + r.telefono : "—"} ·{" "}
            {r.utente ? "Con account" : "Senza account"}{" "}
            {r.ruolo && "· " + r.ruolo}
          </p>
        </div>
        <span
          className={"rounded-full px-2 py-1 text-xs " +
            (r.stato === "Riconosciuto"
              ? "bg-emerald-50 text-emerald-800"
              : "bg-muted")}
        >
          {r.stato}
        </span>
        {r.profilo && !senzaScheda && (
          <Link
            className="text-primary underline"
            to={"/azienda/personale?tab=profili&hr_profilo=" + r.profilo}
            onClick={onScheda}
          >
            Scheda HR
          </Link>
        )}
        <select
          className="rounded-md border bg-background p-2"
          aria-label={"Permessi di " + r.nome}
          value={modo}
          disabled={m.isPending}
          onChange={(e) => setModo(e.target.value)}
        >
          <option value="ruolo">Come da ruolo</option>
          <option value="lettura">Sola lettura</option>
          <option value="sospeso">Sospeso</option>
        </select>
        {modo !== r.modo
          ? (
            <Button
              size="sm"
              disabled={m.isPending}
              onClick={() => m.mutate(null)}
            >
              Salva permessi
            </Button>
          )
          : r.ruolo && r.modo !== "sospeso" && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => apri(!open)}
            >
              {open ? "Chiudi" : "Cantieri e avviso"}
            </Button>
          )}
      </div>
      {open && modo === r.modo && (
        <div className="mt-3 space-y-3 rounded-lg bg-muted/40 p-3">
          {q.isError
            ? <p>Verifica non riuscita. Aggiorna la rubrica.</p>
            : !d
            ? <p>Controllo dei cantieri…</p>
            : (
              <>
                <p>
                  <strong>Cantieri</strong> · {d.cantieri === null
                    ? "Accesso aziendale"
                    : d.cantieri.join(", ") || "Nessuna assegnazione"}{" "}
                  {d.oltre && " (primi 100)"}
                </p>
                <p>
                  <strong>Invii operativi</strong> · {Object.entries({
                    "rapportino.write": "Rapportini",
                    "ddt.write": "Bolle",
                    "foto.write": "Foto",
                    "presenze.write": "Presenze",
                    "segnalazione.write": "Segnalazioni",
                    "spese.write": "Spese",
                    "fasi.write": "Fasi",
                  }).filter(([g]) => d.grants.includes(g)).map(([, v]) =>
                    v
                  ).join(" · ") || "Nessuno"}
                </p>
                {!d.opzioni.length && <Istruzioni />}
                {d.opzioni.map((l) => {
                  const stato = d.avvisi.find((a) => a.linea === l.id)?.stato;
                  return (
                    <div key={l.id} className="space-y-2">
                      <strong>
                        {l.locale ? "QR Code" : "Meta"} +{l.da} → +{r.telefono}
                      </strong>
                      <p className="rounded-lg border bg-background p-3">
                        {l.testo}
                      </p>
                      {stato
                        ? <p>Avviso · {stato.replace("_", " ")}</p>
                        : (
                          <Button
                            disabled={m.isPending || q.isFetching}
                            size="sm"
                            onClick={() => m.mutate(l)}
                          >
                            Invia benvenuto a {r.nome}
                          </Button>
                        )}
                    </div>
                  );
                })}
              </>
            )}
        </div>
      )}
    </article>
  );
}
