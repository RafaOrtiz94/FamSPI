import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiBriefcase, FiCheckCircle, FiClock, FiExternalLink, FiInbox, FiLink, FiMail, FiRefreshCw,
  FiSearch, FiShield, FiShoppingCart, FiTrash2, FiUser, FiZap,
} from "react-icons/fi";
import toast from "react-hot-toast";
import {
  getGmailContextClientSuggestions,
  getGmailContextProcessCandidates,
  discardGmailContextCommunication,
  linkGmailContextCommunication,
  listGmailContextCommunications,
  searchGmailContextClients,
  searchGmailContextProcesses,
} from "../../api/gmailContextApi";
import PurchaseTypeSelector from "../../../shared/purchases/PurchaseTypeSelector";
import NewPurchaseRequestModal from "../../../shared/purchases/NewPurchaseRequestModal";
import { PURCHASE_FAMILY, PURCHASE_START_MODE } from "../../../shared/purchases/purchaseTypes";
import { usePreflowPurchaseStart } from "../../../shared/purchases/usePreflowPurchaseStart";
import { getPurchaseStatusLabel } from "../../../modules/shared/purchases-workspace/purchaseStatusLabels";
import { AnimatedTabs, EmptyIllustrated, HeroButton, KpiTile, PageHero, SectionCard, fadeUp } from "../components/PageKit";
import ConfirmDialog from "../components/ConfirmDialog";
import { useUI } from "../useUI";

/*
 * Correos de Gmail: clasifica los correos registrados desde Gmail vinculándolos a su proceso
 * (Business Case, compra pública o privada). Al vincular, el correo queda como mensaje entrante
 * en el chat del proceso (append-only, con hash). Skill diseno-ui-spi, esqueleto B + detalle.
 */

const PROCESS_TYPES = [
  { key: "business_case", label: "Business Case", icon: FiBriefcase },
  { key: "public_purchase", label: "Compra pública", icon: FiShoppingCart },
  { key: "private_purchase", label: "Compra privada", icon: FiShoppingCart },
];
const ENTITY_TYPE_LABELS = Object.fromEntries(PROCESS_TYPES.map((t) => [t.key, t.label]));

const STATUS_VIEW = {
  pending_link: { label: "Por clasificar", badge: "bg-amber-50 text-amber-700", chip: "bg-amber-50 text-amber-600", icon: FiClock },
  linked: { label: "Vinculado", badge: "bg-emerald-50 text-emerald-700", chip: "bg-emerald-50 text-emerald-600", icon: FiLink },
  discarded: { label: "Descartado", badge: "bg-slate-100 text-slate-600", chip: "bg-slate-100 text-slate-500", icon: FiTrash2 },
  new_client_requested: { label: "Cliente nuevo solicitado", badge: "bg-sky-50 text-sky-700", chip: "bg-sky-50 text-sky-600", icon: FiUser },
};

const LIST_TITLES = { pending_link: "Por clasificar", linked: "Vinculados", discarded: "Descartados" };

const dateTime = (value, withTime = false) => {
  if (!value) return "Sin fecha";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Sin fecha";
  return parsed.toLocaleString("es-EC", withTime
    ? { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }
    : { day: "2-digit", month: "short", year: "numeric" });
};

const processPath = (entityType, entityId) => {
  if (entityType === "business_case") return `/dashboard/business-case/workspace/${entityId}`;
  const kind = entityType === "public_purchase" ? "public" : "private";
  return `/dashboard/purchases/workspace?tab=${kind}&requestId=${encodeURIComponent(entityId)}&requestType=${kind}`;
};

