// Canjes: un item que necesita mas unidades (receptor) se compensa cediendo saldo no usado
// de otros items del mismo expediente. Valor = precio unitario de la linea del expediente.
// Lo cedido debe cubrir al menos el 100 % del valor. Comercial solicita, jefe_operaciones aprueba.
const db = require("../../config/db");
const logger = require("../../config/logger");
const notificationManager = require("../notifications/notificationManager");
const { getFileDetail } = require("./consumableFiles.service");

const REVIEW_ROLES = ["jefe_operaciones"];
const round2 = (value) => Math.round(Number(value || 0) * 100) / 100;
const round3 = (value) => Number(Number(value || 0).toFixed(3));

function buildError(message, { status = 400, code = "CONSUMABLE_SWAP_ERROR", details = null } = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  if (details) error.details = details;
  return error;
}

const priceOf = (line) => Number(line?.unit_price || 0);

/**
 * Valida y valora un canje. lines: lineas del expediente con id, unit_price y available_units
 * (ya descontado lo reservado por otros canjes pendientes). Lanza error si no cuadra.
 */
function computeSwap({ lines, targetLineId, targetUnits, sources }) {
  const byId = new Map(lines.map((line) => [Number(line.id), line]));
  const target = byId.get(Number(targetLineId));
  if (!target) throw buildError("El item a reforzar no pertenece al expediente", { code: "SWAP_TARGET_INVALID" });
  if (priceOf(target) <= 0) throw buildError(`"${target.item_name}" no tiene precio: operaciones debe fijarlo antes de canjear`, { code: "SWAP_TARGET_NO_PRICE" });
  const units = round3(targetUnits);
  if (!(units > 0)) throw buildError("Indica cuantas unidades necesitas", { code: "SWAP_UNITS_REQUIRED" });
  if (!Array.isArray(sources) || !sources.length) throw buildError("Selecciona al menos un item para ceder", { code: "SWAP_SOURCES_REQUIRED" });

  const seen = new Set();
  const detail = sources.map((source) => {
    const line = byId.get(Number(source.line_id));
    if (!line) throw buildError("Un item cedido no pertenece al expediente", { code: "SWAP_SOURCE_INVALID" });
    if (Number(line.id) === Number(target.id)) throw buildError("No puedes ceder el mismo item que refuerzas", { code: "SWAP_SOURCE_IS_TARGET" });
    if (seen.has(Number(line.id))) throw buildError(`"${line.item_name}" esta repetido`, { code: "SWAP_SOURCE_DUPLICATED" });
    seen.add(Number(line.id));
    if (priceOf(line) <= 0) throw buildError(`"${line.item_name}" no tiene precio: no se puede ceder`, { code: "SWAP_SOURCE_NO_PRICE" });
    const sourceUnits = round3(source.units);
    if (!(sourceUnits > 0)) throw buildError(`Indica las unidades a ceder de "${line.item_name}"`, { code: "SWAP_SOURCE_UNITS" });
    if (sourceUnits > Number(line.available_units || 0) + 1e-9) {
      throw buildError(`"${line.item_name}" solo tiene ${line.available_units} unidad(es) de saldo libre`, { code: "SWAP_SOURCE_EXCEEDS" });
    }
    return { line_id: Number(line.id), item_name: line.item_name, units: sourceUnits, unit_price: priceOf(line), value: round2(sourceUnits * priceOf(line)) };
  });

  const targetValue = round2(units * priceOf(target));
  const givenValue = round2(detail.reduce((sum, row) => sum + row.value, 0));
  if (givenValue + 1e-9 < targetValue) {
    throw buildError(`Lo cedido ($${givenValue.toFixed(2)}) no cubre el valor necesario ($${targetValue.toFixed(2)})`, {
      code: "SWAP_VALUE_SHORT", details: { target_value: targetValue, given_value: givenValue },
    });
  }
  return {
    target: { line_id: Number(target.id), item_name: target.item_name, units, unit_price: priceOf(target), value: targetValue },
    sources: detail,
    target_value: targetValue,
    given_value: givenValue,
    surplus_value: round2(givenValue - targetValue),
  };
}

/**
 * Sugiere que ceder: primero los items con mas saldo sin usar (proporcion), en unidades
 * enteras, hasta cubrir el valor. Devuelve null si el saldo con precio no alcanza.
 */
function suggestSources({ lines, targetLineId, targetUnits }) {
  const target = lines.find((line) => Number(line.id) === Number(targetLineId));
  if (!target || priceOf(target) <= 0) return null;
  let remaining = round2(Number(targetUnits) * priceOf(target));
  const candidates = lines
    .filter((line) => Number(line.id) !== Number(target.id) && priceOf(line) > 0 && Math.floor(Number(line.available_units || 0)) > 0)
    .sort((a, b) => (Number(b.available_units) / Math.max(1, Number(b.max_units))) - (Number(a.available_units) / Math.max(1, Number(a.max_units)))
      || Number(b.available_units) * priceOf(b) - Number(a.available_units) * priceOf(a));
  const picked = [];
  for (const line of candidates) {
    if (remaining <= 0) break;
    const units = Math.min(Math.floor(Number(line.available_units)), Math.ceil(remaining / priceOf(line) - 1e-9));
    if (units <= 0) continue;
    picked.push({ line_id: Number(line.id), units });
    remaining = round2(remaining - units * priceOf(line));
  }
  return remaining > 0 ? null : picked;
}

