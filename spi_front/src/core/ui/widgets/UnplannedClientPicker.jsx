import React, { useEffect, useState } from "react";
import SearchableSelect, { normalizeSearchText } from "../components/SearchableSelect";
import { getVisitClients } from "../../api/attendanceApi";

// Lista de clientes aprobados compartida por el widget y /asistencia/marcar:
// se pide una vez por sesión de la app.
let cachedClients = null;
let pendingRequest = null;
const loadClients = () => {
  if (cachedClients) return Promise.resolve(cachedClients);
  if (!pendingRequest) {
    pendingRequest = getVisitClients()
      .then((rows) => {
        cachedClients = rows;
        return rows;
      })
      .finally(() => {
        pendingRequest = null;
      });
  }
  return pendingRequest;
};

// Cliente cuyo nombre coincide exacto con un destino ya registrado (o null).
export const findVisitClientByName = async (name) => {
  const target = normalizeSearchText(name);
  if (!target) return null;
  try {
    const rows = await loadClients();
    return rows.find((client) => normalizeSearchText(client.name) === target) || null;
  } catch {
    return null;
  }
};

/**
 * Buscador del tipo de visita "Cliente sin cronograma".
 * onChange recibe { id, name, city } o null.
 */
const UnplannedClientPicker = ({ value, onChange }) => {
  const [clients, setClients] = useState(cachedClients || []);
  const [loading, setLoading] = useState(!cachedClients);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    loadClients()
      .then((rows) => alive && setClients(rows))
      .catch(() => alive && setFailed(true))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  if (failed) {
    return (
      <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
        No pudimos cargar la lista de clientes. Cierra y vuelve a abrir la asistencia para reintentar.
      </p>
    );
  }

  return (
    <SearchableSelect
      label="Cliente"
      ariaLabel="Cliente que vas a visitar"
      loading={loading}
      options={clients.map((client) => ({
        value: String(client.id),
        label: client.name,
        description: client.city || undefined,
      }))}
      value={value?.id ? String(value.id) : ""}
      onChange={(id) => onChange(clients.find((client) => String(client.id) === String(id)) || null)}
      placeholder="Escribe el nombre del cliente"
      emptyText="No encontramos ese cliente. Si es nuevo, usa Prospecto."
      hint={value?.id ? null : "Clientes que ya trabajan con FAM, aunque no estén en tu cronograma."}
    />
  );
};

export default UnplannedClientPicker;
