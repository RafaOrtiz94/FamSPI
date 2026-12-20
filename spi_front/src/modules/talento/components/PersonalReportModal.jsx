import React, { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { FiDownload } from "react-icons/fi";

import Modal from "../../../core/ui/components/Modal";
import { listCollaborators } from "../../../core/api/collaboratorsApi";

const COLUMNS = [
  { key: "nombre", label: "Nombres y Apellidos" },
  { key: "cedula", label: "Numero de cedula" },
  { key: "cargo", label: "Cargo" },
  { key: "area", label: "Area" },
  { key: "fecha_ingreso_iess", label: "Fecha de ingreso al IESS" },
];

const toRow = (c) => {
  const personal = c.profile?.personal || {};
  const laboral = c.profile?.laboral || {};
  const nombre = [personal.nombres, personal.apellidos].filter(Boolean).join(" ").trim();
  return {
    id: c.id,
    isExternal: /(^|_)ext($|_)/i.test(String(c.role || "")),
    nombre: nombre || c.fullname || "",
    cedula: personal.cedula || "",
    cargo: laboral.cargo || "",
    area: laboral.area || c.department_name || "",
    fecha_ingreso_iess: String(laboral.fecha_ingreso_iess || "").slice(0, 10),
  };
};

const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

export default function PersonalReportModal({ isOpen, onClose }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("active");
  const [search, setSearch] = useState("");
  const [hideExternal, setHideExternal] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    listCollaborators({ employment_status: status, pageSize: 5000 })
      .then((res) => setRows((res?.data || []).map(toRow)))
      .catch(() => toast.error("No se pudo cargar el reporte de personal"))
      .finally(() => setLoading(false));
  }, [isOpen, status]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!hideExternal || !r.isExternal) &&
        (!q || COLUMNS.some(({ key }) => String(r[key]).toLowerCase().includes(q)))
    );
  }, [rows, search, hideExternal]);

  const downloadCsv = () => {
    const lines = [
      COLUMNS.map((c) => csvCell(c.label)).join(";"),
      ...filtered.map((r) => COLUMNS.map((c) => csvCell(r[c.key])).join(";")),
    ];
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `reporte_personal_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadPdf = async () => {
    const [{ jsPDF }, { default: autoTable }] = await Promise.all([
      import("jspdf"),
      import("jspdf-autotable"),
    ]);
    const today = new Date().toISOString().slice(0, 10);
    const statusLabel = { active: "Activos", passive: "Pasivos", all: "Todos" }[status];
    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(14);
    doc.text("Reporte de personal", 14, 15);
    doc.setFontSize(9);
    doc.text(
      `${statusLabel}${hideExternal ? " · sin externos" : ""} · ${filtered.length} colaboradores · ${today}`,
      14,
      21
    );
    autoTable(doc, {
      startY: 26,
      head: [COLUMNS.map((c) => c.label)],
      body: filtered.map((r) => COLUMNS.map((c) => r[c.key] || "—")),
      styles: { fontSize: 8 },
      headStyles: { fillColor: [15, 23, 42] },
    });
    doc.save(`reporte_personal_${today}.pdf`);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Reporte de personal" maxWidth="max-w-5xl">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="active">Activos</option>
          <option value="passive">Pasivos</option>
          <option value="all">Todos</option>
        </select>
        <label className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={hideExternal}
            onChange={(e) => setHideExternal(e.target.checked)}
          />
          Excluir externos
        </label>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar..."
          className="min-w-[200px] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
        />
        <button
          type="button"
          onClick={downloadCsv}
          disabled={loading || filtered.length === 0}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
        >
          <FiDownload size={13} /> Descargar Excel (CSV)
        </button>
        <button
          type="button"
          onClick={downloadPdf}
          disabled={loading || filtered.length === 0}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50"
        >
          <FiDownload size={13} /> Descargar PDF
        </button>
      </div>

      <p className="mb-2 text-xs text-slate-500">{loading ? "Cargando..." : `${filtered.length} colaboradores`}</p>

      <div className="max-h-[60vh] overflow-auto rounded-xl border border-slate-200">
        <table className="min-w-full text-sm">
          <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase text-slate-500">
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.key} className="px-3 py-2 font-semibold">{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id} className="border-t border-slate-100">
                {COLUMNS.map((c) => (
                  <td key={c.key} className="px-3 py-2 text-slate-700">{r[c.key] || "—"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
