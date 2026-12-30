import { expect, it } from "vitest";
import { capItaliano } from "@/lib/clienti/capItaliano";

it("rimette lo zero tolto da Excel solo ai CAP italiani", () => {
  expect(capItaliano("9010")).toBe("09010");
  expect(capItaliano("118", "Italia")).toBe("00118");
  expect(capItaliano("20100", "IT")).toBe("20100");
  expect(capItaliano("1010", "Austria")).toBe("1010");
  expect(capItaliano("")).toBe("");
});
