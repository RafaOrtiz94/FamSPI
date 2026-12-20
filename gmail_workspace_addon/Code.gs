const SPI_API_PROPERTY = "SPI_GMAIL_CONTEXT_API_ORIGIN";
const API_BASE = "/api/v1/gmail-context/addon/communications";
const MAX_OPTIONS = 8;

// Paleta clara de SPI (skill diseno-ui-spi): azul = acción, verde = cumplido,
// ámbar = pendiente, rosa = error. Nada de fondos oscuros.
const TONE = {
  blue: "#2563EB",
  emerald: "#059669",
  amber: "#D97706",
  rose: "#BE123C",
  slate: "#475569",
  ink: "#0F172A"
};

// ---------------------------------------------------------------------------
// Disparadores
// ---------------------------------------------------------------------------

function onHomepage() {
  return CardService.newCardBuilder()
    .setHeader(buildHeader_("Comunicaciones"))
    .addSection(CardService.newCardSection()
      .addWidget(decorated_("mark_email_unread", TONE.blue, "Para empezar", "Abre un correo", "Te mostraremos su asunto y remitente para registrarlo en SPI."))
      .addWidget(decorated_("link", TONE.ink, "Qué pasa después", "SPI lo vincula a su proceso", "Si no puede hacerlo solo, eliges el proceso aquí mismo.")))
    .build();
}

function onGmailMessageOpen(event) {
  try {
    const message = getCurrentMessage_(event);
    let communication = null;
    try {
      communication = callSpi_(API_BASE + "/by-message/" + encodeURIComponent(message.gmail_message_id), "get").data || null;
    } catch (_error) {
      // Si SPI no responde la consulta, se ofrece registrar igual (registrar es idempotente).
    }
    if (communication) return buildCommunicationCard_(communication, message);
    return buildRegisterCard_(message);
  } catch (error) {
    return buildErrorCard_(safeErrorMessage_(error), null);
  }
}

// ---------------------------------------------------------------------------
// Acciones
// ---------------------------------------------------------------------------

function registerOpenMessage(event) {
  return runAction_(function() {
    const message = getCurrentMessage_(event);
    const registered = callSpi_(API_BASE, "post", message).data || {};
    let communication = registered.communication || {};
    if (communication.status === "pending_link" && communication.id) {
      try {
        communication = callSpi_(API_BASE + "/" + encodeURIComponent(communication.id) + "/auto-link", "post", {}).data || communication;
      } catch (_error) {
        // 409 = no hay un único cliente o proceso: la tarjeta pendiente explica por qué y deja elegir.
      }
    }
    return replaceCard_(buildCommunicationCard_(communication, message));
  }, "registerOpenMessage");
}

function showClientProcesses(event) {
  return runAction_(function() {
    const params = event.parameters || {};
    const card = CardService.newCardBuilder()
      .setHeader(buildHeader_("Elige el proceso"))
      .addSection(buildProcessSection_(params.communicationId, { id: params.clientId, label: params.clientLabel }))
      .build();
    return CardService.newActionResponseBuilder()
      .setNavigation(CardService.newNavigation().pushCard(card))
      .build();
  }, null);
}

function linkToProcess(event) {
  return runAction_(function() {
    const params = event.parameters || {};
    const communication = callSpi_(API_BASE + "/" + encodeURIComponent(params.communicationId) + "/link", "post", {
      entity_type: params.entityType,
      entity_id: params.entityId,
      client_request_id: params.clientId ? Number(params.clientId) : null
    }).data || {};
    return replaceCard_(buildCommunicationCard_(communication, tryMessage_(event)), "Correo vinculado a " + processPhrase_(communication.linked_entity_type));
  }, null);
}

function discardOpenMessage(event) {
  return runAction_(function() {
    const params = event.parameters || {};
    const communication = callSpi_(API_BASE + "/" + encodeURIComponent(params.communicationId) + "/discard", "post", {}).data || {};
    return replaceCard_(buildCommunicationCard_(communication, tryMessage_(event)), "Marcado como no relacionado");
  }, null);
}

// ---------------------------------------------------------------------------
// Tarjetas
// ---------------------------------------------------------------------------

function buildRegisterCard_(message) {
  return CardService.newCardBuilder()
    .setHeader(buildHeader_("Correo abierto"))
    .addSection(buildMessageSummarySection_(message))
    .addSection(CardService.newCardSection()
      .addWidget(CardService.newTextParagraph().setText(muted_("Al registrarlo, SPI intentará vincularlo solo al proceso del cliente.")))
      .addWidget(CardService.newButtonSet().addButton(primaryActionButton_("Registrar en SPI", "registerOpenMessage", {}))))
    .build();
}

