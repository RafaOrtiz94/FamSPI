import React, { useEffect, useState } from "react";
import { FiPackage } from "react-icons/fi";
import { listKitOpenings } from "../../../core/api/productInventoryApi";
import { fmtQty } from "../consumables/UnitEquivalence";

const fmt = fmtQty;
const fmtDay = (value) => (value ? new Date(value).toLocaleDateString("es-EC") : "—");

// Kits abiertos en egresos (salieron unidades desde el codigo del kit). Mientras no se cargue un CSV
// posterior, el ERP aun no refleja la conversion kit -> unidades y las sobrantes se cuentan en SPI.
const KitOpeningsCard = () => {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listKitOpenings()
      .then((data) => { if (!cancelled) setRows(data); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, []);

  if (error) return <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">No se pudieron cargar los kits abiertos. Intenta con Actualizar.</p>;
  if (!rows.length) return null;
  const pending = rows.filter((row) => row.erp_status === "pending");
  const check = rows.filter((row) => row.erp_status === "check");
  return (
    <section className="rounded-3xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><FiPackage size={18} /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold text-slate-900">Kits convertidos a unidades</h3>
          <p className="text-xs text-slate-600">
            {check.length
              ? `${check.length} conversion(es) no aparecen en el ERP: el kit no bajo en la carga siguiente. Revisa la conversion kit → unidades.`
              : pending.length
                ? `${pending.length} conversion(es) se verificaran con la proxima carga del inventario.`
                : "Las conversiones ya se ven en la ultima carga del ERP."}
          </p>
        </div>
      </header>
      <ul className="divide-y divide-slate-100">
        {rows.slice(0, 20).map((row) => (
          <li key={row.id} className="flex flex-col gap-1 px-5 py-3 text-sm sm:flex-row sm:items-center sm:gap-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-slate-900">{row.catalog_name || row.kit_product_code}</p>
              <p className="text-xs text-slate-600">
                {fmtDay(row.opened_at)} · egreso {row.egreso_number || "—"} · {row.opened_by_name || "—"} · <span className="font-mono">{row.kit_product_code}{row.unit_product_code ? ` → ${row.unit_product_code}` : ""}</span>
              </p>
            </div>
            <p className="text-xs text-slate-700">
              {row.source === "silver"
                ? <>{fmt(row.kits_opened)} kit(s) abiertos en Silver{row.units_left != null ? <> → <strong>{fmt(row.units_left)}</strong> sueltas ({fmt(row.units_per_kit)} por kit)</> : " (sin equivalencia de sueltas aún)"}</>
                : <>{row.kits_opened} kit(s) convertidos ({fmt(row.units_per_kit)} c/u) · salieron {fmt(row.units_used)} · quedaron <strong>{fmt(row.units_left)}</strong> sueltas</>}
            </p>
            <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-semibold ${{ pending: "bg-amber-50 text-amber-700", check: "bg-rose-50 text-rose-700", reflected: "bg-emerald-50 text-emerald-700" }[row.erp_status] || "bg-slate-100 text-slate-600"}`}>
              {{ pending: "Por verificar", check: "Revisar en ERP", reflected: "Reflejado en ERP" }[row.erp_status] || "—"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default KitOpeningsCard;
