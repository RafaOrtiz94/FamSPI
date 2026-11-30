import React, { useCallback, useEffect, useState } from "react";
import { FiAlertCircle, FiCheckCircle, FiClock, FiRefreshCw, FiUserPlus } from "react-icons/fi";
import { EmptyIllustrated, SectionCard } from "../../../core/ui/components/PageKit";
import { getMyClientRequests } from "../../../core/api/requestsApi";

/*
 * Mis solicitudes de cliente nuevo (skill diseno-ui-spi). Quien solicita (comercial, jefe comercial,
 * ACP...) solo ve el estado de lo que pidió: aprobar o rechazar es de Backoffice comercial.
 */

const STATUS = {
  pending_consent: { label: "Esperando consentimiento del cliente", tone: "bg-amber-50 text-amber-700", icon: FiClock },
  pending_approval: { label: "En revisión de Backoffice", tone: "bg-sky-50 text-sky-700", icon: FiClock },
  approved: { label: "Aprobado", tone: "bg-emerald-50 text-emerald-700", icon: FiCheckCircle },
  rejected: { label: "Rechazado", tone: "bg-rose-50 text-rose-700", icon: FiAlertCircle },
};

const dateLabel = (v) => (v ? new Date(v).toLocaleDateString("es-EC", { day: "2-digit", month: "short" }) : "");

export default function MyNewClientRequestsCard({ index = 2, onNew }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const data = await getMyClientRequests({ pageSize: 8 });
      setRows(Array.isArray(data?.rows) ? data.rows : []);
    } catch {
      setError(true);
      setRows([]);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const pending = (rows || []).filter((r) => r.status === "pending_approval" || r.status === "pending_consent").length;

  return (
    <SectionCard
      index={index}
      icon={FiUserPlus}
      tone="bg-indigo-50 text-indigo-600"
      title="Mis solicitudes de cliente nuevo"
      subtitle={pending ? `${pending} en revisión. Backoffice comercial las aprueba o rechaza.` : "Backoffice comercial aprueba o rechaza cada solicitud."}
      actions={(
        <button type="button" onClick={load} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50" title="Actualizar">
          <FiRefreshCw size={13} />
        </button>
      )}
    >
      <div className="p-2 sm:p-3">
        {rows === null ? (
          <div className="space-y-2 p-2">{[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded-2xl bg-slate-100" />)}</div>
        ) : error ? (
          <p className="m-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">No se pudieron cargar tus solicitudes. Intenta con el botón de actualizar.</p>
        ) : !rows.length ? (
          <EmptyIllustrated
            icon={FiUserPlus}
            tone="sky"
            title="Aún no has pedido clientes nuevos"
            description="Si un cliente no aparece en la cartera, solicita su registro y Backoffice lo revisará."
            action={onNew ? <button type="button" onClick={onNew} className="rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 active:scale-[0.97]">Solicitar cliente nuevo</button> : null}
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => {
              const meta = STATUS[r.status] || { label: r.status, tone: "bg-slate-100 text-slate-600", icon: FiClock };
              const Icon = meta.icon;
              return (
                <li key={r.id} className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-800">{r.commercial_name || "Cliente sin nombre"}</p>
                    <p className="text-[11px] text-slate-500">{r.ruc_cedula || "Sin RUC"} · pedido el {dateLabel(r.created_at)}</p>
                    {r.status === "rejected" && r.rejection_reason && (
                      <p className="mt-0.5 text-[11px] text-rose-700">Motivo: {r.rejection_reason}</p>
                    )}
                  </div>
                  <span className={`inline-flex shrink-0 items-center gap-1 self-start rounded-full px-2 py-0.5 text-[11px] font-semibold sm:self-center ${meta.tone}`}>
                    <Icon size={12} /> {meta.label}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SectionCard>
  );
}
