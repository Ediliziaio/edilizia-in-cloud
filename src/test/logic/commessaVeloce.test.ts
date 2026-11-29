/**
 * Commessa veloce dalla Programmazione: controlli e payload (29/11/2026).
 *
 * Il payload è per `create_order_atomic`: il codice lo mette il trigger e lo
 * stato iniziale lo sceglie la RPC. Se uno dei due finisse nel payload, la
 * commessa nascerebbe con un codice inventato o con lo stato sbagliato.
 */
import { describe, expect, it } from "vitest";
import { controllaCommessaVeloce, payloadCommessaVeloce, spezzaNome, type DatiCommessaVeloce } from "@/lib/orders/commessaVeloce";

const base: DatiCommessaVeloce = {
  clienteId: "c1", clienteNuovo: null, descrizione: "Rifacimento bagno",
  indirizzo: "Via Roma 1, Milano", dal: "2026-12-02", al: null,
};

describe("controllaCommessaVeloce", () => {
  it("accetta il minimo: cliente e cosa si fa", () => {
    expect(controllaCommessaVeloce(base)).toBeNull();
  });

  it("accetta un cliente nuovo scritto a mano", () => {
    expect(controllaCommessaVeloce({ ...base, clienteId: null, clienteNuovo: "Mario Rossi" })).toBeNull();
  });

  it("senza cliente non si crea", () => {
    expect(controllaCommessaVeloce({ ...base, clienteId: null, clienteNuovo: "  " })?.cliente).toBeTruthy();
  });

  it("senza descrizione non si crea: è NOT NULL e dà il nome al cantiere", () => {
    expect(controllaCommessaVeloce({ ...base, descrizione: "   " })?.descrizione).toBeTruthy();
  });

  it("la fine non può venire prima dell'inizio", () => {
    expect(controllaCommessaVeloce({ ...base, al: "2026-12-01" })?.date).toBeTruthy();
    expect(controllaCommessaVeloce({ ...base, al: "2026-12-02" })).toBeNull();
  });

  it("senza date va bene: la commessa si rifinisce dopo", () => {
    expect(controllaCommessaVeloce({ ...base, dal: null, al: null })).toBeNull();
  });
});

describe("payloadCommessaVeloce", () => {
  const p = payloadCommessaVeloce(base, "az1", "c1", "req-1");

  it("non manda il codice né lo stato: li decide il database", () => {
    expect(p).not.toHaveProperty("order_code");
    expect(p).not.toHaveProperty("current_status_id");
    expect(p).not.toHaveProperty("status");
  });

  it("manda il minimo, con l'identificativo del tentativo", () => {
    expect(p).toMatchObject({
      company_id: "az1", customer_id: "c1", description: "Rifacimento bagno",
      work_address: "Via Roma 1, Milano", work_start_date: "2026-12-02", creation_request_id: "req-1",
    });
  });

  it("non inventa importi, fasi o rate", () => {
    for (const k of ["total_amount", "vat_rate", "payment_type", "deposit_amount"]) expect(p).not.toHaveProperty(k);
  });

  it("le coordinate ci sono solo se l'indirizzo le ha date", () => {
    expect(p).not.toHaveProperty("work_lat");
    const conPunto = payloadCommessaVeloce({ ...base, lat: 45.1, lng: 9.2 }, "az1", "c1", "req-1");
    expect(conPunto).toMatchObject({ work_lat: 45.1, work_lng: 9.2 });
  });

  it("un indirizzo vuoto non diventa una stringa vuota", () => {
    expect(payloadCommessaVeloce({ ...base, indirizzo: "   " }, "az1", "c1", "r")).not.toHaveProperty("work_address");
  });
});

describe("spezzaNome", () => {
  it("l'ultima parola è il cognome", () => {
    expect(spezzaNome("Mario Rossi")).toEqual({ first_name: "Mario", last_name: "Rossi" });
    expect(spezzaNome("Maria Luisa De Santis")).toEqual({ first_name: "Maria Luisa De", last_name: "Santis" });
  });

  it("un nome solo resta il nome", () => {
    expect(spezzaNome("Condominio")).toEqual({ first_name: "Condominio", last_name: "" });
  });
});
