const axios = require("axios");
const db = require("../../config/db");
const logger = require("../../config/logger");

const SRI_AUTHORIZATION_URL = String(
  process.env.SRI_AUTHORIZATION_URL
    || "https://cel.sri.gob.ec/comprobantes-electronicos-ws/AutorizacionComprobantesOffline"
).trim();
const SRI_TIMEOUT_MS = Math.max(5000, Number(process.env.SRI_AUTHORIZATION_TIMEOUT_MS || 20000));
const AUTO_BATCH_SIZE = Math.min(100, Math.max(1, Number(process.env.VIATICOS_SRI_ENRICH_BATCH_SIZE || 30)));

const decodeXmlEntities = (value) => String(value || "")
  .replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(Number(decimal)))
  .replace(/&amp;/g, "&");

function extractTag(xml, tag) {
  const match = String(xml || "").match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  if (!match) return null;
  return String(match[1]).trim().replace(/^<!\[CDATA\[/i, "").replace(/\]\]>$/, "");
}

function extractBlocks(xml, tag) {
  return Array.from(String(xml || "").matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "gi")))
    .map((match) => String(match[1] || "").trim());
}

const toNumber = (value) => {
  const parsed = Number(String(value ?? "").replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
};

function suggestLineCategory(description) {
  const value = String(description || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const hasWord = (word) => {
    const normalizedWord = String(word || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (normalizedWord.length <= 4 || ["extra", "super"].includes(normalizedWord)) {
      const escaped = normalizedWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`).test(value);
    }
    return value.includes(normalizedWord);
  };
  const rules = [
    { category: "hospedaje", words: ["hosped", "hotel", "hostal", "hosteria", "habitacion", "alojamiento", "noche", "posada", "suite"] },
    { category: "telecomunicaciones", words: ["telecomunicacion", "telefonia", "telefonico", "telefonica", "celular", "conecel", "movistar", "internet"] },
    { category: "alimentacion", words: ["aliment", "food", "desayuno", "almuerzo", "cena", "comida", "menu", "restaurante", "cafeteria", "comedor", "panaderia", "pizza", "hamburguesa", "sandwich", "sanduche", "ham", "parrillada", "bebida", "gaseosa", "jugo", "cafe", "te", "pollo", "carne", "arroz", "sopa", "ensalada", "ceviche", "sushi", "chifa", "merienda", "empanada", "postre", "fritada", "encebollado", "hornado", "pasta", "consumo", "bandeja", "bandera", "churrasco", "combo", "broster", "chuleta", "sundae", "peanut", "salchi", "ejecutivo"] },
    { category: "combustible", words: ["combustible", "gasolina", "diesel", "extra", "super"] },
    { category: "peaje", words: ["peaje", "toll"] },
    { category: "movilidad", words: ["taxi", "uber", "cabify", "parqueadero", "estacionamiento", "pasaje"] },
  ];
  return rules.find((rule) => rule.words.some(hasWord))?.category || null;
}

function toEcuadorTimestamp(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const match = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (match) {
    const [, day, month, year, hour = "00", minute = "00", second = "00"] = match;
    return `${year}-${month}-${day}T${hour}:${minute}:${second}-05:00`;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function parseAuthorizedInvoiceResponse(responseXml, expectedAccessKey = null) {
  const raw = String(responseXml || "");
  const numberOfDocuments = Number(extractTag(raw, "numeroComprobantes") || 0);
  if (numberOfDocuments < 1) {
    const error = new Error("El SRI no devolvio un comprobante para esta clave");
    error.code = "SRI_NOT_FOUND";
    throw error;
  }

  const authorizationXml = extractTag(raw, "autorizacion") || raw;
  const state = String(extractTag(authorizationXml, "estado") || "").trim().toUpperCase();
  if (state !== "AUTORIZADO") {
    const error = new Error(`El comprobante consta como ${state || "sin estado"} en el SRI`);
    error.code = "SRI_NOT_AUTHORIZED";
    throw error;
  }

  const encodedInvoice = extractTag(authorizationXml, "comprobante");
  const invoiceXml = decodeXmlEntities(encodedInvoice);
  if (!invoiceXml || !/<factura\b/i.test(invoiceXml)) {
    const error = new Error("La respuesta del SRI no contiene el XML de la factura");
    error.code = "SRI_XML_MISSING";
    throw error;
  }

  const infoTributaria = extractTag(invoiceXml, "infoTributaria") || "";
  const infoFactura = extractTag(invoiceXml, "infoFactura") || "";
  const accessKey = String(extractTag(infoTributaria, "claveAcceso") || "").trim();
  if (expectedAccessKey && accessKey !== String(expectedAccessKey)) {
    const error = new Error("La clave del XML recibido no coincide con la factura consultada");
    error.code = "SRI_ACCESS_KEY_MISMATCH";
    throw error;
  }

  const lineBlocks = extractBlocks(extractTag(invoiceXml, "detalles") || "", "detalle");
  const lines = lineBlocks.map((block, index) => {
    const tax = extractBlocks(extractTag(block, "impuestos") || "", "impuesto")[0] || "";
    return {
      line_number: index + 1,
      main_code: extractTag(block, "codigoPrincipal"),
      auxiliary_code: extractTag(block, "codigoAuxiliar"),
      description: decodeXmlEntities(extractTag(block, "descripcion") || "Sin descripcion"),
      quantity: toNumber(extractTag(block, "cantidad")),
      unit_price: toNumber(extractTag(block, "precioUnitario")),
      discount: toNumber(extractTag(block, "descuento")),
      subtotal: toNumber(extractTag(block, "precioTotalSinImpuesto")),
      tax_code: extractTag(tax, "codigo"),
      tax_percentage_code: extractTag(tax, "codigoPorcentaje"),
      tax_rate: toNumber(extractTag(tax, "tarifa")),
      tax_base: toNumber(extractTag(tax, "baseImponible")),
      tax_amount: toNumber(extractTag(tax, "valor")),
      suggested_category: suggestLineCategory(extractTag(block, "descripcion")),
      category_confidence: suggestLineCategory(extractTag(block, "descripcion")) ? 0.82 : null,
    };
  });

  const total = toNumber(extractTag(infoFactura, "importeTotal"));
  const subtotal = toNumber(extractTag(infoFactura, "totalSinImpuestos"));
  return {
    authorization_xml: `<autorizacion>${authorizationXml}</autorizacion>`,
    state,
    authorization_number: extractTag(authorizationXml, "numeroAutorizacion") || accessKey,
    authorization_date: toEcuadorTimestamp(extractTag(authorizationXml, "fechaAutorizacion")),
    supplier_ruc: extractTag(infoTributaria, "ruc"),
    supplier_name: decodeXmlEntities(extractTag(infoTributaria, "razonSocial")),
    receipt_type: extractTag(infoTributaria, "codDoc"),
    buyer_id: extractTag(infoFactura, "identificacionComprador"),
    issue_date: extractTag(infoFactura, "fechaEmision"),
    access_key: accessKey,
    establishment: extractTag(infoTributaria, "estab"),
    emission_point: extractTag(infoTributaria, "ptoEmi"),
    sequential: extractTag(infoTributaria, "secuencial"),
    subtotal,
    iva: total !== null && subtotal !== null ? Number((total - subtotal).toFixed(2)) : null,
    total,
    payment_method: extractTag(invoiceXml, "formaPago"),
    details_text: lines.map((line) => line.description).filter(Boolean).join(" | "),
    lines,
  };
}

// Datos del RIDE desde el XML guardado (respuesta de autorizacion del SRI o XML de factura cargado a mano).
// El SRI no entrega PDF: el RIDE se dibuja con estos datos.
function readStoredInvoiceXml(storedXml) {
  const raw = String(storedXml || "");
  if (!raw.trim()) return null;
  const invoiceXml = /<factura\b/i.test(raw) && !/<comprobante>/i.test(raw)
    ? raw
    : decodeXmlEntities(extractTag(raw, "comprobante") || "");
  if (!/<factura\b/i.test(invoiceXml)) return null;
  const infoTributaria = extractTag(invoiceXml, "infoTributaria") || "";
  const infoFactura = extractTag(invoiceXml, "infoFactura") || "";
  const text = (xml, tag) => decodeXmlEntities(extractTag(xml, tag) || "") || null;
  return {
    environment: extractTag(raw, "ambiente") || (extractTag(infoTributaria, "ambiente") === "2" ? "PRODUCCION" : extractTag(infoTributaria, "ambiente")),
    authorization_state: extractTag(raw, "estado"),
    trade_name: text(infoTributaria, "nombreComercial"),
    head_office_address: text(infoTributaria, "dirMatriz"),
    establishment_address: text(infoFactura, "dirEstablecimiento"),
    special_taxpayer: text(infoFactura, "contribuyenteEspecial"),
    keeps_accounting: text(infoFactura, "obligadoContabilidad"),
    buyer_name: text(infoFactura, "razonSocialComprador"),
    buyer_id: text(infoFactura, "identificacionComprador"),
    buyer_address: text(infoFactura, "direccionComprador"),
    issue_date: text(infoFactura, "fechaEmision"),
    total_without_taxes: toNumber(extractTag(infoFactura, "totalSinImpuestos")),
    total_discount: toNumber(extractTag(infoFactura, "totalDescuento")),
    tip: toNumber(extractTag(infoFactura, "propina")),
    total: toNumber(extractTag(infoFactura, "importeTotal")),
    taxes: extractBlocks(extractTag(infoFactura, "totalConImpuestos") || "", "totalImpuesto").map((block) => ({
      code: extractTag(block, "codigo"),
      percentage_code: extractTag(block, "codigoPorcentaje"),
      base: toNumber(extractTag(block, "baseImponible")),
      value: toNumber(extractTag(block, "valor")),
    })),
    payments: extractBlocks(extractTag(infoFactura, "pagos") || "", "pago").map((block) => ({
      method: extractTag(block, "formaPago"),
      total: toNumber(extractTag(block, "total")),
    })),
    additional_info: extractBlocks(extractTag(invoiceXml, "infoAdicional") || "", "campoAdicional")
      .map((value) => decodeXmlEntities(value)).filter(Boolean),
  };
}

function buildSoapEnvelope(accessKey) {
  return `<?xml version="1.0" encoding="UTF-8"?>`
    + `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ec="http://ec.gob.sri.ws.autorizacion">`
    + "<soapenv:Header/><soapenv:Body><ec:autorizacionComprobante>"
    + `<claveAccesoComprobante>${accessKey}</claveAccesoComprobante>`
    + "</ec:autorizacionComprobante></soapenv:Body></soapenv:Envelope>";
}

async function fetchAuthorizedInvoice(accessKey, { httpClient = axios } = {}) {
  if (!/^\d{49}$/.test(String(accessKey || ""))) {
    const error = new Error("Clave de acceso invalida");
    error.code = "INVALID_ACCESS_KEY";
    throw error;
  }
  const response = await httpClient.post(SRI_AUTHORIZATION_URL, buildSoapEnvelope(accessKey), {
    headers: { "Content-Type": "text/xml; charset=utf-8" },
    responseType: "text",
    timeout: SRI_TIMEOUT_MS,
  });
  return parseAuthorizedInvoiceResponse(response.data, accessKey);
}

function retryAt(attempts, code) {
  const minutes = code === "SRI_NOT_FOUND"
    ? [60, 360, 1440, 4320]
    : [1, 15, 120, 1440];
  const delay = minutes[Math.min(Math.max(Number(attempts || 1) - 1, 0), minutes.length - 1)];
  return new Date(Date.now() + delay * 60 * 1000).toISOString();
}

async function markFailure(invoice, error) {
  const code = String(error?.code || "SRI_UNAVAILABLE");
  const finalNotFound = code === "SRI_NOT_FOUND" && Number(invoice.sri_enrichment_attempts || 0) >= 4;
  const requiresReview = ["SRI_BUYER_MISMATCH", "SRI_SUPPLIER_MISMATCH", "SRI_ACCESS_KEY_MISMATCH", "SRI_NOT_AUTHORIZED", "SRI_XML_MISSING"].includes(code);
  await db.query(
    `UPDATE travel_allowance_invoices
        SET sri_enrichment_status = $2,
            sri_enrichment_last_error = $3,
            sri_enrichment_next_retry_at = $4::timestamptz,
            updated_at = NOW()
      WHERE id = $1`,
    [
      invoice.id,
      requiresReview ? "review_required" : finalNotFound ? "not_found" : "retry",
      String(error?.message || error).slice(0, 500),
      requiresReview || finalNotFound ? null : retryAt(invoice.sri_enrichment_attempts, code),
    ]
  );
}

async function enrichInvoiceById(invoiceId, { force = false, httpClient = axios } = {}) {
  const { rows } = await db.query(
    `UPDATE travel_allowance_invoices
        SET sri_enrichment_status = 'processing',
            sri_enrichment_attempts = sri_enrichment_attempts + 1,
            sri_enrichment_last_error = NULL,
            updated_at = NOW()
      WHERE id = $1
        AND access_key ~ '^\\d{49}$'
        AND (sri_enrichment_status <> 'processing' OR updated_at < NOW() - INTERVAL '10 minutes')
        AND ($2::boolean OR sri_enrichment_status IN ('pending', 'retry', 'not_found')
             OR (sri_enrichment_status = 'processing' AND updated_at < NOW() - INTERVAL '10 minutes'))
      RETURNING *`,
    [invoiceId, Boolean(force)]
  );
  const invoice = rows[0];
  if (!invoice) return { skipped: true, invoice_id: Number(invoiceId) };

  try {
    const parsed = await fetchAuthorizedInvoice(invoice.access_key, { httpClient });
    if (invoice.buyer_id && parsed.buyer_id && String(invoice.buyer_id) !== String(parsed.buyer_id)) {
      const error = new Error("El comprador del XML no coincide con la factura registrada");
      error.code = "SRI_BUYER_MISMATCH";
      throw error;
    }
    if (invoice.supplier_ruc && parsed.supplier_ruc && String(invoice.supplier_ruc) !== String(parsed.supplier_ruc)) {
      const error = new Error("El proveedor del XML no coincide con la factura registrada");
      error.code = "SRI_SUPPLIER_MISMATCH";
      throw error;
    }

    const client = await db.getClient();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE travel_allowance_invoices
            SET supplier_ruc = COALESCE($2, supplier_ruc), supplier_name = COALESCE($3, supplier_name),
                receipt_type = COALESCE($4, receipt_type), buyer_id = COALESCE($5, buyer_id),
                authorization_date = COALESCE($6::timestamptz, authorization_date),
                authorization_number = COALESCE($7, authorization_number),
                establishment = COALESCE($8, establishment), emission_point = COALESCE($9, emission_point),
                sequential = COALESCE($10, sequential), subtotal = COALESCE($11, subtotal),
                iva = COALESCE($12, iva), total = COALESCE($13, total),
                payment_method = COALESCE($14, payment_method), details_text = COALESCE($15, details_text),
                xml_original = $16, xml_well_formed = TRUE, authorized_invoice = TRUE,
                sri_enrichment_status = 'enriched', sri_enrichment_next_retry_at = NULL,
                sri_enrichment_last_error = NULL, sri_enriched_at = NOW(), xml_source = 'sri_service',
                updated_at = NOW()
          WHERE id = $1`,
        [invoice.id, parsed.supplier_ruc, parsed.supplier_name, parsed.receipt_type, parsed.buyer_id,
          parsed.authorization_date, parsed.authorization_number, parsed.establishment, parsed.emission_point,
          parsed.sequential, parsed.subtotal, parsed.iva, parsed.total, parsed.payment_method,
          parsed.details_text, parsed.authorization_xml]
      );
      await client.query("DELETE FROM travel_allowance_invoice_lines WHERE invoice_id = $1", [invoice.id]);
      for (const line of parsed.lines) {
        await client.query(
          `INSERT INTO travel_allowance_invoice_lines
            (invoice_id, line_number, main_code, auxiliary_code, description, quantity, unit_price,
             discount, subtotal, tax_code, tax_percentage_code, tax_rate, tax_base, tax_amount,
             suggested_category, category_confidence)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
          [invoice.id, line.line_number, line.main_code, line.auxiliary_code, line.description,
            line.quantity, line.unit_price, line.discount, line.subtotal, line.tax_code,
            line.tax_percentage_code, line.tax_rate, line.tax_base, line.tax_amount,
            line.suggested_category, line.category_confidence]
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return { enriched: true, invoice_id: invoice.id, allowance_id: invoice.allowance_id, lines: parsed.lines.length };
  } catch (error) {
    await markFailure(invoice, error);
    logger.warn({ invoiceId: invoice.id, code: error?.code, error: error?.message }, "[VIATICOS_SRI] No se pudo enriquecer factura");
    return { enriched: false, invoice_id: invoice.id, allowance_id: invoice.allowance_id, error: error?.message };
  }
}

async function enrichPendingInvoices({ userId = null, limit = AUTO_BATCH_SIZE, httpClient = axios } = {}) {
  const cappedLimit = Math.min(100, Math.max(1, Number(limit || AUTO_BATCH_SIZE)));
  const { rows } = await db.query(
    `SELECT i.id
       FROM travel_allowance_invoices i
       JOIN travel_allowances ta ON ta.id = i.allowance_id
      WHERE ($1::int IS NULL OR ta.requester_user_id = $1)
        AND i.access_key ~ '^\\d{49}$'
        AND (i.sri_enrichment_status = 'pending'
             OR (i.sri_enrichment_status = 'retry' AND COALESCE(i.sri_enrichment_next_retry_at, NOW()) <= NOW())
             OR (i.sri_enrichment_status = 'processing' AND i.updated_at < NOW() - INTERVAL '10 minutes'))
      ORDER BY i.issue_date DESC NULLS LAST, i.id
      LIMIT $2`,
    [userId, cappedLimit]
  );
  const results = [];
  for (let index = 0; index < rows.length; index += 3) {
    const chunk = rows.slice(index, index + 3);
    results.push(...await Promise.all(chunk.map((row) => enrichInvoiceById(row.id, { httpClient }))));
  }
  return {
    attempted: results.length,
    enriched: results.filter((item) => item.enriched).length,
    failed: results.filter((item) => item.enriched === false).length,
    allowance_ids: [...new Set(results.filter((item) => item.enriched).map((item) => Number(item.allowance_id)))],
    results,
  };
}

module.exports = {
  parseAuthorizedInvoiceResponse,
  readStoredInvoiceXml,
  fetchAuthorizedInvoice,
  enrichInvoiceById,
  enrichPendingInvoices,
};
