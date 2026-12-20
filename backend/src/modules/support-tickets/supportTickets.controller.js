const service = require("./supportTickets.service");
const kpiService = require("./supportTicketsKpi.service");

const handleError = (res, error, fallbackMessage) => {
  const status = error?.status || 500;
  return res.status(status).json({
    ok: false,
    message: error?.message || fallbackMessage,
  });
};

async function create(req, res) {
  try {
    const evidencePhotos = [
      ...(req.files?.evidence_photos || []),
      ...(req.files?.evidence_photo || []),
    ];
    const ticket = await service.createTicket({
      requester: req.user,
      payload: req.body || {},
      evidencePhotos,
    });
    return res.status(201).json({ ok: true, data: ticket });
  } catch (error) {
    return handleError(res, error, "No se pudo crear el ticket");
  }
}

async function listMy(req, res) {
  try {
    const tickets = await service.listMyTickets(req.user.id);
    return res.status(200).json({ ok: true, data: tickets });
  } catch (error) {
    return handleError(res, error, "No se pudieron listar tus tickets");
  }
}

async function getEvidenceFile(req, res) {
  try {
    const file = await service.getTicketEvidenceFile({
      attachmentId: req.params.attachmentId,
      actorUser: req.user,
    });
    const safeFilename = String(file.filename || "evidencia-ticket.jpg").replace(/[\r\n"]/g, "_");
    res.setHeader("Content-Type", file.mimeType || "image/jpeg");
    res.setHeader("Content-Disposition", `inline; filename="${safeFilename}"`);
    res.setHeader("Cache-Control", "private, max-age=300");
    return res.send(file.buffer);
  } catch (error) {
    return handleError(res, error, "No se pudo obtener la evidencia");
  }
}

async function listWorkspace(req, res) {
  try {
    const tickets = await service.listWorkspaceTickets({
      status: req.query.status,
      ticket_type: req.query.ticket_type,
      q: req.query.q,
      priority: req.query.priority,
      assigned_ti_user_id: req.query.assigned_ti_user_id,
    });
    return res.status(200).json({ ok: true, data: tickets });
  } catch (error) {
    return handleError(res, error, "No se pudieron listar los tickets del workspace");
  }
}

async function kpiWorkspace(req, res) {
  try {
    const data = await service.getWorkspaceKpis({
      status: req.query.status,
      ticket_type: req.query.ticket_type,
      q: req.query.q,
      priority: req.query.priority,
      assigned_ti_user_id: req.query.assigned_ti_user_id,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudieron calcular los KPI de tickets");
  }
}

async function listWorkspaceKpiDefinitions(req, res) {
  try {
    const data = await kpiService.listKpiDefinitionsWithValues({ workspaceOnly: true });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudieron calcular los KPI configurados");
  }
}

async function listEvents(req, res) {
  try {
    const events = await service.listTicketEvents(Number(req.params.id), req.user);
    return res.status(200).json({ ok: true, data: events });
  } catch (error) {
    return handleError(res, error, "No se pudieron listar los eventos");
  }
}

async function listComments(req, res) {
  try {
    const comments = await service.listTicketComments(Number(req.params.id), req.user);
    return res.status(200).json({ ok: true, data: comments });
  } catch (error) {
    return handleError(res, error, "No se pudieron listar los comentarios");
  }
}

async function addComment(req, res) {
  try {
    const comment = await service.addTicketComment({
      ticketId: Number(req.params.id),
      actorUser: req.user,
      message: req.body?.message,
      visibility: req.body?.visibility,
    });
    return res.status(201).json({ ok: true, data: comment });
  } catch (error) {
    return handleError(res, error, "No se pudo registrar el comentario");
  }
}

async function assignSelf(req, res) {
  try {
    const ticket = await service.assignTicketToSelf({
      ticketId: Number(req.params.id),
      tiUser: req.user,
    });
    return res.status(200).json({ ok: true, data: ticket });
  } catch (error) {
    return handleError(res, error, "No se pudo asignar el ticket");
  }
}

async function updateStatus(req, res) {
  try {
    const ticket = await service.updateTicketStatus({
      ticketId: Number(req.params.id),
      status: req.body?.status,
      comment: req.body?.comment,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data: ticket });
  } catch (error) {
    return handleError(res, error, "No se pudo actualizar el estado del ticket");
  }
}

async function postProgress(req, res) {
  try {
    const ticket = await service.postTicketProgress({
      ticketId: Number(req.params.id),
      message: req.body?.message,
      progressPct: req.body?.progress_pct,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data: ticket });
  } catch (error) {
    return handleError(res, error, "No se pudo publicar el avance");
  }
}

async function slaInfo(req, res) {
  try {
    return res.status(200).json({ ok: true, data: await service.getSlaInfo() });
  } catch (error) {
    return handleError(res, error, "No se pudieron leer los plazos de atencion");
  }
}

async function setDueDate(req, res) {
  try {
    const ticket = await service.setTicketDueDate({
      ticketId: Number(req.params.id),
      dueAt: req.body?.due_at,
      reason: req.body?.reason,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data: ticket });
  } catch (error) {
    return handleError(res, error, "No se pudo cambiar la fecha comprometida");
  }
}

async function closeByRequester(req, res) {
  try {
    const ticket = await service.closeTicketByRequester({
      ticketId: Number(req.params.id),
      requesterUser: req.user,
      comment: req.body?.comment,
    });
    return res.status(200).json({ ok: true, data: ticket });
  } catch (error) {
    return handleError(res, error, "No se pudo cerrar el ticket");
  }
}

async function reopen(req, res) {
  try {
    const ticket = await service.reopenTicket({
      ticketId: Number(req.params.id),
      actorUser: req.user,
      reason: req.body?.reason,
    });
    return res.status(200).json({ ok: true, data: ticket });
  } catch (error) {
    return handleError(res, error, "No se pudo reabrir el ticket");
  }
}

async function rateSatisfaction(req, res) {
  try {
    const ticket = await service.rateTicketSatisfaction({
      ticketId: Number(req.params.id),
      requesterUser: req.user,
      score: req.body?.score,
      comment: req.body?.comment,
    });
    return res.status(200).json({ ok: true, data: ticket });
  } catch (error) {
    return handleError(res, error, "No se pudo registrar la calificacion");
  }
}

module.exports = {
  create,
  listMy,
  getEvidenceFile,
  listWorkspace,
  kpiWorkspace,
  listWorkspaceKpiDefinitions,
  listEvents,
  listComments,
  addComment,
  assignSelf,
  updateStatus,
  setDueDate,
  slaInfo,
  postProgress,
  closeByRequester,
  reopen,
  rateSatisfaction,
};
