import React, { Fragment, useState } from 'react';
import { Dialog, Transition } from '@headlessui/react';
import { FiCheck, FiExternalLink, FiFile, FiFileText, FiX } from 'react-icons/fi';
import { useAuth } from '../../../core/auth/useAuth';
import { useUI } from '../../../core/ui/UIContext';
import { processCreditRequestDecision } from '../../../core/api/requestsApi';

const safeJSON = (txt) => {
 try {
 return typeof txt === "string" ? JSON.parse(txt) : txt || {};
 } catch {
 return {};
 }
};

const formatDate = (dateString) => {
 if (!dateString) return "—";
 return new Date(dateString).toLocaleString("es-EC", { dateStyle: "medium", timeStyle: "short" });
};

const STATUS_LABELS = {
 pendiente: "Pendiente", pending: "Pendiente", en_revision: "En revisión", aprobado: "Aprobada", approved: "Aprobada",
 rechazado: "Rechazada", rejected: "Rechazada", cancelado: "Anulada", cancelled: "Anulada",
};
const statusLabel = (v) => STATUS_LABELS[String(v || "").toLowerCase()] || String(v || "—").replace(/_/g, " ");

// Enlace de Drive de un adjunto o documento (el backend no entrega rutas locales).
const driveHref = (item) => {
 const direct = item?.drive_link || item?.url;
 if (direct) return direct;
 const id = item?.pdf_file_id || item?.drive_file_id || item?.doc_drive_id;
 return id ? `https://drive.google.com/file/d/${id}/view` : null;
};

const fieldClass = "w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

function Labeled({ label, children, className = "" }) {
 return (
 <label className={`flex flex-col gap-1 ${className}`}>
 <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</span>
 {children}
 </label>
 );
}

const CREDIT_FIELDS = [
 { key: "asesor_comercial", label: "Asesor comercial" },
 { key: "fecha_solicitud", label: "Fecha solicitud" },
 { key: "razon_social", label: "Razón social" },
 { key: "ruc_id", label: "RUC / ID" },
 { key: "telefono_contacto", label: "Teléfono contacto" },
 { key: "correo_electronico", label: "Correo electrónico" },
 { key: "cupo_credito_sugerido", label: "Cupo sugerido" },
 { key: "plazo_pago_acordado", label: "Plazo acordado" },
 { key: "activos", label: "Activos" },
 { key: "pasivos", label: "Pasivos" },
 { key: "patrimonio", label: "Patrimonio" },
 { key: "ingresos_negocio", label: "Ingresos negocio" },
 { key: "egresos_negocio", label: "Egresos negocio" },
 { key: "ingresos_relacion_dependencia", label: "Ingresos relación de dependencia" },
 { key: "gastos_familiares", label: "Gastos familiares" },
 { key: "otros_ingresos", label: "Otros ingresos" },
 { key: "prestamos_obligaciones", label: "Préstamos / obligaciones" },
 { key: "total_ingresos", label: "Total ingresos" },
 { key: "total_egresos", label: "Total egresos" },
 { key: "utilidad_perdida_neta", label: "Utilidad / pérdida neta" },
 { key: "banco_1", label: "Banco 1" },
 { key: "banco_2", label: "Banco 2" },
 { key: "cuenta_corriente_1", label: "Cuenta corriente 1" },
 { key: "cuenta_corriente_2", label: "Cuenta corriente 2" },
 { key: "cuenta_ahorros_1", label: "Cuenta ahorros 1" },
 { key: "cuenta_ahorros_2", label: "Cuenta ahorros 2" },
 { key: "proveedor_1", label: "Proveedor 1" },
 { key: "proveedor_2", label: "Proveedor 2" },
 { key: "contacto_proveedor_1", label: "Contacto proveedor 1" },
 { key: "contacto_proveedor_2", label: "Contacto proveedor 2" },
 { key: "telefono_proveedor_1", label: "Teléfono proveedor 1" },
 { key: "telefono_proveedor_2", label: "Teléfono proveedor 2" },
 { key: "ref_personal_nombre_1", label: "Referencia personal 1" },
 { key: "ref_personal_nombre_2", label: "Referencia personal 2" },
 { key: "ref_personal_parentesco_1", label: "Parentesco 1" },
 { key: "ref_personal_parentesco_2", label: "Parentesco 2" },
 { key: "ref_personal_telefono_1", label: "Teléfono referencia 1" },
 { key: "ref_personal_telefono_2", label: "Teléfono referencia 2" },
 { key: "nombre_responsable_cobros", label: "Responsable cobros y pagos" },
 { key: "direccion_fisica", label: "Dirección física" },
 { key: "ciudad", label: "Ciudad" },
 { key: "provincia", label: "Provincia" },
 { key: "telefono_fijo", label: "Teléfono fijo" },
 { key: "telefono_celular", label: "Teléfono celular" },
 { key: "ruc_ci_firmante", label: "RUC / CI firmante" },
 { key: "monto_sugerido_jefe_comercial", label: "Monto sugerido interno" },
 { key: "validacion_referencias", label: "Validación de referencias" },
 { key: "decision_solicitud", label: "Decisión" },
 { key: "monto_credito_autorizado", label: "Monto autorizado" },
 { key: "plazo_credito_autorizado", label: "Plazo autorizado" },
 { key: "fecha_resolucion", label: "Fecha de resolución" },
 { key: "observaciones_validacion", label: "Observaciones de validación" },
];

