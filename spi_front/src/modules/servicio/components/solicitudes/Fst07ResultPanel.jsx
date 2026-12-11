import React, { useMemo, useState } from "react";
import { FiAlertCircle, FiEdit3, FiUploadCloud } from "react-icons/fi";
import Button from "../../../../core/ui/components/Button";
import Fst07RowsInput, { emptyFst07Rows, fst07RowsToList } from "./Fst07RowsInput";

// Debe coincidir con FST07_CHECKLIST_ITEMS en
// backend/src/modules/servicio/siteInspectionRules.service.js
const FST07_CHECKLIST = [
  { key: "area_min_space", label: "Espacio requerido por el equipo", section: "Área", allowsNa: false },
  { key: "area_pressure_temperature", label: "Presión y temperatura adecuadas", section: "Área", allowsNa: false },
  { key: "area_humidity", label: "Humedad dentro del rango permitido", section: "Área", allowsNa: false },
  { key: "area_free_dust", label: "Área libre de polvo o contaminación", section: "Área", allowsNa: false },
  { key: "electrical_dedicated_outlets", label: "Tomas eléctricas dedicadas", section: "Eléctrico", allowsNa: false },
  { key: "electrical_polarized_outlets", label: "Tomas eléctricas polarizadas", section: "Eléctrico", allowsNa: false },
  { key: "electrical_breakers", label: "Breakers adecuados para la carga", section: "Eléctrico", allowsNa: false },
  { key: "electrical_power_capacity", label: "Conexión soporta la potencia del equipo", section: "Eléctrico", allowsNa: false },
  { key: "electrical_ups", label: "Toma protegida por UPS central", section: "Eléctrico", allowsNa: true },
  { key: "electrical_grounding", label: "Conexión a tierra menor a 1 V", section: "Eléctrico", allowsNa: false },
  { key: "water_intake", label: "Tomas de agua requeridas", section: "Agua", allowsNa: true },
  { key: "water_pressure", label: "Presión de agua adecuada", section: "Agua", allowsNa: true },
  { key: "water_drain", label: "Desagüe necesario", section: "Agua", allowsNa: true },
  { key: "water_quality", label: "Calidad de agua adecuada", section: "Agua", allowsNa: true },
  { key: "remote_network_points", label: "Puntos de red cercanos al equipo", section: "Conectividad", allowsNa: false },
  { key: "remote_internet", label: "Conexión a internet para acceso remoto", section: "Conectividad", allowsNa: false },
];

const defaultChecklist = () => FST07_CHECKLIST.reduce((acc, item) => ({ ...acc, [item.key]: "SI" }), {});

const answerClass = (active) =>
  `rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
    active ? "bg-slate-900 text-white" : "bg-white text-slate-500 border border-slate-300"
  }`;

const modeClass = (active) =>
  `flex flex-1 items-center justify-center gap-2 rounded-2xl border px-3 py-2 text-sm font-semibold ${
    active ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-500"
  }`;

