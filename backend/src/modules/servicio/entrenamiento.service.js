/**
 * src/modules/servicio/entrenamiento.service.js
 * --------------------------------------------
 * F.ST-04 · Coordinación de la fecha de entrenamiento.
 * - Genera el documento desde la plantilla V04 de Google Docs (fst04Template.service.js),
 *   con la firma de Famproject insertada en su celda.
 * - Si Google no está disponible (p. ej. staging local) usa la plantilla PDF V03 de respaldo.
 * - Guarda el PDF en Drive y lo registra en el flujo de capacitación ST-01-01.
 */

const path = require("path");
const fs = require("fs");
const { PDFDocument, StandardFonts } = require("pdf-lib");
const logger = require("../../config/logger");
const { drive } = require("../../config/google");
const { ensureFolder, uploadBase64File } = require("../../utils/drive");
const { securePdfForm, setFieldFontSizeSafe } = require("../../utils/pdfFormSecurity");
const { registerFst04TrainingDocument } = require("./trainingWorkflow.service");
const { renderFst04FromTemplate, TEMPLATE_VERSION } = require("./fst04Template.service");

const FALLBACK_TEMPLATE_PATH = path.join(
    __dirname, "..", "..", "data", "plantillas",
    "F.ST-04_V03_COORDINACION DE LA FECHA DE ENTRENAMIENTO.pdf"
);

const setFieldText = (form, fieldName, value) => {
    try {
        const field = form.getField(fieldName);
        if (field && typeof field.setText === "function") {
            field.setText(value ?? "");
            return true;
        }
    } catch (err) {
        logger.warn({ fieldName, err }, "No se pudo asignar texto al campo");
    }
    return false;
};

const downloadSignatureFromDrive = async (fileId) => {
    try {
        const response = await drive.files.get(
            { fileId, alt: "media", supportsAllDrives: true },
            { responseType: "arraybuffer" }
        );
        return Buffer.from(response.data);
    } catch (err) {
        logger.error({ err, fileId }, "Error downloading signature from Drive");
        return null;
    }
};

/** Firma de Famproject: base64 del recuadro de firma o id de un archivo de Drive. */
const resolveTrainingSignature = async (trainingData) => {
    const value = trainingData?.Firma_af_image;
    if (!value) return null;
    if (typeof value === "string" && value.length > 100) {
        return Buffer.from(value.replace(/^data:image\/\w+;base64,/, ""), "base64");
    }
    return downloadSignatureFromDrive(value);
};

/** Respaldo V03 (plantilla PDF local con campos de formulario). */
const generateTrainingCoordinationPDF = async (trainingData, signatureBuffer = null) => {
    const pdfDoc = await PDFDocument.load(fs.readFileSync(FALLBACK_TEMPLATE_PATH));
    const form = pdfDoc.getForm();
    const baseFont = await pdfDoc.embedFont(StandardFonts.TimesRoman);

    setFieldText(form, "ORDNumero", trainingData.ORDNumero || "");
    setFieldText(form, "ORDCliente", trainingData.ORDCliente || "");
    setFieldText(form, "ORDEquipo", trainingData.ORDEquipo || "");
    setFieldText(form, "ORDSerie", trainingData.ORDSerie || "");
    setFieldText(form, "ORDResponsable", trainingData.ORDResponsable || "");
    setFieldText(form, "Fecha_Inicio", trainingData.Fecha_Inicio || "");
    setFieldText(form, "Fecha_final", trainingData.Fecha_final || "");
    setFieldText(form, "Dias", trainingData.Dias?.toString() || "");
    setFieldText(form, "Horas", trainingData.Horas?.toString() || "");
    setFieldText(form, "Num_P", trainingData.Num_P?.toString() || "");
    ["Obs_1", "Obs_2", "Obs_3", "Obs_4"].forEach((key) => setFieldText(form, key, trainingData[key] || ""));

    const signature = signatureBuffer || await resolveTrainingSignature(trainingData);
    if (signature) {
        try {
            const field = form.getField("Firma_af_image");
            if (field && typeof field.setImage === "function") field.setImage(await pdfDoc.embedPng(signature));
        } catch (sigErr) {
            logger.warn({ sigErr }, "[F.ST-04] No se pudo insertar la firma en el respaldo V03");
        }
    }

    // Por campo: un campo sin /DA en la plantilla no debe abortar el resto.
    form.getFields().forEach((field) => {
        setFieldFontSizeSafe(field, 10);
        try {
            if (typeof field.updateAppearances === "function") field.updateAppearances(baseFont);
        } catch (appearanceErr) {
            logger.warn({ fieldName: field.getName?.(), appearanceErr }, "No se pudo ajustar apariencia de campo de entrenamiento");
        }
    });
    securePdfForm(form);
    return Buffer.from(await pdfDoc.save());
};

