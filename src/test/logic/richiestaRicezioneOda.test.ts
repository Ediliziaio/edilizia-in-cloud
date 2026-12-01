import { beforeEach, expect, it, vi } from "vitest";
import { completaRichiestaRicezione, preparaRichiestaRicezione } from "@/lib/orders/richiestaRicezioneOda";

beforeEach(() => sessionStorage.clear());
it("riusa l'identificativo dopo un'interruzione anche dopo la riapertura", () => {
 const genera = vi.fn(() => "richiesta-1");
 expect(preparaRichiestaRicezione(sessionStorage, "oda", "righe A", genera)).toBe("richiesta-1");
 expect(preparaRichiestaRicezione(sessionStorage, "oda", "righe A", genera)).toBe("richiesta-1");
 expect(genera).toHaveBeenCalledTimes(1);
 expect(() => preparaRichiestaRicezione(sessionStorage, "oda", "righe modificate", genera)).toThrow("esito confermato");
 completaRichiestaRicezione(sessionStorage, "oda", "altro-id");
 expect(sessionStorage.getItem("oda")).not.toBeNull();
 completaRichiestaRicezione(sessionStorage, "oda", "richiesta-1");
 expect(sessionStorage.getItem("oda")).toBeNull();
});
it("non crea una nuova ricezione se lo stato precedente è corrotto", () => {
 sessionStorage.setItem("oda", "non json");
 expect(() => preparaRichiestaRicezione(sessionStorage, "oda", "righe", () => "nuova")).toThrow("non verificabile");
});