const StepTitle = ({ number, title, hint, done }) => (
  <div className="flex items-start gap-3">
    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm font-semibold ${done ? "bg-emerald-50 text-emerald-600" : "bg-blue-600 text-white"}`}>
      {done ? <FiCheckCircle size={15} /> : number}
    </span>
    <div className="min-w-0">
      <p className="text-sm font-semibold text-slate-900">{title}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  </div>
);

const inputClass = "min-h-10 w-full rounded-xl border border-slate-200 bg-white pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-sky-300 focus:outline-none focus:ring-2 focus:ring-sky-100";

export default function GmailContextCommunications({ initialCommunicationId = null }) {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const { showToast, showLoader, hideLoader } = useUI();
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({ pending_link: 0, linked: 0, discarded: 0 });
  const [statusFilter, setStatusFilter] = useState("pending_link");
  const [listQuery, setListQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);
  const [clientQuery, setClientQuery] = useState("");
  const [clientMatches, setClientMatches] = useState([]);
  const [clientSuggestions, setClientSuggestions] = useState([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [clientId, setClientId] = useState(null);
  const [selectedClient, setSelectedClient] = useState(null);
  const [autoDetectedClientId, setAutoDetectedClientId] = useState(null);
  const [processCandidates, setProcessCandidates] = useState([]);
  const [loadingProcessCandidates, setLoadingProcessCandidates] = useState(false);
  const [entityType, setEntityType] = useState("business_case");
  const [processQuery, setProcessQuery] = useState("");
  const [processMatches, setProcessMatches] = useState([]);
  const [selectedProcess, setSelectedProcess] = useState(null);
  const [searchingClients, setSearchingClients] = useState(false);
  const [searchingProcesses, setSearchingProcesses] = useState(false);
  const [saving, setSaving] = useState(false);
  const [discardTarget, setDiscardTarget] = useState(null);
  const [discarding, setDiscarding] = useState(false);
  const [purchaseSelectorOpen, setPurchaseSelectorOpen] = useState(false);
  const [newPurchaseModalOpen, setNewPurchaseModalOpen] = useState(false);
  const [newPurchaseMode, setNewPurchaseMode] = useState("private_direct");
  const [privateOfferKind, setPrivateOfferKind] = useState("venta");
  const { startPreflow } = usePreflowPurchaseStart({ navigate, showToast, showLoader, hideLoader });

  const visibleItems = useMemo(() => {
    const q = listQuery.trim().toLowerCase();
    return items
      .filter((item) => item.status === statusFilter)
      .filter((item) => !q || `${item.subject || ""} ${item.sender_email || ""}`.toLowerCase().includes(q));
  }, [items, statusFilter, listQuery]);

  const isSearchingProcess = processQuery.trim().length >= 2;
  const visibleProcesses = isSearchingProcess ? processMatches : processCandidates;
  const visibleProcessesLoading = isSearchingProcess ? searchingProcesses : loadingProcessCandidates;

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const result = await listGmailContextCommunications({ page_size: 50 });
      const nextItems = result.items || [];
      setItems(nextItems);
      if (result.counts) setCounts(result.counts);
      setSelected((current) => (current ? nextItems.find((item) => item.id === current.id) || null : null));
    } catch (requestError) {
      setError("No se pudieron cargar los correos. Intenta con «Actualizar».");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (clientQuery.trim().length < 2 || clientId) {
      setClientMatches([]);
      return undefined;
    }
    const timer = setTimeout(async () => {
      try {
        setSearchingClients(true);
        setClientMatches(await searchGmailContextClients(clientQuery.trim()));
      } catch {
        toast.error("No se pudieron buscar clientes.");
      } finally {
        setSearchingClients(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [clientQuery, clientId]);

  useEffect(() => {
    setSelectedProcess(null);
    if (processQuery.trim().length < 2) {
      setProcessMatches([]);
      return undefined;
    }
    const timer = setTimeout(async () => {
      try {
        setSearchingProcesses(true);
        setProcessMatches(await searchGmailContextProcesses({ entityType, q: processQuery.trim() }));
      } catch (requestError) {
        toast.error(requestError?.response?.data?.message || "No se pudieron buscar procesos.");
      } finally {
        setSearchingProcesses(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [entityType, processQuery]);

  const selectClient = (client, communicationId = selected?.id, { autoDetected = false } = {}) => {
    const normalizedClient = {
      ...client,
      nombre: client.nombre || client.commercial_name || client.label || "",
      identificador: client.identificador || client.ruc_cedula || "",
    };
    setClientId(normalizedClient.id);
    setSelectedClient(normalizedClient);
    setAutoDetectedClientId(autoDetected ? normalizedClient.id : null);
    setClientQuery(normalizedClient.label || normalizedClient.nombre);
    setClientMatches([]);
    setProcessCandidates([]);
    setSelectedProcess(null);
    if (!communicationId) return;
    setLoadingProcessCandidates(true);
    getGmailContextProcessCandidates(communicationId, normalizedClient.id)
      .then((candidates) => setProcessCandidates(candidates))
      .catch((requestError) => toast.error(requestError?.response?.data?.message || "No se pudieron consultar los procesos del cliente."))
      .finally(() => setLoadingProcessCandidates(false));
  };

  const resetClient = () => {
    setClientId(null);
    setSelectedClient(null);
    setAutoDetectedClientId(null);
    setProcessCandidates([]);
    setProcessQuery("");
    setProcessMatches([]);
    setSelectedProcess(null);
  };

  const selectCommunication = (communication) => {
    setSelected(communication);
    setClientQuery("");
    setClientMatches([]);
    setClientSuggestions([]);
    resetClient();
    if (communication.status !== "pending_link") return;
    setLoadingSuggestions(true);
    getGmailContextClientSuggestions(communication.id)
      .then((suggestions) => {
        setClientSuggestions(suggestions);
        if (suggestions.length === 1) selectClient(suggestions[0], communication.id, { autoDetected: true });
      })
      .catch(() => toast.error("No se pudieron detectar coincidencias de cliente."))
      .finally(() => setLoadingSuggestions(false));
  };

  // Enlace desde Gmail (?communication_id=): abre el correo en su pestaña, sea cual sea su estado.
  useEffect(() => {
    if (!initialCommunicationId || selected?.id === initialCommunicationId) return;
    const communication = items.find((item) => item.id === initialCommunicationId);
    if (communication) {
      setStatusFilter(communication.status);
      selectCommunication(communication);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCommunicationId, items]);

  const linkToProcess = async (process) => {
    if (!selected || !process) return;
    await linkGmailContextCommunication(selected.id, {
      entity_type: process.entity_type,
      entity_id: process.entity_id,
      client_request_id: clientId,
    });
    toast.success("Correo vinculado: ya aparece en el chat del proceso.");
    setSelected(null);
    await load();
  };

  const link = async () => {
    if (!selected || !selectedProcess) return;
    setSaving(true);
    try {
      await linkToProcess(selectedProcess);
    } catch (requestError) {
      toast.error(requestError?.response?.data?.message || "No se pudo vincular el correo.");
    } finally {
      setSaving(false);
    }
  };

  const confirmDiscard = async () => {
    const communication = discardTarget;
    if (!communication) return;
    setDiscarding(true);
    try {
      await discardGmailContextCommunication(communication.id);
      if (selected?.id === communication.id) setSelected(null);
      toast.success("Correo descartado. Queda en la pestaña Descartados para auditoría.");
      setDiscardTarget(null);
      await load();
    } catch (requestError) {
      toast.error(requestError?.response?.data?.message || "No se pudo descartar el correo.");
    } finally {
      setDiscarding(false);
    }
  };

  const handlePurchaseTypeSelection = async (selection) => {
    if (!selected || !selectedClient) return;
    const family = selection?.purchaseFamily;
    const kind = selection?.purchaseKind;
    if (selection?.startFrom === PURCHASE_START_MODE.EXISTING_MODAL && family === PURCHASE_FAMILY.PRIVATE) {
      setPrivateOfferKind(kind || "venta");
      setNewPurchaseMode("private_direct");
      setNewPurchaseModalOpen(true);
      return;
    }
    if (selection?.startFrom === PURCHASE_START_MODE.BUSINESS_CASE_PREFLOW) {
      await startPreflow({
        family,
        kind,
        origin: "gmail_context",
        client: selectedClient,
        onCreated: async ({ businessCaseId }) => linkToProcess({ entity_type: "business_case", entity_id: businessCaseId }),
      });
    }
  };

  const handlePurchaseCreated = async (result) => {
    const payload = result?.data || result || {};
    const entityId = payload?.id || payload?.purchase_id || payload?.request_id;
    if (!entityId) {
      toast.error("La compra se creó, pero no se pudo vincular el correo automáticamente. Vincúlalo desde la lista.");
      return;
    }
    await linkToProcess({ entity_type: newPurchaseMode === "private_direct" ? "private_purchase" : "public_purchase", entity_id: entityId });
    setNewPurchaseModalOpen(false);
  };

  const statusView = STATUS_VIEW[statusFilter] || STATUS_VIEW.pending_link;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-4 sm:px-6 lg:px-8">
      <PageHero
        eyebrow="Herramientas"
        title="Correos de Gmail"
        subtitle="Clasifica los correos que registras desde Gmail: vincúlalos a su proceso y quedarán en el chat del expediente, con registro y trazabilidad."
        icon={FiInbox}
        accents={[FiMail, FiLink, FiShield]}
        chips={[counts.pending_link ? { label: `${counts.pending_link} por clasificar`, icon: FiClock } : null]}
        actions={<HeroButton icon={FiRefreshCw} onClick={load} disabled={loading}>{loading ? "Actualizando…" : "Actualizar"}</HeroButton>}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiTile index={0} icon={FiClock} tone="bg-amber-50 text-amber-600" label="Por clasificar" value={counts.pending_link || 0} hint="Te toca vincularlos" active={statusFilter === "pending_link"} onClick={() => setStatusFilter("pending_link")} />
        <KpiTile index={1} icon={FiLink} tone="bg-emerald-50 text-emerald-600" label="Vinculados" value={counts.linked || 0} hint="Ya están en el chat de su proceso" active={statusFilter === "linked"} onClick={() => setStatusFilter("linked")} />
        <KpiTile index={2} icon={FiTrash2} tone="bg-slate-100 text-slate-500" label="Descartados" value={counts.discarded || 0} hint="No eran de un proceso" active={statusFilter === "discarded"} onClick={() => setStatusFilter("discarded")} />
      </div>

      {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.35fr)]">
        {/* ── Lista ── */}
        <SectionCard index={1} icon={statusView.icon} tone={statusView.chip} title={LIST_TITLES[statusFilter] || statusView.label} subtitle={`${visibleItems.length} correo${visibleItems.length === 1 ? "" : "s"}`}>
          <div className="border-b border-slate-100 p-3">
            <div className="relative">
              <FiSearch className="absolute left-3 top-3 text-slate-400" size={15} aria-hidden="true" />
              <input value={listQuery} onChange={(e) => setListQuery(e.target.value)} placeholder="Buscar por asunto o remitente" className={`${inputClass} pl-9`} aria-label="Buscar correos" />
            </div>
          </div>
          <div className="max-h-[36rem] overflow-y-auto p-2">
            {loading && !items.length ? (
              <div className="space-y-2 p-1">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-100" />)}</div>
            ) : !visibleItems.length ? (
              <EmptyIllustrated
                icon={statusFilter === "pending_link" ? FiCheckCircle : FiInbox}
                tone={statusFilter === "pending_link" ? "emerald" : "slate"}
                title={listQuery ? "Sin resultados" : statusFilter === "pending_link" ? "Todo clasificado" : "Aún no hay correos aquí"}
                description={listQuery ? "Prueba con otra palabra del asunto o del remitente." : statusFilter === "pending_link" ? "Los correos que registres desde Gmail aparecerán aquí para vincularlos a su proceso." : undefined}
              />
            ) : (
              <ul className="space-y-1.5">
                {visibleItems.map((item, i) => {
                  const view = STATUS_VIEW[item.status] || STATUS_VIEW.pending_link;
                  const isSelected = selected?.id === item.id;
                  return (
                    <motion.li key={item.id} {...fadeUp(reduce, Math.min(i, 6))}>
                      <button
                        type="button"
                        onClick={() => selectCommunication(item)}
                        aria-pressed={isSelected}
                        className={`flex w-full items-start gap-3 rounded-2xl border p-3 text-left transition ${isSelected ? "border-blue-300 bg-blue-50/60 ring-2 ring-blue-100" : "border-transparent hover:border-slate-200 hover:bg-slate-50"}`}
                      >
                        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${view.chip}`}><FiMail size={17} /></span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-1 text-sm font-semibold text-slate-900">{item.subject || "Sin asunto"}</span>
                          <span className="mt-0.5 block truncate text-xs text-slate-600">{item.sender_email || "Remitente no disponible"}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                            {dateTime(item.received_at || item.created_at)}
                            {item.status === "linked" && item.linked_entity_type ? <span>· {ENTITY_TYPE_LABELS[item.linked_entity_type]}</span> : null}
                          </span>
                        </span>
                      </button>
                    </motion.li>
                  );
                })}
              </ul>
            )}
          </div>
        </SectionCard>

        {/* ── Detalle ── */}
        <SectionCard index={2} icon={FiMail} title={selected ? "Correo seleccionado" : "Detalle"} subtitle={selected ? (STATUS_VIEW[selected.status]?.label || "") : "Elige un correo de la lista"}>
          {!selected ? (
            <EmptyIllustrated icon={FiInbox} accents={[FiLink]} tone="sky" title="Selecciona un correo" description="Verás su contenido y podrás decidir a qué cliente y proceso pertenece." />
          ) : (
            <div className="space-y-5 p-5">
              <div className="space-y-2">
                <h3 className="text-base font-semibold text-slate-900">{selected.subject || "Sin asunto"}</h3>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs text-slate-600">
                  <dt className="font-semibold">De</dt><dd className="break-words">{selected.sender_email || "Remitente no disponible"}</dd>
                  {selected.recipient_emails?.length ? (<><dt className="font-semibold">Para</dt><dd className="break-words">{selected.recipient_emails.join(", ")}</dd></>) : null}
                  <dt className="font-semibold">Recibido</dt><dd>{dateTime(selected.received_at || selected.created_at, true)}</dd>
                </dl>
                {selected.body_preview ? (
                  <p className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-700">{selected.body_preview}</p>
                ) : (
                  <p className="rounded-2xl border border-dashed border-slate-200 px-4 py-3 text-xs text-slate-500">Este correo no trae vista previa del contenido.</p>
                )}
              </div>

              {selected.status === "linked" ? (
                <div className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 sm:flex-row sm:items-center">
                  <FiCheckCircle className="shrink-0 text-emerald-600" size={20} />
                  <p className="flex-1 text-sm text-emerald-800">
                    Vinculado a <strong>{ENTITY_TYPE_LABELS[selected.linked_entity_type] || "un proceso"}</strong>
                    {selected.linked_at ? ` el ${dateTime(selected.linked_at, true)}` : ""}. Está registrado en el chat del proceso.
                  </p>
                  <button type="button" onClick={() => navigate(processPath(selected.linked_entity_type, selected.linked_entity_id))} className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97]">
                    Abrir proceso <FiExternalLink size={14} />
                  </button>
                </div>
              ) : selected.status === "discarded" ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                  Este correo se descartó: no pertenece a ningún proceso. Queda guardado para auditoría.
                </div>
              ) : (
                <>
                  {/* Paso 1: cliente */}
                  <div className="space-y-3">
                    <StepTitle number={1} done={Boolean(selectedClient)} title="¿De qué cliente es?" hint="Opcional: ayuda a encontrar sus procesos." />
                    {loadingSuggestions ? <div className="h-12 animate-pulse rounded-2xl bg-slate-100" /> : null}
                    {selectedClient ? (
                      <div className="flex items-center gap-3 rounded-2xl border border-blue-100 bg-blue-50 px-3 py-2">
                        <FiUser className="shrink-0 text-blue-600" size={16} />
                        <p className="flex-1 text-sm text-slate-800">
                          {autoDetectedClientId === selectedClient.id ? <span className="font-semibold text-blue-700">Detectado en el correo: </span> : null}
                          {selectedClient.nombre || selectedClient.label || "Cliente sin nombre"}
                        </p>
                        <button type="button" onClick={() => { resetClient(); setClientQuery(""); }} className="text-xs font-semibold text-blue-700 hover:text-blue-800">Cambiar</button>
                      </div>
                    ) : (
                      <>
                        {clientSuggestions.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-700"><FiZap size={11} /> Coincidencias en el correo</p>
                            {clientSuggestions.map((client) => (
                              <button key={client.id} type="button" onClick={() => selectClient(client)} className="flex w-full items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-left text-sm transition hover:border-sky-200 hover:bg-sky-50">
                                <span className="font-medium text-slate-800">{client.label}</span>
                                <span className="text-[11px] text-slate-500">{client.evidence.join(" · ")}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="relative">
                          <FiSearch className="absolute left-3 top-3 text-slate-400" size={15} aria-hidden="true" />
                          <input value={clientQuery} onChange={(e) => setClientQuery(e.target.value)} placeholder="Busca por nombre, correo o RUC" className={`${inputClass} pl-9`} aria-label="Buscar cliente" />
                        </div>
                        {searchingClients ? <p className="text-xs text-slate-500">Buscando clientes…</p> : null}
                        {clientMatches.length > 0 && (
                          <div className="overflow-hidden rounded-2xl border border-slate-200">
                            {clientMatches.map((client) => (
                              <button key={client.id} type="button" onClick={() => selectClient(client)} className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-sm last:border-0 hover:bg-sky-50">
                                <span className="font-medium text-slate-800">{client.label}</span>
                                <span className="text-xs text-slate-500">{client.ruc_cedula || client.client_email || ""}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Paso 2: proceso */}
                  <div className="space-y-3">
                    <StepTitle number={2} done={Boolean(selectedProcess)} title="¿A qué proceso pertenece?" hint={selectedClient ? "Procesos de este cliente, o busca otro." : "Busca el proceso por cliente o identificador."} />
                    {clientId && !loadingProcessCandidates && processCandidates.length === 0 && !isSearchingProcess ? (
                      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
                        <p className="text-sm font-semibold text-amber-800">Este cliente no tiene procesos a los que puedas vincular.</p>
                        <p className="mt-0.5 text-xs text-amber-700">Puedes iniciar una solicitud de compra y el correo quedará vinculado al nuevo expediente.</p>
                        <button type="button" onClick={() => setPurchaseSelectorOpen(true)} className="mt-2 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-3 py-2 text-sm font-semibold text-white transition hover:bg-blue-700">
                          <FiShoppingCart size={14} /> Crear solicitud de compra
                        </button>
                      </div>
                    ) : null}
                    <AnimatedTabs tabs={PROCESS_TYPES} active={entityType} onChange={setEntityType} layoutId="gmail-process-type" />
                    <div className="relative">
                      <FiSearch className="absolute left-3 top-3 text-slate-400" size={15} aria-hidden="true" />
                      <input value={processQuery} onChange={(e) => setProcessQuery(e.target.value)} placeholder={`Buscar ${ENTITY_TYPE_LABELS[entityType].toLowerCase()} por cliente o identificador`} className={`${inputClass} pl-9`} aria-label="Buscar proceso" />
                    </div>
                    {visibleProcessesLoading ? (
                      <div className="space-y-2">{[0, 1].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100" />)}</div>
                    ) : visibleProcesses.length > 0 ? (
                      <div className="space-y-1.5">
                        {visibleProcesses.map((process) => {
                          const isSelected = selectedProcess?.entity_id === process.entity_id && selectedProcess?.entity_type === process.entity_type;
                          return (
                            <button
                              key={`${process.entity_type}-${process.entity_id}`}
                              type="button"
                              onClick={() => setSelectedProcess(process)}
                              aria-pressed={isSelected}
                              className={`flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left text-sm transition ${isSelected ? "border-blue-300 bg-blue-50 ring-2 ring-blue-100" : "border-slate-200 bg-white hover:border-sky-200 hover:bg-sky-50"}`}
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
                                {process.entity_type === "business_case" ? <FiBriefcase size={15} /> : <FiShoppingCart size={15} />}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-semibold text-slate-800">{process.label}</span>
                                <span className="block text-xs text-slate-500">{ENTITY_TYPE_LABELS[process.entity_type]} · {dateTime(process.created_at)}</span>
                              </span>
                              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{getPurchaseStatusLabel(process.status)}</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="rounded-2xl border border-dashed border-slate-200 px-3 py-3 text-xs text-slate-500">
                        {isSearchingProcess ? "Sin resultados para esa búsqueda." : "Elige un cliente o escribe al menos 2 letras para buscar."}
                      </p>
                    )}
                  </div>

                  {/* Paso 3: vincular */}
                  <div className="space-y-3 border-t border-slate-100 pt-4">
                    <StepTitle number={3} done={false} title="Vincular" hint={selectedProcess ? `Se registrará en el chat de: ${selectedProcess.label}.` : "Elige un proceso para habilitar el botón."} />
                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
                      <button type="button" onClick={() => setDiscardTarget(selected)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">
                        <FiTrash2 size={14} /> No es de un proceso
                      </button>
                      <button type="button" onClick={link} disabled={!selectedProcess || saving} className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50">
                        <FiLink size={14} /> {saving ? "Vinculando…" : "Vincular y registrar en el chat"}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </SectionCard>
      </div>

      <ConfirmDialog
        open={Boolean(discardTarget)}
        title="Descartar correo"
        message={discarding ? "Descartando…" : `«${discardTarget?.subject || "Sin asunto"}» no se vinculará a ningún proceso. Quedará en Descartados para auditoría.`}
        onConfirm={confirmDiscard}
        onCancel={() => !discarding && setDiscardTarget(null)}
      />
      <PurchaseTypeSelector isOpen={purchaseSelectorOpen} onClose={() => setPurchaseSelectorOpen(false)} origin="gmail_context" onSelect={handlePurchaseTypeSelection} />
      <NewPurchaseRequestModal isOpen={newPurchaseModalOpen} onOpenChange={setNewPurchaseModalOpen} mode={newPurchaseMode} initialClient={selectedClient} initialOfferKind={privateOfferKind} hideOfferKindSelector={Boolean(privateOfferKind)} onSuccess={handlePurchaseCreated} />
    </div>
  );
}
