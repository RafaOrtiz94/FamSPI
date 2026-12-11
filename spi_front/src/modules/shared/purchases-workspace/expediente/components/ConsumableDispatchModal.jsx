import React, { useEffect, useMemo, useState } from "react";
import { FiCheckCircle, FiFileText, FiLoader, FiUpload } from "react-icons/fi";
import Modal from "../../../../../core/ui/components/Modal";
import { getStockByCatalog } from "../../../../../core/api/productInventoryApi";
import { getCatalogFamilies, getConsumableEgresoCheck } from "../../../../../core/api/consumableFilesApi";
import { InventoryUploadCard } from "../../../product-inventory/ProductInventoryPage";
import ScanButton from "./ScanButton";
import SilverDispatchPicker from "./SilverDispatchPicker";
import { UnitEq, fmtQty, packText, isWholePacks } from "../../../consumables/UnitEquivalence";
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
      {info.presentations?.length > 0 && (
        <div className="mb-1 rounded-lg border border-sky-100 bg-sky-50 px-2 py-1 text-sky-900">
          <strong>Codigos ERP disponibles</strong>
          {info.presentations.map((presentation) => (
            <div key={presentation.code} className="font-mono">
              {presentation.code}: {fmt(presentation.stock)} {presentation.presentation_kind === "kit" ? "kits" : presentation.presentation_kind === "unit" ? "unidades" : presentation.presentation_kind === "determination" ? "determinaciones" : presentation.unit || "unidades"}
              {presentation.units_per_presentation ? ` · ${fmt(presentation.units_per_presentation)} u. por presentacion` : ""}
            </div>
          ))}
        </div>
      )}
      Bodega: <strong>{fmt(info.stock)}</strong> emp.
      {perBox !== 1 && ` (= ${fmt(info.stock * perBox)} u)`}
      {info.next_expiry && ` · vence ${fmtDate(info.next_expiry)}`}
      {short && " · existencia insuficiente"}
    </div>
  );
};

const fmt = fmtQty;

const INPUT = "min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-ink-slate focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20";
const fileToBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || "").split(",").pop());
  reader.onerror = () => reject(new Error("No se pudo leer el PDF del egreso"));
  reader.readAsDataURL(file);
});

/**
 * Egreso (backoffice_comercial); la factura es opcional y, si falta, se registra despues en "Por facturar". Antes hay que cargar el inventario del ERP: el egreso solo se habilita
 * si la carga vigente es posterior al pedido y al ultimo egreso. Logistica despacha despues el egreso registrado.
 */
// Pedido en unidades (calibradores, controles, materiales): como armar el egreso con la presentacion del ERP.
// Ej. kit de 2 y piden 3 => 1 kit completo + 1 unidad (se abre 1 kit y queda 1 suelta en bodega).
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export function packingPlan(units, perKit) {
  const total = Number(units || 0);
  const size = Number(perKit || 0);
  if (!(total > 0) || !(size > 1)) return null;
  const kits = Math.floor(total / size + 1e-9);
  const loose = Math.round((total - kits * size) * 1000) / 1000;
  return { kits, loose, leftover: loose > 0 ? Math.round((size - loose) * 1000) / 1000 : 0 };
}
const PackingHint = ({ units, perKit, itemType }) => {
  if (String(itemType || "").toLowerCase() === "reactivo") return null;
  const plan = packingPlan(units, perKit);
  if (!plan) return null;
  const parts = [plan.kits > 0 && plural(plan.kits, "kit completo", "kits completos"), plan.loose > 0 && plural(plan.loose, "unidad suelta", "unidades sueltas")].filter(Boolean);
  return (
    <div className={`mt-1 max-w-xs rounded-lg border px-2 py-1 text-xs ${plan.loose > 0 ? "border-amber-200 bg-amber-50 text-amber-900" : "border-sky-100 bg-sky-50 text-sky-900"}`}>
      <span className="font-semibold">Sugerido: {parts.join(" + ")}</span>
      <span className="block">
        {plan.loose > 0
          ? `Kit de ${perKit} u. Si no hay unidades sueltas en bodega, abre 1 kit: quedan ${plural(plan.leftover, "unidad suelta", "unidades sueltas")}.`
          : `Kit de ${perKit} u.: salen kits cerrados, no hace falta abrir ninguno.`}
      </span>
    </div>
  );
};

