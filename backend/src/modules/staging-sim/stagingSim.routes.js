// Visor local de lo que el staging simula en lugar de Google: correos enviados, eventos de calendario y
// archivos/documentos generados. Solo se monta en el staging local (ver config/stagingGoogleSim.js).
const express = require("express");
const sim = require("../../config/stagingGoogleSim");

const router = express.Router();
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const when = (iso) => (iso ? new Date(iso).toLocaleString("es-EC") : "");
const eventDate = (d) => d?.dateTime || d?.date || "";

router.get("/", (req, res) => {
  const { mails, events, files } = sim.load();
  const mailRows = mails.map((m) => `<tr><td>${when(m.sentAt)}</td><td>${esc(m.to)}${m.cc ? `<br><small>cc ${esc(m.cc)}</small>` : ""}</td>
    <td><a href="mails/${m.id}">${esc(m.subject) || "(sin asunto)"}</a>${m.attachments?.length ? `<br><small>📎 ${esc(m.attachments.join(", "))}</small>` : ""}</td></tr>`).join("");
  const eventRows = Object.values(events).reverse().map((e) => `<tr${e.cancelled ? ' class="off"' : ""}><td>${esc(eventDate(e.start))}</td>
    <td><a href="events/${e.id}">${esc(e.summary) || "(sin título)"}</a></td><td>${esc((e.attendees || []).map((a) => a.email).join(", "))}</td></tr>`).join("");
  const fileRows = Object.values(files).reverse().map((f) => `<tr><td>${when(f.createdAt)}</td>
    <td><a href="files/${f.id}" target="_blank">${esc(f.name)}</a></td><td>${f.kind === "doc" ? "Documento de plantilla (PDF simulado)" : esc(f.mimeType)}</td></tr>`).join("");
  const table = (title, head, rows, empty) => `<h2>${title}</h2>${rows ? `<table><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>${rows}</table>` : `<p class="empty">${empty}</p>`}`;
  res.type("html").send(`<!doctype html><meta charset="utf-8"><title>Google simulado · staging local</title>
<style>body{font:14px system-ui,sans-serif;margin:24px auto;max-width:1100px;color:#1e293b;background:#f8fafc}
h1{color:#1d4ed8;margin:0}h2{color:#1e40af;margin-top:28px}p.note{color:#64748b}table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e2e8f0}
th,td{padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:top}th{background:#eff6ff;color:#1e40af}
a{color:#2563eb}.off{opacity:.5;text-decoration:line-through}.empty{color:#94a3b8}small{color:#64748b}</style>
<h1>Google simulado · staging local</h1>
<p class="note">Nada de esto salió a Google: es lo que el sistema habría enviado o creado. Carpeta: ${esc(sim.baseDir())}</p>
${table(`Correos (${mails.length})`, ["Enviado", "Para", "Asunto"], mailRows, "Aún no se envió ningún correo.")}
${table(`Eventos de calendario (${Object.keys(events).length})`, ["Inicio", "Evento", "Invitados"], eventRows, "Aún no se creó ningún evento.")}
${table(`Archivos y documentos (${Object.keys(files).length})`, ["Creado", "Nombre", "Tipo"], fileRows, "Aún no se guardó ningún archivo.")}`);
});

router.get("/mails/:id", (req, res) => {
  const m = sim.load().mails.find((x) => x.id === req.params.id);
  if (!m) return res.status(404).send("Correo no encontrado");
  res.type("html").send(`<!doctype html><meta charset="utf-8"><div style="font:14px system-ui;background:#eff6ff;padding:12px 16px;border-bottom:1px solid #bfdbfe">
<a href="../">← Volver</a><br><b>De:</b> ${esc(m.from)}<br><b>Para:</b> ${esc(m.to)}${m.cc ? `<br><b>CC:</b> ${esc(m.cc)}` : ""}<br>
<b>Asunto:</b> ${esc(m.subject)}<br><b>Enviado:</b> ${when(m.sentAt)}${m.attachments?.length ? `<br><b>Adjuntos:</b> ${esc(m.attachments.join(", "))}` : ""}</div>${m.html}`);
});

router.get("/events/:id", (req, res) => {
  const e = sim.load().events[req.params.id];
  if (!e) return res.status(404).send("Evento no encontrado");
  res.json(e);
});

router.get("/files/:id", async (req, res) => {
  const f = sim.load().files[req.params.id];
  if (!f) return res.status(404).send("Archivo no encontrado");
  const buffer = await sim.readFileBuffer(f.id);
  const type = f.kind === "doc" ? "application/pdf" : f.mimeType || "application/octet-stream";
  res.type(type).set("Content-Disposition", `inline; filename="${encodeURIComponent(f.name || f.id)}${f.kind === "doc" ? ".pdf" : ""}"`).send(buffer);
});

module.exports = router;