/** Carpeta del registro: Servicio Técnico / Entrenamiento / <orden>-<cliente>-<fecha>-<usuario>. */
const ensureTrainingRecordFolder = async (trainingData, user = null) => {
    const root = process.env.DRIVE_ROOT_FOLDER_ID;
    if (!root) return null;
    const serviceFolder = await ensureFolder("Servicio Técnico", root);
    const trainingFolder = await ensureFolder("Entrenamiento", serviceFolder.id);
    const timestamp = new Date().toISOString().split("T")[0];
    const safeUser = String(user?.name || user?.fullname || user?.email || "Usuario").replace(/[^a-zA-Z0-9\s\-_]/g, "").substring(0, 30);
    const safeClient = String(trainingData.ORDCliente || "Cliente").replace(/[^a-zA-Z0-9\s\-_]/g, "").substring(0, 30);
    return ensureFolder(`${trainingData.ORDNumero}-${safeClient}-${timestamp}-${safeUser}`, trainingFolder.id);
};

/** Validaciones del formulario; devuelve el mensaje de error o null. */
const validateTrainingData = (data = {}) => {
    if (!data.ORDNumero) return "El número de orden (ORDNumero) es obligatorio";
    if (!data.ORDCliente || !data.ORDEquipo) return "Cliente y equipo son obligatorios";
    if (!data.Fecha_Inicio || !data.Fecha_final) return "Las fechas de inicio y finalización son obligatorias";
    if (new Date(data.Fecha_final) < new Date(data.Fecha_Inicio)) {
        return "La fecha de finalización debe ser igual o posterior a la fecha de inicio";
    }
    if (data.Dias <= 0 || data.Horas <= 0 || data.Num_P < 1) {
        return "Los valores de duración deben ser mayores a cero y al menos 1 profesional";
    }
    if (!data.Firma_af_image || data.Firma_af_image.length < 10) return "La firma de Famproject es obligatoria";
    return null;
};

/** Endpoint: genera el F.ST-04, lo guarda en Drive y lo registra en el flujo de capacitación. */
const generateTrainingPDF = async (req, res) => {
    try {
        const trainingData = req.body || {};
        const validationError = validateTrainingData(trainingData);
        if (validationError) return res.status(400).json({ ok: false, message: validationError });

        const user = req.userInfo || req.user || null;
        const folder = await ensureTrainingRecordFolder(trainingData, user);
        if (!folder) {
            logger.warn("DRIVE_ROOT_FOLDER_ID no configurado, no se puede guardar el F.ST-04");
            return res.status(500).json({ ok: false, message: "Error guardando archivos en Google Drive" });
        }

        const signature = await resolveTrainingSignature(trainingData);
        let pdfBuffer;
        let templateMode = "google_docs";
        let templateVersion = TEMPLATE_VERSION;
        try {
            pdfBuffer = await renderFst04FromTemplate({ data: trainingData, signature, folderId: folder.id });
        } catch (err) {
            logger.warn({ err: err.message }, "[F.ST-04] Plantilla V04 de Google no disponible; se usa el respaldo V03");
            pdfBuffer = await generateTrainingCoordinationPDF(trainingData, signature);
            templateMode = "fallback_pdf";
            templateVersion = "V03";
        }
        if (!pdfBuffer?.length) return res.status(500).json({ ok: false, message: "Error: PDF generado está vacío" });

        const timestamp = new Date().toISOString().split("T")[0];
        const pdfFile = await uploadBase64File(
            `F.ST-04_Coordinacion_Entrenamiento_${trainingData.ORDNumero}_${timestamp}.pdf`,
            pdfBuffer.toString("base64"),
            "application/pdf",
            folder.id
        );

        let workflowDetail = null;
        try {
            workflowDetail = await registerFst04TrainingDocument({
                payload: trainingData,
                document: { file_id: pdfFile?.id || null, folder_id: folder.id, link: pdfFile?.webViewLink || null },
                user,
            });
        } catch (workflowError) {
            logger.warn({ workflowError }, "No se pudo sincronizar workflow de entrenamiento para F.ST-04");
        }

        return res.json({
            ok: true,
            message: "Coordinación de entrenamiento registrada correctamente",
            driveFolderId: folder.id,
            pdfId: pdfFile?.id,
            pdfLink: pdfFile?.webViewLink || null,
            ordenNumero: trainingData.ORDNumero,
            cliente: trainingData.ORDCliente,
            template_version: templateVersion,
            template_mode: templateMode,
            workflow: workflowDetail,
        });
    } catch (err) {
        logger.error({ err }, "Error en endpoint de PDF de coordinación de entrenamiento");
        return res.status(500).json({ ok: false, message: err.message || "Error generando PDF de coordinación de entrenamiento" });
    }
};

module.exports = {
    generateTrainingCoordinationPDF,
    generateTrainingPDF,
    validateTrainingData,
};