// mode "system": checklist llenado en el SPI y el backend genera el PDF.
// mode "upload": se sube el F.ST-07 firmado (PDF/JPG/PNG) y se registra solo el resultado.
// reinspection: la visita anterior salió no conforme; se conserva lo registrado en la primera
// inspección y solo se llena el punto 8 (área lista SI/NO, firmante del cliente y nueva fecha si vuelve a fallar).
const Fst07ResultPanel = ({ minDate, onSubmit, saving, allowUpload = true, reinspection = false }) => {
  const [mode, setMode] = useState("system");
  const [signedFile, setSignedFile] = useState(null);
  const [checklist, setChecklist] = useState(defaultChecklist);
  const [result, setResult] = useState("compliant");
  const [observations, setObservations] = useState("");
  const [recommendationRows, setRecommendationRows] = useState(emptyFst07Rows);
  const [observationRows, setObservationRows] = useState(emptyFst07Rows);
  const [requirementRows, setRequirementRows] = useState(emptyFst07Rows);
  const [clientSignerName, setClientSignerName] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");

  const sections = useMemo(() => {
    const map = new Map();
    FST07_CHECKLIST.forEach((item) => {
      if (!map.has(item.section)) map.set(item.section, []);
      map.get(item.section).push(item);
    });
    return Array.from(map.entries());
  }, []);

  const setAnswer = (key, value) => setChecklist((prev) => ({ ...prev, [key]: value }));

  const isUpload = !reinspection && mode === "upload";
  const followUpOk = result === "compliant" || (result === "non_compliant" && followUpDate);
  const canSubmit = followUpOk && (isUpload ? Boolean(signedFile) : Boolean(clientSignerName.trim()));
  const missing = [
    isUpload && !signedFile ? "documento firmado" : null,
    !isUpload && !clientSignerName.trim() ? "nombre de firma del cliente" : null,
    !followUpOk ? "fecha de reinspección" : null,
  ].filter(Boolean);

  return (
    <div className="space-y-4">
      {allowUpload && !reinspection ? (
        <div className="flex gap-2">
          <button type="button" className={modeClass(!isUpload)} onClick={() => setMode("system")}>
            <FiEdit3 size={14} /> Llenar en el sistema
          </button>
          <button type="button" className={modeClass(isUpload)} onClick={() => setMode("upload")}>
            <FiUploadCloud size={14} /> Subir documento firmado
          </button>
        </div>
      ) : null}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setResult("compliant")}
          className={`flex-1 rounded-2xl border px-3 py-2 text-sm font-semibold ${
            result === "compliant" ? "border-emerald-400 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-500"
          }`}
        >
          {reinspection ? "Área lista: SÍ" : "Conforme"}
        </button>
        <button
          type="button"
          onClick={() => setResult("non_compliant")}
          className={`flex-1 rounded-2xl border px-3 py-2 text-sm font-semibold ${
            result === "non_compliant" ? "border-amber-400 bg-amber-50 text-amber-700" : "border-slate-200 text-slate-500"
          }`}
        >
          {reinspection ? "Área lista: NO" : "No conforme"}
        </button>
      </div>

      {reinspection ? (
        <p className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          8. Re-inspección: el F.ST-07 conserva todo lo registrado en la primera inspección (puntos 1 a 7) y aquí solo
          se llena el punto 8. Después descarga el documento, hazlo firmar y súbelo completo.
        </p>
      ) : isUpload ? (
        <label className="block rounded-2xl border border-dashed border-slate-300 p-4 text-xs font-medium text-slate-600">
          F.ST-07 firmado (PDF, JPG o PNG)
          <input
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            onChange={(event) => setSignedFile(event.target.files?.[0] || null)}
            className="mt-2 block w-full text-sm text-slate-700"
          />
          {signedFile ? <span className="mt-1 block text-slate-500">{signedFile.name}</span> : null}
        </label>
      ) : (
      <div className="space-y-3 max-h-[40vh] overflow-y-auto pr-1">
        {sections.map(([section, items]) => (
          <div key={section}>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{section}</p>
            <div className="mt-1 space-y-1.5">
              {items.map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="min-w-0 flex-1">{item.label}</span>
                  <div className="flex shrink-0 gap-1">
                    <button type="button" className={answerClass(checklist[item.key] === "SI")} onClick={() => setAnswer(item.key, "SI")}>
                      SI
                    </button>
                    <button type="button" className={answerClass(checklist[item.key] === "NO")} onClick={() => setAnswer(item.key, "NO")}>
                      NO
                    </button>
                    {item.allowsNa ? (
                      <button type="button" className={answerClass(checklist[item.key] === "N/A")} onClick={() => setAnswer(item.key, "N/A")}>
                        N/A
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      )}

      {result === "non_compliant" ? (
        <label className="block text-xs font-medium text-slate-600">
          Reagendar inspección para (re-inspección)
          <input
            type="date"
            min={minDate || undefined}
            value={followUpDate}
            onChange={(event) => setFollowUpDate(event.target.value)}
            className="mt-1 w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm text-slate-700 outline-none focus:border-slate-400"
          />
        </label>
      ) : null}

      <input
        value={clientSignerName}
        onChange={(event) => setClientSignerName(event.target.value)}
        placeholder={isUpload ? "Nombre de quien firma por el cliente (opcional)" : "Nombre de quien firma por el cliente"}
        className="w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm text-slate-700 outline-none focus:border-slate-400"
      />
      {reinspection ? null : isUpload ? (
        <textarea
          rows={2}
          value={observations}
          onChange={(event) => setObservations(event.target.value)}
          placeholder="Observaciones"
          className="w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm text-slate-700 outline-none focus:border-slate-400"
        />
      ) : (
        <div className="space-y-3">
          <Fst07RowsInput
            label="5. Requerimientos adicionales"
            values={requirementRows}
            onChange={setRequirementRows}
            placeholder="Requerimiento"
            numbered
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Fst07RowsInput label="6. Observaciones" values={observationRows} onChange={setObservationRows} placeholder="Observación" />
            <Fst07RowsInput label="6. Recomendaciones" values={recommendationRows} onChange={setRecommendationRows} placeholder="Recomendación" />
          </div>
          <p className="text-[11px] text-slate-400">
            El documento toma como responsable al técnico asignado y como fecha la de la visita coordinada.
          </p>
        </div>
      )}

      {!canSubmit ? (
        <p className="flex items-center gap-1.5 text-xs text-amber-700">
          <FiAlertCircle size={12} />
          Falta: {missing.join(", ")}.
        </p>
      ) : null}

      <Button
        onClick={() =>
          onSubmit(
            reinspection
              ? {
                  result,
                  client_signer_name: clientSignerName,
                  follow_up_date: result === "non_compliant" ? followUpDate : undefined,
                }
              : isUpload
              ? {
                  result,
                  file: signedFile,
                  observations,
                  client_signer_name: clientSignerName,
                  follow_up_date: result === "non_compliant" ? followUpDate : undefined,
                }
              : {
                  result,
                  checklist,
                  observations: fst07RowsToList(observationRows).join("\n"),
                  recommendations: fst07RowsToList(recommendationRows).join("\n"),
                  additional_requirements: fst07RowsToList(requirementRows),
                  client_signer_name: clientSignerName,
                  follow_up_date: result === "non_compliant" ? followUpDate : undefined,
                },
          )
        }
        disabled={!canSubmit}
        loading={saving}
        className="w-full justify-center"
      >
        {reinspection ? "Registrar re-inspección y generar F.ST-07" : isUpload ? "Subir y registrar resultado" : "Registrar resultado"}
      </Button>
    </div>
  );
};

export default Fst07ResultPanel;
