import {
  COLONNE_DDT_COLLEGABILE,
  messaggioPrezzoBolla,
  salvaCollegamentoDdt,
  type DdtCollegabile,
} from "@/lib/fatturazione/collegaDdt";
import { dataBolla, giornoRegistrazioneDiverso } from "../../../shared/acquisti/dataBolla";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { documentiDb as db } from "@/lib/ddt/documentiPersistenti";
import { useDebounce } from "@/hooks/useDebounce";
import { formatDateShort } from "@/lib/formatters";
import { messaggioSalvataggio } from "@/lib/fatturazione/salvataggioFattura";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function CollegaDdtFattura({
  fatturaId,
  companyId,
  fornitoreId,
  onSalvato,
}: {
  fatturaId: string;
  companyId: string;
  fornitoreId?: string | null;
  onSalvato?: () => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [ricerca, setRicerca] = useState("");
  const [riferimento, setRiferimento] = useState(false);
  const [numero, setNumero] = useState("");
  const [data, setData] = useState("");
  const termine = useDebounce(ricerca.trim(), 250);
  const q = useQuery<DdtCollegabile[]>({
    queryKey: [
      "fattura-ddt-disponibili",
      companyId,
      fatturaId,
      fornitoreId,
      termine,
    ],
    enabled: !riferimento,
    queryFn: async () => {
      let query = db
        .from("ddt_ricezione")
        .select(COLONNE_DDT_COLLEGABILE)
        .eq("company_id", companyId)
        .order("data_ricezione", { ascending: false })
        .order("id")
        .limit(51);
      if (fornitoreId) query = query.eq("supplier_id", fornitoreId);
      if (termine)
        query = query.ilike("numero_ddt", `%${termine.replace(/[%_]/g, "")}%`);
      const { data: righe, error } = await query;
      if (error) throw error;
      return righe ?? [];
    },
  });
  const salva = useMutation({
    mutationFn: (d?: DdtCollegabile) =>
      salvaCollegamentoDdt({
        companyId,
        fatturaId,
        ddtId: d?.id,
        numero: d?.numero_ddt ?? numero,
        // Con una bolla vera conta la data del documento; a mano, quella scritta nel campo.
        data: d ? dataBolla(d) : data || null,
      }),
    onSuccess: async (esito) => {
      toast.success(t("DDT collegato alla fattura"), { description: messaggioPrezzoBolla(esito?.prezzo) ?? undefined });
      refreshFinancialQueries(qc);
      await Promise.all(
        [
          "fattura-collegamenti",
          "fattura-confronto",
          "fatture-ricevute",
          "fattura-ricevuta-riepilogo",
        ].map((k) => qc.invalidateQueries({ queryKey: [k] })),
      );
      onSalvato?.();
    },
    onError: (e) =>
      toast.error(t("DDT non collegato"), {
        description: messaggioSalvataggio(e),
      }),
  });
  return (
    <div className="space-y-3">
      <div
        className="flex gap-2"
        role="group"
        aria-label={t("Tipo di collegamento DDT")}
      >
        <Button
          size="sm"
          variant={riferimento ? "ghost" : "secondary"}
          onClick={() => setRiferimento(false)}
          disabled={salva.isPending}
        >
          {t("DDT caricati")}
        </Button>
        <Button
          size="sm"
          variant={riferimento ? "secondary" : "ghost"}
          onClick={() => setRiferimento(true)}
          disabled={salva.isPending}
        >
          {t("Solo riferimento")}
        </Button>
      </div>
      {riferimento ? (
        <>
          <p className="text-xs text-muted-foreground">
            {t("Registra numero e data se la bolla non è stata caricata. Potrai collegare l’originale in seguito.")}
          </p>
          <Input
            value={numero}
            onChange={(e) => setNumero(e.target.value)}
            maxLength={100}
            placeholder={t("Numero DDT")}
            aria-label={t("Numero DDT")}
          />
          <Input
            type="date"
            value={data}
            onChange={(e) => setData(e.target.value)}
            aria-label={t("Data DDT")}
          />
          <Button
            size="sm"
            className="w-full"
            disabled={!numero.trim() || salva.isPending}
            onClick={() => salva.mutate(undefined)}
          >
            {t("Salva riferimento")}
          </Button>
        </>
      ) : (
        <>
          <Input
            aria-label={t("Cerca DDT per numero")}
            placeholder={t("Cerca il numero DDT…")}
            value={ricerca}
            onChange={(e) => setRicerca(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {fornitoreId
              ? t("Bolle del fornitore della fattura.")
              : t("Bolle dell’azienda: controlla il fornitore prima di collegare.")}
          </p>
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {q.isFetching ? (
              <p role="status" className="p-2 text-xs">
                {t("Cerco i DDT…")}
              </p>
            ) : q.isError ? (
              <p role="alert" className="text-xs text-destructive">
                {messaggioSalvataggio(q.error)}{" "}
                <button className="underline" onClick={() => void q.refetch()}>
                  {t("Riprova")}
                </button>
              </p>
            ) : !q.data?.length ? (
              <p className="p-2 text-xs text-muted-foreground">
                {t("Nessun DDT trovato. Carica la bolla o registra il solo riferimento.")}
              </p>
            ) : (
              q.data.slice(0, 50).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  disabled={salva.isPending}
                  onClick={() => salva.mutate(d)}
                  className="block w-full rounded-md border p-2 text-left text-sm hover:bg-muted disabled:opacity-50"
                >
                  <span className="font-medium">
                    {d.numero_ddt || t("Senza numero")}
                  </span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {formatDateShort(dataBolla(d) ?? d.data_ricezione)}
                    {giornoRegistrazioneDiverso(d) && (
                      <span className="ml-1">
                        {t("· registrata il {data}", { data: formatDateShort(giornoRegistrazioneDiverso(d)!) })}
                      </span>
                    )}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {d.suppliers?.name || t("Fornitore da associare")} ·{" "}
                    {d.orders?.order_code ? t("Commessa {order_code}", { order_code: d.orders.order_code }) : d.destinazione === "cantiere"
                      ? t("Consegna in cantiere")
                      : d.destinazione === "magazzino"
                        ? t("Magazzino")
                        : t("Destinazione da verificare")}
                  </span>
                </button>
              ))
            )}
          </div>
          {(q.data?.length ?? 0) > 50 && (
            <p className="text-xs text-muted-foreground">
              {t("Primi 50 DDT: cerca il numero per trovare gli altri.")}
            </p>
          )}
        </>
      )}
      {salva.isError && (
        <p role="alert" className="text-xs text-destructive">
          {messaggioSalvataggio(salva.error)}
        </p>
      )}
      {salva.isPending && (
        <p role="status" className="text-xs">
          {t("Salvataggio in corso…")}
        </p>
      )}
    </div>
  );
}
