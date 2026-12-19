import { expect, it } from "vitest";
import { commerciale } from "@/lib/orders/generali/superfici";

it("non raddoppia gli interni e pesa le pertinenze", () => {
  expect(commerciale({interni:{mq:100,peso:100},netti:{mq:85,peso:0},
    terrazzo:{mq:20,peso:30},giardino:{mq:80,peso:10},balcone:{mq:10,peso:25},cantina:{mq:8,peso:50}})).toBe(120.5);
});
it("non inventa una superficie per le unità a corpo", () => {
  expect(commerciale({})).toBeNull();
  expect(commerciale({interni:{mq:30,peso:100},netti:{mq:31,peso:0}})).toBeNull();
  expect(commerciale({garage:{mq:20,peso:0}})).toBeNull();
});
it.each([-1,101,NaN,Infinity,20.123])("rifiuta peso %s", peso => {
  expect(commerciale({giardino:{mq:100,peso}})).toBeNull();
});
