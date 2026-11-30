import React, { useEffect, useMemo, useState } from "react";
import { FiCheckCircle, FiFileText, FiLoader, FiUpload } from "react-icons/fi";
import Modal from "../../../../../core/ui/components/Modal";
import { getStockByCatalog } from "../../../../../core/api/productInventoryApi";
import { getCatalogFamilies, getConsumableEgresoCheck } from "../../../../../core/api/consumableFilesApi";
import { InventoryUploadCard } from "../../../product-inventory/ProductInventoryPage";
import ScanButton from "./ScanButton";
import { parseGs1 } from "./gs1";

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, "0")}-${`${now.getDate()}`.padStart(2, "0")}`;
};

const fmtDate = (value) => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString("es-EC") : "");

// Existencia en bodega segun la ultima carga del ERP. Solo informativo: no bloquea el despacho.
// El ERP cuenta empaques y el expediente unidades internas (units_per_box por empaque): se convierte.
const StockHint = ({ catalogId, stockByCatalog, remaining, unitsPerBox }) => {
  if (!catalogId || !stockByCatalog) return null;
  const info = stockByCatalog[catalogId];
  if (!info) return <div className="text-[11px] text-warm-ash">No figura en el inventario del ERP</div>;
  const perBox = Number(unitsPerBox) > 0 ? Number(unitsPerBox) : 1;
  const short = info.stock * perBox < Number(remaining || 0);
  return (
    <div className={`text-[11px] ${short ? "text-caution-amber" : "text-operative-green"}`}>
      Bodega: <strong>{fmt(info.stock)}</strong> emp.
      {perBox !== 1 && ` (= ${fmt(info.stock * perBox)} u)`}
      {info.next_expiry && ` · vence ${fmtDate(info.next_expiry)}`}
      {short && " · existencia insuficiente"}
    </div>
  );
};

const fmt = (value) => Number(value || 0).toLocaleString("es-EC", { maximumFractionDigits: 3 });

const INPUT = "min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-ink-slate focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20";

/**
 * Egreso (backoffice_comercial); la factura es opcional y, si falta, se registra despues en "Por facturar". Antes hay que cargar el inventario del ERP: el egreso solo se habilita
 * si la carga vigente es posterior al pedido y al ultimo egreso. Logistica despacha despues el egreso registrado.
 */
const ConsumableDispatchModal = ({ order, linesById, submitting, onClose, onSubmit }) => {
  const [dispatchDate, setDispatchDate] = useState(today);
  const [egresoNumber, setEgresoNumber] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [check, setCheck] = useState(null);
  const [stockVersion, setStockVersion] = useState(0);
  const [notes, setNotes] = useState("");
  // Cada linea del pedido puede salir en varias filas ("partes"): una por version/lote. Clave "<lineId>#<n>".
  const [qty, setQty] = useState({});
  const [lots, setLots] = useState({});
  const [versionOf, setVersionOf] = useState({});
  const [extraParts, setExtraParts] = useState({});
  const [confirmed, setConfirmed] = useState(false);
  const [families, setFamilies] = useState({});
  const [stockByCatalog, setStockByCatalog] = useState(null);

  // Se vuelve a consultar al abrir y despues de cada carga de inventario.
  useEffect(() => {
    if (!order?.id) return undefined;
    let cancelled = false;
    getConsumableEgresoCheck(order.id)
      .then((res) => { if (!cancelled) setCheck(res); })
      .catch(() => { if (!cancelled) setCheck({ ready: false, error: true }); });
    return () => { cancelled = true; };
  }, [order?.id, stockVersion]);
  const ready = Boolean(check?.ready);

  useEffect(() => {
    setDispatchDate(today());
    setEgresoNumber("");
    setInvoiceNumber("");
    setCheck(null);
    setNotes("");
    setQty({});
    setLots({});
    setVersionOf({});
    setExtraParts({});
    setConfirmed(false);
  }, [order?.id]);

  const rows = useMemo(
    () => (order?.lines || []).filter((line) => Number(line.remaining_dispatch_units || 0) > 0),
    [order],
  );

  // linesById se recrea en cada render del padre: se depende de la lista de ids, no del Map.
  const catalogIdsKey = Array.from(new Set(rows
    .map((line) => linesById.get(line.consumable_file_line_id)?.catalog_consumable_id)
    .filter(Boolean))).sort((a, b) => a - b).join(",");

  useEffect(() => {
    setStockByCatalog(null);
    setFamilies({});
    if (!catalogIdsKey) return undefined;
    let cancelled = false;
    const ids = catalogIdsKey.split(",");
    getCatalogFamilies(ids)
      .catch(() => ({}))
      .then((fams) => {
        if (cancelled) return null;
        setFamilies(fams || {});
        const allIds = Array.from(new Set([...ids, ...Object.values(fams || {}).flat().map((v) => String(v.id))]));
        return getStockByCatalog(allIds);
      })
      .then((res) => { if (!cancelled && res) setStockByCatalog(res); })
      .catch(() => {}); // informativo: si falla, el egreso sigue igual
    return () => { cancelled = true; };
  }, [catalogIdsKey, stockVersion]);

  const catalogOf = (line) => linesById.get(line.consumable_file_line_id)?.catalog_consumable_id;
  // Producto con versiones (presentaciones con otro DET/KIT): se despacha en cajas de la version elegida.
  const activeVersions = (line) => (families[catalogOf(line)] || []).filter((v) => v.active);
  const isVersioned = (line) => (families[catalogOf(line)] || []).length > 1 && activeVersions(line).length > 0;
  // Sugerencia: la version vigente mas antigua con existencia (primero se agota la presentacion vieja).
  const defaultVersion = (line) => {
    const list = activeVersions(line);
    return (list.find((v) => Number(stockByCatalog?.[v.id]?.stock || 0) > 0) || list[0])?.id;
  };
  const partKeys = (line) => Array.from({ length: 1 + Number(extraParts[line.id] || 0) }, (_, i) => `${line.id}#${i}`);
  const versionFor = (line, key) => (isVersioned(line) ? Number(versionOf[key] || defaultVersion(line)) || null : null);
  const versionInfo = (line, key) => activeVersions(line).find((v) => Number(v.id) === versionFor(line, key));
  const stockIdFor = (line, key) => (isVersioned(line) ? versionFor(line, key) : catalogOf(line));
  const lotsFor = (line, key) => stockByCatalog?.[stockIdFor(line, key)]?.lots_detail || [];

  // FEFO: se precarga el lote que vence primero; logistica puede cambiarlo si sale otro.
  useEffect(() => {
    if (!stockByCatalog) return;
    setLots((prev) => {
      const next = { ...prev };
      rows.forEach((line) => partKeys(line).forEach((key) => {
        const first = lotsFor(line, key)[0];
        if (first && !next[key]) next[key] = { lot: first.lot, expires: first.expires_at || "" };
      }));
      return next;
    });
  }, [stockByCatalog, families, extraParts]); // eslint-disable-line react-hooks/exhaustive-deps

  const setVersion = (key, id) => {
    setVersionOf((prev) => ({ ...prev, [key]: id }));
    const first = (stockByCatalog?.[id]?.lots_detail || [])[0];
    setLots((prev) => ({ ...prev, [key]: first ? { lot: first.lot, expires: first.expires_at || "" } : { lot: "", expires: "" } }));
  };

  // Un lector de mano escribe el GS1 completo en el input: se separa lote y vencimiento.
  const setLot = (line, key, rawLot) => {
    const gs1 = parseGs1(rawLot);
    if (gs1?.lot || gs1?.expires) {
      setLots((prev) => ({ ...prev, [key]: { lot: gs1.lot || prev[key]?.lot || "", expires: gs1.expires || prev[key]?.expires || "" } }));
      return;
    }
    const lot = rawLot;
    const known = lotsFor(line, key).find((row) => row.lot === lot);
    setLots((prev) => ({ ...prev, [key]: { lot, expires: known ? known.expires_at || "" : prev[key]?.expires || "" } }));
  };

  const parsed = rows.map((line) => {
    const versioned = isVersioned(line);
    const parts = partKeys(line).map((key) => {
      const value = Number(qty[key] || 0);
      const perBox = versioned ? Number(versionInfo(line, key)?.units_per_kit) || 1 : 1;
      return { key, value, perBox, units: Number((value * perBox).toFixed(3)), bad: !Number.isFinite(value) || value < 0 };
    });
    const units = parts.reduce((sum, p) => sum + (p.bad ? 0 : p.units), 0);
    return { line, versioned, parts, units, invalid: parts.some((p) => p.bad) || units > Number(line.remaining_dispatch_units) + 0.0005 };
  });
  const totalUnits = parsed.reduce((sum, row) => sum + (row.invalid ? 0 : row.units), 0);
  const linesWithUnits = parsed.filter((row) => !row.invalid && row.units > 0).length;
  const hasInvalid = parsed.some((row) => row.invalid);
  // Si el inventario del ERP tiene lotes del item, el lote es obligatorio (retiros de producto). Mismo criterio que el servidor.
  const missingTrackedLot = parsed.filter((row) => row.parts.some((p) => p.value > 0 && !lots[p.key]?.lot?.trim() && lotsFor(row.line, p.key).length > 0));
  const canSubmit = !submitting && ready && confirmed && !hasInvalid && !missingTrackedLot.length && totalUnits > 0
    && egresoNumber.trim() && (!invoiceNumber.trim() || invoiceNumber.trim().length >= 3) && dispatchDate;

  // Con versiones el restante se pasa a cajas de la version sugerida (hacia abajo, sin pasarse del saldo).
  const setAll = () => setQty(Object.fromEntries(parsed.map(({ line, versioned, parts }) => [
    parts[0].key,
    String(versioned ? Math.floor(Number(line.remaining_dispatch_units) / parts[0].perBox) : line.remaining_dispatch_units),
  ])));

  const submit = () => {
    if (!canSubmit) return;
    onSubmit({
      egreso_number: egresoNumber.trim(),
      egreso_date: dispatchDate,
      invoice_number: invoiceNumber.trim() || null,
      notes,
      lines: parsed.flatMap(({ line, versioned, parts }) => parts.filter((p) => p.value > 0).map((p) => ({
        order_line_id: line.id,
        sent_units: p.units,
        ...(versioned ? { catalog_consumable_id: versionFor(line, p.key), packages: p.value } : {}),
        lot: lots[p.key]?.lot?.trim() || null,
        lot_expires_at: lots[p.key]?.expires || null,
      }))),
    });
  };

  return (
    <Modal open={!!order} onClose={onClose} title={order ? `Registrar egreso · Pedido #${order.id} (${order.period})` : ""} maxWidth="max-w-4xl">
      {order && (
        <div className="space-y-4">
          <ol className="flex flex-wrap gap-2 text-xs font-semibold">
            <li className={`inline-flex items-center gap-1 rounded-full px-3 py-1 ${ready ? "bg-emerald-100 text-emerald-800" : "bg-action-blue text-white"}`}>
              {ready ? <FiCheckCircle size={12} aria-hidden="true" /> : <FiUpload size={12} aria-hidden="true" />} 1. Inventario del ERP actualizado
            </li>
            <li className={`inline-flex items-center gap-1 rounded-full px-3 py-1 ${ready ? "bg-action-blue text-white" : "bg-slate-100 text-warm-ash"}`}>
              <FiFileText size={12} aria-hidden="true" /> 2. Egreso
            </li>
          </ol>

          {!check ? (
            <p className="flex items-center gap-2 text-sm text-warm-ash"><FiLoader className="animate-spin" size={14} /> Verificando el inventario...</p>
          ) : !ready ? (
            <div className="space-y-3">
              <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                {check.uploaded_at
                  ? <>La ultima carga del inventario es del <strong>{new Date(check.uploaded_at).toLocaleString("es-EC")}</strong>, anterior a este pedido o al ultimo egreso registrado.</>
                  : <>Aun no hay inventario del ERP cargado.</>}
                {" "}Sube el CSV de existencias actual del ERP para ver el stock real y registrar el egreso.
              </p>
              <InventoryUploadCard
                title="Subir inventario del ERP"
                hint="Descarga el reporte de existencias del ERP y subelo aqui. Es obligatorio antes de cada egreso."
                onImported={() => setStockVersion((v) => v + 1)}
              />
            </div>
          ) : (<>
          <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            <FiCheckCircle size={13} aria-hidden="true" /> Inventario cargado el {new Date(check.uploaded_at).toLocaleString("es-EC")}: la columna Bodega muestra el stock actual.
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-2">
              <span className="text-xs font-medium text-ink-slate">Numero de egreso *</span>
              <input value={egresoNumber} onChange={(e) => setEgresoNumber(e.target.value)} placeholder="Ej. EG-000123" className={INPUT} />
            </label>
            <label className="space-y-2">
              <span className="text-xs font-medium text-ink-slate">Numero de factura (opcional)</span>
              <input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="Ej. 001-002-000004512" className={INPUT} />
            </label>
            <label className="space-y-2">
              <span className="text-xs font-medium text-ink-slate">Fecha de egreso *</span>
              <input type="date" max={today()} value={dispatchDate} onChange={(e) => setDispatchDate(e.target.value)} className={INPUT} />
            </label>
            <label className="space-y-2">
              <span className="text-xs font-medium text-ink-slate">Notas para logistica</span>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className={INPUT} />
            </label>
          </div>

          <div className="flex items-center justify-between">
            <p className="text-xs text-warm-ash">Ingresa solo lo que sale fisicamente en este egreso. Lo no enviado queda pendiente.</p>
            <button type="button" onClick={setAll} className="text-xs font-semibold text-action-blue hover:underline">
              Enviar todo el restante
            </button>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-soft-border">
            <table className="min-w-full text-sm">
              <thead className="bg-paper-white text-warm-ash">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Item</th>
                  <th className="px-4 py-3 text-left font-semibold">Lote / vence</th>
                  <th className="px-4 py-3 text-right font-semibold">Restante</th>
                  <th className="px-4 py-3 text-right font-semibold">Enviar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-soft-border">
                {parsed.map(({ line, versioned, parts, units, invalid }) => {
                  const source = linesById.get(line.consumable_file_line_id);
                  return parts.map((part, index) => {
                    const { key } = part;
                    const info = versionInfo(line, key);
                    return (
                      <tr key={key} className={index > 0 ? "bg-paper-white/60" : undefined}>
                        <td className="px-4 py-3">
                          {index === 0 && (
                            <>
                              <div className="font-medium text-ink-slate">{source?.item_name || `Linea ${line.consumable_file_line_id}`}</div>
                              <div className="text-xs text-warm-ash">{source?.item_type || ""}{source?.section_label ? ` · ${source.section_label}` : ""}</div>
                            </>
                          )}
                          {versioned && (
                            <select
                              value={versionFor(line, key) || ""}
                              onChange={(e) => setVersion(key, Number(e.target.value))}
                              aria-label={`Version de ${source?.item_name || "item"}`}
                              className="mt-1 min-h-9 w-full max-w-xs rounded-lg border border-slate-300 px-2 text-xs focus:border-action-blue focus:outline-none"
                            >
                              {activeVersions(line).map((v) => (
                                <option key={v.id} value={v.id}>
                                  {`${v.supplier_code || "s/c"}${v.version ? ` · ${v.version}` : ""} · ${fmt(v.units_per_kit)} det/caja · bodega ${fmt(stockByCatalog?.[v.id]?.stock)}`}
                                </option>
                              ))}
                            </select>
                          )}
                          <StockHint
                            catalogId={stockIdFor(line, key)}
                            stockByCatalog={stockByCatalog}
                            remaining={line.remaining_dispatch_units}
                            unitsPerBox={versioned ? info?.units_per_kit : source?.units_per_box}
                          />
                          {versioned && index === parts.length - 1 && (
                            <button
                              type="button"
                              onClick={() => setExtraParts((prev) => ({ ...prev, [line.id]: Number(prev[line.id] || 0) + 1 }))}
                              className="mt-1 text-[11px] font-semibold text-action-blue hover:underline"
                            >
                              + Otra version o lote
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <input
                            list={`lots-${key}`}
                            value={lots[key]?.lot || ""}
                            onChange={(e) => setLot(line, key, e.target.value)}
                            placeholder="Lote"
                            aria-label="Lote"
                            className="min-h-9 w-32 rounded-lg border border-slate-300 px-2 font-mono text-xs focus:border-action-blue focus:outline-none"
                          />
                          <ScanButton label={`Escanear lote de ${source?.item_name || "item"}`} onResult={(text) => setLot(line, key, parseGs1(text) ? text : text.trim())} />
                          <datalist id={`lots-${key}`}>
                            {lotsFor(line, key).map((row, i) => (
                              <option key={row.lot} value={row.lot}>{`${i === 0 ? "FEFO · " : ""}vence ${fmtDate(row.expires_at) || "s/f"} · ${fmt(row.stock)} emp.`}</option>
                            ))}
                          </datalist>
                          <input
                            type="date"
                            value={lots[key]?.expires || ""}
                            onChange={(e) => setLots((prev) => ({ ...prev, [key]: { lot: prev[key]?.lot || "", expires: e.target.value } }))}
                            aria-label="Vencimiento del lote"
                            className="mt-1 block min-h-9 w-32 rounded-lg border border-slate-300 px-2 text-xs focus:border-action-blue focus:outline-none"
                          />
                          {lots[key]?.lot && lotsFor(line, key)[0] && lots[key].lot !== lotsFor(line, key)[0].lot && (
                            <div className="mt-1 text-[11px] text-caution-amber">No es el lote que vence primero ({lotsFor(line, key)[0].lot})</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-caution-amber">
                          {index === 0 && (
                            <>
                              {fmt(line.remaining_dispatch_units)}
                              {versioned && <div className="text-[11px] text-warm-ash">det.</div>}
                            </>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <input
                            type="number"
                            min="0"
                            step={versioned ? "1" : "0.001"}
                            value={qty[key] ?? ""}
                            placeholder="0"
                            aria-label={versioned ? "Cajas a enviar" : "Unidades a enviar"}
                            onChange={(e) => setQty((prev) => ({ ...prev, [key]: e.target.value }))}
                            className={`min-h-11 w-28 rounded-xl border px-3 text-right font-mono text-sm focus:outline-none focus:ring-2 ${invalid ? "border-red-400 focus:ring-red-200" : "border-slate-300 focus:border-action-blue focus:ring-sky-signal/20"}`}
                          />
                          {versioned && (
                            <div className="mt-1 text-[11px] text-warm-ash">
                              {fmt(part.value)} cajas × {fmt(part.perBox)} = <strong>{fmt(part.units)}</strong> det.
                              {index === parts.length - 1 && parts.length > 1 && <div>Total linea: {fmt(units)} det.</div>}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  });
                })}
              </tbody>

            </table>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p>
              Resumen: <strong>{fmt(totalUnits)}</strong> unidades (determinaciones) en <strong>{linesWithUnits}</strong> linea(s)
              {egresoNumber.trim() ? <> · egreso <strong>{egresoNumber.trim()}</strong></> : null}
              {invoiceNumber.trim() ? <> · factura <strong>{invoiceNumber.trim()}</strong></> : null}
            </p>
            {hasInvalid && <p className="mt-1 text-red-700">Hay cantidades mayores al restante o invalidas.</p>}
            {missingTrackedLot.length > 0 && (
              <p className="mt-1 font-semibold text-red-700">Falta el lote de {missingTrackedLot.map((row) => linesById.get(row.line.consumable_file_line_id)?.item_name || "item").join(", ")}: el inventario tiene lotes de estos items.</p>
            )}
            {!missingTrackedLot.length && parsed.some((row) => row.parts.some((p) => p.value > 0 && !lots[p.key]?.lot?.trim())) && (
              <p className="mt-1">Hay lineas sin lote: registralo para poder rastrear un retiro de producto.</p>
            )}
            <label className="mt-2 flex items-start gap-2">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" />
              <span>Confirmo que el egreso ya esta registrado en el ERP con estos datos. Logistica despachara este egreso; si no puede, me lo devolvera.</span>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="min-h-11 rounded-2xl border border-soft-border px-4 text-sm font-semibold text-ink-slate hover:bg-paper-white">
              Cancelar
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!canSubmit}
              className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? <FiLoader className="animate-spin" size={14} /> : <FiFileText size={14} />}
              Registrar egreso
            </button>
          </div>
          </>)}
        </div>
      )}
    </Modal>
  );
};

export default ConsumableDispatchModal;