// Una sola tarjeta por estado del correo: vinculado, descartado o pendiente de elegir proceso.
function buildCommunicationCard_(communication, message) {
  const builder = CardService.newCardBuilder();
  if (message) builder.addSection(buildMessageSummarySection_(message));

  if (communication.status === "linked") {
    const section = CardService.newCardSection()
      .addWidget(decorated_("check_circle", TONE.emerald, "Listo", "Vinculado a " + processPhrase_(communication.linked_entity_type), "El correo ya está en las notas del proceso."));
    const url = communication.process_url || communication.workspace_url;
    if (url) section.addWidget(CardService.newButtonSet().addButton(secondaryLinkButton_("Ver el proceso en SPI", url)));
    return builder.setHeader(buildHeader_("Correo vinculado")).addSection(section).build();
  }

  if (communication.status === "discarded") {
    return builder
      .setHeader(buildHeader_("Correo descartado"))
      .addSection(CardService.newCardSection()
        .addWidget(decorated_("block", TONE.ink, "No relacionado", "Lo marcaste como no relacionado", "No se agregará a ningún proceso.")))
      .build();
  }

  builder.setHeader(buildHeader_("Falta elegir el proceso"));
  buildPendingSections_(communication).forEach(function(section) { builder.addSection(section); });
  return builder.build();
}

function buildPendingSections_(communication) {
  let suggestions = [];
  try {
    suggestions = callSpi_(API_BASE + "/" + encodeURIComponent(communication.id) + "/client-suggestions", "get").data || [];
  } catch (_error) {
    // Sin sugerencias se ofrece elegir en SPI.
  }

  const sections = [];
  if (suggestions.length === 1) {
    sections.push(buildProcessSection_(communication.id, suggestions[0]));
  } else if (suggestions.length > 1) {
    const section = CardService.newCardSection()
      .addWidget(decorated_("bolt", TONE.blue, "Te toca", "Encontramos varios clientes posibles", "Elige el cliente del correo para ver sus procesos."));
    suggestions.slice(0, MAX_OPTIONS).forEach(function(client) {
      section.addWidget(decorated_("apartment", TONE.ink, "", String(client.label || "Cliente"), String((client.evidence || []).join(" · ")))
        .setButton(CardService.newTextButton().setText("Elegir").setOnClickAction(action_("showClientProcesses", {
          communicationId: communication.id,
          clientId: String(client.id),
          clientLabel: String(client.label || "")
        }))));
    });
    sections.push(section);
  } else {
    sections.push(CardService.newCardSection()
      .addWidget(decorated_("help", TONE.amber, "Te toca", "No reconocimos al cliente", "Elige el proceso en SPI. La próxima vez, escribe en el correo el nombre o RUC exacto del cliente.")));
  }

  sections.push(buildPendingFooter_(communication));
  return sections;
}

function buildProcessSection_(communicationId, client) {
  let processes = [];
  let failed = false;
  try {
    processes = callSpi_(API_BASE + "/" + encodeURIComponent(communicationId) + "/process-candidates?client_request_id=" + encodeURIComponent(client.id), "get").data || [];
  } catch (_error) {
    failed = true;
  }

  const section = CardService.newCardSection().setHeader("Cliente: " + String(client.label || "detectado"));
  if (failed) {
    section.addWidget(CardService.newTextParagraph().setText(colored_(TONE.rose, "No pudimos traer los procesos del cliente. Intenta de nuevo o elígelo en SPI.")));
  } else if (!processes.length) {
    section.addWidget(decorated_("help", TONE.amber, "Sin procesos", "Este cliente no tiene procesos en los que participes", "Elige otro proceso en SPI o pide que te agreguen al proceso."));
  } else {
    section.addWidget(decorated_("bolt", TONE.blue, "Te toca", processes.length === 1 ? "Confirma el proceso" : "El cliente tiene " + processes.length + " procesos; elige uno", ""));
    processes.slice(0, MAX_OPTIONS).forEach(function(process) {
      section.addWidget(decorated_(processIcon_(process.entity_type), TONE.ink, processLabel_(process.entity_type), String(process.label || "Proceso"), createdLabel_(process.created_at))
        .setButton(CardService.newTextButton()
          .setText("Vincular")
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setBackgroundColor(TONE.blue)
          .setOnClickAction(action_("linkToProcess", {
            communicationId: String(communicationId),
            entityType: String(process.entity_type),
            entityId: String(process.entity_id),
            clientId: String(client.id || "")
          }))));
    });
    if (processes.length > MAX_OPTIONS) {
      section.addWidget(CardService.newTextParagraph().setText(muted_("Hay más procesos; los demás se eligen en SPI.")));
    }
  }
  return section;
}

