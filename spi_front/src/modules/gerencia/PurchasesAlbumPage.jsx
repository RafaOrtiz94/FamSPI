import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiArrowRight, FiCheckCircle, FiClipboard, FiClock, FiExternalLink, FiFileText, FiLayers,
  FiPackage, FiPenTool, FiRefreshCw, FiSearch, FiShoppingCart, FiTruck, FiX, FiXCircle,
} from "react-icons/fi";
import { DashboardLayout } from "../../core/ui/layouts/DashboardLayout";
import Modal from "../../core/ui/components/Modal";
import { AnimatedTabs, EmptyIllustrated, HeroButton, KpiTile, PageHero, SectionCard, fadeUp } from "../../core/ui/components/PageKit";
import { useUI } from "../../core/ui/useUI";
import { listPrivatePurchases, registerPrivatePurchaseManagerContractDecision } from "../../core/api/privatePurchasesApi";
import { listEquipmentPurchases } from "../../core/api/equipmentPurchasesApi";
import { getGerenciaHome } from "../../core/api/dashboardApi";
import { subscribeToPurchaseUpdates } from "../../core/services/purchaseEvents";
import { subscribeToPrivatePurchaseUpdates } from "../../core/services/privatePurchaseEvents";
import { getPurchaseStatusLabel } from "../shared/purchases-workspace/purchaseStatusLabels";

/*
 * Contratos y compras de Gerencia General (skill diseno-ui-spi, esqueleto B).
 * Lo que gerencia decide aquí: aprobar/rechazar contratos de compra privada (gerencia-decision)
 * y ver qué proformas esperan su firma. El resto es el álbum de compras, que abre el expediente.
 * Antes la página subía el "contrato firmado por gerencia" a submit-contract (endpoint del
 * borrador del backoffice), que en el flujo actual siempre falla, y no permitía aprobar.
 */

const OFFER_KIND_LABELS = {
  venta: "Venta directa",
  alquiler: "Alquiler",
  alquiler_transferencia_dominio: "Alquiler con transferencia de dominio",
  alquiler_con_transferencia_de_dominio: "Alquiler con transferencia de dominio",
  prestamo: "Alquiler",
  comodato: "Comodato",
};
const offerKindLabel = (value) => OFFER_KIND_LABELS[String(value || "").toLowerCase()] || "Venta directa";

const PRIVATE_DONE = new Set(["delivered_signed", "completed"]);
const PRIVATE_CLOSED = new Set(["rejected", "cancelled"]);
const PUBLIC_DONE = new Set(["delivered_signed", "completed"]);
const PUBLIC_CLOSED = new Set(["rejected", "cancelled", "no_stock"]);

const driveLink = (fileId) => (fileId ? `https://drive.google.com/file/d/${fileId}/view` : null);
const privatePath = (id) => `/dashboard/purchases/workspace?tab=private&requestId=${id}&requestType=private`;
const publicPath = (id) => `/dashboard/purchases/workspace?tab=public&requestId=${id}&requestType=public`;

const clientName = (item) => {
  const s = item?.client_snapshot || {};
  return item?.client_name || s.commercial_name || s.legal_person_business_name || s.name || "Cliente";
};
const dateLabel = (value) => {
  if (!value) return "Sin fecha";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "Sin fecha" : d.toLocaleDateString("es-EC", { day: "2-digit", month: "short", year: "numeric" });
};
const daysSince = (value) => {
  if (!value) return null;
  const diff = Date.now() - new Date(value).getTime();
  return Number.isNaN(diff) ? null : Math.max(0, Math.floor(diff / 86400000));
};

const upsert = (list, request) => {
  const next = Array.isArray(list) ? [...list] : [];
  const idx = next.findIndex((item) => item.id === request.id);
  if (idx >= 0) next[idx] = request; else next.unshift(request);
  return next;
};

const DocLink = ({ href, label }) => (href ? (
  <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-sky-200 hover:text-blue-700">
    <FiFileText size={12} /> {label} <FiExternalLink size={11} />
  </a>
) : null);

