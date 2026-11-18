import React, { useCallback, useEffect, useState } from "react";
import { FiTrash2, FiCheckCircle, FiRefreshCw } from "react-icons/fi";
import { listViaticoInvoices, deleteViaticoInvoice, deleteViaticoInvoicesBatch, setViaticoInvoiceCategory, enrichViaticoInvoiceFromSri } from "../../../../core/api/viaticosApi";
import { useUI } from "../../../../core/ui/UIContext";
import { Spinner, toMoney, fmtDate, tripInfo, INVOICE_CATEGORIES, categoryOptionsFor, InvoiceAmount, LimitNotice } from "./viaticosShared";


// Paso 1 del wizard: facturas se ordenan por salida y categorizan con los datos del SRI.
export default function TripInvoiceReview({ allowances = [], onChange }) {
  const { showToast } = useUI();
  const [byAllowance, setByAllowance] = useState({});
  const [loading, setLoading] = useState(true);
  const [removingId, setRemovingId] = useState(null);
  const [enrichingId, setEnrichingId] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const ids = allowances.map((a) => a.id).join(",");
  const suspectedDuplicateIds = React.useMemo(() => {
    const groups = new Map();
    allowances.forEach((allowance) => {
      if (allowance?.source_type !== "operational_exit" || !allowance?.hora_entrada || !allowance?.hora_salida || !allowance?.reference_name) return;
      const elapsedMs = new Date(allowance.hora_salida).getTime() - new Date(allowance.hora_entrada).getTime();
      const distance = Number(allowance.odometer_distance_km ?? allowance.distance_km ?? 0);
      if (!Number.isFinite(elapsedMs) || elapsedMs < 0 || elapsedMs >= 120000 || !Number.isFinite(distance) || distance > 0) return;
      const trip = tripInfo(allowance);
      const normalize = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
      const key = [trip.start, normalize(allowance.city || allowance.reference_name), normalize(allowance.reference_name)].join("|");
      groups.set(key, [...(groups.get(key) || []), Number(allowance.id)]);
    });
    return new Set([...groups.values()].filter((group) => group.length > 1).flat());
  }, [allowances]);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    const lists = await Promise.all(allowances.map((a) => listViaticoInvoices(a.id).catch(() => [])));
    const next = {};
    allowances.forEach((a, i) => { next[a.id] = Array.isArray(lists[i]) ? lists[i] : []; });
    setByAllowance(next);
    const currentInvoiceIds = new Set(Object.values(next).flat().map((invoice) => Number(invoice.id)));
    setSelectedIds((previous) => previous.filter((id) => currentInvoiceIds.has(Number(id))));
    if (!silent) setLoading(false);
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (loading) return;
    const all = Object.values(byAllowance).flat();
    const missing = all.filter((i) => !String(i.category || "").trim());
    const classifying = missing.filter((invoice) => ["pending", "processing", "retry"].includes(invoice.sri_enrichment_status)).length;
    onChange?.(all.length, byAllowance, missing.length, classifying);
  }, [byAllowance, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const isClassifying = Object.values(byAllowance).flat().some((invoice) => (
      !String(invoice.category || "").trim()
      && ["pending", "processing", "retry"].includes(invoice.sri_enrichment_status)
    ));
    if (!isClassifying) return undefined;
    const timer = window.setInterval(() => load({ silent: true }), 8000);
    return () => window.clearInterval(timer);
  }, [byAllowance, load]);

  const remove = async (invoice) => {
    if (!window.confirm(
      `¿Eliminar la factura de ${invoice.supplier_name || "este proveedor"} por ${toMoney(invoice.total)}? `
      + "Se quitará de este viático y no se volverá a asignar automáticamente."
    )) return;
    setRemovingId(invoice.id);
    try {
      await deleteViaticoInvoice(invoice.id);
      setSelectedIds((previous) => previous.filter((id) => Number(id) !== Number(invoice.id)));
      showToast("Factura eliminada del viático", "success");
      await load();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo quitar la factura", "error");
    } finally {
      setRemovingId(null);
    }
  };

  const deleteSelected = async () => {
    if (!selectedIds.length) return;
    if (!window.confirm(`Â¿Eliminar las ${selectedIds.length} facturas seleccionadas? Se quitaran de sus viaticos y no se reasignaran automaticamente.`)) return;
    setRemovingId("batch");
    try {
      const result = await deleteViaticoInvoicesBatch(selectedIds);
      setSelectedIds([]);
      showToast(`${result?.deleted ?? selectedIds.length} factura(s) eliminada(s)`, "success");
      await load();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudieron eliminar las facturas seleccionadas", "error");
    } finally {
      setRemovingId(null);
    }
  };

  const setCategory = async (invoice, category) => {
    try {
      await setViaticoInvoiceCategory(invoice.id, category);
      setByAllowance((prev) => ({
        ...prev,
        [invoice.allowance_id]: (prev[invoice.allowance_id] || []).map((i) => (i.id === invoice.id ? { ...i, category } : i)),
      }));
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo guardar la categoria", "error");
    }
  };

  const enrichFromSri = async (invoice) => {
    setEnrichingId(invoice.id);
    try {
      const result = await enrichViaticoInvoiceFromSri(invoice.id);
      if (result?.enriched) showToast(`Detalle SRI recuperado: ${result.lines || 0} linea(s)`, "success");
      else showToast("El SRI no devolvio el detalle ahora. Se volvera a intentar automaticamente.", "info");
      await load();
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo consultar el detalle en el SRI", "error");
    } finally {
      setEnrichingId(null);
    }
  };

  if (loading) {
    return <div className="flex items-center gap-2 py-6 text-sm text-fam-muted"><Spinner /> Cargando tus facturas...</div>;
  }

  const total = Object.values(byAllowance).reduce((sum, l) => sum + l.length, 0);
  const allInvoiceIds = Object.values(byAllowance).flat().map((invoice) => Number(invoice.id));
  const allSelected = allInvoiceIds.length > 0 && allInvoiceIds.every((id) => selectedIds.includes(id));
  const toggleAll = () => setSelectedIds(allSelected ? [] : allInvoiceIds);
  const toggleInvoice = (invoiceId) => setSelectedIds((previous) => (
    previous.includes(Number(invoiceId))
      ? previous.filter((id) => id !== Number(invoiceId))
      : [...previous, Number(invoiceId)]
  ));

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-fam-text">Revisa las facturas de cada salida</h3>
        <p className="mt-1 text-xs text-fam-muted">
          {total
            ? "Ya las ordenamos por fecha y consultamos el SRI para completar y categorizar cada factura. Sin tarifa por km se admiten todos los tipos; con tarifa, solo alimentación y hospedaje son reembolsables. Puedes quitar las que no correspondan al viaje."
            : "Todavia no hay facturas en tus salidas. Si tuviste gastos, sube el TXT del SRI abajo; si no, sigue al siguiente paso."}
        </p>
      </div>

      {suspectedDuplicateIds.size > 0 && (
        <div role="status" aria-label="Posibles salidas duplicadas" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {suspectedDuplicateIds.size} salidas del mismo destino duran menos de 2 minutos y pueden ser duplicadas. Talento Humano debe validar el registro en Asistencia; puedes continuar con las facturas.
        </div>
      )}

      {total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-fam-border px-3 py-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-fam-text">
            <input type="checkbox" checked={allSelected} onChange={toggleAll} disabled={removingId !== null} />
            Seleccionar todas las facturas
          </label>
          <button
            type="button"
            onClick={deleteSelected}
            disabled={!selectedIds.length || removingId !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-fam-danger px-2.5 py-1.5 text-xs font-semibold text-fam-danger hover:bg-fam-danger-bg disabled:opacity-50"
          >
            <FiTrash2 size={12} /> {removingId === "batch" ? "Eliminando..." : `Eliminar seleccionadas (${selectedIds.length})`}
          </button>
        </div>
      )}

      {allowances.map((a) => {
        const invoices = byAllowance[a.id] || [];
        return (
          <div key={a.id} className="rounded-xl border border-fam-border">
            <div className="flex items-center justify-between border-b border-fam-border bg-fam-subtle px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-fam-text">{tripInfo(a).label}</p>
                {suspectedDuplicateIds.has(Number(a.id)) && (
                  <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900">Posible duplicada</span>
                )}
              </div>
              <p className="text-xs text-fam-muted">
                {invoices.length} factura{invoices.length !== 1 ? "s" : ""} ·{" "}
                <span className="font-mono font-semibold text-fam-text">{toMoney(invoices.reduce((sum, i) => sum + Number(i.total || 0), 0))}</span>
                {invoices.some((i) => i.reimbursable_amount != null) && (
                  <span className="ml-1 font-mono font-semibold text-fam-warning">
                    · reconocido {toMoney(invoices.reduce((sum, i) => sum + Number(i.reimbursable_amount ?? i.total ?? 0), 0))}
                  </span>
                )}
              </p>
            </div>
            {invoices.length === 0 ? (
              <p className="px-3 py-3 text-xs text-fam-muted">Sin facturas en esta salida.</p>
            ) : (
              <ul className="divide-y divide-fam-border">
                {invoices.map((inv) => (
                  <li key={inv.id} className="px-3 py-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(Number(inv.id))}
                        onChange={() => toggleInvoice(inv.id)}
                        disabled={removingId !== null}
                        aria-label={`Seleccionar factura de ${inv.supplier_name || "este proveedor"}`}
                      />
                      <div className="min-w-0 flex-1">
                        <dl className="space-y-0.5">
                          <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                            <dt className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-fam-muted">Razón social</dt>
                            <dd className="min-w-0 truncate text-sm font-medium text-fam-text" title={inv.supplier_name || "Proveedor no disponible"}>
                              {inv.supplier_name || "Proveedor no disponible"}
                            </dd>
                          </div>
                          <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                            <dt className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-fam-muted">RUC / identificación tributaria</dt>
                            <dd className="font-mono text-xs text-fam-text">
                              {inv.supplier_ruc || "No disponible"}
                            </dd>
                          </div>
                        </dl>
                        <p className="text-xs text-fam-muted">{fmtDate(inv.issue_date)}{inv.sequential ? ` · ${inv.establishment || ""}-${inv.emission_point || ""}-${inv.sequential}` : ""}</p>
                      </div>
                      <select
                        value={String(inv.category || "").toLowerCase()}
                        onChange={(e) => setCategory(inv, e.target.value)}
                        aria-label="Tipo de gasto"
                        className={`rounded-lg border px-2 py-1.5 text-xs ${inv.category ? "border-fam-border text-fam-text" : "border-fam-warning bg-fam-warning-bg text-fam-warning"}`}
                      >
                        {!inv.category && <option value="">Elige el tipo de gasto</option>}
                        {categoryOptionsFor(INVOICE_CATEGORIES, inv.category).map((c) => <option key={c.value} value={c.value} disabled={c.disabled}>{c.label}</option>)}
                      </select>
                      <InvoiceAmount invoice={inv} />
                      <button
                        type="button"
                        onClick={() => remove(inv)}
                        disabled={removingId === inv.id}
                        aria-label={`Eliminar factura de ${inv.supplier_name || "este proveedor"}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-fam-border px-2.5 py-1.5 text-xs font-semibold text-fam-danger hover:bg-fam-danger-bg disabled:opacity-50"
                      >
                        <FiTrash2 size={12} /> {removingId === inv.id ? "Eliminando..." : "Eliminar factura"}
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] text-fam-muted">
                        {inv.sri_enrichment_status === "enriched"
                          ? `Detalle del SRI disponible${inv.lines?.length ? ` · ${inv.lines.length} linea(s)` : ""}`
                          : inv.sri_enrichment_status === "processing"
                            ? "Consultando detalle del SRI..."
                            : inv.sri_enrichment_status === "not_found"
                              ? "El SRI no encontro esta factura; puedes volver a consultar"
                              : inv.sri_enrichment_status === "review_required"
                                ? "El SRI devolvio datos que requieren revision; verifica la clave y el XML"
                              : inv.sri_enrichment_status === "retry"
                                ? "El detalle del SRI aun no esta disponible; se reintentara automaticamente"
                                : "Buscando el detalle de esta factura en el SRI..."}
                      </p>
                        {!['enriched', 'review_required'].includes(inv.sri_enrichment_status) && (
                        <button
                          type="button"
                          onClick={() => enrichFromSri(inv)}
                          disabled={enrichingId === inv.id}
                          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-semibold text-fam-primary hover:bg-fam-subtle disabled:opacity-50"
                        >
                          <FiRefreshCw size={11} className={enrichingId === inv.id ? "animate-spin" : ""} />
                          {enrichingId === inv.id ? "Consultando..." : "Consultar al SRI"}
                        </button>
                      )}
                    </div>
                    <LimitNotice invoice={inv} />
                    {Array.isArray(inv.lines) && inv.lines.length > 0 && (
                      <details className="mt-2 rounded-lg bg-fam-subtle px-3 py-2">
                        <summary className="cursor-pointer text-xs font-medium text-fam-text">Ver productos y servicios</summary>
                        <ul className="mt-2 space-y-2">
                          {inv.lines.map((line) => (
                            <li key={line.id || line.line_number} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-fam-border pt-2 text-xs">
                              <span className="min-w-0 flex-1 text-fam-text">{line.description}</span>
                              <span className="text-fam-muted">{line.quantity ? `${line.quantity} × ${toMoney(line.unit_price)}` : ""}</span>
                              <span className="font-medium text-fam-text">{toMoney(line.subtotal)}</span>
                              {line.suggested_category && (
                                <span className="w-full text-[11px] text-fam-muted">
                                  Sugerencia por detalle: {line.suggested_category}
                                  {line.category_confidence ? ` (${Math.round(Number(line.category_confidence) * 100)}%)` : ""}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      {total > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-fam-success">
          <FiCheckCircle size={12} /> Las facturas de dias sin salida se descartan solas.
        </p>
      )}
    </div>
  );
}