function buildPendingFooter_(communication) {
  const buttons = CardService.newButtonSet();
  if (communication.workspace_url) buttons.addButton(secondaryLinkButton_("Elegir en SPI", communication.workspace_url));
  buttons.addButton(CardService.newTextButton()
    .setText("No es de un proceso")
    .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
    .setOnClickAction(action_("discardOpenMessage", { communicationId: String(communication.id) })));
  return CardService.newCardSection().addWidget(buttons);
}

function buildHeader_(subtitle) {
  return CardService.newCardHeader()
    .setTitle("FamSPI")
    .setSubtitle(subtitle)
    .setImageUrl("https://fam-spi-front.web.app/logo192.png")
    .setImageStyle(CardService.ImageStyle.CIRCLE);
}

function buildMessageSummarySection_(message) {
  return CardService.newCardSection()
    .addWidget(decorated_("subject", TONE.ink, "Asunto", message.subject || "Sin asunto", ""))
    .addWidget(decorated_("person", TONE.ink, "Remitente", message.sender_email || "No disponible", ""));
}

function buildErrorCard_(message, retryFunction) {
  const section = CardService.newCardSection()
    .addWidget(decorated_("error", TONE.rose, "No se pudo completar", "Algo salió mal", ""))
    .addWidget(CardService.newTextParagraph().setText(colored_(TONE.rose, escapeHtml_(message))));
  if (retryFunction) {
    section.addWidget(CardService.newButtonSet().addButton(
      CardService.newTextButton()
        .setText("Intentar de nuevo")
        .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
        .setOnClickAction(action_(retryFunction, {}))));
  } else {
    section.addWidget(CardService.newTextParagraph().setText(muted_("Vuelve a abrir el correo para intentarlo otra vez.")));
  }
  return CardService.newCardBuilder()
    .setHeader(buildHeader_("Comunicaciones"))
    .addSection(section)
    .build();
}

// ---------------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------------

// Ejecuta una acción y, si falla, deja el error en la tarjeta (no solo en un aviso que desaparece).
function runAction_(fn, retryFunction) {
  try {
    return fn();
  } catch (error) {
    return replaceCard_(buildErrorCard_(safeErrorMessage_(error), retryFunction));
  }
}

function replaceCard_(card, notification) {
  const builder = CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().popToRoot().updateCard(card));
  if (notification) builder.setNotification(CardService.newNotification().setText(notification));
  return builder.build();
}

function action_(functionName, parameters) {
  return CardService.newAction().setFunctionName(functionName).setParameters(parameters || {});
}

function decorated_(iconName, color, topLabel, text, bottomLabel) {
  const widget = CardService.newDecoratedText()
    .setStartIcon(CardService.newIconImage().setMaterialIcon(CardService.newMaterialIcon().setName(iconName)))
    .setText(colored_(color, "<b>" + escapeHtml_(text) + "</b>"))
    .setWrapText(true);
  if (topLabel) widget.setTopLabel(topLabel);
  if (bottomLabel) widget.setBottomLabel(bottomLabel);
  return widget;
}

function primaryActionButton_(text, functionName, parameters) {
  return CardService.newTextButton()
    .setText(text)
    .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
    .setBackgroundColor(TONE.blue)
    .setOnClickAction(action_(functionName, parameters));
}

function secondaryLinkButton_(text, url) {
  return CardService.newTextButton()
    .setText(text)
    .setTextButtonStyle(CardService.TextButtonStyle.OUTLINED)
    .setOpenLink(CardService.newOpenLink().setUrl(url));
}

function colored_(color, html) {
  return '<font color="' + color + '">' + html + "</font>";
}

function muted_(text) {
  return colored_(TONE.slate, escapeHtml_(text));
}

