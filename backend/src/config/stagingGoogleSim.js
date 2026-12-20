// Simulacion local de Google (Gmail, Drive, Docs, Calendar, Sheets) para el staging local.
// El staging local no tiene credenciales de Google: sin esto los correos no salen, los eventos no se crean
// y los documentos de plantilla no se generan, y los flujos se cortan. Aqui todo se guarda en
// %LOCALAPPDATA%/FamSPI-staging/sim y se puede revisar en http://localhost:<puerto>/api/v1/staging-sim.
// Solo se activa con NODE_ENV=staging y base en localhost (misma regla que utils/drive.js).
// Nunca en produccion. STAGING_SIMULATE_GOOGLE=off la apaga.
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { Readable } = require("stream");

const isLocalStagingSim = () =>
  String(process.env.NODE_ENV || "").trim().toLowerCase() === "staging"
  && ["localhost", "127.0.0.1"].includes(String(process.env.DB_HOST || "").trim())
  && String(process.env.STAGING_SIMULATE_GOOGLE || "on").toLowerCase() !== "off";

const baseDir = () => path.join(process.env.LOCALAPPDATA || os.tmpdir(), "FamSPI-staging", "sim");
const indexFile = () => path.join(baseDir(), "index.json");
const newId = (prefix) => `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
const publicUrl = (kind, id) =>
  `http://localhost:${process.env.PORT || 8090}/api/v1/staging-sim/${kind}/${encodeURIComponent(id)}`;

let cache = null;
function load() {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(indexFile(), "utf8")); } catch { cache = {}; }
  cache.files ||= {}; cache.mails ||= []; cache.events ||= {};
  return cache;
}
function save() {
  fs.mkdirSync(baseDir(), { recursive: true });
  fs.writeFileSync(indexFile(), JSON.stringify(load(), null, 1));
}
const log = (msg, extra) => require("./logger").info(`[GOOGLE-SIM] ${msg}`, extra || {});

