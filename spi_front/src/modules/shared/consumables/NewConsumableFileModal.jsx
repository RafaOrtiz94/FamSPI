import React, { useState } from "react";
import { FiPlus, FiRefreshCw, FiUpload } from "react-icons/fi";
import Modal from "../../../core/ui/components/Modal";
import { useUI } from "../../../core/ui/UIContext";
import {
  createStandaloneConsumableFile,
  importStandaloneBusinessCaseFile,
  previewStandaloneBusinessCaseFile,
} from "../../../core/api/consumableFilesApi";
import StandaloneConsumableForm, { createStandaloneFormState } from "../purchases-workspace/components/StandaloneConsumableForm";

const readFileAsBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

/** Alta de expediente de Control de Consumibles (comercial). onCreated recibe el file creado. */
const NewConsumableFileModal = ({ open, onClose, onCreated }) => {
  const { showToast } = useUI();
  const [draft, setDraft] = useState(() => createStandaloneFormState());
  const [submitting, setSubmitting] = useState(false);
  const [bcFile, setBcFile] = useState(null);
  const [bcReading, setBcReading] = useState(false);
  const [bcAssignedAdvisor, setBcAssignedAdvisor] = useState(null);

  const reset = () => {
    setDraft(createStandaloneFormState());
    setBcFile(null);
    setBcAssignedAdvisor(null);
  };

  const close = () => {
    if (submitting) return;
    reset();
    onClose();
  };

  const handleReadBusinessCase = async (file) => {
    setBcReading(true);
    try {
      const preview = await previewStandaloneBusinessCaseFile({ fileBase64: await readFileAsBase64(file), fileName: file.name });
      setDraft((current) => ({
        ...current,
        // Nombre sugerido desde el archivo del BC ("BC HOSPITAL X - AREA - MES"); el comercial lo puede cambiar.
        processName: current.processName || file.name.replace(/\.[^.]+$/, "").replace(/^BC\s+/i, "").trim(),
        processCode: preview.process_code || current.processCode,
        contractingEntity: preview.contracting_entity || current.contractingEntity,
        contractObject: preview.contract_object || current.contractObject,
        clientId: preview.client_match?.id || current.clientId,
        clientLabel: preview.client_match?.label || preview.client_name_raw || current.clientLabel,
        equipmentIds: preview.equipment_matches?.length
          ? Array.from(new Set([...current.equipmentIds, ...preview.equipment_matches.flatMap((item) => item.equipment_ids || [])]))
          : current.equipmentIds,
      }));
      setBcFile(file);
      setBcAssignedAdvisor(preview.client_match?.advisor_name
        ? { name: preview.client_match.advisor_name, email: preview.client_match.advisor_email }
        : null);
      const unmatchedEquipment = (preview.equipment_matches || []).filter((item) => !(item.equipment_ids || []).length).length;
      const clientUnmatched = Boolean(preview.client_name_raw) && !preview.client_match;
      const warnings = [
        unmatchedEquipment ? `${unmatchedEquipment} pestana(s) de equipo sin coincidencia (revisa "Equipos vinculados")` : null,
        clientUnmatched ? "el cliente leido no coincide con ningun registro existente" : null,
      ].filter(Boolean);
      showToast(
        warnings.length ? `Business case leido. ${warnings.join("; ")}.` : "Business case leido y datos completados",
        warnings.length ? "error" : "success",
      );
    } catch (previewError) {
      showToast(previewError?.response?.data?.message || previewError?.message || "No se pudo leer el business case", "error");
    } finally {
      setBcReading(false);
    }
  };

  const handleCreate = async () => {
    const missing = !draft.processName.trim() ? "Debes ingresar un nombre de proceso"
      : !draft.clientId ? "Debes seleccionar el cliente del expediente"
      : !draft.contractingEntity.trim() && !(draft.sameEntityAsClient && draft.clientId) ? "Debes completar la entidad contratante o vincularla con el cliente"
        : !draft.contractObject.trim() ? "Debes ingresar el objeto de contratacion"
          : !draft.equipmentIds.length ? "Debes seleccionar al menos un equipo" : null;
    if (missing) {
      showToast(missing, "error");
      return;
    }
    setSubmitting(true);
    try {
      const detail = await createStandaloneConsumableFile({
        processName: draft.processName,
        processCode: draft.processCode,
        clientId: draft.clientId,
        contractingEntity: draft.contractingEntity,
        sameEntityAsClient: draft.sameEntityAsClient,
        contractObject: draft.contractObject,
        equipmentIds: draft.equipmentIds,
      });
      let bcWarning = false;
      if (bcFile) {
        try {
          const imported = await importStandaloneBusinessCaseFile(detail.file.id, {
            fileBase64: await readFileAsBase64(bcFile),
            fileName: bcFile.name,
            mimeType: bcFile.type || "application/octet-stream",
          });
          const unmatched = imported?.import_summary?.unmatched_names || [];
          const matchedCount = imported?.import_summary?.matched?.length || 0;
          if (unmatched.length) {
            bcWarning = true;
            showToast(`Se cargaron ${matchedCount} cantidades del business case; ${unmatched.length} item(s) no coinciden con el catalogo (ej.: ${unmatched.slice(0, 3).join(", ")}). Revisalos antes de registrar.`, "error");
          }
        } catch (bcApplyError) {
          showToast(bcApplyError?.response?.data?.message || bcApplyError?.message || "No se pudieron aplicar las cantidades del business case", "error");
        }
      }
      reset();
      if (!bcWarning) showToast("Expediente creado en borrador", "success");
      onCreated(detail.file);
    } catch (createError) {
      showToast(createError?.response?.data?.message || createError?.message || "No se pudo crear el expediente", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={close} title="Nuevo expediente de Control de Consumibles" maxWidth="max-w-5xl">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-blue-200 bg-blue-50/70 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-action-blue">Leer business case resuelto</p>
            <p className="text-xs text-warm-ash">
              Completa codigo, cliente, entidad, objeto, equipos y cantidades maximas automaticamente.
              {bcFile ? ` Archivo: ${bcFile.name}` : ""}
            </p>
          </div>
          <label className="inline-flex min-h-11 flex-shrink-0 cursor-pointer items-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97]">
            {bcReading ? <FiRefreshCw size={14} className="animate-spin" /> : <FiUpload size={14} />}
            {bcReading ? "Leyendo..." : "Subir archivo"}
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              disabled={bcReading || submitting}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) handleReadBusinessCase(file);
              }}
            />
          </label>
        </div>
        <StandaloneConsumableForm
          value={draft}
          onChange={setDraft}
          disabled={submitting}
          bcLocked={Boolean(bcFile)}
          bcAssignedAdvisor={bcAssignedAdvisor}
        />
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={close}
            disabled={submitting}
            className="inline-flex min-h-11 items-center justify-center rounded-2xl border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleCreate}
            disabled={submitting}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
          >
            <FiPlus size={14} aria-hidden="true" />
            {submitting ? "Creando..." : "Crear expediente"}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default NewConsumableFileModal;