function escapeHtml_(value) {
  return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function processLabel_(entityType) {
  if (entityType === "public_purchase") return "Compra pública";
  if (entityType === "private_purchase") return "Compra privada";
  if (entityType === "business_case") return "Business Case";
  return "Proceso SPI";
}

// "Vinculado a compra privada" / "Vinculado a Business Case" (nombre propio, sin minúsculas).
function processPhrase_(entityType) {
  const label = processLabel_(entityType);
  return entityType === "business_case" ? label : label.toLowerCase();
}

function processIcon_(entityType) {
  return entityType === "business_case" ? "work" : "shopping_cart";
}

function createdLabel_(value) {
  if (!value) return "";
  const date = new Date(value);
  if (isNaN(date.getTime())) return "";
  return "Creado el " + Utilities.formatDate(date, "America/Guayaquil", "dd/MM/yyyy");
}

// ---------------------------------------------------------------------------
// Gmail y SPI
// ---------------------------------------------------------------------------

function getCurrentMessage_(event) {
  const accessToken = event && event.gmail && event.gmail.accessToken;
  const messageId = event && event.gmail && event.gmail.messageId;
  if (!accessToken || !messageId) throw new Error("Gmail no entregó el correo abierto. Vuelve a abrirlo.");

  GmailApp.setCurrentMessageAccessToken(accessToken);
  const message = GmailApp.getMessageById(messageId);
  return {
    gmail_message_id: message.getId(),
    gmail_thread_id: event.gmail.threadId || null,
    rfc_message_id: readHeader_(message, "Message-ID"),
    sender_email: extractEmail_(message.getFrom()),
    recipient_emails: parseRecipients_(message.getTo()),
    subject: String(message.getSubject() || "").slice(0, 998),
    received_at: message.getDate() ? message.getDate().toISOString() : null,
    body_preview: String(message.getPlainBody() || "").trim().slice(0, 4000)
  };
}

// Message-ID es igual en todos los buzones: evita que el mismo correo entre dos veces al proceso.
function readHeader_(message, name) {
  try {
    return String(message.getHeader(name) || "").trim().slice(0, 998) || null;
  } catch (_error) {
    return null;
  }
}

// El resumen del correo es opcional en las tarjetas de resultado.
function tryMessage_(event) {
  try {
    return getCurrentMessage_(event);
  } catch (_error) {
    return null;
  }
}

function callSpi_(path, method, payload) {
  const origin = String(PropertiesService.getScriptProperties().getProperty(SPI_API_PROPERTY) || "").replace(/\/+$/, "");
  if (!origin) throw new Error("El complemento no está configurado. Avisa a TI.");
  const identityToken = ScriptApp.getIdentityToken();
  if (!identityToken) throw new Error("No pudimos confirmar tu cuenta de Google. Avisa a TI.");

  const options = {
    method: method,
    headers: { Authorization: "Bearer " + identityToken },
    muteHttpExceptions: true
  };
  if (method !== "get") {
    options.contentType = "application/json";
    options.payload = JSON.stringify(payload || {});
  }
  const response = UrlFetchApp.fetch(origin + path, options);
  const status = response.getResponseCode();
  let body;
  try {
    body = JSON.parse(response.getContentText() || "{}");
  } catch (_error) {
    throw new Error("SPI no respondió como esperábamos. Intenta de nuevo en unos minutos.");
  }
  if (status < 200 || status >= 300 || body.ok !== true) {
    const error = new Error(friendlySpiMessage_(body.code, body.message));
    error.code = body.code || null;
    throw error;
  }
  return body;
}

// Los códigos del backend se traducen a una frase con qué hacer.
function friendlySpiMessage_(code, message) {
  const map = {
    GMAIL_CONTEXT_FORBIDDEN: "Este correo lo registró otra persona; solo ella puede gestionarlo.",
    GMAIL_CONTEXT_NOT_FOUND: "SPI ya no encuentra este correo. Vuelve a abrirlo.",
    GMAIL_CONTEXT_DISCARD_NOT_ALLOWED: "Solo se pueden descartar correos que aún no tienen proceso.",
    GMAIL_CONTEXT_DISCARD_CONFLICT: "El correo cambió mientras lo revisabas. Vuelve a abrirlo.",
    GMAIL_CONTEXT_CLIENT_AMBIGUOUS: "No encontramos un único cliente en el correo; elige el proceso.",
    GMAIL_CONTEXT_PROCESS_AMBIGUOUS: "El cliente tiene varios procesos; elige uno.",
    GMAIL_CONTEXT_AUTH_INVALID: "No pudimos confirmar tu cuenta de Google. Avisa a TI."
  };
  return map[code] || message || "SPI no pudo completar la acción. Intenta de nuevo.";
}

function extractEmail_(value) {
  const match = String(value || "").match(/<([^<>\s]+@[^<>\s]+)>/);
  return (match ? match[1] : String(value || "")).trim().toLowerCase();
}

function parseRecipients_(value) {
  return String(value || "")
    .split(",")
    .map(extractEmail_)
    .filter(function(email) { return email.indexOf("@") > 0; });
}

function safeErrorMessage_(error) {
  const text = String((error && error.message) || "");
  // Errores técnicos de Google (permisos, cuotas) no se muestran crudos.
  if (!text || /permission|Exception|https?:\/\//i.test(text)) {
    return "El complemento no tiene los permisos necesarios o Gmail no respondió. Avisa a TI.";
  }
  return text.slice(0, 500);
}