const CreditDecisionPanel = ({ request, onProcessed }) => {
 const { user } = useAuth();
 const { showToast } = useUI();
 const role = String(user?.role_name || user?.role || "").toLowerCase();
 const canResolve = role === "jefe_financiero";
 const status = String(request?.status || "").toLowerCase();
 const isCredit = String(request?.type_code || "").toUpperCase() === "F.VE-02";
 const isResolved = ["aprobado", "rechazado", "approved", "rejected", "cancelado"].includes(status);
 const [saving, setSaving] = useState("");
 const [error, setError] = useState("");
 const [form, setForm] = useState({
 monto_sugerido_jefe_comercial: "",
 validacion_referencias: "CONFORME",
 monto_credito_autorizado: "",
 plazo_credito_autorizado: "30",
 fecha_resolucion: new Date().toISOString().slice(0, 10),
 observaciones_validacion: "",
 });

 if (!isCredit || !canResolve || isResolved) return null;

 const update = (key, value) => { setError(""); setForm((current) => ({ ...current, [key]: value })); };
 const submit = async (action) => {
 if (action === "approve" && !(Number(form.monto_credito_autorizado) > 0)) return setError("Escribe el monto autorizado para aprobar.");
 if (action === "reject" && form.observaciones_validacion.trim().length < 5) return setError("Escribe el motivo del rechazo en Observaciones.");
 setSaving(action);
 try {
 await processCreditRequestDecision(request.id, action, form);
 showToast(action === "approve" ? "Solicitud de crédito aprobada" : "Solicitud de crédito rechazada", "success");
 await onProcessed?.();
 } catch (err) {
 setError(err?.response?.data?.message || "No se pudo resolver la solicitud de crédito.");
 } finally {
 setSaving("");
 }
 return undefined;
 };

 return (
 <section className="rounded-2xl border border-blue-100 bg-blue-50/60 p-4">
 <h4 className="text-base font-semibold text-slate-900">Tu decisión</h4>
 <p className="mb-3 text-sm text-slate-600">Completa el uso interno y aprueba o rechaza el crédito.</p>
 <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
 <Labeled label="Monto sugerido interno"><input className={fieldClass} type="number" min="0" value={form.monto_sugerido_jefe_comercial} onChange={(e) => update("monto_sugerido_jefe_comercial", e.target.value)} /></Labeled>
 <Labeled label="Referencias"><select className={fieldClass} value={form.validacion_referencias} onChange={(e) => update("validacion_referencias", e.target.value)}><option value="CONFORME">Conforme</option><option value="NO CONFORME">No conforme</option></select></Labeled>
 <Labeled label="Monto autorizado"><input className={fieldClass} type="number" min="0" value={form.monto_credito_autorizado} onChange={(e) => update("monto_credito_autorizado", e.target.value)} /></Labeled>
 <Labeled label="Plazo"><select className={fieldClass} value={form.plazo_credito_autorizado} onChange={(e) => update("plazo_credito_autorizado", e.target.value)}>{["15", "30", "45", "60", "90"].map((d) => <option key={d} value={d}>{d} días</option>)}</select></Labeled>
 <Labeled label="Fecha de resolución"><input className={fieldClass} type="date" value={form.fecha_resolucion} onChange={(e) => update("fecha_resolucion", e.target.value)} /></Labeled>
 <Labeled label="Observaciones o motivo" className="sm:col-span-2"><textarea className={`${fieldClass} resize-none`} rows={3} value={form.observaciones_validacion} onChange={(e) => update("observaciones_validacion", e.target.value)} /></Labeled>
 </div>
 {error ? <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
 <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
 <button type="button" disabled={Boolean(saving)} onClick={() => submit("reject")} className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 active:scale-[0.97] disabled:opacity-60">
 <FiX size={14} /> {saving === "reject" ? "Rechazando…" : "Rechazar"}
 </button>
 <button type="button" disabled={Boolean(saving)} onClick={() => submit("approve")} className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60">
 <FiCheck size={14} /> {saving === "approve" ? "Aprobando…" : "Aprobar crédito"}
 </button>
 </div>
 </section>
 );
};

const RequestDetailModal = ({ detail, onClose, onProcessed }) => {
 const payload = safeJSON(detail.data?.request?.payload);
 const documents = Array.isArray(detail.data?.documents) ? detail.data.documents : [];
 const files = Array.isArray(detail.data?.files) ? detail.data.files : [];

 const isCreditRequest = String(detail.data?.request?.type_code || "").toUpperCase() === "F.VE-02";
 const formFields = isCreditRequest ? CREDIT_FIELDS : [
 { key: "nombre_cliente", label: "Cliente" },
 { key: "commercial_name", label: "Nombre comercial" },
 { key: "ruc_cedula", label: "RUC / Cédula" },
 { key: "persona_contacto", label: "Persona de contacto" },
 { key: "celular_contacto", label: "Celular" },
 { key: "correo_contacto", label: "Correo" },
 { key: "direccion_cliente", label: "Dirección" },
 { key: "fecha_instalacion", label: "Fecha de instalación" },
 { key: "fecha_retiro", label: "Fecha de retiro" },
 { key: "fecha_tope_instalacion", label: "Fecha tope" },
 { key: "equipo_principal", label: "Equipo principal" },
 { key: "equipos", label: "Equipos relacionados" },
 { key: "observaciones", label: "Observaciones" },
 { key: "anotaciones", label: "Anotaciones" },
 { key: "accesorios", label: "Accesorios" },
 { key: "requiere_lis", label: "Requiere LIS" },
 { key: "requiere_instalacion", label: "Requiere instalación" },
 { key: "direccion", label: "Dirección alternativa" },
 ];

 const formatValue = (key, value) => {
 if (value === null || value === undefined || value === "") return null;
 const boolKeys = ["requiere_lis", "requiere_instalacion"];
 if (typeof value === "boolean" && boolKeys.includes(key)) {
 return value ? "Sí" : "No";
 }
 if (Array.isArray(value)) {
 return value.map((item) => {
 if (typeof item === "string") return item;
 if (item?.nombre_equipo) return item.serial ? `${item.nombre_equipo} (S/N ${item.serial})` : item.nombre_equipo;
 if (item?.nombre) return item.nombre;
 return JSON.stringify(item);
 }).join(", ");
 }
 return typeof value === "object" ? JSON.stringify(value) : String(value);
 };

 const fallbackValues = {
 commercial_name: detail.data?.request?.commercial_name,
 ruc_cedula: detail.data?.request?.payload?.ruc_cedula ?? detail.data?.request?.ruc_cedula,
 };

 const sanitizedFields = formFields
 .map(({ key, label }) => {
 const value = payload?.[key] ?? (key === "equipos" ? payload?.equipos : null) ?? fallbackValues[key];
 const formatted = formatValue(key, value);
 if (!formatted) return null;
 return { label, value: formatted };
 })
 .filter(Boolean);

 const attachments = [
 ...documents.map((d, i) => ({ key: `d${d.id || i}`, name: d.filename || d.name || d.title || "Documento", date: d.created_at, href: driveHref(d) })),
 ...files.map((f, i) => ({ key: `f${f.id || i}`, name: f.title || f.filename || "Archivo", date: f.created_at, href: driveHref(f) })),
 ];

 return (
 <Transition.Root show={detail.open} as={Fragment}>
 <Dialog as="div" className="relative z-[1100]" onClose={onClose}>
 <Transition.Child as={Fragment} enter="ease-out duration-200" enterFrom="opacity-0" enterTo="opacity-100" leave="ease-in duration-150" leaveFrom="opacity-100" leaveTo="opacity-0">
 <div className="fixed inset-0 bg-slate-900/40" />
 </Transition.Child>
 <div className="fixed inset-0 overflow-hidden">
 <div className="flex h-full items-stretch justify-center sm:items-center sm:p-4">
 <Transition.Child as={Fragment} enter="ease-out duration-200" enterFrom="opacity-0 translate-y-2" enterTo="opacity-100 translate-y-0" leave="ease-in duration-150" leaveFrom="opacity-100 translate-y-0" leaveTo="opacity-0 translate-y-2">
 <Dialog.Panel className="flex h-full w-full flex-col overflow-hidden bg-white pt-[env(safe-area-inset-top)] shadow-xl sm:h-auto sm:max-h-[90vh] sm:max-w-3xl sm:rounded-3xl sm:pt-0">
 <div className="flex items-center gap-3 border-b border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 px-4 py-4 sm:px-6">
 <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600"><FiFileText size={19} aria-hidden="true" /></span>
 <div className="min-w-0 flex-1">
 <Dialog.Title className="text-lg font-semibold text-slate-900">Detalle de la solicitud</Dialog.Title>
 {detail.data?.request?.id && (
 <p className="truncate text-xs text-slate-600">#{detail.data.request.id} · {detail.data.request.type_title || "Solicitud"} · {statusLabel(detail.data.request.status)}</p>
 )}
 </div>
 <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-xl p-2.5 text-slate-600 transition hover:bg-white active:scale-[0.97]"><FiX size={18} /></button>
 </div>

 {detail.loading ? (
 <div className="space-y-3 p-4" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-100" />)}</div>
 ) : detail.error ? (
 <p role="alert" className="m-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{detail.error}</p>
 ) : (
 <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
 <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
 {[
 ["Solicitante", detail.data?.request?.requester_name || detail.data?.request?.requester_email || "—"],
 ["Creada", formatDate(detail.data?.request?.created_at)],
 ].map(([label, value]) => (
 <div key={label} className="rounded-2xl border border-slate-200 px-4 py-3">
 <dt className="text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</dt>
 <dd className="break-words text-sm font-semibold text-slate-900">{value}</dd>
 </div>
 ))}
 </dl>

 <section>
 <h4 className="mb-2 text-base font-semibold text-slate-900">Archivos adjuntos</h4>
 {attachments.length === 0 ? (
 <p className="text-sm text-slate-600">Esta solicitud no tiene archivos que puedas ver.</p>
 ) : (
 <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
 {attachments.map((a) => (
 <div key={a.key} className="flex items-center gap-3 rounded-2xl border border-slate-200 p-3">
 <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><FiFile size={18} aria-hidden="true" /></span>
 <span className="min-w-0 flex-1">
 <span className="block truncate text-sm font-semibold text-slate-800">{a.name}</span>
 <span className="block text-xs text-slate-600">{formatDate(a.date)}</span>
 </span>
 {a.href ? (
 <a href={a.href} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${a.name}`} className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-blue-700 hover:bg-slate-50">
 <FiExternalLink size={13} /> Abrir
 </a>
 ) : <span className="text-xs text-slate-600">Sin enlace</span>}
 </div>
 ))}
 </div>
 )}
 </section>

 <section>
 <h4 className="mb-2 text-base font-semibold text-slate-900">Información del formulario</h4>
 {sanitizedFields.length === 0 ? (
 <p className="text-sm text-slate-600">No hay información para mostrar.</p>
 ) : (
 <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
 {sanitizedFields.map(({ label, value }) => (
 <div key={label} className="rounded-2xl border border-slate-100 bg-slate-50/60 px-4 py-3">
 <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</p>
 <p className="break-words text-sm text-slate-900">{value}</p>
 </div>
 ))}
 </div>
 )}
 </section>

 <CreditDecisionPanel request={detail.data?.request} onProcessed={onProcessed} />
 </div>
 )}
 </Dialog.Panel>
 </Transition.Child>
 </div>
 </div>
 </Dialog>
 </Transition.Root>
 );
};

export default RequestDetailModal;
