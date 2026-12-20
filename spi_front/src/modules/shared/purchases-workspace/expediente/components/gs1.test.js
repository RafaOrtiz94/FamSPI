import { parseGs1 } from "./gs1";

test("formato con parentesis", () => {
  expect(parseGs1("(01)07613336123456(17)270131(10)90978601")).toEqual({ gtin: "07613336123456", lot: "90978601", expires: "2027-01-31", serial: null });
});

test("formato crudo con separador GS y dia 00", () => {
  expect(parseGs1("]d20107613336123456172701001090978601\x1d21ABC")).toEqual({ gtin: "07613336123456", lot: "90978601", expires: "2027-01-31", serial: "ABC" });
});

test("texto libre no es GS1", () => {
  expect(parseGs1("90978601")).toBeNull();
  expect(parseGs1("LOTE-ABC")).toBeNull();
  expect(parseGs1("1012345678")).toBeNull();
});
