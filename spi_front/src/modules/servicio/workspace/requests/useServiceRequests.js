import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../../../core/auth/AuthContext";
import { listBusinessCases, reviewBcInspectionRequest, registerBcInspectionResult } from "../../../../core/api/businessCaseApi";
import {
  listEquipmentPurchases,
  coordinateInspectionDate,
  reviewInspectionDate,
  getEquipmentPurchaseMeta,
  registerPublicPurchaseSiteInspection,
} from "../../../../core/api/equipmentPurchasesApi";
import {
  getPrivatePurchasesByRole,
  reviewPrivatePurchaseInspectionDate,
  registerPrivatePurchaseSiteInspection,
} from "../../../../core/api/privatePurchasesApi";
import { getRequests, registerInspectionResult } from "../../../../core/api/requestsApi";
import { approveRequest, rejectRequest } from "../../../../core/api/approvalsApi";
import { listWithdrawalWorkflowStatuses } from "../../../../core/api/servicioApi";
import { getUsers } from "../../../../core/api/usersApi";
import { isServiceLead } from "../useServiceWorkspace";
import {
  isUuid,
  normalizeBcItems,
  normalizeIndependentItems,
  normalizePurchaseItems,
  normalizeWithdrawals,
  sortCards,
} from "./requestsModel";

const settledValue = (result, fallback = []) => (result.status === "fulfilled" ? result.value : fallback);

/**
 * Solicitudes de servicio (inspecciones + retiros) y sus acciones. Las acciones lanzan error con el
 * mensaje del backend; la interfaz decide cómo mostrarlo.
 */
export default function useServiceRequests() {
  const { user } = useAuth();
  const lead = isServiceLead(user);
  const [cards, setCards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [technicians, setTechnicians] = useState([]);
  const [serviceEngineers, setServiceEngineers] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const privateRole = lead ? "jefe_servicio" : "tecnico";
    const [bc, publicRows, privateRows, independents, withdrawals, workflows] = await Promise.allSettled([
      listBusinessCases({ page: 1, pageSize: 100 }),
      listEquipmentPurchases(),
      getPrivatePurchasesByRole(privateRole, { silent: true }).catch(() => (lead ? getPrivatePurchasesByRole("tecnico", { silent: true }) : [])),
      getRequests({ page: 1, pageSize: 150, type: "F.ST-20" }),
      getRequests({ page: 1, pageSize: 150, type: "F.ST-21" }),
      listWithdrawalWorkflowStatuses({ limit: 300 }),
    ]);
    const next = [
      ...normalizeBcItems(settledValue(bc, {})),
      ...normalizePurchaseItems(settledValue(publicRows), settledValue(privateRows)),
      ...normalizeIndependentItems(settledValue(independents, {})),
      ...normalizeWithdrawals(settledValue(withdrawals, {})?.rows || [], settledValue(workflows)),
    ];
    if ([bc, independents, withdrawals].every((r) => r.status === "rejected")) setError("No se pudieron cargar las solicitudes.");
    setCards(sortCards(next));
    setLoading(false);
  }, [lead]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!lead) return;
    getEquipmentPurchaseMeta()
      .then((meta) => setTechnicians(Array.isArray(meta?.technical_users) ? meta.technical_users : []))
      .catch(() => setTechnicians([]));
    getUsers({ role: "ing_servicio" })
      .then((users) => setServiceEngineers(Array.isArray(users) ? users : []))
      .catch(() => setServiceEngineers([]));
  }, [lead]);

  const withCurrentUser = useMemo(
    () => cards.map((card) => ({ ...card, mine: Boolean(user?.id) && Number(card.assigneeId) === Number(user.id) })),
    [cards, user?.id],
  );

  // ---- Acciones (todas recargan la bandeja al terminar) ----
  const run = async (fn) => {
    await fn();
    await load();
  };

  const assignInspection = (card, { technicianId, date, notes }) =>
    run(async () => {
      if (card.sourceType === "bc") {
        if (!isUuid(card.sourceId)) throw new Error("La solicitud no tiene un Business Case válido vinculado.");
        await reviewBcInspectionRequest(card.sourceId, { action: "approve", assigned_user_id: Number(technicianId), inspection_date: date, notes: notes || undefined });
      } else if (card.sourceType === "independientes") {
        await approveRequest(card.sourceId, { assigned_user_id: technicianId, inspection_date: date, notes: notes || undefined });
      } else {
        await coordinateInspectionDate(card.sourceId, {
          inspection_date: date,
          notes: notes || null,
          assigned_technician_id: technicianId || card.assignedTechnicianId || null,
          expected_updated_at: card.expectedUpdatedAt || undefined,
        });
      }
    });

  const rejectInspection = (card, reason) =>
    run(async () => {
      if (card.sourceType === "bc") await reviewBcInspectionRequest(card.sourceId, { action: "reject", reason });
      else await rejectRequest(card.sourceId, reason || "");
    });

  const reviewPurchaseDate = (card, decision, notes) =>
    run(async () => {
      const payload = { decision, review_notes: notes || null, expected_updated_at: card.expectedUpdatedAt || undefined };
      if (card.purchaseType === "public") await reviewInspectionDate(card.sourceId, payload);
      else await reviewPrivatePurchaseInspectionDate(card.sourceId, payload);
    });

  const registerResult = (card, payload) =>
    run(async () => {
      if (card.sourceType === "bc") await registerBcInspectionResult(card.sourceId, payload);
      else if (card.sourceType === "independientes") await registerInspectionResult(card.sourceId, payload);
      else if (card.purchaseType === "public") await registerPublicPurchaseSiteInspection(card.sourceId, { ...payload, expected_updated_at: card.expectedUpdatedAt });
      else await registerPrivatePurchaseSiteInspection(card.sourceId, { ...payload, expected_updated_at: card.expectedUpdatedAt });
    });

  const approveWithdrawal = (card) => run(() => approveRequest(card.sourceId, {}));
  const rejectWithdrawal = (card, reason) => run(() => rejectRequest(card.sourceId, reason || ""));

  return {
    user,
    lead,
    cards: withCurrentUser,
    loading,
    error,
    reload: load,
    technicians,
    serviceEngineers,
    actions: { assignInspection, rejectInspection, reviewPurchaseDate, registerResult, approveWithdrawal, rejectWithdrawal },
  };
}
