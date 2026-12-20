import React, { useEffect, useMemo, useState } from "react";
import { FiUserPlus } from "react-icons/fi";

import Modal from "../../../core/ui/components/Modal";
import { getOrgStructure } from "../../../core/api/orgStructureApi";
import { registerCollaborator } from "../../../core/api/usersApi";
import { CONTRACT_TYPE_OPTIONS } from "./collaboratorProfileDefinitions";

// TI registra lo básico de un usuario que entró a SPI sin pasar por la
// contratación. Cargo/área/departamento salen del organigrama; TH completa el resto.
const EMPTY = { cedula: "", nombres: "", apellidos: "", position_id: "", fecha_ingreso: "", tipo_contrato: "", role: "" };

const splitName = (fullname = "") => {
  const parts = String(fullname).trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { nombres: parts[0] || "", apellidos: "" };
  const half = Math.ceil(parts.length / 2);
  return { nombres: parts.slice(0, half).join(" "), apellidos: parts.slice(half).join(" ") };
};

const fieldClass =
  "min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100";

const Field = ({ label, error, children }) => (
  <label className="block">
    <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</span>
    {children}
    {error ? <span className="mt-1 block text-xs text-rose-700">{error}</span> : null}
  </label>
);

const validate = (f) => {
  const e = {};
  if (!/^[0-9A-Za-z]{6,15}$/.test(f.cedula.replace(/\s+/g, ""))) e.cedula = "Ingresa una cédula o documento válido.";
  if (!f.nombres.trim()) e.nombres = "Ingresa los nombres.";
  if (!f.apellidos.trim()) e.apellidos = "Ingresa los apellidos.";
  if (!f.position_id) e.position_id = "Elige el cargo del organigrama.";
  if (!f.fecha_ingreso) e.fecha_ingreso = "Indica la fecha de ingreso.";
  if (!f.tipo_contrato) e.tipo_contrato = "Elige el tipo de contrato.";
  if (!f.role) e.role = "Asigna el rol del sistema.";
  return e;
};

const RegisterCollaboratorModal = ({ user, roleOptions = [], canAssignPasante = false, onClose, onDone }) => {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [positions, setPositions] = useState([]);
  const [loadingPositions, setLoadingPositions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState("");

  useEffect(() => {
    if (!user) return;
    setForm({ ...EMPTY, ...splitName(user.fullname), role: user.role && user.role !== "pendiente" ? user.role : "" });
    setErrors({});
    setServerError("");
    setLoadingPositions(true);
    getOrgStructure()
      .then((data) => {
        const areaName = new Map((data?.areas || []).map((a) => [a.id, a.name_es || a.name]));
        setPositions(
          (data?.positions || [])
            .map((p) => ({ id: p.id, label: `${p.title_es || p.title}${areaName.get(p.area_id) ? ` · ${areaName.get(p.area_id)}` : ""}` }))
            .sort((a, b) => a.label.localeCompare(b.label, "es"))
        );
      })
      .catch(() => setServerError("No se pudo cargar el organigrama. Cierra y vuelve a intentar."))
      .finally(() => setLoadingPositions(false));
  }, [user]);

  const roles = useMemo(
    () => roleOptions.filter((r) => r.value !== "pendiente" && (canAssignPasante || r.value !== "pasante")),
    [roleOptions, canAssignPasante]
  );

  if (!user) return null;

  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));

  const submit = async () => {
    const e = validate(form);
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    setServerError("");
    try {
      await registerCollaborator(user.id, { ...form, position_id: Number(form.position_id) });
      onDone?.(`${form.nombres} ${form.apellidos}`.trim());
    } catch (error) {
      setServerError(error?.response?.data?.message || "No se pudo registrar al colaborador. Intenta de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} disableClose={saving} title="Registrar como colaborador" maxWidth="max-w-2xl">
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-2xl border border-sky-100 bg-sky-50 p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-blue-600">
            <FiUserPlus size={18} />
          </span>
          <div className="min-w-0 text-sm">
            <p className="font-semibold text-slate-900 break-all">{user.email}</p>
            <p className="text-slate-600">
              Registra los datos básicos. Talento Humano recibirá un aviso para completar la ficha y los documentos.
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nombres" error={errors.nombres}>
            <input className={fieldClass} value={form.nombres} onChange={set("nombres")} />
          </Field>
          <Field label="Apellidos" error={errors.apellidos}>
            <input className={fieldClass} value={form.apellidos} onChange={set("apellidos")} />
          </Field>
          <Field label="Cédula" error={errors.cedula}>
            <input className={fieldClass} value={form.cedula} onChange={set("cedula")} inputMode="numeric" />
          </Field>
          <Field label="Fecha de ingreso" error={errors.fecha_ingreso}>
            <input type="date" className={fieldClass} value={form.fecha_ingreso} onChange={set("fecha_ingreso")} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Cargo (organigrama)" error={errors.position_id}>
              <select className={fieldClass} value={form.position_id} onChange={set("position_id")} disabled={loadingPositions}>
                <option value="">{loadingPositions ? "Cargando organigrama…" : "Selecciona el cargo"}</option>
                {positions.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </Field>
            <p className="mt-1 text-xs text-slate-600">El área y el departamento se toman del cargo elegido.</p>
          </div>
          <Field label="Tipo de contrato" error={errors.tipo_contrato}>
            <select className={fieldClass} value={form.tipo_contrato} onChange={set("tipo_contrato")}>
              <option value="">Selecciona</option>
              {CONTRACT_TYPE_OPTIONS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Rol en SPI" error={errors.role}>
            <select className={fieldClass} value={form.role} onChange={set("role")}>
              <option value="">Selecciona</option>
              {roles.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          </Field>
        </div>

        {serverError ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{serverError}</div>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={saving}
            className="min-h-[44px] rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60"
          >
            {saving ? "Registrando…" : "Registrar colaborador"}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default RegisterCollaboratorModal;
