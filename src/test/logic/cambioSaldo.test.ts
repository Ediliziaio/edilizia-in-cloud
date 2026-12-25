import {it,expect} from "vitest";
import {cambioSaldo} from "@/lib/fatturazione/cambioSaldo";
it("separa la commissione dalla perdita",()=>expect(cambioSaldo(100000,90000,90000,102500,500)).toEqual({storico:100000,differenza:2000,residuo:0}));
it("utile su pagamento parziale",()=>expect(cambioSaldo(100000,90000,45000,49000,0)).toEqual({storico:50000,differenza:-1000,residuo:50000}));
it("assorbe il centesimo al saldo",()=>expect(cambioSaldo(667,200,200,667,0)?.residuo).toBe(0));
it.each([0,101,-1,NaN])("scarta quota %s",q=>expect(cambioSaldo(100,100,q,120,0)).toBeNull());
