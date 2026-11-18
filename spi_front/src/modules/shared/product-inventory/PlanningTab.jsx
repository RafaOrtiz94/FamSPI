import React, { useEffect, useState } from "react";
import { FiLoader } from "react-icons/fi";
import { getProductInventoryPlanning } from "../../../core/api/productInventoryApi";

const fmt = (value) => Number(value || 0).toLocaleString("es-EC", { maximumFractionDigits: 2 });
const fmtDay = (value) => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString("es-EC") : "—");

const COVERAGE = {
  quiebre: { label: "Quiebre", chip: "bg-red-100 text-red-700" },
  critico: { label: "< 30 dias", chip: "bg-red-50 text-red-700" },
  bajo: { label: "< 60 dias", chip: "bg-amber-100 text-amber-800" },
};
const RECON = {
  cuadra: { label: "Cuadra", chip: "bg-emerald-100 text-emerald-800" },
  erp_no_desconto: { label: "ERP no desconto lo despachado", chip: "bg-red-100 text-red-700" },
  erp_bajo_mas: { label: "ERP bajo mas que los egresos SPI", chip: "bg-amber-100 text-amber-800" },
};

const Table = ({ headers, children }) => (
  <div className="mt-3 overflow-x-auto rounded-2xl border border-soft-border">
    <table className="min-w-full text-sm">
      <thead className="bg-paper-white text-left text-warm-ash">
        <tr>{headers.map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr>
      </thead>
      <tbody className="divide-y divide-soft-border">{children}</tbody>
    </table>
  </div>
);

const Section = ({ title, hint, count, children }) => (
  <section className="rounded-2xl border border-soft-border bg-white p-5 shadow-ambient">
    <h3 className="text-base font-semibold text-ink-slate">{title} <span className="text-sm font-normal text-warm-ash">({count})</span></h3>
    <p className="mt-1 text-xs text-warm-ash">{hint}</p>
    {count ? children : <p className="mt-3 text-sm text-operative-green">Sin novedades.</p>}
  </section>
);

/** Cobertura, lotes que venceran sin consumirse y conciliacion SPI vs ERP (empaques del ERP). */
const PlanningTab = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    getProductInventoryPlanning().then(setData).catch((e) => setError(e?.response?.data?.message || "No se pudo cargar la planificacion"));
  }, []);

  if (error) return <p className="text-sm text-alert-red">{error}</p>;
  if (!data) return <FiLoader className="animate-spin text-warm-ash" />;
  const recon = data.reconciliation;

  return (
    <div className="space-y-5">
      <Section
        title="Dias de cobertura"
        hint="Existencia menos pendientes de expedientes, dividida por la demanda diaria (mayor entre lo despachado los ultimos 90 dias y el plan de los expedientes: maximo / 12)."
        count={data.coverage.length}
      >
        <Table headers={["Producto", "Codigo ERP", "Existencia", "Pendiente exped.", "Demanda / mes", "Cobertura", "Estado"]}>
          {data.coverage.map((row) => (
            <tr key={row.catalog_id}>
              <td className="px-3 py-2">{row.name || row.catalog_name}</td>
              <td className="px-3 py-2 font-mono text-xs">{row.codes || "No figura en el ERP"}</td>
              <td className="px-3 py-2 text-right font-mono">{fmt(row.stock)}</td>
              <td className="px-3 py-2 text-right font-mono">{fmt(row.pending_packages)}</td>
              <td className="px-3 py-2 text-right font-mono">{fmt(row.monthly_demand)}</td>
              <td className="px-3 py-2 text-right font-mono">{row.coverage_days ?? "—"} d</td>
              <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${COVERAGE[row.status]?.chip}`}>{COVERAGE[row.status]?.label}</span></td>
            </tr>
          ))}
        </Table>
      </Section>

      <Section
        title="Lotes que venceran antes de consumirse"
        hint="Saliendo por FEFO (primero los pendientes y luego la demanda diaria), parte del lote no alcanzaria a despacharse antes de vencer (proximos 12 meses)."
        count={data.expiry_risk.length}
      >
        <Table headers={["Producto", "Lote", "Vence", "Existencia lote", "En riesgo", "Demanda / mes"]}>
          {data.expiry_risk.map((row) => (
            <tr key={`${row.catalog_id}-${row.lot}`}>
              <td className="px-3 py-2">{row.name}</td>
              <td className="px-3 py-2 font-mono">{row.lot}</td>
              <td className="px-3 py-2">{fmtDay(row.expires_at)} <span className="text-xs text-warm-ash">({row.days_left} d)</span></td>
              <td className="px-3 py-2 text-right font-mono">{fmt(row.stock)}</td>
              <td className="px-3 py-2 text-right font-mono font-semibold text-alert-red">{fmt(row.at_risk)}</td>
              <td className="px-3 py-2 text-right font-mono">{fmt(row.monthly_demand)}</td>
            </tr>
          ))}
        </Table>
      </Section>

      {recon ? (
        <Section
          title="Conciliacion egresos SPI vs ERP"
          hint={`Entre la carga del ${new Date(recon.from).toLocaleString("es-EC")} y la del ${new Date(recon.to).toLocaleString("es-EC")}: lo despachado en SPI frente a cuanto bajo la existencia del ERP. Un ingreso de compra tambien explica diferencias.`}
          count={recon.items.length}
        >
          <Table headers={["Producto", "Egresos SPI", "Despachado SPI", "Bajo en ERP", "Diferencia", "Estado"]}>
            {recon.items.map((row) => (
              <tr key={row.catalog_id}>
                <td className="px-3 py-2">{row.name} <span className="block font-mono text-xs text-warm-ash">{row.codes || "sin codigo ERP"}</span></td>
                <td className="px-3 py-2 font-mono text-xs">{row.egresos || "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{fmt(row.spi_packages)}</td>
                <td className="px-3 py-2 text-right font-mono">{fmt(row.erp_drop)}</td>
                <td className="px-3 py-2 text-right font-mono">{fmt(row.difference)}</td>
                <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${RECON[row.status]?.chip}`}>{RECON[row.status]?.label}</span></td>
              </tr>
            ))}
          </Table>
        </Section>
      ) : (
        <p className="text-sm text-warm-ash">La conciliacion necesita al menos dos cargas del ERP.</p>
      )}
    </div>
  );
};

export default PlanningTab;
