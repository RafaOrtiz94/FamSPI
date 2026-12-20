import React, { useEffect, useMemo, useRef, useState } from "react";
import { FiMessageCircle, FiX, FiCornerUpLeft, FiShield, FiSend, FiMail, FiPaperclip, FiFile, FiExternalLink, FiCheck, FiLock, FiUsers, FiInbox, FiZap } from "react-icons/fi";
import { AnimatedTabs, EmptyIllustrated } from "./PageKit";
import { useAuth } from "../../auth/AuthContext";
import { useUI } from "../UIContext";
import Modal from "./Modal";
import {
  listProcessNotes,
  createProcessNote,
  markProcessNoteRead,
  listProcessNoteMentionCandidates,
  sendProcessNoteEmail,
} from "../../api/processNotesApi";

// Boton flotante de notas por proceso (Business Case / compra publica /
// compra privada). Hilo append-only: ninguna nota se edita ni se borra (el
// backend lo rechaza incluso a nivel de base de datos), solo se puede
// responder -- igual que un hilo de WhatsApp/Telegram. Cada nota trae su
// hash de integridad encadenado con la anterior del mismo hilo. Tambien
// permite enviar un correo (internos o externos, con adjuntos) desde el
// mismo panel -- queda registrado como una nota mas del hilo, append-only
// igual que las demas.

