const service = require("./viaticos.service");
const invoiceInbox = require("./viaticosInvoiceInbox.service");

const handleError = (res, error, fallbackMessage) => {
  // Un 401/403 de Google (Drive) no es la sesion del usuario: si llegara como 401 el frontend
  // intentaria renovar el token y podria cerrar la sesion.
  if (/googleapis\.com/.test(String(error?.config?.url || error?.response?.config?.url || ""))) {
    return res.status(502).json({ ok: false, message: "No se pudo guardar el archivo en Google Drive. Intenta de nuevo en unos minutos." });
  }
  const status = error?.status || 500;
  return res.status(status).json({
    ok: false,
    message: error?.message || fallbackMessage,
  });
};

const isWizardFlow = (req) => String(req.headers?.["x-viaticos-flow"] || "").toLowerCase() === "wizard";

async function listCandidates(req, res) {
  try {
    const data = await service.listVisitCandidates({
      actorUser: req.user,
      startDate: req.query.start_date,
      endDate: req.query.end_date,
      status: req.query.status,
      requesterEmail: req.query.requester_email,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudieron listar los candidatos de viaticos");
  }
}

async function list(req, res) {
  try {
    const data = await service.listAllowances({
      actorUser: req.user,
      startDate: req.query.start_date,
      endDate: req.query.end_date,
      status: req.query.status,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudieron listar los viaticos");
  }
}

async function upsert(req, res) {
  try {
    const data = await service.upsertAllowance({
      actorUser: req.user,
      payload: req.body || {},
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo registrar el viatico");
  }
}

async function updateStatus(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const data = await service.updateAllowanceStatus({
      allowanceId,
      status: req.body?.status,
      workflowStatus: req.body?.workflow_status,
      amount: req.body?.amount,
      approvedAmount: req.body?.approved_amount,
      paymentDate: req.body?.payment_date,
      notes: req.body?.notes,
      destinationCity: req.body?.destination_city,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo actualizar el viatico");
  }
}

async function approveSegment(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const data = await service.approveAllowanceSegment({
      allowanceId,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo aprobar el bloque del viatico");
  }
}

async function updateWorkflowOperational(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const data = await service.updateAllowanceWorkflowOperational({
      allowanceId,
      workflowStatus: req.body?.workflow_status,
      tripAuthorized: req.body?.trip_authorized,
      tripAuthorizationRef: req.body?.trip_authorization_ref,
      notes: req.body?.notes,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo actualizar flujo operativo del viatico");
  }
}

async function uploadInvoiceXml(req, res) {
   try {
     const allowanceId = Number(req.params.id);
     const xmlItems = Array.isArray(req.body?.items) ? req.body.items : [req.body || {}];
     const results = [];
     for (const item of xmlItems) {
       const data = await service.uploadSriXmlInvoice({
         allowanceId,
         actorUser: req.user,
         xmlText: item.xml_text || item.xml || "",
         documentId: item.document_id || null,
       });
       results.push(data);
     }
     return res.status(201).json({ ok: true, data: results });
   } catch (error) {
     return handleError(res, error, "No se pudo procesar XML de factura SRI");
   }
 }

async function uploadInvoiceZip(req, res) {
   try {
     const allowanceId = Number(req.params.id);
     const { file_base64, file_name } = req.body || {};
     if (!file_base64) {
       const error = new Error("Se requiere file_base64 en el cuerpo de la solicitud");
       error.status = 400;
       throw error;
     }
     const data = await service.uploadSriZipInvoices({
       allowanceId,
       actorUser: req.user,
       file_base64,
       file_name: file_name || "viaticos.zip",
     });
     return res.status(201).json({ ok: true, data });
   } catch (error) {
     return handleError(res, error, "No se pudo procesar ZIP de facturas SRI");
   }
 }

async function syncSri(req, res) {
  try {
    const data = await service.syncSriInvoicesForUser({
      actorUser: req.user,
      startDate: req.body?.start_date,
      endDate: req.body?.end_date,
      phase: req.body?.phase,
      autoMode: req.body?.auto_mode,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo sincronizar comprobantes SRI");
  }
}

async function listInvoices(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const data = await service.listAllowanceInvoices({
      allowanceId,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudieron listar facturas XML");
  }
}

async function patchInvoice(req, res) {
  try {
    const invoiceId = Number(req.params.invoiceId);
    const data = await service.updateInvoiceClassification({
      invoiceId,
      category: req.body?.category,
      includeInAts: req.body?.include_in_ats,
      note: req.body?.note,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo actualizar factura XML");
  }
}

async function upsertFixedProfile(req, res) {
  try {
    const data = await service.upsertFixedProfile({
      payload: req.body || {},
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo guardar perfil de viatico fijo");
  }
}

async function listFixedProfiles(req, res) {
  try {
    const data = await service.listFixedProfiles({
      actorUser: req.user,
      userId: req.query?.user_id,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudieron listar perfiles de viatico fijo");
  }
}

async function updatePolicy(req, res) {
  try {
    const data = await service.updatePolicy({
      payload: req.body || {},
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo actualizar politica de viaticos");
  }
}

async function reportSummary(req, res) {
  try {
    const data = await service.buildFinanceSummaryReport({
      actorUser: req.user,
      startDate: req.query.start_date,
      endDate: req.query.end_date,
      groupBy: req.query.group_by,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo generar reporte de resumen");
  }
}

async function atsXml(req, res) {
  try {
    const data = await service.generateAtsXml({
      actorUser: req.user,
      period: req.query.period,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo generar XML ATS");
  }
}

async function listDocuments(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const data = await service.listAllowanceDocuments({
      allowanceId,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudieron listar los documentos de viatico");
  }
}

async function addDocument(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const data = await service.createAllowanceDocument({
      allowanceId,
      actorUser: req.user,
      payload: req.body || {},
    });
    return res.status(201).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo registrar el documento");
  }
}

async function report(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const data = await service.buildAllowanceReport({
      allowanceId,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo generar el reporte de cotejo");
  }
}

async function uploadInvoiceTxt(req, res) {
   try {
     const allowanceId = Number(req.params.id);
     const txtContent = req.body?.txt_content || "";
     if (!txtContent.trim()) {
       return res.status(400).json({ ok: false, message: "Se requiere txt_content en el cuerpo" });
     }
     const categories = req.body?.categories && typeof req.body.categories === "object"
       ? req.body.categories
       : {};
     const data = await service.uploadSriTxtInvoices({
       allowanceId,
       actorUser: req.user,
       txtContent,
       categories,
       viaWizard: isWizardFlow(req),
     });
     return res.status(201).json({ ok: true, data });
   } catch (error) {
     return handleError(res, error, "No se pudo procesar TXT de facturas SRI");
   }
  }

  async function previewInvoiceTxt(req, res) {
   try {
     const allowanceId = Number(req.params.id);
     const txtContent = req.body?.txt_content || "";
     if (!txtContent.trim()) {
       return res.status(400).json({ ok: false, message: "Se requiere txt_content en el cuerpo" });
     }
     const data = await service.previewSriTxtInvoices({
       allowanceId,
       actorUser: req.user,
       txtContent,
     });
     return res.status(200).json({ ok: true, data });
   } catch (error) {
     return handleError(res, error, "No se pudo previsualizar TXT de facturas SRI");
   }
  }

async function deleteInvoice(req, res) {
  try {
    const invoiceId = Number(req.params.invoiceId);
    const data = await service.deleteAllowanceInvoice({
      invoiceId,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo eliminar la factura");
  }
}

async function deleteInvoicesBatch(req, res) {
  try {
    const data = await service.deleteAllowanceInvoices({
      invoiceIds: req.body?.invoice_ids,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudieron eliminar las facturas seleccionadas");
  }
}

async function setInvoiceCategory(req, res) {
  try {
    const data = await service.setOwnInvoiceCategory({
      invoiceId: Number(req.params.invoiceId),
      category: req.body?.category,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo guardar la categoria");
  }
}

async function enrichInvoiceFromSri(req, res) {
  try {
    const data = await service.enrichOwnInvoiceFromSri({
      invoiceId: Number(req.params.invoiceId),
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo consultar el detalle de la factura en el SRI");
  }
}

async function createManualNote(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const { file_base64, file_name } = req.body || {};

    let driveFileId = req.body?.drive_file_id || null;
    let driveLink = req.body?.drive_link || null;

    // El respaldo se sube a Drive igual que el de una factura SRI
    // (createAllowanceDocument) -- antes esto guardaba un data-URI truncado
    // e inutilizable como "link", el archivo nunca llegaba a ningun lado.
    if (file_base64 && file_name) {
      const doc = await service.createAllowanceDocument({
        allowanceId,
        actorUser: req.user,
        payload: {
          doc_type: "support",
          file_base64,
          file_name,
          mime_type: req.body?.mime_type || null,
          notes: `Respaldo nota de venta manual: ${req.body?.supplier_name || req.body?.expense_description || ""}`,
        },
      });
      driveFileId = doc?.drive_file_id || null;
      driveLink = doc?.drive_link || null;
    }

    const data = await service.createManualNote({
      allowanceId,
      issueDate: req.body?.issue_date,
      supplierRuc: req.body?.supplier_ruc,
      supplierName: req.body?.supplier_name,
      subtotal12: req.body?.subtotal_12,
      subtotal0: req.body?.subtotal_0,
      iva: req.body?.iva,
      total: req.body?.total,
      expenseDescription: req.body?.expense_description,
      documentState: req.body?.document_state,
      emissionPoint: req.body?.emission_point,
      sequential: req.body?.sequential,
      driveFileId,
      driveLink,
      notes: req.body?.notes,
      expenseMode: req.body?.expense_mode,
      actorUser: req.user,
      viaWizard: isWizardFlow(req),
    });
    return res.status(201).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo crear la nota de venta manual");
  }
}

async function listManualNotes(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const data = await service.listManualNotes({
      allowanceId,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudieron listar las notas de venta manual");
  }
}

async function updateManualNote(req, res) {
  try {
    const noteId = Number(req.params.noteId);
    const data = await service.updateManualNote({
      noteId,
      issueDate: req.body?.issue_date,
      supplierRuc: req.body?.supplier_ruc,
      supplierName: req.body?.supplier_name,
      subtotal12: req.body?.subtotal_12,
      subtotal0: req.body?.subtotal_0,
      iva: req.body?.iva,
      total: req.body?.total,
      expenseDescription: req.body?.expense_description,
      documentState: req.body?.document_state,
      emissionPoint: req.body?.emission_point,
      sequential: req.body?.sequential,
      notes: req.body?.notes,
      expenseMode: req.body?.expense_mode,
      actorUser: req.user,
      viaWizard: isWizardFlow(req),
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo actualizar la nota de venta manual");
  }
}

async function deleteManualNote(req, res) {
  try {
    const noteId = Number(req.params.noteId);
    const data = await service.deleteManualNote({
      noteId,
      actorUser: req.user,
      viaWizard: isWizardFlow(req),
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo eliminar la nota de venta manual");
  }
}

async function createPurchaseNoInvoice(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const { file_base64, file_name } = req.body || {};

    // driveFileId aqui es en realidad el id de travel_allowance_documents
    // (columna travel_allowance_purchases_no_invoice.file_id -> FK a esa
    // tabla), no el id de Drive -- nombre heredado del payload original.
    let driveFileId = req.body?.drive_file_id || null;

    // El justificante se subia a Drive antes -- el archivo llegaba
    // obligatorio desde el formulario (PurchaseNoInvoiceForm) pero se
    // descartaba silenciosamente aqui sin guardarse en ningun lado.
    if (file_base64 && file_name) {
      const doc = await service.createAllowanceDocument({
        allowanceId,
        actorUser: req.user,
        payload: {
          doc_type: "support",
          file_base64,
          file_name,
          mime_type: req.body?.mime_type || null,
          notes: `Justificante compra sin factura: ${req.body?.description || ""}`,
        },
      });
      driveFileId = doc?.id || null;
    }

    const data = await service.createPurchaseNoInvoice({
      allowanceId,
      description: req.body?.description,
      total: req.body?.total,
      purchaseDate: req.body?.purchase_date,
      justification: req.body?.justification,
      driveFileId,
      expenseMode: req.body?.expense_mode,
      actorUser: req.user,
      viaWizard: isWizardFlow(req),
    });
    return res.status(201).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo crear la compra sin factura");
  }
}

async function listPurchasesNoInvoice(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const data = await service.listPurchasesNoInvoice({
      allowanceId,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudieron listar las compras sin factura");
  }
}

async function updatePurchaseNoInvoice(req, res) {
  try {
    const data = await service.updatePurchaseNoInvoice({
      purchaseId: Number(req.params.id), description: req.body?.description, total: req.body?.total,
      purchaseDate: req.body?.purchase_date, justification: req.body?.justification,
      expenseMode: req.body?.expense_mode, actorUser: req.user, viaWizard: isWizardFlow(req),
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) { return handleError(res, error, "No se pudo actualizar la compra sin factura"); }
}

async function deletePurchaseNoInvoice(req, res) {
  try {
    const data = await service.deletePurchaseNoInvoice({ purchaseId: Number(req.params.id), actorUser: req.user, viaWizard: isWizardFlow(req) });
    return res.status(200).json({ ok: true, data });
  } catch (error) { return handleError(res, error, "No se pudo eliminar la compra sin factura"); }
}

async function approvePurchaseNoInvoice(req, res) {
  try {
    const purchaseId = Number(req.params.id);
    const data = await service.approvePurchaseNoInvoice({
      purchaseId,
      status: req.body?.status,
      approvedBy: req.body?.approved_by,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo aprobar la compra");
  }
}

async function submitForReview(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const data = await service.submitAllowanceForReview({
      allowanceId,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo enviar el viatico a revision");
  }
}

async function getPolicy(req, res) {
  try {
    const data = await service.getPolicyPublic();
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo obtener la politica de viaticos");
  }
}

async function requestAnticipo(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const data = await service.requestAnticipo({
      allowanceId,
      amount: req.body?.amount,
      purpose: req.body?.purpose,
      notes: req.body?.notes,
      actorUser: req.user,
    });
    return res.status(201).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo registrar el anticipo");
  }
}

async function listAnticipos(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const data = await service.listAnticipos({ allowanceId, actorUser: req.user });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudieron cargar los anticipos");
  }
}

async function updateAnticipo(req, res) {
  try {
    const anticipoId = Number(req.params.anticipoId);
    const data = await service.updateAnticipo({
      anticipoId,
      patch: req.body || {},
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo actualizar el anticipo");
  }
}

async function requestCorrection(req, res) {
  try {
    const allowanceId = Number(req.params.id);
    const data = await service.requestCorrection({
      allowanceId,
      observation: req.body?.observation,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo solicitar la correccion");
  }
}

async function reviewerNoteInvoice(req, res) {
  try {
    const invoiceId = Number(req.params.invoiceId);
    const data = await service.addReviewerNoteToInvoice({
      invoiceId,
      note: req.body?.note,
      action: req.body?.action,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo agregar la nota a la factura");
  }
}

async function submitMonth(req, res) {
  try {
    const data = await service.submitMonthAllowances({
      allowanceIds: req.body?.allowance_ids,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo enviar el mes a revision");
  }
}

async function batchReceipt(req, res) {
  try {
    const data = await service.batchUploadReceipt({
      allowanceIds: req.body?.allowance_ids,
      fileBase64: req.body?.file_base64,
      fileName: req.body?.file_name,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo subir el comprobante de pago");
  }
}

async function getReceipt(req, res) {
  try {
    const data = await service.getAllowanceReceipt({
      allowanceId: Number(req.params.id),
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo obtener el comprobante");
  }
}

async function listReviewTalento(req, res) {
  try {
    const data = await service.listReviewAllowances({
      actorUser: req.user,
      startDate: req.query.start_date,
      endDate: req.query.end_date,
      segment: "talento",
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo cargar la cola de revision de talento");
  }
}

async function listReviewFinance(req, res) {
  try {
    const data = await service.listReviewAllowances({
      actorUser: req.user,
      startDate: req.query.start_date,
      endDate: req.query.end_date,
      segment: "finance",
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo cargar la cola de revision de finanzas");
  }
}

async function exportReport(req, res) {
  try {
    const data = await service.exportAllowancesReport({
      actorUser: req.user,
      startDate: req.query.start_date,
      endDate: req.query.end_date,
      requesterEmail: req.query.requester_email,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo exportar el reporte de viaticos");
  }
}

async function batchPay(req, res) {
  try {
    const data = await service.batchPayAllowances({
      allowanceIds: req.body?.allowance_ids,
      paymentReference: req.body?.payment_reference,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo registrar el pago batch del mes");
  }
}

async function kmSettlementPreview(req, res) {
  try {
    const data = await service.listMonthlyKmSettlementPreview({
      period: req.query?.period,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo preparar la liquidacion por kilometraje");
  }
}

async function applyKmSettlement(req, res) {
  try {
    const data = await service.applyMonthlyKmSettlement({
      period: req.body?.period,
      ratePerKm: req.body?.rate_per_km,
      notes: req.body?.notes,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo aplicar la liquidacion por kilometraje");
  }
}

async function listKmRates(req, res) {
  try {
    const data = await service.listKmRates({ actorUser: req.user });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo consultar el valor por kilometro");
  }
}

async function listFuelPrices(req, res) {
  try {
    const data = await service.listFuelPrices({ actorUser: req.user });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo consultar el precio del combustible");
  }
}

async function setFuelPrice(req, res) {
  try {
    const data = await service.setFuelPrice({
      fuelType: req.body?.fuel_type,
      pricePerGallon: req.body?.price_per_gallon,
      validFrom: req.body?.valid_from,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo guardar el precio del combustible");
  }
}

async function setKmRate(req, res) {
  try {
    const data = await service.setKmRate({
      ratePerKm: req.body?.rate_per_km,
      validFrom: req.body?.valid_from,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo guardar el valor por kilometro");
  }
}

async function operationalExitsStatus(req, res) {
  try {
    const exceptionIds = String(req.query?.ids || "").split(",").filter(Boolean);
    const data = await service.getOperationalExitsViaticoStatus({ exceptionIds, actorUser: req.user });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo consultar el viatico de las salidas");
  }
}

async function annulOperationalExit(req, res) {
  try {
    const data = await service.annulOperationalExit({
      exceptionId: req.params.exceptionId,
      reason: req.body?.reason,
      actorUser: req.user,
    });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo anular la salida operacional");
  }
}

async function listExpired(req, res) {
  try {
    const data = await service.listExpiredAllowances({ actorUser: req.user });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudieron listar los viaticos vencidos");
  }
}

async function reopenExpired(req, res) {
  try {
    const data = await service.reopenExpiredAllowance({ allowanceId: req.params.id, reason: req.body?.reason, actorUser: req.user });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo reabrir el viatico");
  }
}

// ── Bandeja de facturas automaticas (correo de facturas y TXT del mes) ──
async function uploadMonthTxt(req, res) {
  try {
    const data = await invoiceInbox.ingestMonthTxt({ txtContent: req.body?.txt_content, actorUser: req.user });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo procesar el TXT del mes");
  }
}

async function listInvoiceInbox(req, res) {
  try {
    const data = await invoiceInbox.listInbox({ actorUser: req.user, status: req.query?.status || null });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo cargar la bandeja de facturas");
  }
}

async function assignInboxInvoice(req, res) {
  try {
    const data = await invoiceInbox.assignManually({ id: req.params.id, allowanceId: req.body?.allowance_id, actorUser: req.user });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo asignar la factura");
  }
}

async function discardInboxInvoice(req, res) {
  try {
    const data = await invoiceInbox.discard({ id: req.params.id, actorUser: req.user });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo descartar la factura");
  }
}

async function syncInvoiceMail(req, res) {
  try {
    const data = await invoiceInbox.syncNow();
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo leer el buzon de facturas");
  }
}

// "Enviar ahora": cierra la ventana de completado del colaborador (opcional por mes) y pasa a revision.
async function finalizeMonth(req, res) {
  try {
    const data = await service.finalizeCompletionWindow({ requesterUserId: req.user?.id, month: req.body?.month || null });
    if (data.failed.length) return res.status(400).json({ ok: false, message: data.failed[0].reason, data });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo enviar el mes");
  }
}

async function monthReview(req, res) {
  try {
    const data = await service.getMonthReview({ actorUser: req.user, month: req.query?.month });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo preparar la revision del mes");
  }
}

async function listCorporateCards(req, res) {
  try {
    const data = await service.listCorporateCards({ actorUser: req.user });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo listar la tarjeta corporativa");
  }
}

async function setCorporateCard(req, res) {
  try {
    const data = await service.setCorporateCard({ userId: req.params.userId, hasCorporateCard: req.body?.has_corporate_card, actorUser: req.user });
    return res.status(200).json({ ok: true, data });
  } catch (error) {
    return handleError(res, error, "No se pudo guardar la tarjeta corporativa");
  }
}

async function exportMonthPdf(req, res) {
  try {
    const { buffer, fileName } = await service.exportExpedienteMonthPdf({
      allowanceIds: req.body?.allowance_ids,
      actorUser: req.user,
    });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    return res.send(buffer);
  } catch (error) {
    return handleError(res, error, "No se pudo generar el PDF del expediente");
  }
}

module.exports = {
   listCandidates,
   list,
   upsert,
   updateStatus,
   approveSegment,
   batchPay,
   kmSettlementPreview,
   applyKmSettlement,
   listKmRates,
   setKmRate,
   listFuelPrices,
   setFuelPrice,
   operationalExitsStatus,
   annulOperationalExit,
   listExpired,
   reopenExpired,
   uploadMonthTxt,
   listInvoiceInbox,
   assignInboxInvoice,
   discardInboxInvoice,
   syncInvoiceMail,
   finalizeMonth,
   monthReview,
   listCorporateCards,
   setCorporateCard,
   exportMonthPdf,
   submitMonth,
   requestCorrection,
   reviewerNoteInvoice,
   updateWorkflowOperational,
   listDocuments,
   addDocument,
   uploadInvoiceXml,
   uploadInvoiceZip,
   uploadInvoiceTxt,
   previewInvoiceTxt,
   deleteInvoice,
   deleteInvoicesBatch,
  setInvoiceCategory,
   enrichInvoiceFromSri,
   syncSri,
   listInvoices,
   patchInvoice,
   upsertFixedProfile,
   listFixedProfiles,
   updatePolicy,
   getPolicy,
   reportSummary,
   atsXml,
   report,
   createManualNote,
   listManualNotes,
   updateManualNote,
   deleteManualNote,
   createPurchaseNoInvoice,
   listPurchasesNoInvoice,
   approvePurchaseNoInvoice,
   updatePurchaseNoInvoice,
   deletePurchaseNoInvoice,
   submitForReview,
   requestAnticipo,
   listAnticipos,
   updateAnticipo,
   listReviewTalento,
   listReviewFinance,
   exportReport,
   batchReceipt,
   getReceipt,
 };