function Milestones({ steps }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {steps.map((step) => (
        <span key={step.label} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${step.done ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
          {step.done ? <FiCheckCircle size={10} /> : <FiClock size={10} />} {step.label}
        </span>
      ))}
    </div>
  );
}

export default function PurchasesAlbumPage() {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const { showToast } = useUI();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [privatePurchases, setPrivatePurchases] = useState([]);
  const [publicPurchases, setPublicPurchases] = useState([]);
  const [proformas, setProformas] = useState({ count: 0, items: [] });
  const [view, setView] = useState("contracts");
  const [kind, setKind] = useState("all");
  const [search, setSearch] = useState("");
  const [deciding, setDeciding] = useState(null); // { purchase, decision }
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [privateData, publicData, home] = await Promise.all([
        listPrivatePurchases(),
        listEquipmentPurchases(),
        getGerenciaHome({ items: 50 }).catch(() => null),
      ]);
      setPrivatePurchases((privateData || []).filter(Boolean));
      setPublicPurchases((publicData || []).filter(Boolean));
      const proformaAction = (home?.actions || []).find((a) => a.key === "proformas");
      setProformas(proformaAction || { count: 0, items: [] });
    } catch {
      setError("No se pudieron cargar las compras. Intenta con «Actualizar».");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const offPublic = subscribeToPurchaseUpdates(({ request }) => request && setPublicPurchases((prev) => upsert(prev, request)));
    const offPrivate = subscribeToPrivatePurchaseUpdates(({ request }) => request && setPrivatePurchases((prev) => upsert(prev, request)));
    return () => { offPublic?.(); offPrivate?.(); };
  }, []);

  const contracts = useMemo(
    () => privatePurchases
      .filter((p) => p.status === "pending_contract_approval" && !p.manager_contract_decision)
      .sort((a, b) => new Date(a.updated_at) - new Date(b.updated_at)),
    [privatePurchases],
  );

  const album = useMemo(() => {
    const rows = [
      ...privatePurchases.map((p) => ({
        key: `private-${p.id}`, kind: "private", id: p.id, label: clientName(p), status: p.status,
        // Aprobado por gerencia: el status no cambia hasta que ACP sube el contrato firmado.
        statusLabel: p.status === "pending_contract_approval" && p.manager_contract_decision === "approved" ? "Contrato aprobado · ACP sube el firmado" : null,
        subtitle: offerKindLabel(p.offer_kind), updated_at: p.updated_at || p.created_at, created_at: p.created_at,
        done: PRIVATE_DONE.has(p.status), closed: PRIVATE_CLOSED.has(p.status), path: privatePath(p.id),
        steps: [
          { label: "Disponibilidad", done: Boolean(p.provider_response_at) },
          { label: "Oferta firmada", done: Boolean(p.offer_signed_document_id) },
          { label: "Contrato", done: Boolean(p.contract_signed_document_id) },
          { label: "Entrega", done: PRIVATE_DONE.has(p.status) },
        ],
      })),
      ...publicPurchases.map((p) => ({
        key: `public-${p.id}`, kind: "public", id: p.id, label: clientName(p), status: p.status,
        subtitle: "Compra pública", updated_at: p.updated_at || p.created_at, created_at: p.created_at,
        done: PUBLIC_DONE.has(p.status), closed: PUBLIC_CLOSED.has(p.status), path: publicPath(p.id),
        steps: [
          { label: "Disponibilidad", done: Boolean(p.provider_response_at) },
          { label: "Proforma firmada", done: Boolean(p.signed_proforma_uploaded_at) },
          { label: "Contrato", done: Boolean(p.contract_uploaded_at) },
          { label: "Entrega", done: PUBLIC_DONE.has(p.status) },
        ],
      })),
    ];
    return rows.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  }, [privatePurchases, publicPurchases]);

  const activeCount = album.filter((r) => !r.done && !r.closed).length;
  const doneCount = album.filter((r) => r.done).length;

  const visibleAlbum = useMemo(() => {
    const q = search.trim().toLowerCase();
    return album
      .filter((r) => (view === "active" ? !r.done && !r.closed : view === "done" ? r.done : true))
      .filter((r) => kind === "all" || r.kind === kind)
      .filter((r) => !q || r.label.toLowerCase().includes(q));
  }, [album, view, kind, search]);

  const openDecision = (purchase, decision) => { setDeciding({ purchase, decision }); setReason(""); };

  const confirmDecision = async () => {
    if (!deciding) return;
    if (deciding.decision === "rejected" && !reason.trim()) return;
    setSaving(true);
    try {
      await registerPrivatePurchaseManagerContractDecision(deciding.purchase.id, { decision: deciding.decision, reason: reason.trim() });
      showToast(deciding.decision === "approved" ? "Contrato aprobado. ACP ya puede subir el firmado." : "Contrato rechazado. Se avisó al equipo.", "success");
      setDeciding(null);
      await load();
    } catch (requestError) {
      showToast(requestError?.response?.data?.message || requestError?.message || "No se pudo registrar la decisión", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <DashboardLayout includeWidgets={false}>
      <div className="flex flex-col gap-5">
        <PageHero
          eyebrow="Gerencia General"
          title="Contratos y compras"
          subtitle="Aprueba los contratos firmados por los clientes, revisa las proformas que esperan tu firma y sigue el avance de cada compra."
          icon={FiLayers}
          accents={[FiPenTool, FiCheckCircle, FiTruck]}
          chips={[
            contracts.length ? { label: `${contracts.length} contrato${contracts.length === 1 ? "" : "s"} por aprobar`, icon: FiFileText } : null,
            proformas.count ? { label: `${proformas.count} proforma${proformas.count === 1 ? "" : "s"} por firmar`, icon: FiPenTool } : null,
          ]}
          actions={<HeroButton icon={FiRefreshCw} onClick={load} disabled={loading}>{loading ? "Actualizando…" : "Actualizar"}</HeroButton>}
        />

        {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KpiTile index={0} icon={FiFileText} tone="bg-blue-50 text-blue-600" label="Contratos por aprobar" value={contracts.length} hint="Te toca decidir" active={view === "contracts"} onClick={() => setView("contracts")} />
          <KpiTile index={1} icon={FiPenTool} tone="bg-indigo-50 text-indigo-600" label="Proformas por firmar" value={proformas.count || 0} hint="Habilitan el contrato" active={view === "proformas"} onClick={() => setView("proformas")} />
          <KpiTile index={2} icon={FiShoppingCart} tone="bg-sky-50 text-sky-600" label="Compras en curso" value={activeCount} hint="Públicas y privadas" active={view === "active"} onClick={() => setView("active")} />
          <KpiTile index={3} icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" label="Entregadas" value={doneCount} hint="Con acta firmada" active={view === "done"} onClick={() => setView("done")} />
        </div>

        {view === "contracts" && (
          <SectionCard index={2} icon={FiFileText} tone="bg-blue-50 text-blue-600" title="Contratos por aprobar" subtitle="Compras privadas con el contrato firmado por el cliente. Lo más antiguo primero.">
            <div className="space-y-3 p-4 sm:p-5">
              {loading && !privatePurchases.length ? (
                [0, 1].map((i) => <div key={i} className="h-32 animate-pulse rounded-2xl bg-slate-100" />)
              ) : !contracts.length ? (
                <EmptyIllustrated icon={FiCheckCircle} accents={[FiFileText]} tone="emerald" title="No hay contratos esperando tu aprobación" description="Cuando un cliente firme un contrato de compra privada, aparecerá aquí para que lo apruebes o lo rechaces." />
              ) : contracts.map((p, i) => (
                <motion.article key={p.id} {...fadeUp(reduce, i)} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-slate-900">{clientName(p)}</h3>
                        <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700">{offerKindLabel(p.offer_kind)}</span>
                        {daysSince(p.updated_at) !== null && (
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${daysSince(p.updated_at) > 3 ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}`}>
                            Esperando {daysSince(p.updated_at) === 0 ? "desde hoy" : `hace ${daysSince(p.updated_at)} días`}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">Solicitado por {p.created_by_email || "—"} · {dateLabel(p.created_at)}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <DocLink href={driveLink(p.contract_client_signed_document_id)} label="Contrato firmado por el cliente" />
                        <DocLink href={driveLink(p.contract_document_id)} label="Contrato borrador" />
                        <DocLink href={driveLink(p.offer_signed_document_id)} label="Oferta firmada" />
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2 lg:flex-col lg:items-stretch">
                      <button type="button" onClick={() => openDecision(p, "approved")} className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97]">
                        <FiCheckCircle size={14} /> Aprobar contrato
                      </button>
                      <button type="button" onClick={() => openDecision(p, "rejected")} className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50">
                        <FiXCircle size={14} /> Rechazar
                      </button>
                      <button type="button" onClick={() => navigate(privatePath(p.id))} className="inline-flex items-center justify-center gap-1 px-2 py-1 text-xs font-semibold text-blue-700 hover:text-blue-800">
                        Ver expediente <FiArrowRight size={12} />
                      </button>
                    </div>
                  </div>
                </motion.article>
              ))}
            </div>
          </SectionCard>
        )}

        {view === "proformas" && (
          <SectionCard index={2} icon={FiPenTool} tone="bg-indigo-50 text-indigo-600" title="Proformas por firmar" subtitle="Fírmalas y súbelas (o entrégalas a ACP) desde la pestaña Disponibilidad del expediente.">
            <div className="space-y-2 p-4 sm:p-5">
              {loading && !proformas.items.length ? (
                [0, 1].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-slate-100" />)
              ) : !proformas.items.length ? (
                <EmptyIllustrated icon={FiCheckCircle} accents={[FiPenTool]} tone="emerald" title="No hay proformas esperando tu firma" description="Cuando Operaciones suba la proforma de un proveedor, aparecerá aquí." />
              ) : proformas.items.map((item, i) => (
                <motion.button key={`${item.hint}-${item.id}`} {...fadeUp(reduce, i)} type="button" onClick={() => navigate(item.path)} className="group flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left transition hover:border-sky-200 hover:bg-sky-50">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><FiPenTool size={17} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-900">{item.label}</span>
                    <span className="block text-xs text-slate-500">{item.hint}{item.since ? ` · esperando ${daysSince(item.since) === 0 ? "desde hoy" : `hace ${daysSince(item.since)} días`}` : ""}</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-blue-700">Abrir expediente <FiArrowRight size={12} className="transition group-hover:translate-x-0.5" /></span>
                </motion.button>
              ))}
            </div>
          </SectionCard>
        )}

        {(view === "active" || view === "done") && (
          <SectionCard index={2} icon={view === "done" ? FiCheckCircle : FiShoppingCart} tone={view === "done" ? "bg-emerald-50 text-emerald-600" : "bg-sky-50 text-sky-600"} title={view === "done" ? "Compras entregadas" : "Compras en curso"} subtitle={`${visibleAlbum.length} expediente${visibleAlbum.length === 1 ? "" : "s"}`}>
            <div className="space-y-3 border-b border-slate-100 p-4 sm:flex sm:items-center sm:gap-3 sm:space-y-0">
              <div className="sm:w-[26rem]">
                <AnimatedTabs
                  layoutId="gerencia-album-kind"
                  active={kind}
                  onChange={setKind}
                  tabs={[
                    { key: "all", label: "Todas" },
                    { key: "private", label: "Privadas", icon: FiPackage },
                    { key: "public", label: "Públicas", icon: FiClipboard },
                  ]}
                />
              </div>
              <div className="relative flex-1">
                <FiSearch className="absolute left-3 top-3 text-slate-400" size={15} aria-hidden="true" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por cliente" aria-label="Buscar por cliente" className="min-h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm placeholder:text-slate-400 focus:border-sky-300 focus:outline-none focus:ring-2 focus:ring-sky-100" />
              </div>
            </div>
            <div className="p-4 sm:p-5">
              {loading && !album.length ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-40 animate-pulse rounded-2xl bg-slate-100" />)}</div>
              ) : !visibleAlbum.length ? (
                <EmptyIllustrated icon={FiShoppingCart} tone="slate" title={search ? "Sin resultados" : "No hay compras aquí"} description={search ? "Prueba con otro nombre de cliente." : undefined} />
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {visibleAlbum.map((row, i) => (
                    <motion.button
                      key={row.key}
                      {...fadeUp(reduce, Math.min(i, 8))}
                      whileHover={reduce ? undefined : { y: -2 }}
                      type="button"
                      onClick={() => navigate(row.path)}
                      className="flex min-w-0 flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition-shadow hover:shadow-md hover:shadow-sky-100"
                    >
                      <div className="flex items-start gap-3">
                        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${row.done ? "bg-emerald-50 text-emerald-600" : "bg-sky-50 text-sky-600"}`}>
                          {row.kind === "private" ? <FiPackage size={17} /> : <FiClipboard size={17} />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-slate-900">{row.label}</p>
                          <p className="truncate text-xs text-slate-500">{row.subtitle}</p>
                        </div>
                      </div>
                      <span className={`self-start rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${row.done ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-700"}`}>{row.statusLabel || getPurchaseStatusLabel(row.status)}</span>
                      <Milestones steps={row.steps} />
                      <p className="text-[11px] text-slate-500">Último movimiento: {dateLabel(row.updated_at)}</p>
                    </motion.button>
                  ))}
                </div>
              )}
            </div>
          </SectionCard>
        )}
      </div>

      <Modal
        open={Boolean(deciding)}
        onClose={() => !saving && setDeciding(null)}
        title={deciding?.decision === "approved" ? "Aprobar contrato" : "Rechazar contrato"}
        maxWidth="max-w-lg"
      >
        {deciding && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              {deciding.decision === "approved"
                ? <>Vas a aprobar el contrato de <strong>{clientName(deciding.purchase)}</strong>. Después, ACP sube el contrato firmado y el expediente pasa a entregas.</>
                : <>Vas a rechazar el contrato de <strong>{clientName(deciding.purchase)}</strong>. El equipo comercial lo corrige y lo vuelve a enviar.</>}
            </p>
            <div className="flex flex-wrap gap-2">
              <DocLink href={driveLink(deciding.purchase.contract_client_signed_document_id)} label="Contrato firmado por el cliente" />
            </div>
            <label className="block text-xs font-semibold text-slate-600">
              {deciding.decision === "approved" ? "Comentario (opcional)" : "Motivo del rechazo (obligatorio)"}
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                placeholder={deciding.decision === "approved" ? "Algo que el equipo deba saber…" : "Qué debe corregirse en el contrato…"}
                className="mt-1 w-full resize-none rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-sky-300 focus:outline-none focus:ring-2 focus:ring-sky-100"
              />
            </label>
            {deciding.decision === "rejected" && !reason.trim() && <p className="text-xs text-rose-600">Escribe el motivo para poder rechazar.</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeciding(null)} disabled={saving} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                <FiX size={14} /> Cancelar
              </button>
              <button
                type="button"
                onClick={confirmDecision}
                disabled={saving || (deciding.decision === "rejected" && !reason.trim())}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white transition disabled:opacity-50 ${deciding.decision === "approved" ? "bg-blue-600 hover:bg-blue-700" : "bg-rose-600 hover:bg-rose-700"}`}
              >
                {deciding.decision === "approved" ? <FiCheckCircle size={14} /> : <FiXCircle size={14} />}
                {saving ? "Registrando…" : deciding.decision === "approved" ? "Aprobar contrato" : "Rechazar contrato"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </DashboardLayout>
  );
}
