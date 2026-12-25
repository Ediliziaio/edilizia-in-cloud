import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Gli stessi nomi italiani che silvio-execute-action riconduce al tipo canonico. */
const TIPO_CANONICO: Record<string, string> = {
  sollecito_pagamento: "send_overdue_reminder",
  email_recupero_crediti: "send_overdue_reminder",
  follow_up_preventivo: "send_quote_followup",
  followup_preventivo: "send_quote_followup",
  riordino_materiale: "create_purchase_order",
  ordine_fornitore: "create_purchase_order",
  bozza_fattura: "create_invoice_draft",
  fattura_bozza: "create_invoice_draft",
  preventivo_bozza: "create_quote_draft",
  bozza_preventivo: "create_quote_draft",
  crea_preventivo_bozza: "create_quote_draft",
};

/**
 * Cosa succede davvero alla conferma, letto da silvio-execute-action. Chi conferma deve sapere
 * se parte qualcosa verso l'esterno o se cambia solo un dato: se cambia l'esecutore, cambia qui.
 */
function effettoConferma(tipo: string, dati: Record<string, unknown>): string {
  switch (tipo) {
    case "send_overdue_reminder": return dati.body
      ? "Se confermi, l’email qui sotto parte subito verso il cliente."
      : "Se confermi, parte subito un’email al cliente: ricorda la rata scaduta e chiede il saldo entro 7 giorni.";
    case "send_quote_followup": return "Se confermi, parte subito un’email al cliente con il testo predefinito sul preventivo in attesa.";
    case "generic_email": return "Se confermi, l’email qui sotto parte subito.";
    case "make_voice_call_lead": return "Se confermi, parte subito una telefonata con la voce AI.";
    case "mark_payment_received": return "Se confermi, la rata risulta pagata con la data di oggi. Non viene inviato niente.";
    case "create_purchase_order": return dati.stock_id
      ? "Se confermi, crea un ordine in bozza. Non lo invia al fornitore."
      : "Se confermi, crea una proposta da controllare in Acquisti. Non la invia al fornitore.";
    case "update_purchase_order_delay": return "Se confermi, cambia la data di consegna dell’ordine. Non avvisa il fornitore.";
    case "create_logistics_task": return "Se confermi, crea un’attività nell’elenco. Non viene inviato niente.";
    case "create_quote_draft": return "Crea una bozza di preventivo. Non la invia al cliente.";
    case "create_invoice_draft": return "Da qui la fattura non si può creare: usa Fatturazione, Nuova fattura.";
    case "registra_rapportino": return "Registra il rapportino come inviato all’ufficio. Non lo approva e non registra un pagamento.";
    default: return "Controlla i dati prima di confermare.";
  }
}

