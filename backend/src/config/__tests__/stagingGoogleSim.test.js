const fs = require("fs");
const os = require("os");
const path = require("path");

const ENV = { ...process.env };
let tmp;

beforeEach(() => {
  jest.resetModules();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gsim-"));
  Object.assign(process.env, { NODE_ENV: "staging", DB_HOST: "localhost", LOCALAPPDATA: tmp, STAGING_SIMULATE_GOOGLE: "on" });
});
afterEach(() => { process.env = { ...ENV }; });

const freshGoogle = () => ({ drive: jest.fn(), docs: jest.fn(), gmail: jest.fn(), calendar: jest.fn(), sheets: jest.fn() });

test("no se activa fuera del staging local", () => {
  process.env.DB_HOST = "ep-muddy-sun.neon.tech";
  const sim = require("../stagingGoogleSim");
  const google = freshGoogle();
  expect(sim.install(google)).toBe(false);
  expect(google.__stagingSim).toBeUndefined();
  process.env.DB_HOST = "localhost";
  process.env.NODE_ENV = "production";
  expect(sim.install(google)).toBe(false);
});

test("instalar dos veces sigue informando que esta activa", () => {
  const sim = require("../stagingGoogleSim");
  const google = freshGoogle();
  expect(sim.install(google)).toBe(true);
  expect(sim.install(google)).toBe(true);
});

test("correo, evento y documento de plantilla quedan guardados localmente", async () => {
  const sim = require("../stagingGoogleSim");
  const google = freshGoogle();
  sim.install(google);

  const raw = Buffer.from([
    "From: a@fam.test", "To: proveedor@example.com", "Subject: Disponibilidad", "Message-ID: <m1@fam>",
    'Content-Type: multipart/alternative; boundary="b1"', "", "--b1", "Content-Type: text/html; charset=utf-8",
    "Content-Transfer-Encoding: base64", "", Buffer.from("<p>Hola</p>").toString("base64"), "--b1--",
  ].join("\r\n")).toString("base64url");
  const sent = await google.gmail().users.messages.send({ userId: "me", requestBody: { raw } });
  const thread = await google.gmail().users.threads.get({ id: sent.data.threadId });
  expect(thread.data.messages[0].payload.headers[0].value).toBe("<m1@fam>");

  const ev = await google.calendar().events.insert({ calendarId: "primary", requestBody: { summary: "Inspección" } });
  expect(ev.data.htmlLink).toContain("/staging-sim/events/");

  const doc = await google.drive().files.copy({ fileId: "tpl", requestBody: { name: "F.ST-14 temporal" } });
  await google.docs().documents.batchUpdate({ documentId: doc.data.id, requestBody: { requests: [
    { replaceAllText: { containsText: { text: "{{CLIENTE}}" }, replaceText: "Lab Uno" } },
  ] } });
  const pdf = await google.drive().files.export({ fileId: doc.data.id, mimeType: "application/pdf" }, { responseType: "arraybuffer" });
  expect(Buffer.from(pdf.data).subarray(0, 4).toString()).toBe("%PDF");

  const index = sim.load();
  expect(index.mails[0]).toMatchObject({ to: "proveedor@example.com", subject: "Disponibilidad", html: "<p>Hola</p>" });
  expect(index.files[doc.data.id].fields).toEqual([["{{CLIENTE}}", "Lab Uno"]]);
});

test("el mailer en simulacion nunca cae a SMTP ni a Chat", async () => {
  Object.assign(process.env, { DISABLE_MAIL: "true", SMTP_HOST: "smtp.real.test", SMTP_USER: "u", SMTP_PASS: "p", GOOGLE_SUBJECT: "admin@fam.test" });
  const createTransport = jest.fn();
  jest.doMock("nodemailer", () => ({ createTransport }));
  jest.doMock("../../utils/googleChat", () => ({ htmlToText: (h) => h, sendChatMessage: jest.fn() }));
  require("googleapis").google.__stagingSim = undefined;
  const { sendMail } = require("../../utils/mailer");
  const result = await sendMail({ to: "proveedor@example.com", subject: "Proforma", html: "<p>x</p>" });
  expect(result).toMatchObject({ delivered: true, via: "service_account" });
  expect(createTransport).not.toHaveBeenCalled();
  expect(require("../stagingGoogleSim").load().mails).toHaveLength(1);
});

test("correo HTML de una sola parte muestra el HTML", async () => {
  const sim = require("../stagingGoogleSim");
  const google = freshGoogle();
  sim.install(google);
  const raw = Buffer.from("From: a@fam.test\r\nTo: b@example.com\r\nSubject: =?UTF-8?B?" + Buffer.from("Confirmación").toString("base64")
    + "?=\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<h1>Reserva</h1>").toString("base64url");
  await google.gmail().users.messages.send({ requestBody: { raw } });
  expect(sim.load().mails[0]).toMatchObject({ subject: "Confirmación", html: "<h1>Reserva</h1>" });
});