const ConsumableDispatchModal = ({ order, linesById, submitting, onClose, onSubmit, onLinkSilver }) => {
  // Fase 2 ADR-005: con Silver sincronizando, el egreso se vincula desde Silver; a mano solo con motivo.
  const [silverFresh, setSilverFresh] = useState(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualReason, setManualReason] = useState("");
  useEffect(() => { setManualOpen(false); setManualReason(""); setSilverFresh(null); }, [order?.id]);
  const showManual = manualOpen || silverFresh === false;
  const [dispatchDate, setDispatchDate] = useState(today);
  const [egresoNumber, setEgresoNumber] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [egresoPdf, setEgresoPdf] = useState(null);
  const [egresoPdfError, setEgresoPdfError] = useState("");
  const [check, setCheck] = useState(null);
  const [stockVersion, setStockVersion] = useState(0);
  const [notes, setNotes] = useState("");
  // Cada linea del pedido puede salir en varias filas ("partes"): una por version/lote. Clave "<lineId>#<n>".
  const [qty, setQty] = useState({});
  const [lots, setLots] = useState({});
  const [versionOf, setVersionOf] = useState({});
  const [erpOf, setErpOf] = useState({});
  const [modeOf, setModeOf] = useState({});
  // Conversion kit -> unidades hecha en el ERP antes del egreso (backoffice la confirma por parte).
  const [convertOf, setConvertOf] = useState({});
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
    setEgresoPdf(null);
    setEgresoPdfError("");
    setCheck(null);
    setNotes("");
    setQty({});
    setLots({});
    setVersionOf({});
    setErpOf({});
    setModeOf({});
    setConvertOf({});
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
    const picked = pickFor(line)?.presentation_catalog_id;
    if (picked && list.some((v) => Number(v.id) === Number(picked))) return picked;
    return (list.find((v) => Number(stockByCatalog?.[v.id]?.stock || 0) > 0) || list[0])?.id;
  };
  // Codigos ERP revisados del producto (kit y unidad suelta) con la existencia del CSV vigente.
  const familyOf = (line) => stockByCatalog?.[catalogOf(line)]?.family || [];
  const unitFactorOf = (line) => {
    const factors = familyOf(line).filter((p) => p.presentation_kind === "unit").map((p) => Number(p.units_per_presentation)).filter((n) => n > 0);
    return factors.length ? Math.min(...factors) : null;
  };
  const hasUnitCode = (line) => familyOf(line).some((p) => p.presentation_kind === "unit");
  const kitOfFamily = (line) => familyOf(line).filter((p) => p.presentation_kind === "kit").sort((a, b) => b.stock - a.stock)[0] || null;
  // Lo que pidio el asesor decide el codigo: kit -> codigo kit; unidad -> codigo de unidades sueltas.
  const pickFor = (line) => {
    const family = familyOf(line);
    if (line.request_mode === "kit" && kitOfFamily(line)) return { ...kitOfFamily(line), mode: "kit" };
    if (line.request_mode !== "unit") return null;
    const loose = family.filter((p) => p.presentation_kind === "unit").sort((a, b) => b.stock - a.stock)[0];
    return loose ? { ...loose, mode: "unit" } : null;
  };
  const partKeys = (line) => Array.from({ length: 1 + Number(extraParts[line.id] || 0) }, (_, i) => `${line.id}#${i}`);
  const versionFor = (line, key) => (isVersioned(line) ? Number(versionOf[key] || defaultVersion(line)) || null : null);
  const versionInfo = (line, key) => activeVersions(line).find((v) => Number(v.id) === versionFor(line, key));
  const stockIdFor = (line, key) => (isVersioned(line) ? versionFor(line, key) : catalogOf(line));
  const erpOptionsFor = (line, key) => {
    const family = familyOf(line);
    if (!family.length) return stockByCatalog?.[stockIdFor(line, key)]?.presentations || [];
    const ofVersion = isVersioned(line) ? family.filter((p) => Number(p.presentation_catalog_id) === Number(versionFor(line, key))) : [];
    return ofVersion.length ? ofVersion : family;
  };
  const erpFor = (line, key) => {
    const options = erpOptionsFor(line, key);
    const picked = pickFor(line);
    return options.find((item) => item.code === erpOf[key]) || options.find((item) => item.code === picked?.code) || options[0] || null;
  };
  // Con codigo de unidad en la familia: del codigo kit solo salen kits completos y del de unidad, unidades.
  const kitOnly = (line) => {
    if (hasUnitCode(line)) return false;
    const fileLine = linesById.get(line.consumable_file_line_id);
    const perKit = Number(fileLine?.units_per_box || 0);
    if (!(perKit > 1)) return false;
    // Calibradores, controles y materiales salen por unidad: la bodega abre el kit (decision 2026-12-10).
    if (!isVersioned(line) && String(fileLine?.item_type || "").toLowerCase() !== "reactivo") return false;
    // Un pendiente antiguo que no completa kits se cierra tal cual (no se puede expresar en kits).
    const kits = Number(line.remaining_dispatch_units || 0) / perKit;
    return isVersioned(line) || Math.abs(kits - Math.round(kits)) < 1e-6;
  };
  const modeFor = (line, key) => {
    if (kitOnly(line)) return "kit";
    const kind = erpFor(line, key)?.presentation_kind;
    if (kind === "unit") return "unit";
    if (kind === "kit" && hasUnitCode(line)) return "kit";
    return modeOf[key] || (kind === "kit" ? "kit" : "unit");
  };
  // Si las unidades sueltas del ERP no alcanzan, hay que convertir kits en el ERP antes del egreso.
  const conversionFor = (line, key, pieces) => {
    const erp = erpFor(line, key);
    const kit = kitOfFamily(line);
    if (!erp || erp.presentation_kind !== "unit" || !kit || !(pieces > Number(erp.stock || 0) + 1e-9)) return null;
    const perKit = Number(kit.units_per_presentation) / Number(erp.units_per_presentation);
    const kits = Math.ceil((pieces - Number(erp.stock || 0)) / perKit - 1e-9);
    return { kits, perKit, kitCode: kit.code, unitCode: erp.code, kitStock: Number(kit.stock || 0), left: Number(erp.stock || 0) + kits * perKit - pieces };
  };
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
      const perBox = modeFor(line, key) === "kit" ? Number(erpFor(line, key)?.units_per_presentation || versionInfo(line, key)?.units_per_kit || linesById.get(line.consumable_file_line_id)?.units_per_box) || 1 : unitFactorOf(line) || 1;
      return { key, value, perBox, units: Number((value * perBox).toFixed(3)), bad: !Number.isFinite(value) || value < 0 };
    });
    const units = parts.reduce((sum, p) => sum + (p.bad ? 0 : p.units), 0);
    return { line, versioned, parts, units, invalid: parts.some((p) => p.bad) || units > Number(line.remaining_dispatch_units) + 0.0005 };
  });
  const totalUnits = parsed.reduce((sum, row) => sum + (row.invalid ? 0 : row.units), 0);
  const linesWithUnits = parsed.filter((row) => !row.invalid && row.units > 0).length;
  const hasInvalid = parsed.some((row) => row.invalid);
  // Si el inventario del ERP tiene lotes del item, el lote es obligatorio (retiros de producto). Mismo criterio que el servidor.
  const conversionIssues = parsed.flatMap(({ line, parts }) => parts.map((p) => ({ line, p, conv: conversionFor(line, p.key, p.value) })))
    .filter(({ p, conv }) => conv && (!convertOf[p.key] || conv.kits > conv.kitStock));
  // Codigo kit revisado: no sale mas de lo que hay (las unidades tienen su propia regla con la conversion).
  const erpOver = parsed.flatMap(({ line, parts }) => parts.map((p) => ({ line, p, erp: erpFor(line, p.key) })))
    .filter(({ p, erp }) => p.value > 0 && erp && erp.presentation_kind === "kit" && Number(erp.units_per_presentation) > 0
      && p.units / Number(erp.units_per_presentation) > Number(erp.stock || 0) + 1e-6);
  const missingTrackedLot = parsed.filter((row) => row.parts.some((p) => p.value > 0 && !lots[p.key]?.lot?.trim() && lotsFor(row.line, p.key).length > 0));
  const canSubmit = !submitting && ready && confirmed && !hasInvalid && !missingTrackedLot.length && !conversionIssues.length && !erpOver.length && totalUnits > 0
    && egresoNumber.trim() && !egresoPdfError && (!invoiceNumber.trim() || invoiceNumber.trim().length >= 3) && dispatchDate
    && (!silverFresh || manualReason.trim().length >= 10);

  // Existencia del ERP expresada en unidades del expediente (null = sin inventario cargado).
  const stockUnitsOf = (line) => {
    if (!stockByCatalog) return null;
    const info = stockByCatalog[catalogOf(line)];
    if (!info) return 0;
    const perBox = Number(linesById.get(line.consumable_file_line_id)?.units_per_box) > 0 ? Number(linesById.get(line.consumable_file_line_id).units_per_box) : 1;
    return Number(info.stock || 0) * perBox;
  };
  const overStock = parsed.filter(({ line, versioned, units }) => !versioned && units > 0 && stockUnitsOf(line) !== null && units > stockUnitsOf(line) + 0.0005);

  // Con versiones el restante se pasa a cajas de la version sugerida (hacia abajo, sin pasarse del saldo).
  // Sin versiones se propone el restante, pero nunca mas de lo que hay en bodega segun el ERP.
  const setAll = () => setQty(Object.fromEntries(parsed.map(({ line, versioned, parts }) => {
    const stock = stockUnitsOf(line);
    const remaining = Number(line.remaining_dispatch_units);
    const per = parts[0].perBox;
    if (versioned || per > 1) {
      // Kits enteros: lo que falta enviar, sin pasar de la bodega.
      const cap = versioned || stock === null ? remaining : Math.min(remaining, stock);
      return [parts[0].key, String(Math.max(0, Math.floor(cap / per + 1e-9)))];
    }
    return [parts[0].key, String(stock === null ? remaining : Math.max(0, Math.min(remaining, Math.floor(stock))))];
  })));

  const selectEgresoPdf = (event) => {
    const selected = event.target.files?.[0] || null;
    if (!selected) {
      setEgresoPdf(null);
      setEgresoPdfError("");
      return;
    }
    if (selected.type !== "application/pdf" || !/\.pdf$/i.test(selected.name)) {
      setEgresoPdf(null);
      setEgresoPdfError("Selecciona un archivo PDF.");
      event.target.value = "";
      return;
    }
    setEgresoPdf(selected);
    setEgresoPdfError("");
  };

  const submit = async () => {
    if (!canSubmit) return;
    try {
      const egresoPdfBase64 = egresoPdf ? await fileToBase64(egresoPdf) : null;
      onSubmit({
        egreso_number: egresoNumber.trim(),
        egreso_date: dispatchDate,
        invoice_number: invoiceNumber.trim() || null,
        egreso_pdf_base64: egresoPdfBase64,
        egreso_pdf_name: egresoPdf?.name || null,
        egreso_pdf_mime_type: egresoPdf?.type || null,
        manual_reason: silverFresh ? manualReason.trim() : null,
        notes,
        lines: parsed.flatMap(({ line, versioned, parts }) => parts.filter((p) => p.value > 0).map((p) => ({
          order_line_id: line.id,
          sent_units: p.units,
          ...(versioned ? { catalog_consumable_id: versionFor(line, p.key), ...(modeFor(line, p.key) === "kit" ? { packages: p.value } : {}) } : {}),
          lot: lots[p.key]?.lot?.trim() || null,
          lot_expires_at: lots[p.key]?.expires || null,
          erp_product_code: erpFor(line, p.key)?.code || null,
          dispatch_mode: modeFor(line, p.key),
          ...(conversionFor(line, p.key, p.value) ? { kit_conversion_kits: conversionFor(line, p.key, p.value).kits, kit_conversion_code: conversionFor(line, p.key, p.value).kitCode } : {}),
        }))),
      });
    } catch (error) {
      setEgresoPdfError(error.message || "No se pudo leer el PDF del egreso.");
    }
  };

  return (
    <Modal open={!!order} onClose={onClose} title={order ? `Registrar egreso · Pedido #${order.order_number ?? order.id} (${order.period})` : ""} maxWidth="max-w-4xl">
      {order && (
        <div className="space-y-4">
          <SilverDispatchPicker orderId={order.id} busy={submitting} onLink={(doc) => onLinkSilver?.(doc)} onSync={setSilverFresh} />
          {!showManual ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-slate-600">¿El egreso no aparece en Silver? Puedes registrarlo a mano explicando el motivo.</p>
              <button type="button" onClick={() => setManualOpen(true)} className="inline-flex min-h-10 items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                <FiFileText size={14} /> Registrar a mano
              </button>
            </div>
          ) : (<>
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
            <label className="space-y-2 sm:col-span-2">
              <span className="text-xs font-medium text-ink-slate">PDF del egreso (opcional)</span>
              <input type="file" accept="application/pdf,.pdf" onChange={selectEgresoPdf} className={`${INPUT} py-2 file:mr-3 file:rounded-lg file:border-0 file:bg-sky-50 file:px-2 file:py-1 file:text-xs file:font-semibold file:text-action-blue`} />
              {egresoPdfError
                ? <span className="block text-xs font-medium text-red-700">{egresoPdfError}</span>
                : <span className="block text-xs text-warm-ash">Opcional. Si lo adjuntas se guarda como respaldo.</span>}
            </label>
            {silverFresh && (
              <label className="space-y-2 sm:col-span-2 lg:col-span-4">
                <span className="text-xs font-medium text-ink-slate">Por qué lo registras a mano *</span>
                <input value={manualReason} onChange={(e) => setManualReason(e.target.value)} placeholder="Ej. el egreso no aparece en Silver tras 30 minutos" className={INPUT} />
                <span className={`block text-xs ${manualReason.trim().length >= 10 ? "text-warm-ash" : "text-amber-700"}`}>Silver está sincronizando: lo normal es vincular el egreso arriba. Mínimo 10 caracteres.</span>
              </label>
            )}
            <label className="space-y-2">
              <span className="text-xs font-medium text-ink-slate">Notas para logistica</span>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className={INPUT} />
            </label>
          </div>

          <div className="flex items-center justify-between">
            <p className="text-xs text-warm-ash">Ingresa solo lo que sale fisicamente en este egreso. Lo no enviado queda pendiente.</p>
            <button type="button" onClick={setAll} disabled={!stockByCatalog} title={stockByCatalog ? undefined : "Cargando existencias del ERP..."} className="text-xs font-semibold text-action-blue hover:underline disabled:cursor-wait disabled:opacity-50">
              Enviar lo disponible en bodega
            </button>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-soft-border">
            <table className="min-w-full text-sm">
              <thead className="bg-paper-white text-warm-ash">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Item</th>
                  <th className="px-4 py-3 text-left font-semibold">Lote / vence</th>
                  <th className="px-4 py-3 text-right font-semibold" title="Lo que aun falta enviar de este pedido">Por enviar del pedido</th>
                  <th className="px-4 py-3 text-right font-semibold">Enviar ahora</th>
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
                              <PackingHint units={line.remaining_dispatch_units} perKit={source?.units_per_box} itemType={source?.item_type} />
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
                                  {`${v.supplier_code || "s/c"}${v.version ? ` · ${v.version}` : ""} · ${Number(v.units_per_kit) === 1 ? "unidad suelta" : `kit de ${fmt(v.units_per_kit)} ${source?.base_unit_label === "unidades" ? "u" : "det"}`} · bodega ${fmt(stockByCatalog?.[v.id]?.stock)}`}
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
                          {erpOptionsFor(line, key).length > 0 && (
                            <div className="mt-2 space-y-1 rounded-lg border border-indigo-100 bg-indigo-50/60 p-2 text-[11px] text-indigo-900">
                              <label className="block font-semibold">Codigo ERP que sale
                                <select value={erpFor(line, key)?.code || ""} onChange={(e) => setErpOf((prev) => ({ ...prev, [key]: e.target.value }))} className="mt-1 min-h-8 w-full rounded-lg border border-indigo-200 bg-white px-2 font-mono text-[11px]">
                                  {erpOptionsFor(line, key).map((erp) => <option key={erp.code} value={erp.code}>{`${erp.code} · ${fmt(erp.stock)} ${erp.presentation_kind === "kit" ? "kits" : erp.presentation_kind === "unit" ? "unidades" : "emp."}`}</option>)}
                                </select>
                              </label>
                              <label className="block font-semibold">Modo de salida
                                <select value={modeFor(line, key)} disabled={hasUnitCode(line) || kitOnly(line)} onChange={(e) => setModeOf((prev) => ({ ...prev, [key]: e.target.value }))} className="mt-1 min-h-8 w-full rounded-lg border border-indigo-200 bg-white px-2 text-[11px] disabled:bg-slate-50">
                                  {(erpFor(line, key)?.presentation_kind === "kit" || kitOnly(line)) && <option value="kit">Kits completos</option>}
                                  {!kitOnly(line) && !(erpFor(line, key)?.presentation_kind === "kit" && hasUnitCode(line)) && <option value="unit">Unidades</option>}
                                </select>
                              </label>
                              <p>Disponible en ese codigo: <strong>{fmt(erpFor(line, key)?.stock)} {erpFor(line, key)?.presentation_kind === "kit" ? "kits" : erpFor(line, key)?.presentation_kind === "unit" ? "unidades" : "emp."}</strong>
</p>
                              {hasUnitCode(line) && erpFor(line, key)?.presentation_kind === "kit" && <p>Del codigo kit solo salen kits completos. Para unidades sueltas elige el codigo de unidad.</p>}
                              {line.request_mode && line.request_qty > 0 && (
                                <p>El asesor pidio: <strong>{fmt(line.request_qty)} {line.request_mode === "kit" ? "kit(s)" : line.request_mode === "unit" ? "unidad(es)" : "determinaciones"}</strong></p>
                              )}
                              {(() => {
                                const conv = conversionFor(line, key, Number(qty[key] || 0));
                                if (!conv) return null;
                                if (conv.kits > conv.kitStock) {
                                  return <p className="rounded-md bg-rose-50 px-2 py-1 font-semibold text-rose-700">No alcanza: faltan unidades y solo hay {fmt(conv.kitStock)} kit(s) de {conv.kitCode} para convertir.</p>;
                                }
                                return (
                                  <label className="flex items-start gap-2 rounded-md bg-amber-50 px-2 py-1.5 font-semibold text-amber-800">
                                    <input type="checkbox" className="mt-0.5" checked={Boolean(convertOf[key])} onChange={(e) => setConvertOf((prev) => ({ ...prev, [key]: e.target.checked }))} />
                                    <span>Ya converti en el ERP {conv.kits} kit(s) de {conv.kitCode} → {fmt(conv.kits * conv.perKit)} unidades de {conv.unitCode}. Despues de este egreso quedan {fmt(conv.left)} unidad(es) sueltas.</span>
                                  </label>
                                );
                              })()}
                            </div>
                          )}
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
                              <UnitEq units={line.remaining_dispatch_units} perKit={source?.units_per_box} baseLabel={source?.base_unit_label} />
                              {versioned && <div className="text-[11px] text-warm-ash">{source?.base_unit_label || "det"}.</div>}
                            </>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <input
                            type="number"
                            min="0"
                            step={versioned || part.perBox > 1 ? "1" : "0.001"}
                            value={qty[key] ?? ""}
                            placeholder="0"
                            aria-label={modeFor(line, key) === "kit" ? "Kits a enviar" : "Unidades a enviar"}
                            onChange={(e) => setQty((prev) => ({ ...prev, [key]: e.target.value }))}
                            className={`min-h-11 w-28 rounded-xl border px-3 text-right font-mono text-sm focus:outline-none focus:ring-2 ${invalid ? "border-red-400 focus:ring-red-200" : "border-slate-300 focus:border-action-blue focus:ring-sky-signal/20"}`}
                          />
                          {!versioned && part.perBox > 1 && part.value > 0 && (
                            <div className="mt-1 text-xs text-warm-ash">{packText(part.units, part.perBox, source?.base_unit_label, ["kit", "kits"])}{Number.isInteger(part.value) ? ` = ${fmt(part.units)} ${source?.base_unit_label === "unidades" ? "u" : "det"}` : " · el kit no se parte"}</div>
                          )}
                          {!versioned && part.perBox === 1 && Number(linesById.get(line.consumable_file_line_id)?.units_per_box) > 1 && part.value > 0 && (() => {
                            const upb = Number(linesById.get(line.consumable_file_line_id).units_per_box);
                            const whole = isWholePacks(part.value, upb);
                            return (
                              <div className={`mt-1 text-xs ${whole ? "text-warm-ash" : "font-semibold text-caution-amber"}`}>
                                = {packText(part.value, upb, "det")} (caja de {fmt(upb)} det).{whole ? "" : " No es una caja completa."}
                              </div>
                            );
                          })()}
                          {versioned && (
                            <div className="mt-1 text-[11px] text-warm-ash">
                              {fmt(part.value)} {modeFor(line, part.key) === "kit" ? "cajas" : "unidades"} × {fmt(part.perBox)} = <strong>{fmt(part.units)}</strong> {source?.base_unit_label || "det"}.
                              {index === parts.length - 1 && parts.length > 1 && <div>Total linea: {fmt(units)} {source?.base_unit_label || "det"}.</div>}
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
            {overStock.length > 0 && (
              <p className="mt-1 font-semibold text-red-700">Supera la existencia del ERP: {overStock.map((row) => linesById.get(row.line.consumable_file_line_id)?.item_name || "item").slice(0, 5).join(", ")}{overStock.length > 5 ? ` y ${overStock.length - 5} mas` : ""}. Ajusta las cantidades a lo que hay en bodega (o carga el inventario actualizado del ERP) para poder registrar el egreso.</p>
            )}
            {erpOver.length > 0 && (
              <p className="mt-1 font-semibold text-red-700">Supera los kits del ERP: {erpOver.map(({ line }) => linesById.get(line.consumable_file_line_id)?.item_name || "item").join(", ")}.</p>
            )}
            {conversionIssues.length > 0 && (
              <p className="mt-1 font-semibold text-red-700">Falta confirmar la conversion de kits en el ERP (o no hay kits suficientes): {conversionIssues.map(({ line }) => linesById.get(line.consumable_file_line_id)?.item_name || "item").join(", ")}.</p>
            )}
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
              disabled={!canSubmit || overStock.length > 0}
              className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? <FiLoader className="animate-spin" size={14} /> : <FiFileText size={14} />}
              Registrar egreso
            </button>
          </div>
          </>)}
          </>)}
        </div>
      )}
    </Modal>
  );
};

export default ConsumableDispatchModal;
