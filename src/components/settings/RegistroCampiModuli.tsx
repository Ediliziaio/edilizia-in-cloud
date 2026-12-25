/**
 * Impostazioni → Campi personalizzati → scheda «Rapportini e verbali».
 *
 * I campi che l'azienda ha aggiunto ai moduli di cantiere, letti dal registro unico
 * (`v_campi_personalizzati_azienda`). Sola lettura: si modificano dove vivono, nell'editor del modulo —
 * il perché sta in `MODIFICA_IN_LOCO` (src/lib/custom-fields/registroCampi.ts).
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, ArrowUpRight, Search } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePermissions } from "@/hooks/usePermissions";
import { useRegistroCampi } from "@/hooks/useRegistroCampi";
import { userErrorMessage } from "@/lib/userErrorMessage";
import {
  OGGETTI_MODULO, VOCI_LIBERE_FUORI_DAL_REGISTRO, chiaviDoppieFraModuli, doveSiCompila, normalizzaNomeCampo,
  stampaCampoRegistro, tipoCampoRegistro,
} from "@/lib/custom-fields/registroCampi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const EDITOR = {
  modulo_rapportino: "/azienda/impostazioni/rapportini-cantiere#campi-propri",
  modulo_verbale: "/azienda/impostazioni/rapportini-cantiere#verbali",
} as const;

export function RegistroCampiModuli() {
  const tr = useT();
  const permessi = usePermissions();
  const { data = [], isPending, isError, error, refetch } = useRegistroCampi(true);
  const [cerca, setCerca] = useState("");

  const campi = useMemo(
    () => data.filter((c) => c.provenienza === "modulo_cantiere"),
    [data],
  );
  const filtrati = useMemo(() => {
    const q = normalizzaNomeCampo(cerca);
    if (!q) return campi;
    return campi.filter((c) =>
      [c.nome, c.chiave, c.modulo_nome ?? "", c.unita ?? ""].some((v) => normalizzaNomeCampo(v).includes(q)));
  }, [campi, cerca]);

  // I campi dell'altro impianto che portano lo stesso nome di uno di questi: lo stesso avviso, dall'altro verso.
  const doppiConAltri = useMemo(() => {
    const altri = new Map<string, string[]>();
    for (const c of data) {
      if (c.provenienza === "modulo_cantiere" || c.archiviato) continue;
      const k = normalizzaNomeCampo(c.nome);
      altri.set(k, [...(altri.get(k) ?? []), c.oggetto]);
    }
    return campi
      .filter((c) => !c.archiviato && altri.has(normalizzaNomeCampo(c.nome)))
      .map((c) => ({ nome: c.nome, oggetti: altri.get(normalizzaNomeCampo(c.nome)) ?? [] }));
  }, [data, campi]);

  // La stessa chiave in due moduli diversi, con etichetta o tipo diversi: possibile da quando i moduli sono più
  // d'uno, e i valori finiscono comunque nello stesso `campi_extra`.
  const chiaviDoppie = useMemo(() => chiaviDoppieFraModuli(campi), [campi]);

  if (!permessi.isLoading && permessi.canViewSettingsOrders !== true) {
    return (
      <p role="status" className="mt-3 rounded-md border p-4 text-sm text-muted-foreground">
        {tr("Per vedere i campi dei rapportini e dei verbali serve anche il permesso di lettura sulle impostazioni delle commesse. Nessun campo è stato caricato.")}
      </p>
    );
  }

  if (isError) {
    return (
      <Alert variant="destructive" className="mt-3">
        <AlertCircle className="h-4 w-4" />
        <AlertTitle>{tr("Registro dei campi non disponibile")}</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>{userErrorMessage(error, "Non è stato possibile leggere i campi dei moduli di cantiere.")}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>{tr("Riprova")}</Button>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <section className="space-y-3 pt-3" aria-label={tr("Campi dei rapportini e dei verbali")}>
      <div className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
        <p>
          {tr("Gli stessi campi personalizzati, dal lato del cantiere. I valori restano dentro il rapportino o il verbale, con l’etichetta e il tipo di quando sono stati scritti: cambiare il modello non riscrive il passato.")}
        </p>
        <p className="mt-1">
          {tr("Qui si guardano. Si modificano nel loro editor, che conosce tutto lo schema del modulo.")}
        </p>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-9 pl-8 max-md:h-11"
            placeholder={tr("Cerca")}
            aria-label={tr("Cerca nei campi dei moduli")}
            value={cerca}
            onChange={(e) => setCerca(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm" className="max-md:h-11">
            <Link to={EDITOR.modulo_rapportino}>{tr("Modulo del rapportino")} <ArrowUpRight className="ml-1 h-4 w-4" /></Link>
          </Button>
          <Button asChild variant="outline" size="sm" className="max-md:h-11">
            <Link to={EDITOR.modulo_verbale}>{tr("Modelli di verbale")} <ArrowUpRight className="ml-1 h-4 w-4" /></Link>
          </Button>
        </div>
      </div>

      {doppiConAltri.length > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-orange-300 bg-orange-50/60 p-2.5 text-xs text-orange-800 dark:border-orange-900/40 dark:bg-orange-950/20 dark:text-orange-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {tr("Lo stesso nome è usato anche nell’altro impianto:")}{" "}
            {doppiConAltri.map((d) => `«${d.nome}»`).join(", ")}
            {tr(". Non è un errore, ma controlla che significhino la stessa cosa.")}
          </span>
        </div>
      )}

      {chiaviDoppie.length > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-orange-300 bg-orange-50/60 p-2.5 text-xs text-orange-800 dark:border-orange-900/40 dark:bg-orange-950/20 dark:text-orange-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {tr("Due moduli usano la stessa chiave per campi diversi:")}{" "}
            {chiaviDoppie.map((d) => `«${d.chiave}» (${d.moduli.map((m) => m.modulo_nome || "?").join(", ")})`).join("; ")}
            {tr(". Il valore finisce nello stesso posto dentro il rapportino: nei totali e negli export le due cose si sommano.")}
          </span>
        </div>
      )}

      {isPending ? (
        <p role="status" className="py-12 text-center text-sm text-muted-foreground">{tr("Caricamento...")}</p>
      ) : campi.length === 0 ? (
        <p className="rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
          {tr("Nessun campo nei moduli di cantiere. Si aggiungono nel modulo del rapportino o in un modello di verbale.")}
        </p>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40">
                <TableHead className="text-xs font-semibold uppercase tracking-wider">{tr("Nome del campo")}</TableHead>
                <TableHead className="text-xs font-semibold uppercase tracking-wider">{tr("Dove si compila")}</TableHead>
                <TableHead className="text-xs font-semibold uppercase tracking-wider">{tr("Nella stampa")}</TableHead>
                <TableHead className="text-xs font-semibold uppercase tracking-wider">{tr("Documenti")}</TableHead>
                <TableHead className="w-10"><span className="sr-only">{tr("Azioni")}</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtrati.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-12 text-center text-muted-foreground">{tr("Nessun campo trovato.")}</TableCell>
                </TableRow>
              ) : filtrati.map((c) => (
                <TableRow key={`${c.modulo_id}:${c.chiave}`}>
                  <TableCell className="text-sm font-medium">
                    {c.nome || <span className="text-muted-foreground">{tr("senza nome")}</span>}
                    <span className="block text-xs font-normal text-muted-foreground">
                      {tr(tipoCampoRegistro(c.tipo))}
                      {c.unita ? ` · ${c.unita}` : ""}
                      {c.obbligatorio ? ` · ${tr("obbligatorio")}` : ""}
                    </span>
                    {c.archiviato && (
                      <Badge variant="outline" className="mt-1 px-1.5 py-0 text-[10px] font-normal">{tr("archiviato")}</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    <span className="block">{tr(OGGETTI_MODULO[c.oggetto] ?? c.oggetto)}</span>
                    <span className="block text-xs">{c.modulo_nome}</span>
                    <span className="block text-xs">{tr(doveSiCompila(c))}</span>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{tr(stampaCampoRegistro(c.stampa))}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {c.documenti_con_valore === 0
                      ? tr("mai compilato")
                      : c.documenti_con_valore === 1
                        ? tr("1 documento")
                        : tr("{n} documenti", { n: String(c.documenti_con_valore) })}
                  </TableCell>
                  <TableCell>
                    <Button asChild variant="ghost" size="sm" className="h-8 max-md:h-11">
                      <Link to={c.gestito_in ?? EDITOR[c.oggetto as keyof typeof EDITOR] ?? EDITOR.modulo_rapportino}
                        aria-label={tr("Modifica «{nome}» nel suo editor", { nome: String(c.nome ?? "") })}>
                        {tr("Modifica")} <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <p className="text-xs text-muted-foreground">{tr(VOCI_LIBERE_FUORI_DAL_REGISTRO)}</p>
    </section>
  );
}