// Lineas del expediente con saldo libre neto de lo reservado por canjes pendientes.
async function loadSwapLines(fileId, client = db, excludeSwapId = null) {
  const detail = await getFileDetail(fileId, client === db ? null : client);
  if (!detail?.file) throw buildError("Expediente no encontrado", { status: 404, code: "FILE_NOT_FOUND" });
  const { rows } = await client.query(
    `SELECT sl.source_line_id, SUM(sl.units)::float AS units
       FROM public.consumable_swap_lines sl
       JOIN public.consumable_swaps s ON s.id = sl.swap_id
      WHERE s.consumable_file_id = $1 AND s.status = 'pending' AND ($2::int IS NULL OR s.id <> $2)
      GROUP BY sl.source_line_id`,
    [fileId, excludeSwapId],
  );
  const reserved = new Map(rows.map((row) => [Number(row.source_line_id), Number(row.units)]));
  const lines = (detail.sections || []).flatMap((section) => section.lines || []).map((line) => ({
    ...line,
    available_units: Math.max(0, round3(Number(line.available_units || 0) - (reserved.get(Number(line.id)) || 0))),
  }));
  return { file: detail.file, lines };
}

function ensureRegistered(file) {
  if (file.status !== "registered") throw buildError("Solo se canjea en expedientes registrados", { code: "SWAP_FILE_NOT_REGISTERED" });
}

async function suggestSwap({ fileId, targetLineId, targetUnits }) {
  const { file, lines } = await loadSwapLines(fileId);
  ensureRegistered(file);
  const sources = suggestSources({ lines, targetLineId, targetUnits });
  if (!sources) {
    return { sources: [], covered: false, message: "El saldo libre con precio de los demas items no alcanza para cubrir el valor" };
  }
  return { ...computeSwap({ lines, targetLineId, targetUnits, sources }), covered: true };
}

async function listSwaps(fileId) {
  const { rows } = await db.query(
    `SELECT s.id, s.status, s.target_line_id, tl.item_name AS target_item_name, s.target_units::float, s.target_unit_price::float,
            s.target_value::float, s.given_value::float, s.reason, s.requested_at, s.reviewed_at, s.review_notes,
            COALESCE(ru.fullname, ru.name) AS requested_by_name, COALESCE(vu.fullname, vu.name) AS reviewed_by_name,
            COALESCE(json_agg(json_build_object('line_id', sl.source_line_id, 'item_name', sli.item_name, 'units', sl.units::float,
              'unit_price', sl.unit_price::float, 'value', sl.value::float) ORDER BY sl.id) FILTER (WHERE sl.id IS NOT NULL), '[]') AS sources
       FROM public.consumable_swaps s
       JOIN public.consumable_file_lines tl ON tl.id = s.target_line_id
       LEFT JOIN public.consumable_swap_lines sl ON sl.swap_id = s.id
       LEFT JOIN public.consumable_file_lines sli ON sli.id = sl.source_line_id
       LEFT JOIN public.users ru ON ru.id = s.requested_by
       LEFT JOIN public.users vu ON vu.id = s.reviewed_by
      WHERE s.consumable_file_id = $1
      GROUP BY s.id, tl.item_name, ru.fullname, ru.name, vu.fullname, vu.name
      ORDER BY s.requested_at DESC`,
    [fileId],
  );
  return rows;
}

async function notify({ userIds, title, message, file, swapId, type = "info" }) {
  try {
    await Promise.all(userIds.map((userId) => notificationManager.sendNotification({
      userId,
      customTitle: title,
      customMessage: message,
      type,
      source: "consumable_files_swap",
      priority: 2,
      data: { consumable_file_id: file.id, consumable_swap_id: swapId, workspace_path: `/dashboard/purchases/workspace/consumibles?tab=files&file=${file.id}` },
      email: true,
      chat: false,
    })));
  } catch (error) {
    logger.warn({ error: error.message, fileId: file.id, swapId }, "No se pudo notificar canje de consumibles");
  }
}

