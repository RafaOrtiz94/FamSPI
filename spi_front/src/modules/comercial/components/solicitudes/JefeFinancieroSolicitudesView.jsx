import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiCheckCircle, FiClock, FiCreditCard, FiEye, FiRefreshCw, FiXCircle } from "react-icons/fi";
import { getRequestById, getRequests } from "../../../../core/api/requestsApi";
import { getDocumentsByRequest } from "../../../../core/api/documentsApi";
import { getFilesByRequest } from "../../../../core/api/filesApi";
import { useUI } from "../../../../core/ui/UIContext";
import { EmptyIllustrated, HeroButton, KpiTile, PageHero, SectionCard } from "../../../../core/ui/components/PageKit";
import RequestDetailModal from "../RequestDetailModal";
import { formatDate } from "../../config/requestConfig";
import { creditStatus, getClientLabel, getSuggestedAmount } from "./creditUtils";

const CREDIT_TYPE = "F.VE-02";

const STATUS_META = {
  pending: { label: "Por decidir", tone: "bg-amber-50 text-amber-700", icon: FiClock },
  approved: { label: "Aprobada", tone: "bg-emerald-50 text-emerald-700", icon: FiCheckCircle },
  rejected: { label: "Rechazada", tone: "bg-rose-50 text-rose-700", icon: FiXCircle },
  cancelled: { label: "Anulada", tone: "bg-slate-100 text-slate-600", icon: FiXCircle },
};

const JefeFinancieroSolicitudesView = ({ onStatsChange }) => {
  const { showToast } = useUI();
  const [loading, setLoading] = useState(true);
  const [requests, setRequests] = useState([]);
  const [loadError, setLoadError] = useState(false);
  const [filter, setFilter] = useState("pending");
  const [detail, setDetail] = useState({ open: false, loading: false, data: null, error: null });

  const loadCreditRequests = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const result = await getRequests({ type: CREDIT_TYPE, pageSize: 200 });
      setRequests(result.rows || []);
    } catch (error) {
      console.error("Error cargando solicitudes de credito:", error);
      setLoadError(true);
      showToast("No se pudieron cargar las solicitudes de credito", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadCreditRequests();
  }, [loadCreditRequests]);

  const stats = useMemo(() => {
    const count = (key) => requests.filter((r) => creditStatus(r) === key).length;
    return { total: requests.length, approved: count("approved"), rejected: count("rejected"), pending: count("pending") };
  }, [requests]);

  useEffect(() => {
    onStatsChange?.(stats);
  }, [onStatsChange, stats]);

  const handleViewRequest = async (request) => {
    setDetail({ open: true, loading: true, data: null, error: null });
    try {
      const requestData = await getRequestById(request.id);
      const normalizedRequest = requestData?.request || requestData || {};
      let payload = normalizedRequest.payload;
      if (typeof payload === "string") {
        try {
          payload = JSON.parse(payload);
        } catch {
          payload = {};
        }
      }
      const [documents, files] = await Promise.all([
        getDocumentsByRequest(request.id).catch(() => []),
        getFilesByRequest(request.id).catch(() => []),
      ]);
      setDetail({
        open: true,
        loading: false,
        data: { request: { ...normalizedRequest, payload: payload || {} }, documents, files },
        error: null,
      });
    } catch (error) {
      console.error("No se pudo cargar el detalle de credito:", error);
      setDetail({ open: true, loading: false, data: null, error: "No se pudo cargar el detalle de la solicitud" });
    }
  };

  const reloadCurrentRequestDetail = async () => {
    const current = detail.data?.request;
    if (!current?.id) return;
    await handleViewRequest(current);
    await loadCreditRequests();
  };

  const rows = filter === "all" ? requests : requests.filter((r) => creditStatus(r) === filter);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHero
        eyebrow="Finanzas · Crédito"
        title="Solicitudes de crédito"
        subtitle="Revisa los documentos de cada cliente y decide el cupo y el plazo."
        icon={FiCreditCard}
        accents={[FiCheckCircle, FiClock, FiEye]}
        chips={[!loading && stats.pending ? { icon: FiClock, label: `${stats.pending} por decidir` } : null]}
        actions={<HeroButton icon={FiRefreshCw} onClick={loadCreditRequests} disabled={loading}>{loading ? "Actualizando…" : "Actualizar"}</HeroButton>}
      />

      {loadError ? (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          No se pudieron cargar las solicitudes de crédito. Intenta con Actualizar.
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile index={0} icon={FiClock} tone="bg-blue-50 text-blue-600" label="Te toca" value={stats.pending} hint="Por decidir" active={filter === "pending"} onClick={() => setFilter("pending")} />
        <KpiTile index={1} icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" label="Aprobadas" value={stats.approved} active={filter === "approved"} onClick={() => setFilter("approved")} />
        <KpiTile index={2} icon={FiXCircle} tone="bg-rose-50 text-rose-600" label="Rechazadas" value={stats.rejected} active={filter === "rejected"} onClick={() => setFilter("rejected")} />
        <KpiTile index={3} icon={FiCreditCard} tone="bg-sky-50 text-sky-600" label="Todas" value={stats.total} active={filter === "all"} onClick={() => setFilter("all")} />
      </div>

      <SectionCard index={2} icon={FiCreditCard} tone="bg-sky-50 text-sky-600" title="Bandeja de crédito" subtitle="Toca una solicitud para ver el detalle y decidir">
        {loading ? (
          <div className="space-y-2 p-4" aria-busy="true">
            {[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100" />)}
          </div>
        ) : !rows.length && !loadError ? (
          <EmptyIllustrated
            icon={FiCreditCard}
            tone={filter === "pending" ? "emerald" : "slate"}
            title={filter === "pending" ? "No hay créditos por decidir" : "No hay solicitudes en este filtro"}
            description="Cuando un asesor pida un cupo de crédito, aparecerá aquí."
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((request) => {
              const meta = STATUS_META[creditStatus(request)];
              return (
                <li key={request.id}>
                  <button type="button" onClick={() => handleViewRequest(request)} className="flex w-full flex-col gap-2 px-4 py-3 text-left transition hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-800">{getClientLabel(request)}</span>
                      <span className="block text-xs text-slate-600">Solicitud #{request.id} · {formatDate(request.created_at)} · cupo sugerido {getSuggestedAmount(request)}</span>
                    </span>
                    <span className={`inline-flex shrink-0 items-center gap-1 self-start rounded-full px-2.5 py-1 text-xs font-semibold sm:self-center ${meta.tone}`}>
                      <meta.icon size={12} aria-hidden="true" /> {meta.label}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      <RequestDetailModal
        detail={detail}
        onProcessed={reloadCurrentRequestDetail}
        onClose={() => setDetail({ open: false, loading: false, data: null, error: null })}
      />
    </div>
  );
};

export default JefeFinancieroSolicitudesView;
