import React, { useCallback, useEffect, useState } from "react";
import { FiAlertCircle, FiCalendar, FiCheckCircle, FiLoader, FiPackage, FiRefreshCw } from "react-icons/fi";
import { Link } from "react-router-dom";
import { useAuth } from "../../../core/auth/AuthContext";
import { getSupplyShortages, setSupplyEta } from "../../../core/api/consumableFilesApi";
import { EmptyIllustrated } from "../../../core/ui/components/PageKit";
import { packText } from "./UnitEquivalence";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Guayaquil" });
const dayLabel = (v) => new Date(`${v}T12:00:00`).toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric" });
const field = "min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100";
const EDIT_ROLES = new Set(["jefe_operaciones", "admin", "administrador"]);
const units = (item, value) => packText(value, item.units_per_box, item.base_unit_label, item.base_unit_label === "det" ? ["kit", "kits"] : ["caja", "cajas"]);

// Fecha de llegada de un producto: solo jefe_operaciones la registra.
const EtaForm = ({ item, onSaved }) => {
  const [eta, setEta] = useState(item.eta?.date || "");
  const [note, setNote] = useState(item.eta?.note || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await setSupplyEta(item.root_id, { eta, note }));
    } catch (e) {
      setError(e?.response?.data?.message || "No se pudo guardar la fecha. Intenta de nuevo.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
      <div className="grid gap-2 sm:grid-cols-[180px_1fr_auto] sm:items-end">
        <label className="text-xs font-semibold text-slate-600">
          Llega aprox.
          <input type="date" min={today()} value={eta} onChange={(e) => setEta(e.target.value)} className={`${field} mt-1 block w-full`} />
        </label>
        <label className="text-xs font-semibold text-slate-600">
          Nota (proveedor, pedido de compra)
          <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Ej. pedido a Roche, importación 4512" className={`${field} mt-1 block w-full`} />
        </label>
        <button type="button" onClick={save} disabled={busy || !eta}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60">
          {busy ? <FiLoader className="animate-spin" size={14} /> : <FiCalendar size={14} />}
          {item.eta ? "Actualizar fecha" : "Informar fecha"}
        </button>
      </div>
      {error && <p className="mt-2 text-xs font-semibold text-rose-700">{error}</p>}
    </div>
  );
};

/** Productos sin stock para pedidos abiertos: jefe_operaciones informa cuando llegaran. */
const SupplyShortagesView = () => {
  const { user } = useAuth();
  const canEdit = [user?.role, ...(Array.isArray(user?.roles) ? user.roles : []), ...(Array.isArray(user?.extra_roles) ? user.extra_roles : [])].some((r) => EDIT_ROLES.has(r));
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setItems(await getSupplyShortages());
    } catch {
      setError("No se pudo cargar la lista de productos sin stock. Intenta con Actualizar.");
      setItems([]);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const noEta = (items || []).filter((x) => !x.eta).length;
  return (
    <section className="rounded-3xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><FiPackage size={18} /></span>
          <div>
            <h3 className="text-base font-semibold text-slate-900">Productos sin stock</h3>
            <p className="text-sm text-slate-600">Lo que falta en bodega para los pedidos aprobados, repartido del pedido más antiguo al más nuevo. Al informar la fecha se avisa al comercial y a backoffice; cuando Silver muestre el stock, SPI les avisa que ya pueden egresar.</p>
          </div>
        </div>
        <button type="button" onClick={load} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50">
          <FiRefreshCw size={14} /> Actualizar
        </button>
      </div>
      <div className="p-4 sm:p-5">
        {error && <p className="mb-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
        {items === null ? (
          <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-slate-100" />)}</div>
        ) : error ? null : !items.length ? (
          <EmptyIllustrated icon={FiCheckCircle} tone="emerald" title="Todo con stock" description="Ningún pedido aprobado espera producto: la bodega de Silver cubre todo lo pendiente de egreso." />
        ) : (
          <>
            {noEta > 0 && (
              <p className="mb-3 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                <FiAlertCircle size={16} className="shrink-0" /> {noEta} producto(s) sin fecha de llegada informada.
              </p>
            )}
            <ul className="space-y-3">
              {items.map((item) => (
                <li key={item.root_id} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                        {item.name}
                        {item.code && <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-xs font-normal text-slate-600">{item.code}</span>}
                      </p>
                      <p className="mt-1 text-sm text-slate-600">
                        Faltan <strong className="text-amber-700">{units(item, item.missing_units)}</strong>
                        {" · "}en bodega: {item.stock_codes.length ? item.stock_codes.map((s) => `${s.code} ${s.stock}`).join(", ") : "nada"}
                      </p>
                    </div>
                    {item.eta ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                        <FiCalendar size={12} /> Llega aprox. {dayLabel(item.eta.date)}
                      </span>
                    ) : (
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">Sin fecha de llegada</span>
                    )}
                  </div>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {item.orders.map((o) => (
                      <li key={o.order_id}>
                        <Link to={`/dashboard/purchases/workspace/consumibles?file=${o.file_id}`}
                          className="inline-flex min-h-10 items-center rounded-full border border-sky-100 bg-white px-3 text-xs text-slate-700 hover:bg-sky-50">
                          {o.file_name} · #{o.order_number ?? o.order_id}{o.requester ? ` · ${o.requester}` : ""} · faltan {units(item, o.missing_units)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {item.eta?.note && <p className="mt-2 text-xs text-slate-600">Nota: {item.eta.note}{item.eta.updated_by_name ? ` · ${item.eta.updated_by_name}` : ""}</p>}
                  {canEdit && <EtaForm item={item} onSaved={(next) => setItems((prev) => prev.map((x) => (x.root_id === next.root_id ? next : x)))} />}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
};

export default SupplyShortagesView;