/** Il corpo dell'email è HTML: qui si legge come testo, senza mai inserirlo nella pagina. */
function testoDaHtml(html: string): string {
  if (!/<[a-z!/]/i.test(html)) return html.trim();
  const conRighe = html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n");
  const documento = new DOMParser().parseFromString(conRighe, "text/html");
  documento.querySelectorAll("script,style").forEach((nodo) => nodo.remove());
  return (documento.body.textContent ?? "").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Human-readable preview from known fields only. Never renders internal metadata/secrets. */
export function SilvioActionSummary({ payload, actionType }: { payload: Record<string, unknown>; actionType: string }) {
  const t = useT();
  const data = payload.input && typeof payload.input === "object" && !Array.isArray(payload.input)
    ? payload.input as Record<string, unknown> : payload;
  const tipo = TIPO_CANONICO[actionType] ?? actionType;
  const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : null;
  const numero = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : null;
  const euro = (value: number) => value.toLocaleString(intlCampo(), { style: "currency", currency: "EUR" });
  const giorno = (value: unknown) => {
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(value) ?? "");
    return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : text(value);
  };
  const recipient = [text(data.client_name) ?? text(data.cliente_nome) ?? text(data.contact_name), text(data.client_email) ?? text(data.cliente_email) ?? text(data.to) ?? text(data.phone)].filter(Boolean).join(" · ");
  const amount = numero(data.amount ?? data.amount_eur);
  const items = Array.isArray(data.items) ? data.items : Array.isArray(data.righe) ? data.righe : [];
  const report = tipo === "registra_rapportino";
  const ordine = tipo === "create_purchase_order" || tipo === "update_purchase_order_delay";
  // Per il ricontatto di un preventivo l'esecutore usa sempre il testo predefinito.
  const testoFisso = tipo === "send_quote_followup";
  const subject = testoFisso ? null : text(data.subject) ?? text(data.title) ?? text(data.titolo);
  const grezzo = testoFisso ? null : text(data.body) ?? text(data.notes);
  const testo = grezzo ? testoDaHtml(grezzo) : "";
  const righe: Array<[string, React.ReactNode]> = [];
  const aggiungi = (etichetta: string, valore: React.ReactNode) => { if (valore) righe.push([etichetta, valore]); };
  aggiungi(t(tipo === "mark_payment_received" ? "Cliente" : "Destinatario"), recipient);
  aggiungi(t("Fornitore"), text(data.supplier_name));
  if (!report) aggiungi(t("Commessa"), text(data.order_code));
  aggiungi(t("Ordine"), text(data.purchase_order_number));
  aggiungi(t("Rata"), text(data.rata_type)?.replace(/_/g, " "));
  if (amount !== null) aggiungi(t("Importo indicato"), euro(amount));
  aggiungi(t("Nuova consegna"), giorno(data.new_expected_delivery_date));
  aggiungi(t("Consegna prevista"), giorno(data.expected_delivery_date));
  aggiungi(t("Scadenza"), giorno(data.due_date));
  aggiungi(t("Motivo"), text(data.reason));
  aggiungi(t("Oggetto"), subject);
  if (numero(data.reorder_qty) !== null) aggiungi(t("Quantità"), String(numero(data.reorder_qty)));
  if (items.length) aggiungi(t("Voci"), String(items.length));

  return <div className="space-y-2 text-[13px] leading-5">
    <p className="font-medium text-slate-900">{t(effettoConferma(tipo, data))}</p>
    {(righe.length > 0 || report) && <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-0.5">
      {righe.map(([etichetta, valore]) => <div key={etichetta} className="contents"><dt className="text-slate-500">{etichetta}</dt><dd className="break-words text-slate-800 tabular-nums">{valore}</dd></div>)}
      {report && <>
        <dt className="text-slate-500">{t("Commessa")}</dt><dd className="break-words">{text(data.commessa_codice) ?? t("da verificare")}</dd>
        <dt className="text-slate-500">{t("Persona")}</dt><dd>{text(data.per_utente_nome) ?? t("Chi sta scrivendo")}</dd>
        <dt className="text-slate-500">{t("Data lavoro")}</dt><dd>{text(data.data) ?? t("Oggi (Italia)")}</dd>
        <dt className="text-slate-500">{t("Ore ordinarie")}</dt><dd>{numero(data.ore) !== null ? `${data.ore} h` : t("da verificare")}</dd>
        <dt className="text-slate-500">{t("Straordinario")}</dt><dd>{numero(data.straordinario) !== null ? `${data.straordinario} h` : "0 h"}</dd>
        {text(data.descrizione_lavori) && <><dt className="text-slate-500">{t("Lavori svolti")}</dt><dd className="break-words whitespace-pre-wrap">{text(data.descrizione_lavori)}</dd></>}
      </>}
    </dl>}
    {testo && <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">{testo}</div>}
    {items.length > 0 && <details>
      <summary className="min-h-8 cursor-pointer py-1.5 font-medium text-blue-700">{t("Controlla le voci e i prezzi")}</summary>
      <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 px-3">
        {items.map((raw, index) => {
          const item = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
          const quantity = numero(item.quantity ?? item.quantita ?? item.qty);
          const unit = text(item.unit_of_measure) ?? text(item.unita) ?? text(item.unit);
          const price = numero(item.unit_price ?? item.prezzo_unitario ?? item.price_estimate);
          const vat = numero(item.vat_rate ?? data.default_vat_rate ?? data.iva);
          return <li key={index} className="break-words py-2">
            <p className="font-medium text-slate-800">{text(item.name) ?? text(item.description) ?? text(item.descrizione) ?? t("Voce {n}", { n: index + 1 })}</p>
            <p className="text-slate-600">{t("Quantità:")} {quantity ?? t("da verificare")}{unit ? ` ${unit}` : ""} {t("· Prezzo unitario:")} {price !== null ? euro(price) : t("da verificare")}</p>
            {(!ordine || vat !== null) && <p className="text-slate-600">{t("IVA:")} {vat !== null ? `${vat}%` : t("da verificare")}</p>}
          </li>;
        })}
      </ul>
    </details>}
  </div>;
}