function formatTimestamp(value) {
  try {
    return new Date(value).toLocaleString("es-EC", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function formatTime(value) {
  try {
    return new Date(value).toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function dayKey(value) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "sin-fecha" : d.toDateString();
}

function dayLabel(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Sin fecha";
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Hoy";
  if (d.toDateString() === yesterday.toDateString()) return "Ayer";
  return d.toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function initials(name) {
  const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "?") + (parts[1]?.[0] || "")).toUpperCase();
}

function formatBytes(bytes) {
  if (!bytes) return "0 KB";
  const kb = bytes / 1024;
  return kb < 1024 ? `${kb.toFixed(0)} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

function replySubject(subject) {
  const clean = String(subject || "").trim();
  return /^re\s*:/i.test(clean) ? clean : `Re: ${clean}`;
}

function isGmailInboundNote(note) {
  return Boolean(
    note?.note_type === "email"
    && note?.source_communication_id
    && note?.email_meta?.direction === "inbound"
    && note?.email_meta?.gmail_thread_id
    && note?.email_meta?.from,
  );
}

function getAttachmentOpenUrl(attachment) {
  if (attachment?.drive_url) return attachment.drive_url;
  return attachment?.drive_file_id
    ? `https://drive.google.com/open?id=${encodeURIComponent(attachment.drive_file_id)}`
    : null;
}

function AttachmentCards({ attachments = [], tone = "indigo" }) {
  if (!attachments.length) return null;
  const isEmail = tone === "emerald";
  const iconClass = isEmail ? "bg-emerald-50 text-emerald-700" : "bg-sky-50 text-sky-700";
  const interactiveClass = isEmail
    ? "border-emerald-100 bg-white hover:border-emerald-300 hover:bg-emerald-50"
    : "border-slate-200 bg-white hover:border-sky-300 hover:bg-sky-50";

  return (
    <section className="mt-3" aria-label="Archivos adjuntos">
      <p className="mb-2 text-xs font-medium text-slate-600">Archivos adjuntos</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {attachments.map((attachment, idx) => {
          const openUrl = getAttachmentOpenUrl(attachment);
          const filename = attachment.filename || "Archivo adjunto";
          const details = [attachment.content_type, formatBytes(attachment.size_bytes)].filter(Boolean).join(" · ");
          const content = (
            <>
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${iconClass}`}>
                <FiFile size={19} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-slate-800">{filename}</span>
                <span className="mt-0.5 block truncate text-xs text-slate-500">{details}</span>
              </span>
              {openUrl ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-blue-700">
                  Abrir <FiExternalLink size={13} aria-hidden="true" />
                </span>
              ) : null}
            </>
          );

          return openUrl ? (
            <a
              key={idx}
              href={openUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`flex min-h-14 items-center gap-3 rounded-2xl border px-3 py-2.5 transition-colors duration-200 cursor-pointer ${interactiveClass}`}
              aria-label={`Abrir archivo adjunto: ${filename}`}
            >
              {content}
            </a>
          ) : (
            <div
              key={idx}
              className="flex min-h-14 items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5"
              title="Este adjunto histórico no tiene una copia accesible en Drive"
            >
              {content}
              <span className="shrink-0 text-xs font-medium text-slate-500">Sin acceso</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// El cuerpo de una nota de correo empieza con "Correo enviado a / CC / Asunto" (queda así por el hash
// de integridad); esos datos ya se muestran en la tarjeta del correo, así que no se repiten.
const EMAIL_HEADER_LINE = /^(Correo enviado a|Correo recibido de|De|Para|CC|Asunto):/i;
function stripEmailHeader(body) {
  const lines = String(body || "").split("\n");
  let start = 0;
  while (start < lines.length && EMAIL_HEADER_LINE.test(lines[start].trim())) start += 1;
  return lines.slice(start).join("\n").trim() || body;
}

function highlightMentions(body, candidatesById) {
  const parts = String(body || "").split(/(@\[[^\]]+\]\(\d+\))/g);
  return parts.map((part, idx) => {
    const match = part.match(/^@\[([^\]]+)\]\((\d+)\)$/);
    if (!match) return <React.Fragment key={idx}>{part}</React.Fragment>;
    const userId = Number(match[2]);
    const known = candidatesById.get(userId);
    return (
      <span key={idx} className="font-semibold text-blue-700">
        @{known?.fullname || match[1]}
      </span>
    );
  });
}

const MAX_ATTACHMENTS_BYTES = 20 * 1024 * 1024;

// Correos al proveedor que ademas avanzan el flujo de compra (purpose del backend process-notes).
const EMAIL_PURPOSE_LABELS = {
  availability_request: "disponibilidad al proveedor",
  proforma_request: "solicitud de proforma",
  reservation_request: "reserva de equipos",
};

export default function ProcessNotesFab({ entityType, entityId, title = "Notas del proceso" }) {
  const { user } = useAuth();
  const { showToast } = useUI();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState("note"); // "note" | "email"
  const [notes, setNotes] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [body, setBody] = useState("");
  const [replyingTo, setReplyingTo] = useState(null);
  const [mentionQuery, setMentionQuery] = useState(null);
  const [selectedMentions, setSelectedMentions] = useState([]);
  const [emailTo, setEmailTo] = useState("");
  const [emailCc, setEmailCc] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailReplyToNote, setEmailReplyToNote] = useState(null);
  const [composeFiles, setComposeFiles] = useState([]);
  // Correo con proposito de flujo (ej. availability_request): ademas de quedar en el hilo, avanza el proceso.
  const [emailPurpose, setEmailPurpose] = useState(null);
  // Privacidad: la nota/correo la ven todos los participantes o solo las personas elegidas.
  const [isPrivate, setIsPrivate] = useState(false);
  const [audienceIds, setAudienceIds] = useState([]);
  const [audienceQuery, setAudienceQuery] = useState("");
  const textareaRef = useRef(null);
  const fileInputRef = useRef(null);
  const markedReadRef = useRef(new Set());
  const [readersOpenFor, setReadersOpenFor] = useState(null);
  const [filter, setFilter] = useState("all"); // "all" | "note" | "email"
  const listRef = useRef(null);

  const candidatesById = useMemo(() => new Map(candidates.map((c) => [c.id, c])), [candidates]);
  const notesById = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);

  const load = async ({ notifyOnError = true } = {}) => {
    if (!entityType || !entityId) return;
    setLoading(true);
    try {
      const [notesData, candidatesData] = await Promise.all([
        listProcessNotes(entityType, entityId),
        listProcessNoteMentionCandidates(entityType, entityId),
      ]);
      setNotes(notesData);
      setCandidates(candidatesData);
    } catch {
      if (notifyOnError) showToast("No se pudieron cargar las notas de este proceso.", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // La primera consulta es silenciosa y permite mostrar el contador del
    // botón flotante sin obligar al usuario a abrir el panel.
    load({ notifyOnError: open });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entityType, entityId]);

  // Otra pantalla del mismo proceso (ej. pestaña Disponibilidad) puede abrir el chat con un correo
  // ya redactado: window.dispatchEvent(new CustomEvent("process-notes:compose-email", { detail })).
  useEffect(() => {
    const onCompose = (event) => {
      const detail = event?.detail || {};
      if (detail.entityType !== entityType || String(detail.entityId) !== String(entityId)) return;
      setOpen(true);
      setMode("email");
      setReplyingTo(null);
      setEmailReplyToNote(null);
      setEmailTo(detail.to || "");
      setEmailCc(detail.cc || "");
      setEmailSubject(detail.subject || "");
      setBody(detail.body || "");
      setEmailPurpose(detail.purpose || null);
    };
    window.addEventListener("process-notes:compose-email", onCompose);
    return () => window.removeEventListener("process-notes:compose-email", onCompose);
  }, [entityType, entityId]);

  // Marca como leidas las notas que aun no tienen recibo de lectura del
  // usuario actual -- silencioso, no bloquea la UI si falla.
  useEffect(() => {
    if (!open || !user?.id) return;
    notes.forEach((note) => {
      if (markedReadRef.current.has(note.id)) return;
      const alreadyRead = (note.read_by || []).some((r) => Number(r.user_id) === Number(user.id));
      if (alreadyRead || Number(note.author_id) === Number(user.id)) {
        markedReadRef.current.add(note.id);
        return;
      }
      markedReadRef.current.add(note.id);
      markProcessNoteRead(entityType, entityId, note.id).catch(() => null);
    });
  }, [open, notes, user?.id, entityType, entityId]);

  const handleBodyChange = (event) => {
    const value = event.target.value;
    setBody(value);
    const caret = event.target.selectionStart;
    const uptoCaret = value.slice(0, caret);
    const match = uptoCaret.match(/@([\wáéíóúñ]*)$/i);
    setMentionQuery(match ? match[1] : null);
  };

  const insertMention = (candidate) => {
    const caret = textareaRef.current?.selectionStart ?? body.length;
    const uptoCaret = body.slice(0, caret);
    const afterCaret = body.slice(caret);
    const replaced = uptoCaret.replace(/@([\wáéíóúñ]*)$/i, `@[${candidate.fullname}](${candidate.id}) `);
    setBody(`${replaced}${afterCaret}`);
    setMentionQuery(null);
    setSelectedMentions((prev) => (prev.includes(candidate.id) ? prev : [...prev, candidate.id]));
    textareaRef.current?.focus();
  };

  const mentionMatches = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return candidates.filter((c) => c.fullname.toLowerCase().includes(q)).slice(0, 6);
  }, [mentionQuery, candidates]);

  const handleAddFiles = (event) => {
    const picked = Array.from(event.target.files || []);
    event.target.value = "";
    if (mode === "note") {
      const nonImage = picked.find((f) => !f.type.startsWith("image/"));
      if (nonImage) {
        showToast("En una nota solo se pueden adjuntar imagenes.", "warning");
        return;
      }
    }
    const combined = [...composeFiles, ...picked];
    const totalBytes = combined.reduce((sum, f) => sum + f.size, 0);
    if (totalBytes > MAX_ATTACHMENTS_BYTES) {
      showToast("Los adjuntos no pueden superar 20MB combinados.", "warning");
      return;
    }
    setComposeFiles(combined);
  };

  const removeFile = (idx) => setComposeFiles((prev) => prev.filter((_, i) => i !== idx));

  const resetCompose = () => {
    setBody("");
    setReplyingTo(null);
    setSelectedMentions([]);
    setEmailTo("");
    setEmailCc("");
    setEmailSubject("");
    setEmailReplyToNote(null);
    setComposeFiles([]);
    setEmailPurpose(null);
    setIsPrivate(false);
    setAudienceIds([]);
    setAudienceQuery("");
  };

  // Una respuesta a una nota/correo privado hereda su audiencia (el backend lo fuerza igual).
  const inheritedPrivateNote = [replyingTo, emailReplyToNote].find((n) => n?.visibility === "restricted") || null;
  const privacyPayload = () => (isPrivate && !inheritedPrivateNote
    ? { visibility: "restricted", visibleToUserIds: audienceIds }
    : { visibility: "all", visibleToUserIds: [] });
  const audienceLabel = (note) => {
    const ids = [Number(note.author_id), ...(note.visible_to_user_ids || []).map(Number)];
    return [...new Set(ids)]
      .map((id) => (Number(id) === Number(user?.id) ? "Tú" : candidatesById.get(id)?.fullname || (Number(id) === Number(note.author_id) ? note.author_name_snapshot : "Participante")))
      .join(", ");
  };

  const startGmailReply = (note) => {
    setMode("email");
    setReplyingTo(null);
    setEmailReplyToNote(note);
    setEmailTo(note.email_meta.from);
    setEmailCc("");
    setEmailSubject(replySubject(note.email_meta.subject));
    setBody("");
    setComposeFiles([]);
    setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const handleSendNote = async () => {
    const trimmed = body.trim();
    if (!trimmed) return;
    setSending(true);
    try {
      const created = await createProcessNote(entityType, entityId, {
        body: trimmed,
        parentNoteId: replyingTo?.id || null,
        mentionedUserIds: selectedMentions,
        files: composeFiles,
        ...privacyPayload(),
      });
      setNotes((prev) => [...prev, created]);
      markedReadRef.current.add(created.id);
      resetCompose();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo enviar la nota.", "error");
    } finally {
      setSending(false);
    }
  };

  const handleSendEmail = async () => {
    if (!emailTo.trim() || !emailSubject.trim() || !body.trim()) {
      showToast("Completa destinatario, asunto y mensaje del correo.", "warning");
      return;
    }
    setSending(true);
    try {
      const created = await sendProcessNoteEmail(entityType, entityId, {
        to: emailTo.trim(),
        cc: emailCc.trim() || undefined,
        subject: emailSubject.trim(),
        body: body.trim(),
        replyToNoteId: emailReplyToNote?.id || null,
        files: composeFiles,
        purpose: emailPurpose,
        ...privacyPayload(),
      });
      setNotes((prev) => [...prev, created]);
      markedReadRef.current.add(created.id);
      if (emailPurpose) {
        window.dispatchEvent(new CustomEvent("process-notes:email-sent", { detail: { entityType, entityId, purpose: emailPurpose } }));
      }
      resetCompose();
      setMode("note");
      showToast("Correo enviado y registrado en el hilo.", "success");
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo enviar el correo.", "error");
    } finally {
      setSending(false);
    }
  };

  // ── Vista: filtro, agrupación por día y desplazamiento al último mensaje ──
  const emailCount = notes.filter((n) => n.note_type === "email").length;
  const visibleNotes = notes.filter((n) => (filter === "all" ? true : filter === "email" ? n.note_type === "email" : n.note_type !== "email"));
  const groupedNotes = useMemo(() => {
    const groups = [];
    visibleNotes.forEach((note) => {
      const key = dayKey(note.created_at);
      if (!groups.length || groups[groups.length - 1].key !== key) groups.push({ key, label: dayLabel(note.created_at), items: [] });
      groups[groups.length - 1].items.push(note);
    });
    return groups;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes, filter]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (el) requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
  }, [open, notes.length, filter]);

  const handleComposerKeyDown = (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (mode === "note") handleSendNote(); else handleSendEmail();
    }
  };

  const renderNote = (note) => {
    const parent = note.parent_note_id ? notesById.get(note.parent_note_id) : null;
    const readers = (note.read_by || []).filter((r) => Number(r.user_id) !== Number(note.author_id));
    const isEmail = note.note_type === "email";
    const isInbound = isEmail && note.email_meta?.direction === "inbound";
    const isMine = Number(note.author_id) === Number(user?.id) && !isInbound;
    const isRestricted = note.visibility === "restricted";
    const bubbleTone = isRestricted
      ? "border-amber-200 bg-amber-50/70"
      : isEmail
        ? "border-emerald-100 bg-white"
        : isMine ? "border-blue-100 bg-blue-50" : "border-slate-200 bg-white";
    return (
      <div key={note.id} className={`flex gap-2.5 ${isMine ? "flex-row-reverse" : ""}`}>
        <span
          className={`mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${isEmail ? "bg-emerald-50 text-emerald-700" : isMine ? "bg-blue-100 text-blue-700" : "bg-sky-50 text-sky-700"}`}
          aria-hidden="true"
        >
          {isEmail ? (isInbound ? <FiInbox size={14} /> : <FiMail size={14} />) : initials(note.author_name_snapshot)}
        </span>
        <div className={`min-w-0 max-w-[88%] rounded-2xl border px-3.5 py-2.5 ${bubbleTone} ${isMine ? "rounded-tr-md" : "rounded-tl-md"}`}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-sm font-semibold text-slate-900">{isInbound ? (note.email_meta?.from || note.author_name_snapshot) : note.author_name_snapshot}</span>
            {note.author_role_snapshot && !isInbound ? (
              <span className="text-[11px] text-slate-500">{String(note.author_role_snapshot).replace(/_/g, " ")}</span>
            ) : null}
            {isEmail ? (
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${isInbound ? "bg-sky-50 text-sky-700" : "bg-emerald-50 text-emerald-700"}`}>
                {isInbound ? <FiInbox size={10} /> : <FiSend size={10} />} {isInbound ? "Correo recibido" : "Correo enviado"}
              </span>
            ) : null}
            {note.thread_entity_type === "business_case" && entityType !== "business_case" ? (
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">Business Case</span>
            ) : null}
          </div>

          {isRestricted ? (
            <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-amber-700" title="Solo estas personas ven esta nota">
              <FiLock size={11} /> Privado · {audienceLabel(note)}
            </p>
          ) : null}

          {parent ? (
            <div className="mt-1.5 rounded-xl border-l-2 border-sky-300 bg-white/80 px-2.5 py-1 text-xs text-slate-600">
              <FiCornerUpLeft className="mr-1 inline" size={11} />
              <span className="font-medium">{parent.author_name_snapshot}</span>: {parent.body.slice(0, 90)}
            </div>
          ) : null}

          {isEmail && note.email_meta ? (
            <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
              {isInbound ? (<><dt className="font-semibold">De</dt><dd className="truncate">{note.email_meta.from || "Remitente no disponible"}</dd></>) : null}
              {note.email_meta.to?.length ? (<><dt className="font-semibold">Para</dt><dd className="break-words">{note.email_meta.to.join(", ")}</dd></>) : null}
              {note.email_meta.cc?.length ? (<><dt className="font-semibold">CC</dt><dd className="break-words">{note.email_meta.cc.join(", ")}</dd></>) : null}
              <dt className="font-semibold">Asunto</dt><dd className="break-words font-medium text-slate-800">{note.email_meta.subject}</dd>
            </dl>
          ) : null}

          <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800">
            {highlightMentions(isEmail && note.email_meta ? stripEmailHeader(note.body) : note.body, candidatesById)}
          </p>

          {isEmail ? <AttachmentCards attachments={note.email_meta?.attachments} tone="emerald" /> : <AttachmentCards attachments={note.attachments} />}

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
            <span>{formatTime(note.created_at)}</span>
            <span title={`Registro inmutable. Hash de integridad: ${note.note_hash_sha256}`} className="inline-flex items-center gap-1">
              <FiShield size={11} /> {note.note_hash_sha256.slice(0, 8)}
            </span>
            <div className="relative ml-auto flex flex-wrap items-center gap-2">
              {readers.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setReadersOpenFor((prev) => (prev === note.id ? null : note.id))}
                  aria-expanded={readersOpenFor === note.id}
                  aria-controls={`note-readers-${note.id}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2 py-0.5 font-medium text-slate-600 transition hover:border-sky-200 hover:text-blue-700"
                >
                  <span className="relative h-3.5 w-4 text-blue-600" aria-hidden="true">
                    <FiCheck className="absolute left-0 top-0" size={12} />
                    <FiCheck className="absolute left-1 top-0" size={12} />
                  </span>
                  Leído por {readers.length}
                </button>
              ) : null}
              {readersOpenFor === note.id ? (
                <div id={`note-readers-${note.id}`} className="absolute bottom-full right-0 z-10 mb-2 w-64 rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-lg">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-800">Leído por</span>
                    <button type="button" onClick={() => setReadersOpenFor(null)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100" aria-label="Cerrar detalle de lecturas">
                      <FiX size={12} />
                    </button>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {readers.map((reader) => (
                      <li key={reader.user_id} className="flex items-center gap-2 py-1.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-50 text-[11px] font-semibold text-sky-700">{initials(reader.name)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-medium text-slate-800">{reader.name}</span>
                          <span className="block text-[11px] text-slate-500">{formatTimestamp(reader.read_at)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <button
                type="button"
                onClick={() => { setMode("note"); setReplyingTo(note); textareaRef.current?.focus(); }}
                className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:text-blue-800"
              >
                <FiCornerUpLeft size={12} /> Responder
              </button>
              {isGmailInboundNote(note) ? (
                <button
                  type="button"
                  onClick={() => startGmailReply(note)}
                  className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:text-emerald-800"
                >
                  <FiMail size={12} /> Responder por correo
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const inputClass = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-sky-300 focus:outline-none focus:ring-2 focus:ring-sky-100 disabled:bg-slate-50 disabled:text-slate-500";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={title}
        aria-label={`${title}${notes.length ? ` (${notes.length})` : ""}`}
        className="fixed bottom-[19rem] right-4 z-[44] flex h-14 w-14 items-center justify-center rounded-full bg-blue-600 text-white shadow-lg shadow-blue-200 transition hover:bg-blue-700 active:scale-95 sm:bottom-[20rem] sm:right-6"
      >
        <FiMessageCircle size={22} />
        {notes.length > 0 ? (
          <span className="absolute -top-1 -right-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-white px-1 text-[11px] font-bold text-blue-700 shadow">
            {notes.length}
          </span>
        ) : null}
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title={title} maxWidth="max-w-3xl">
        <div className="flex h-[min(72vh,780px)] min-h-0 flex-col gap-3">
          {/* Cabecera: qué es este chat + filtros */}
          <div className="flex shrink-0 flex-col gap-3 rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 p-2 sm:px-4 sm:py-3">
            <div className="hidden min-w-0 flex-1 items-center gap-3 sm:flex">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-blue-600 shadow-sm"><FiMessageCircle size={18} /></span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">Notas y correos del proceso</p>
                <p className="text-xs text-slate-600">Todo queda registrado: no se edita ni se borra, y cada mensaje lleva su huella de integridad.</p>
              </div>
            </div>
            <div>
              <AnimatedTabs
                layoutId={`notes-filter-${entityType}-${entityId}`}
                active={filter}
                onChange={setFilter}
                tabs={[
                  { key: "all", label: "Todo", count: notes.length },
                  { key: "note", label: "Notas", count: notes.length - emailCount },
                  { key: "email", label: "Correos", count: emailCount },
                ]}
              />
            </div>
          </div>

          {/* Hilo */}
          <div ref={listRef} className="min-h-[140px] flex-1 overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4">
            {loading && !notes.length ? (
              <div className="space-y-3" aria-label="Cargando notas">
                {[0, 1, 2].map((i) => (
                  <div key={i} className={`flex gap-2.5 ${i === 1 ? "flex-row-reverse" : ""}`}>
                    <span className="h-8 w-8 animate-pulse rounded-full bg-slate-200" />
                    <span className="h-16 w-2/3 animate-pulse rounded-2xl bg-slate-100" />
                  </div>
                ))}
              </div>
            ) : !visibleNotes.length ? (
              <EmptyIllustrated
                icon={filter === "email" ? FiMail : FiMessageCircle}
                accents={[FiShield, FiUsers]}
                tone="sky"
                title={filter === "email" ? "Aún no hay correos en este proceso" : notes.length ? "No hay notas con este filtro" : "Aún no hay mensajes"}
                description={filter === "email"
                  ? "Los correos al proveedor o al cliente se envían desde aquí (pestaña Correo) para que queden registrados."
                  : "Deja la primera nota para el equipo. Usa @ para mencionar a alguien."}
              />
            ) : (
              <div className="space-y-4">
                {groupedNotes.map((group) => (
                  <section key={group.key} aria-label={group.label} className="space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="h-px flex-1 bg-slate-200" />
                      <span className="rounded-full border border-slate-200 bg-white px-3 py-0.5 text-[11px] font-semibold text-slate-600 first-letter:uppercase">{group.label}</span>
                      <span className="h-px flex-1 bg-slate-200" />
                    </div>
                    {group.items.map(renderNote)}
                  </section>
                ))}
              </div>
            )}
          </div>

          {/* Redactar */}
          <div className="max-h-[58%] shrink-0 space-y-2.5 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3">
            <AnimatedTabs
              layoutId={`notes-mode-${entityType}-${entityId}`}
              active={mode}
              onChange={(next) => {
                if (next === "note") { setMode("note"); setComposeFiles([]); }
                else { setMode("email"); setReplyingTo(null); setEmailReplyToNote(null); setComposeFiles([]); }
              }}
              tabs={[
                { key: "note", label: "Nota interna", icon: FiMessageCircle },
                { key: "email", label: "Correo", icon: FiMail },
              ]}
            />

            {mode === "note" && replyingTo ? (
              <div className="flex items-center justify-between rounded-xl border border-sky-100 bg-sky-50 px-3 py-1.5 text-xs text-sky-800">
                <span><FiCornerUpLeft className="mr-1 inline" size={12} />Respondiendo a <strong>{replyingTo.author_name_snapshot}</strong></span>
                <button type="button" onClick={() => setReplyingTo(null)} className="text-sky-600 hover:text-sky-800" aria-label="Cancelar respuesta">
                  <FiX size={14} />
                </button>
              </div>
            ) : null}

            {mode === "email" ? (
              <div className="space-y-2">
                {EMAIL_PURPOSE_LABELS[emailPurpose] ? (
                  <div className="flex items-start gap-2 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                    <FiZap className="mt-0.5 shrink-0" size={13} />
                    <span className="flex-1">Correo de <strong>{EMAIL_PURPOSE_LABELS[emailPurpose]}</strong>: al enviarlo queda registrado en el expediente y avanza el paso. Puedes editar destinatarios, texto y adjuntos.</span>
                    <button type="button" onClick={() => setEmailPurpose(null)} title="Enviar como correo normal" className="shrink-0 text-blue-600 hover:text-blue-800" aria-label="Quitar propósito del correo">
                      <FiX size={14} />
                    </button>
                  </div>
                ) : null}
                {emailReplyToNote ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                    Respuesta en el hilo de Gmail de <strong>{emailReplyToNote.email_meta.from}</strong>. El destinatario y el asunto de origen no se pueden cambiar.
                  </div>
                ) : null}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[4.5rem_minmax(0,1fr)] sm:items-center">
                  <label htmlFor="notes-email-to" className="text-xs font-semibold text-slate-600">Para</label>
                  <input id="notes-email-to" type="text" value={emailTo} onChange={(e) => setEmailTo(e.target.value)} placeholder="correo@proveedor.com, otro@empresa.com" disabled={Boolean(emailReplyToNote)} className={inputClass} />
                  <label htmlFor="notes-email-cc" className="text-xs font-semibold text-slate-600">CC</label>
                  <input id="notes-email-cc" type="text" value={emailCc} onChange={(e) => setEmailCc(e.target.value)} placeholder="Opcional" className={inputClass} />
                  <label htmlFor="notes-email-subject" className="text-xs font-semibold text-slate-600">Asunto</label>
                  <input id="notes-email-subject" type="text" value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} placeholder="Asunto del correo" disabled={Boolean(emailReplyToNote)} className={inputClass} />
                </div>
              </div>
            ) : null}

            <div className="relative">
              {mode === "note" && mentionQuery !== null && mentionMatches.length > 0 ? (
                <div className="absolute bottom-full mb-1 max-h-44 w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1 shadow-lg">
                  {mentionMatches.map((candidate) => (
                    <button
                      key={candidate.id}
                      type="button"
                      onClick={() => insertMention(candidate)}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-sky-50"
                    >
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-50 text-[10px] font-semibold text-sky-700">{initials(candidate.fullname)}</span>
                      <span className="flex-1 truncate">{candidate.fullname}</span>
                      <span className="text-[11px] text-slate-500">{String(candidate.role || "").replace(/_/g, " ")}</span>
                    </button>
                  ))}
                </div>
              ) : null}
              <textarea
                ref={textareaRef}
                value={body}
                onChange={mode === "note" ? handleBodyChange : (e) => setBody(e.target.value)}
                onKeyDown={handleComposerKeyDown}
                placeholder={mode === "note" ? "Escribe una nota para el equipo. Usa @ para mencionar a alguien." : "Mensaje del correo…"}
                rows={mode === "email" ? 4 : 2}
                maxLength={4000}
                className={`${inputClass} resize-none p-3`}
              />
            </div>

            <input ref={fileInputRef} type="file" multiple accept={mode === "note" ? "image/*" : undefined} className="hidden" onChange={handleAddFiles} />
            {composeFiles.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {composeFiles.map((file, idx) => (
                  <span key={idx} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700">
                    <FiFile size={11} /> {file.name} ({formatBytes(file.size)})
                    <button type="button" onClick={() => removeFile(idx)} className="text-slate-400 hover:text-rose-600" aria-label={`Quitar ${file.name}`}>
                      <FiX size={11} />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            {/* ── Privacidad: quién ve esta nota (o el registro del correo) en el chat ── */}
            {inheritedPrivateNote ? (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <FiLock className="mt-0.5 shrink-0" size={12} />
                <span>Respuesta privada: la verán solo {audienceLabel(inheritedPrivateNote)}.</span>
              </div>
            ) : isPrivate ? (
              <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/50 p-2.5">
                <p className="text-[11px] text-slate-600">
                  {mode === "email"
                    ? "El correo lo reciben sus destinatarios; en el chat su registro solo lo verán tú y las personas elegidas."
                    : "Solo tú y las personas elegidas verán esta nota. Las personas que menciones se agregan solas."}
                </p>
                <input value={audienceQuery} onChange={(event) => setAudienceQuery(event.target.value)} placeholder="Buscar persona…" className={`${inputClass} py-1.5 text-xs`} />
                <div className="max-h-28 space-y-0.5 overflow-y-auto">
                  {candidates
                    .filter((c) => Number(c.id) !== Number(user?.id))
                    .filter((c) => !audienceQuery.trim() || c.fullname.toLowerCase().includes(audienceQuery.trim().toLowerCase()))
                    .map((c) => {
                      const checked = audienceIds.includes(c.id);
                      return (
                        <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-xs text-slate-700 hover:bg-white">
                          <input type="checkbox" checked={checked} onChange={() => setAudienceIds((prev) => (checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]))} />
                          <span className="flex-1 truncate">{c.fullname}</span>
                          <span className="text-[10px] text-slate-500">{String(c.role || "").replace(/_/g, " ")}</span>
                        </label>
                      );
                    })}
                </div>
                <p className="text-[11px] font-semibold text-amber-700">
                  {audienceIds.length ? `Visible para ti y ${audienceIds.length} persona${audienceIds.length > 1 ? "s" : ""}.` : "Por ahora solo tú la verás."}
                </p>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <FiPaperclip size={13} /> {mode === "note" ? "Imágenes" : "Adjuntos"}
              </button>
              {!inheritedPrivateNote ? (
                <button
                  type="button"
                  onClick={() => setIsPrivate((prev) => !prev)}
                  aria-pressed={isPrivate}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${isPrivate ? "border-amber-200 bg-amber-50 text-amber-800" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}
                >
                  {isPrivate ? <FiLock size={13} /> : <FiUsers size={13} />} {isPrivate ? "Solo personas elegidas" : "Visible para todos"}
                </button>
              ) : null}
              <span className="hidden text-[11px] text-slate-500 sm:inline">Ctrl + Enter para enviar</span>
              <button
                type="button"
                onClick={mode === "note" ? handleSendNote : handleSendEmail}
                disabled={sending || !body.trim() || (mode === "email" && (!emailTo.trim() || !emailSubject.trim()))}
                className="ml-auto inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {mode === "note" ? <FiSend size={14} /> : <FiMail size={14} />}
                {sending ? "Enviando…" : mode === "note" ? "Enviar nota" : "Enviar correo"}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              {mode === "note" ? "Las notas no se pueden editar ni borrar una vez enviadas." : "El correo sale desde FamSPI y queda registrado como mensaje en este hilo."}
            </p>
          </div>
        </div>
      </Modal>
    </>
  );
}
