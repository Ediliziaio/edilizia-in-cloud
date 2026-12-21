import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import type { ContoContabile } from "@/lib/contabilita/libroGiornale";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Modello = Pick<ContoContabile, "codice" | "descrizione" | "natura"> & {
  sezione: string;
  voce: string;
  mastro: string | null;
};

function statoModello(m: Modello, conti: ContoContabile[]) {
  if (
    conti.some((c) => c.codice === m.codice || c.codice_standard === m.codice)
  )
    return "Codice in uso";
  if (
    conti.some(
      (c) => c.descrizione.trim().toLowerCase() === m.descrizione.toLowerCase(),
    )
  )
    return "Nome in uso";
  if (
    !conti.some(
      (c) =>
        c.codice === m.mastro &&
        c.attivo &&
        !c.movimentabile &&
        c.natura === m.natura &&
        c.sezione_cee === m.sezione,
    )
  )
    return "Verifica mastro";
  return "";
}

export function CatalogoCosti({
  companyId,
  conti,
}: {
  companyId: string;
  conti: ContoContabile[];
}) {
  const { isImpersonating, role } = useAuth();
  const lettura = isImpersonating || role !== "company_admin";
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [scelti, setScelti] = useState<string[]>([]);
  const [tutti, setTutti] = useState(false);
  const catalogo = useQuery({
    queryKey: ["contabilita-catalogo-standard"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "contabilita_catalogo_standard" as never,
      );
      if (error) throw error;
      return (data as unknown as Modello[])
        .filter(
          (m) =>
            m.mastro &&
            (m.natura === "costo" || ["13.21", "20.06"].includes(m.codice)),
        )
        .sort((a, b) => a.codice.localeCompare(b.codice));
    },
  });
  const righe = (catalogo.data ?? []).map((m) => ({
    ...m,
    stato: statoModello(m, conti),
  }));
  const visibili = righe.filter(
    (m) =>
      (tutti || !m.stato) &&
      search
        .toLowerCase()
        .trim()
        .split(/\s+/)
        .every((q) =>
          [m.codice, m.descrizione, m.voce, m.natura]
            .join(" ")
            .toLowerCase()
            .includes(q),
        ),
  );
  const disponibili = visibili.filter((m) => !m.stato).map((m) => m.codice);
  const inclusi = disponibili.every((c) => scelti.includes(c));
  const selezione = righe
    .filter((m) => !m.stato && scelti.includes(m.codice))
    .map((m) => m.codice);
  function chiudi() {
    setOpen(false);
    setScelti([]);
    setSearch("");
    setTutti(false);
  }
  const aggiungi = useMutation({
    mutationFn: async () => {
      if (lettura || !selezione.length)
        throw new Error("Selezione non consentita");
      const { error } = await supabase.rpc(
        "contabilita_integra_costi" as never,
        { p_company: companyId, p_codici: selezione } as never,
      );
      if (error) throw error;
    },
    onSuccess: () => {
      chiudi();
      toast.success("Piano dei conti aggiornato");
      void qc.invalidateQueries({ queryKey: ["paghe-conti", companyId] });
      void qc.invalidateQueries({
        queryKey: ["contabilita-generale", companyId, "conti"],
      });
    },
    onError: (e) => toast.error(messaggioErrore(e)),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(v) =>
        v ? setOpen(true) : !aggiungi.isPending && chiudi()
      }
    >
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Catalogo costi
      </Button>
      <DialogContent className="max-w-3xl max-h-[90dvh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Costi e conti collegati alle paghe</DialogTitle>
          <DialogDescription>
            {lettura
              ? "Solo consultazione. Un amministratore aziendale può aggiungere i conti."
              : "Verifica i conti equivalenti con nomi diversi. Aggiungi solo quelli necessari, senza registrare movimenti."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Input
            className="min-w-40 flex-1"
            type="search"
            aria-label="Cerca nel catalogo"
            placeholder="Cerca per nome, codice o voce CEE"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <label>
            <input
              type="checkbox"
              checked={tutti}
              onChange={(e) => setTutti(e.target.checked)}
            />{" "}
            Mostra anche i conti in uso o incompatibili
          </label>
        </div>
        {catalogo.isError ? (
          <Button variant="outline" onClick={() => void catalogo.refetch()}>
            Catalogo non disponibile · Riprova
          </Button>
        ) : catalogo.isLoading ? (
          <p role="status">Caricamento…</p>
        ) : !visibili.length ? (
          <p>Nessun conto con questi filtri.</p>
        ) : (
          <div className="min-h-0 overflow-auto divide-y rounded-md border text-sm">
            {visibili.map((m) => (
              <label
                key={m.codice}
                className="flex items-center gap-3 p-2 hover:bg-muted"
              >
                {!lettura && (
                  <input
                    type="checkbox"
                    disabled={!!m.stato || aggiungi.isPending}
                    checked={selezione.includes(m.codice)}
                    onChange={(e) =>
                      setScelti(
                        e.target.checked
                          ? [...scelti, m.codice]
                          : scelti.filter((c) => c !== m.codice),
                      )
                    }
                  />
                )}
                <span className="font-mono">{m.codice}</span>
                <span className="flex-1">{m.descrizione}</span>
                <span className="text-xs text-muted-foreground">
                  {m.stato || m.natura} · {m.voce}
                </span>
              </label>
            ))}
          </div>
        )}
        <DialogFooter>
          {!lettura && (
            <Button
              variant="ghost"
              disabled={!disponibili.length || aggiungi.isPending}
              onClick={() =>
                setScelti(
                  inclusi
                    ? scelti.filter((c) => !disponibili.includes(c))
                    : [...new Set([...scelti, ...disponibili])],
                )
              }
            >
              {inclusi && disponibili.length
                ? "Deseleziona visibili"
                : "Seleziona visibili"}{" "}
              ({disponibili.length})
            </Button>
          )}
          <Button
            variant="outline"
            disabled={aggiungi.isPending}
            onClick={chiudi}
          >
            Chiudi
          </Button>
          {!lettura && (
            <Button
              disabled={!selezione.length || aggiungi.isPending}
              onClick={() => aggiungi.mutate()}
            >
              Aggiungi al piano ({selezione.length})
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
