import React, { useEffect, useState } from "react";
import { FiLoader, FiPlus } from "react-icons/fi";
import Modal from "../../../../../core/ui/components/Modal";
import { createCatalogVersion, listCatalogVersions, retireCatalogVersion } from "../../../../../core/api/consumableFilesApi";

const INPUT = "min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-ink-slate focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20";
const fmtDate = (value) => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString("es-EC") : "—");
const today = () => new Date().toLocaleDateString("en-CA");

/**
 * Versiones de un producto (jefe de operaciones): el fabricante cambia la presentacion (codigo, DET/KIT)
 * pero sigue siendo el mismo producto. El saldo del expediente se lleva en determinaciones.
 */
const ProductVersionsModal = ({ item, onClose, onChanged, showToast }) => {
  const [versions, setVersions] = useState(null);
  const [form, setForm] = useState({ supplier_code: "", units_per_kit: "", version: "", valid_from: today() });
  const [saving, setSaving] = useState(false);
  const catalogId = item?.catalog_consumable_id;

  useEffect(() => {
    setVersions(null);
    setForm({ supplier_code: "", units_per_kit: "", version: "", valid_from: today() });
    if (!catalogId) return;
    listCatalogVersions(catalogId).then(setVersions).catch(() => setVersions([]));
  }, [catalogId]);

  const run = async (action, okMessage) => {
    setSaving(true);
    try {
      setVersions(await action());
      showToast?.(okMessage, "success");
      onChanged?.();
      return true;
    } catch (error) {
      showToast?.(error?.response?.data?.message || error?.message || "No se pudo guardar", "error");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const create = async (event) => {
    event.preventDefault();
    const ok = await run(() => createCatalogVersion(catalogId, form), "Version creada");
    if (ok) setForm({ supplier_code: "", units_per_kit: "", version: "", valid_from: today() });
  };

  const activeCount = (versions || []).filter((v) => v.active).length;

  return (
    <Modal open={!!item} onClose={onClose} title={item ? `Versiones · ${item.item_name}` : ""} maxWidth="max-w-3xl">
      {item && (
        <div className="space-y-4">
          <p className="text-xs text-warm-ash">
            Es el mismo producto con otra presentacion. El saldo del expediente se lleva en determinaciones: al despachar,
            logistica elige la version y las cajas se convierten con su DET/KIT.
          </p>
          <div className="overflow-x-auto rounded-2xl border border-soft-border">
            <table className="min-w-full text-sm">
              <thead className="bg-paper-white text-warm-ash">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Codigo</th>
                  <th className="px-3 py-2 text-left font-semibold">Version</th>
                  <th className="px-3 py-2 text-right font-semibold">DET/KIT</th>
                  <th className="px-3 py-2 text-left font-semibold">Desde</th>
                  <th className="px-3 py-2 text-left font-semibold">Estado</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-soft-border">
                {!versions ? (
                  <tr><td colSpan={6} className="px-3 py-4 text-center text-warm-ash"><FiLoader className="inline animate-spin" /> Cargando…</td></tr>
                ) : versions.map((v) => (
                  <tr key={v.id}>
                    <td className="px-3 py-2 font-mono text-xs">{v.supplier_code || "s/c"}</td>
                    <td className="px-3 py-2">{v.version || (v.product_root_id ? "" : "Original")}</td>
                    <td className="px-3 py-2 text-right font-mono">{v.units_per_kit ?? "—"}</td>
                    <td className="px-3 py-2">{fmtDate(v.valid_from)}</td>
                    <td className="px-3 py-2">
                      {v.active
                        ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">Vigente</span>
                        : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">Retirada {fmtDate(v.valid_to)}</span>}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {v.active && activeCount > 1 && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => run(() => retireCatalogVersion(catalogId, v.id), "Version retirada")}
                          className="text-xs font-semibold text-alert-red hover:underline disabled:opacity-50"
                        >
                          Retirar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form onSubmit={create} className="grid gap-3 rounded-2xl border border-soft-border p-4 sm:grid-cols-4">
            <p className="text-sm font-semibold text-ink-slate sm:col-span-4">Nueva version</p>
            <label className="space-y-1">
              <span className="text-xs font-medium text-ink-slate">Codigo *</span>
              <input required value={form.supplier_code} onChange={(e) => setForm({ ...form, supplier_code: e.target.value })} className={INPUT} />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-ink-slate">DET/KIT *</span>
              <input required type="number" min="1" step="1" value={form.units_per_kit} onChange={(e) => setForm({ ...form, units_per_kit: e.target.value })} className={INPUT} />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-ink-slate">Etiqueta</span>
              <input value={form.version} placeholder="Ej. v2" onChange={(e) => setForm({ ...form, version: e.target.value })} className={INPUT} />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-ink-slate">Vigente desde</span>
              <input type="date" value={form.valid_from} onChange={(e) => setForm({ ...form, valid_from: e.target.value })} className={INPUT} />
            </label>
            <div className="flex justify-end sm:col-span-4">
              <button
                type="submit"
                disabled={saving || !versions}
                className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {saving ? <FiLoader className="animate-spin" size={14} /> : <FiPlus size={14} />}
                Crear version
              </button>
            </div>
          </form>
        </div>
      )}
    </Modal>
  );
};

export default ProductVersionsModal;