async function createSwap({ fileId, targetLineId, targetUnits, sources, reason, user }) {
  // La ruta acepta el grupo comercial completo; aqui manda la regla: solo quienes hacen pedidos (no jefaturas ni backoffice).
  const filesService = require("./consumableFiles.service");
  if (!filesService.hasAnyRole(user, filesService.FILE_EDIT_ROLES)) {
    throw buildError("Tu rol no puede solicitar canjes", { status: 403, code: "FORBIDDEN_SWAP_CREATE" });
  }
  const client = await db.getClient();
  let created;
  let file;
  try {
    await client.query("BEGIN");
    // Serializa canjes del mismo expediente para que dos solicitudes no reserven el mismo saldo.
    await client.query("SELECT id FROM public.consumable_files WHERE id = $1 FOR UPDATE", [fileId]);
    const context = await loadSwapLines(fileId, client);
    file = context.file;
    ensureRegistered(file);
    const swap = computeSwap({ lines: context.lines, targetLineId, targetUnits, sources });
    const { rows: [row] } = await client.query(
      `INSERT INTO public.consumable_swaps
         (consumable_file_id, target_line_id, target_units, target_unit_price, target_value, given_value, reason, requested_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [fileId, swap.target.line_id, swap.target.units, swap.target.unit_price, swap.target_value, swap.given_value, reason || null, user.id],
    );
    for (const source of swap.sources) {
      await client.query(
        "INSERT INTO public.consumable_swap_lines (swap_id, source_line_id, units, unit_price, value) VALUES ($1, $2, $3, $4, $5)",
        [row.id, source.line_id, source.units, source.unit_price, source.value],
      );
    }
    await client.query("COMMIT");
    created = { id: row.id, ...swap };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const { rows: reviewers } = await db.query(
    "SELECT id FROM public.users WHERE active = true AND LOWER(role) = ANY($1::text[])",
    [REVIEW_ROLES],
  ).catch(() => ({ rows: [] }));
  await notify({
    userIds: reviewers.map((r) => r.id),
    title: "Canje de consumibles por aprobar",
    message: `Proceso: ${file.process_name}. Reforzar ${created.target.item_name} (+${created.target.units} u, $${created.target_value.toFixed(2)}) cediendo ${created.sources.map((s) => `${s.item_name} (${s.units} u)`).join(", ")}.`,
    file,
    swapId: created.id,
    type: "warning",
  });
  return created;
}

async function reviewSwap({ swapId, decision, notes, user }) {
  if (!["approved", "rejected"].includes(decision)) throw buildError("Decision invalida", { code: "SWAP_DECISION_INVALID" });
  // Al rechazar, el asesor necesita saber por que (revision 2026-11-25).
  if (decision === "rejected" && String(notes || "").trim().length < 5) throw buildError("Indica el motivo del rechazo (minimo 5 caracteres)", { code: "SWAP_REJECT_NOTES_REQUIRED" });
  const client = await db.getClient();
  let swapRow;
  let file;
  try {
    await client.query("BEGIN");
    const { rows: [found] } = await client.query("SELECT * FROM public.consumable_swaps WHERE id = $1 FOR UPDATE", [swapId]);
    if (!found) throw buildError("Canje no encontrado", { status: 404, code: "SWAP_NOT_FOUND" });
    if (found.status !== "pending") throw buildError("El canje ya fue revisado", { code: "SWAP_NOT_PENDING" });
    swapRow = found;
    await client.query("SELECT id FROM public.consumable_files WHERE id = $1 FOR UPDATE", [found.consumable_file_id]);
    const context = await loadSwapLines(found.consumable_file_id, client, found.id);
    file = context.file;
    if (decision === "approved") {
      ensureRegistered(file);
      const { rows: sourceRows } = await client.query("SELECT source_line_id, units::float FROM public.consumable_swap_lines WHERE swap_id = $1", [found.id]);
      // Revalida con el saldo de hoy (pudo consumirse mientras estaba pendiente). Valores con el precio vigente.
      const swap = computeSwap({
        lines: context.lines,
        targetLineId: found.target_line_id,
        targetUnits: Number(found.target_units),
        sources: sourceRows.map((r) => ({ line_id: r.source_line_id, units: r.units })),
      });
      for (const source of swap.sources) {
        await client.query(
          `UPDATE public.consumable_file_lines
              SET max_units = max_units - $2, box_qty = (max_units - $2) / NULLIF(units_per_box, 0), updated_at = NOW()
            WHERE id = $1`,
          [source.line_id, source.units],
        );
      }
      await client.query(
        `UPDATE public.consumable_file_lines
            SET max_units = max_units + $2, box_qty = (max_units + $2) / NULLIF(units_per_box, 0),
                exhausted_notified_at = NULL, updated_at = NOW()
          WHERE id = $1`,
        [swap.target.line_id, swap.target.units],
      );
    }
    await client.query(
      "UPDATE public.consumable_swaps SET status = $2, reviewed_by = $3, reviewed_at = NOW(), review_notes = $4 WHERE id = $1",
      [found.id, decision, user.id, notes || null],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  if (swapRow.requested_by) {
    await notify({
      userIds: [swapRow.requested_by],
      title: decision === "approved" ? "Canje de consumibles aprobado" : "Canje de consumibles rechazado",
      message: `Proceso: ${file.process_name}. Canje #${swapRow.id} ${decision === "approved" ? "aprobado: los maximos ya se ajustaron" : "rechazado"}.${notes ? ` Nota: ${notes}` : ""}`,
      file,
      swapId: swapRow.id,
      type: decision === "approved" ? "success" : "warning",
    });
  }
  return { id: swapRow.id, status: decision, detail: await getFileDetail(swapRow.consumable_file_id) };
}

module.exports = { computeSwap, suggestSources, suggestSwap, listSwaps, createSwap, reviewSwap, loadSwapLines };