// ---------- Archivos (Drive) ----------
function storeFile(name, buffer, mimeType = "application/octet-stream", extra = {}) {
  const id = newId("local");
  const dir = path.join(baseDir(), "drive");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${id}-${String(name || "archivo").replace(/[^a-zA-Z0-9._-]/g, "_")}`);
  fs.writeFileSync(file, buffer);
  load().files[id] = { id, name, mimeType, file, createdAt: new Date().toISOString(), ...extra };
  save();
  log("archivo guardado", { id, name });
  return fileMeta(id);
}
function fileMeta(id) {
  const f = load().files[id];
  const url = publicUrl("files", id);
  return { id, name: f?.name || id, mimeType: f?.mimeType || null, webViewLink: url, webContentLink: url, parents: [] };
}

async function toBuffer(body) {
  if (!body) return Buffer.alloc(0);
  if (Buffer.isBuffer(body)) return body;
  if (typeof body === "string") return Buffer.from(body);
  const chunks = [];
  for await (const chunk of body) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

// Documento de plantilla simulado: se registra lo que el sistema escribe y se exporta como PDF legible.
async function docPdf(id) {
  const f = load().files[id] || {};
  const PDFDocument = require("pdfkit");
  const pdf = new PDFDocument({ size: "A4", margin: 50 });
  const chunks = [];
  pdf.on("data", (c) => chunks.push(c));
  const done = new Promise((resolve) => pdf.on("end", resolve));
  pdf.fontSize(9).fillColor("#b45309").text("DOCUMENTO SIMULADO - staging local (sin Google Docs)", { align: "right" });
  pdf.moveDown().fontSize(16).fillColor("#1e3a8a").text(f.name || "Documento");
  pdf.fontSize(9).fillColor("#64748b").text(`Plantilla: ${f.templateId || "-"}   Generado: ${new Date().toLocaleString("es-EC")}`);
  pdf.moveDown();
  const fields = f.fields || [];
  if (!fields.length) pdf.fontSize(11).fillColor("#334155").text("(El sistema no escribio campos en este documento.)");
  for (const [key, value] of fields) {
    pdf.fontSize(10).fillColor("#1e40af").text(String(key), { continued: true })
      .fillColor("#0f172a").text(`  ${String(value ?? "")}`);
  }
  pdf.end();
  await done;
  return Buffer.concat(chunks);
}

async function readFileBuffer(id) {
  const f = load().files[id];
  if (!f) { const err = new Error(`Archivo simulado no encontrado: ${id}`); err.code = 404; throw err; }
  if (f.kind === "doc") return docPdf(id);
  return fs.readFileSync(f.file);
}
const asResponse = (buffer, opts = {}) => ({
  data: opts.responseType === "stream" ? Readable.from(buffer)
    : opts.responseType === "arraybuffer" ? buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length)
      : buffer,
});

const drive = {
  files: {
    async create({ requestBody = {}, media } = {}) {
      if (requestBody.mimeType === "application/vnd.google-apps.folder") {
        return { data: { id: `local-folder-${String(requestBody.name || "").replace(/[^a-zA-Z0-9_-]/g, "_")}`, name: requestBody.name } };
      }
      const buffer = await toBuffer(media?.body);
      const meta = storeFile(requestBody.name, buffer, media?.mimeType || requestBody.mimeType);
      return { data: { ...meta, md5Checksum: crypto.createHash("md5").update(buffer).digest("hex") } };
    },
    async copy({ fileId, requestBody = {} } = {}) {
      const id = newId("local-doc");
      load().files[id] = { id, kind: "doc", name: requestBody.name || "Documento", templateId: fileId, mimeType: "application/vnd.google-apps.document", fields: [], createdAt: new Date().toISOString() };
      save();
      log("plantilla copiada", { id, name: requestBody.name });
      return { data: fileMeta(id) };
    },
    async get({ fileId, alt } = {}, opts = {}) {
      if (alt === "media") return asResponse(await readFileBuffer(fileId), opts);
      return { data: { ...fileMeta(fileId), md5Checksum: null, size: null, createdTime: load().files[fileId]?.createdAt } };
    },
    async export({ fileId } = {}, opts = {}) { return asResponse(await readFileBuffer(fileId), opts); },
    async update({ fileId } = {}) { return { data: fileMeta(fileId) }; },
    async delete() { return { data: {} }; },
    async list() { return { data: { files: [] } }; },
  },
  permissions: {
    async create() { return { data: { id: "sim-anyone" } }; },
    async list() { return { data: { permissions: [] } }; },
    async update({ permissionId } = {}) { return { data: { id: permissionId } }; },
  },
};

const docs = {
  documents: {
    async create({ requestBody = {} } = {}) {
      const id = newId("local-doc");
      load().files[id] = { id, kind: "doc", name: requestBody.title || "Documento", fields: [], createdAt: new Date().toISOString() };
      save();
      return { data: { documentId: id, title: requestBody.title } };
    },
    // Cuerpo vacio: los generadores que dependen de la estructura real de la plantilla fallan y usan su PDF de respaldo.
    async get({ documentId } = {}) {
      return { data: { documentId, title: load().files[documentId]?.name || documentId, body: { content: [] } } };
    },
    async batchUpdate({ documentId, requestBody = {} } = {}) {
      const f = load().files[documentId];
      if (f) {
        f.fields ||= [];
        for (const r of requestBody.requests || []) {
          if (r.replaceAllText) f.fields.push([r.replaceAllText.containsText?.text, r.replaceAllText.replaceText]);
          else if (r.insertText?.text?.trim()) f.fields.push(["Texto", r.insertText.text]);
        }
        save();
      }
      return { data: { documentId, replies: [] } };
    },
  },
};

// ---------- Correo (Gmail) ----------
function parseMime(raw) {
  const [head, ...rest] = raw.split(/\r?\n\r?\n/);
  const headers = {};
  head.replace(/\r?\n\s+/g, " ").split(/\r?\n/).forEach((line) => {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  });
  const decodeWord = (v = "") => v.replace(/=\?utf-8\?B\?([^?]+)\?=/gi, (_, b) => Buffer.from(b, "base64").toString("utf8"));
  const body = rest.join("\n\n");
  let html = null;
  // Correo de una sola parte (sin multipart): el cuerpo es el HTML.
  const parts = /^text\/html/i.test(headers["content-type"] || "")
    ? [`Content-Type: text/html\nContent-Transfer-Encoding: ${headers["content-transfer-encoding"] || "8bit"}\n\n${body}`]
    : body.split(/\r?\n--[^\r\n]+/);
  for (const part of parts) {
    const m = part.match(/Content-Type:\s*text\/html[\s\S]*?\r?\n\r?\n([\s\S]*)/i);
    if (!m) continue;
    html = /Content-Transfer-Encoding:\s*base64/i.test(part)
      ? Buffer.from(m[1].replace(/\s+/g, ""), "base64").toString("utf8") : m[1];
    break;
  }
  const attachments = [...body.matchAll(/filename="?([^"\r\n;]+)"?/gi)].map((m) => decodeWord(m[1]));
  return {
    from: decodeWord(headers.from), to: decodeWord(headers.to), cc: decodeWord(headers.cc),
    subject: decodeWord(headers.subject), messageIdHeader: headers["message-id"], html: html || `<pre>${body}</pre>`,
    attachments,
  };
}

const gmail = {
  users: {
    messages: {
      async send({ requestBody = {} } = {}) {
        const raw = Buffer.from(String(requestBody.raw || ""), "base64url").toString("utf8");
        const parsed = parseMime(raw);
        const id = newId("mail");
        const threadId = requestBody.threadId || newId("thread");
        const dir = path.join(baseDir(), "outbox");
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, `${id}.eml`), raw);
        load().mails.unshift({ id, threadId, sentAt: new Date().toISOString(), ...parsed });
        save();
        log("correo guardado en la bandeja local", { to: parsed.to, subject: parsed.subject });
        return { data: { id, threadId } };
      },
      async list() { return { data: { messages: [] } }; },
      async get({ id } = {}) { return { data: { id, payload: { headers: [] } } }; },
      attachments: { async get() { return { data: { data: "" } }; } },
    },
    threads: {
      async get({ id } = {}) {
        const messages = load().mails.filter((m) => m.threadId === id).reverse()
          .map((m) => ({ id: m.id, payload: { headers: [{ name: "Message-ID", value: m.messageIdHeader }] } }));
        return { data: { id, messages } };
      },
    },
  },
};

// ---------- Calendario ----------
const calendar = {
  events: {
    async insert({ calendarId, requestBody = {} } = {}) {
      const id = newId("event");
      load().events[id] = { id, calendarId, ...requestBody, createdAt: new Date().toISOString() };
      save();
      log("evento creado", { id, summary: requestBody.summary });
      return { data: { ...load().events[id], htmlLink: publicUrl("events", id) } };
    },
    async patch({ eventId, requestBody = {} } = {}) {
      const ev = load().events[eventId] || { id: eventId };
      load().events[eventId] = { ...ev, ...requestBody, updatedAt: new Date().toISOString() };
      save();
      return { data: { ...load().events[eventId], htmlLink: publicUrl("events", eventId) } };
    },
    async update(args) { return calendar.events.patch(args); },
    async delete({ eventId } = {}) {
      if (load().events[eventId]) { load().events[eventId].cancelled = true; save(); }
      return { data: {} };
    },
    async get({ eventId } = {}) { return { data: load().events[eventId] || { id: eventId } }; },
    async list() { return { data: { items: Object.values(load().events).filter((e) => !e.cancelled) } }; },
  },
};

const sheets = {
  spreadsheets: {
    async get() { return { data: { sheets: [] } }; },
    async batchUpdate() { return { data: { replies: [] } }; },
    values: {
      async get() { return { data: { values: [] } }; },
      async batchGet() { return { data: { valueRanges: [] } }; },
      async update() { return { data: {} }; },
      async batchUpdate() { return { data: {} }; },
      async batchClear() { return { data: {} }; },
      async append() { return { data: {} }; },
    },
  },
};

const fakeAuth = (subject) => ({ email: "staging-sim", subject, scopes: [], authorize: async () => ({}) , getAccessToken: async () => ({ token: "sim" }) });

// Reemplaza las fabricas del objeto `google` (unico en el proceso) para que todo cliente creado use la simulacion.
function install(google) {
  if (!isLocalStagingSim()) return false;
  if (google.__stagingSim) return true;
  google.drive = () => drive;
  google.docs = () => docs;
  google.gmail = () => gmail;
  google.calendar = () => calendar;
  google.sheets = () => sheets;
  google.__stagingSim = true;
  log(`activa: Gmail, Drive, Docs, Calendar y Sheets se simulan en ${baseDir()}`);
  return true;
}

module.exports = { isLocalStagingSim, install, storeFile, readFileBuffer, fakeAuth, load, baseDir };
