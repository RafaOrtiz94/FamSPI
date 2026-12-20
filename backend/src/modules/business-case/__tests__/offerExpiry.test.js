jest.mock("../../../config/db", () => ({ query: jest.fn() }), { virtual: true });
const { getOfferExpiry } = require("../businessCaseOffer.service");

const DAY = 86400000;
const privateBc = { bc_purchase_type: "private_comodato" };

describe("caducidad de oferta BC privado (30 dias)", () => {
  test("enviada con mas de 30 dias caduca", () => {
    const offer = { status: "sent", created_at: new Date(Date.now() - 31 * DAY).toISOString(), template_payload: {} };
    expect(getOfferExpiry(privateBc, offer).is_expired).toBe(true);
  });
  test("usa la vigencia impresa en la oferta", () => {
    const offer = { status: "ready_to_send", created_at: new Date(Date.now() - 40 * DAY).toISOString(), template_payload: { validUntil: new Date(Date.now() + DAY).toISOString() } };
    expect(getOfferExpiry(privateBc, offer).is_expired).toBe(false);
  });
  test("aceptada o publica nunca caduca", () => {
    const old = new Date(Date.now() - 90 * DAY).toISOString();
    expect(getOfferExpiry(privateBc, { status: "accepted", created_at: old }).is_expired).toBe(false);
    expect(getOfferExpiry({ bc_purchase_type: "public" }, { status: "sent", created_at: old }).is_expired).toBe(false);
  });
});
