import React, { useEffect, useMemo, useState } from "react";
import { FiPlus, FiTrash2 } from "react-icons/fi";
import Modal from "../../../core/ui/components/Modal";
import { getOrgUsers } from "../../../core/api/orgStructureApi";
import { GEO, GEO_COLOR, titleCase } from "./orgUtils";

const input = "min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-400 focus:outline-none";
const label = "mb-1 block text-xs font-semibold text-slate-600";

let usersCache = null;

// mode: "edit" (position) | "create" (parent para el nuevo cargo)
export default function PositionFormModal({ open, mode, position, parent, structure, busy, onCancel, onSave }) {
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");
  const [users, setUsers] = useState(usersCache || []);

  useEffect(() => {
    if (!open) return;
    setError("");
    const base = mode === "edit" && position ? position : null;
    setForm({
      title: base?.title || "",
      title_es: base?.title_es || "",
      area_id: base ? base.area_id || "" : parent?.area_id || "",
      parent_id: base ? base.parent_id || "" : parent?.id || "",
      // Un cargo nuevo hereda el país del jefe (si el jefe cubre ambos, por defecto Ecuador).
      country: base ? base.country : parent?.country === "pe" ? "pe" : "ec",
      mission: base?.mission || "",
      functions: (base?.functions || []).join("\n"),
      scope: base?.scope || "",
      holders: (base?.holders || []).map((h) => ({ user_id: h.user_id || "", name: h.name })),
    });
    if (!usersCache) {
      getOrgUsers().then((list) => { usersCache = list; setUsers(list); }).catch(() => {});
    }
  }, [open, mode, position, parent]);

  // No puede reportar a sí mismo ni a alguien de su equipo.
  const parentOptions = useMemo(() => {
    if (!structure) return [];
    const excluded = new Set();
    if (mode === "edit" && position) {
      const down = (id) => { excluded.add(id); structure.positions.filter((p) => p.parent_id === id).forEach((p) => down(p.id)); };
      down(position.id);
    }
    const areaName = new Map(structure.areas.map((a) => [a.id, a.name_es || a.name]));
    return structure.positions
      .filter((p) => !excluded.has(p.id))
      .map((p) => ({ id: p.id, label: `${p.title} — ${p.holders[0]?.name || "Vacante"}`, group: areaName.get(p.area_id) || "Dirección general" }))
      .sort((a, b) => a.group.localeCompare(b.group) || a.label.localeCompare(b.label));
  }, [structure, mode, position]);

  if (!open || !form) return null;
  const isRoot = mode === "edit" && position && !position.parent_id;
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setHolder = (i, patch) => set({ holders: form.holders.map((h, k) => (k === i ? { ...h, ...patch } : h)) });
  const groups = [...new Set(parentOptions.map((o) => o.group))];

  const submit = (e) => {
    e.preventDefault();
    if (!form.title.trim()) return setError("Escribe el nombre oficial del cargo.");
    if (!isRoot && !form.parent_id) return setError("Elige a qué cargo reporta.");
    const holders = form.holders.filter((h) => h.user_id || h.name.trim());
    if (holders.some((h) => !h.name.trim())) return setError("Cada persona necesita un nombre a mostrar.");
    setError("");
    onSave({
      ...form,
      area_id: form.area_id ? Number(form.area_id) : null,
      parent_id: form.parent_id ? Number(form.parent_id) : null,
      functions: form.functions.split("\n").map((f) => f.trim()).filter(Boolean),
      holders: holders.map((h) => ({ user_id: h.user_id ? Number(h.user_id) : null, name: h.name.trim() })),
    });
  };

  return (
    <Modal open={open} onClose={busy ? undefined : onCancel} title={mode === "edit" ? "Editar cargo" : "Agregar cargo"} maxWidth="max-w-2xl">
      <form onSubmit={submit} className="flex max-h-[75dvh] flex-col">
        <div className="flex flex-col gap-5 overflow-y-auto px-4 py-4 sm:px-6">
          <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-semibold text-slate-900">Cargo</legend>
            <div className="sm:col-span-2">
              <label className={label} htmlFor="org-title">Nombre oficial del cargo</label>
              <input id="org-title" className={input} value={form.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} placeholder="Ej. Customer Lead" />
            </div>
            <div className="sm:col-span-2">
              <label className={label} htmlFor="org-title-es">Nombre en español</label>
              <input id="org-title-es" className={input} value={form.title_es} maxLength={200} onChange={(e) => set({ title_es: e.target.value })} placeholder="Ej. Asesor de Clientes" />
            </div>
            <div>
              <label className={label} htmlFor="org-area">Área</label>
              <select id="org-area" className={input} value={form.area_id} onChange={(e) => set({ area_id: e.target.value })}>
                <option value="">Dirección general (sin área)</option>
                {structure.areas.map((a) => <option key={a.id} value={a.id}>{a.name_es || a.name}</option>)}
              </select>
            </div>
            <div>
              <label className={label} htmlFor="org-parent">Reporta a</label>
              <select id="org-parent" className={input} value={form.parent_id} disabled={isRoot} onChange={(e) => set({ parent_id: e.target.value })}>
                <option value="">{isRoot ? "Es el cargo principal" : "Elige un cargo…"}</option>
                {groups.map((g) => (
                  <optgroup key={g} label={g}>
                    {parentOptions.filter((o) => o.group === g).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <span className={label}>País</span>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="País">
                {Object.entries(GEO).map(([k, v]) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={form.country === k}
                    onClick={() => set({ country: k })}
                    className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-3 text-sm sm:min-h-[36px] ${form.country === k ? "border-blue-500 bg-blue-50 font-semibold text-blue-700" : "border-slate-200 bg-white text-slate-700"}`}
                  >
                    <i className="h-2.5 w-2.5 rounded-full" style={{ background: GEO_COLOR[k] }} /> {v}
                  </button>
                ))}
              </div>
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold text-slate-900">Personas en el cargo</legend>
            <p className="text-xs text-slate-600">Enlaza a la persona con su usuario de SPI para mostrar su foto de perfil. Si no tiene usuario, escribe solo su nombre. Sin personas, el cargo se muestra como vacante.</p>
            {form.holders.map((h, i) => (
              <div key={i} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-[1fr_1fr_auto]">
                <select
                  aria-label="Usuario de SPI"
                  className={input}
                  value={h.user_id}
                  onChange={(e) => {
                    const u = users.find((x) => String(x.id) === e.target.value);
                    setHolder(i, { user_id: e.target.value, name: h.name || (u ? titleCase(u.fullname) : "") });
                  }}
                >
                  <option value="">Sin usuario de SPI</option>
                  {users.map((u) => <option key={u.id} value={u.id}>{titleCase(u.fullname)}</option>)}
                </select>
                <input aria-label="Nombre a mostrar" className={input} value={h.name} maxLength={200} onChange={(e) => setHolder(i, { name: e.target.value })} placeholder="Nombre a mostrar" />
                <button type="button" aria-label="Quitar persona" onClick={() => set({ holders: form.holders.filter((_, k) => k !== i) })} className="flex min-h-[40px] items-center justify-center rounded-xl border border-rose-200 bg-white px-3 text-rose-700 hover:bg-rose-50">
                  <FiTrash2 size={14} />
                </button>
              </div>
            ))}
            <button type="button" onClick={() => set({ holders: [...form.holders, { user_id: "", name: "" }] })} className="inline-flex min-h-[40px] w-max items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50 sm:min-h-[36px]">
              <FiPlus size={14} /> Agregar persona
            </button>
          </fieldset>

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-semibold text-slate-900">Descripción del cargo</legend>
            <div>
              <label className={label} htmlFor="org-mission">Misión</label>
              <textarea id="org-mission" rows={2} maxLength={2000} className={`${input} py-2`} value={form.mission} onChange={(e) => set({ mission: e.target.value })} placeholder="Para qué existe este cargo" />
            </div>
            <div>
              <label className={label} htmlFor="org-functions">Funciones principales (una por línea)</label>
              <textarea id="org-functions" rows={4} className={`${input} py-2`} value={form.functions} onChange={(e) => set({ functions: e.target.value })} placeholder={"Planifica las visitas a clientes\nPrepara cotizaciones"} />
            </div>
            <div>
              <label className={label} htmlFor="org-scope">Alcance y decisiones</label>
              <textarea id="org-scope" rows={2} maxLength={2000} className={`${input} py-2`} value={form.scope} onChange={(e) => set({ scope: e.target.value })} placeholder="Qué puede aprobar o decidir" />
            </div>
          </fieldset>
        </div>
        <div className="flex flex-col gap-2 border-t border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-end sm:px-6">
          {error && <p className="text-sm text-rose-700 sm:mr-auto">{error}</p>}
          <button type="button" disabled={busy} onClick={onCancel} className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-sm text-slate-700 hover:bg-slate-50 sm:min-h-[36px]">Cancelar</button>
          <button type="submit" disabled={busy} className="min-h-[40px] rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 sm:min-h-[36px]">{busy ? "Guardando…" : mode === "edit" ? "Guardar cambios" : "Agregar cargo"}</button>
        </div>
      </form>
    </Modal>
  );
}

export function AreaFormModal({ open, area, busy, onCancel, onSave }) {
  const [form, setForm] = useState({ name: "", name_es: "", color: "#2563eb" });
  const [error, setError] = useState("");
  useEffect(() => {
    if (open) { setForm({ name: area?.name || "", name_es: area?.name_es || "", color: area?.color || "#2563eb" }); setError(""); }
  }, [open, area]);
  if (!open) return null;
  return (
    <Modal open={open} onClose={busy ? undefined : onCancel} title={area ? "Editar área" : "Agregar área"}>
      <form
        className="flex flex-col gap-3 px-4 py-4 sm:px-6"
        onSubmit={(e) => { e.preventDefault(); if (!form.name.trim()) return setError("Escribe el nombre del área."); onSave(form); }}
      >
        <div>
          <label className={label} htmlFor="org-area-name">Nombre oficial</label>
          <input id="org-area-name" className={input} maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ej. Commercial" />
        </div>
        <div>
          <label className={label} htmlFor="org-area-es">Nombre en español</label>
          <input id="org-area-es" className={input} maxLength={120} value={form.name_es} onChange={(e) => setForm({ ...form, name_es: e.target.value })} placeholder="Ej. Comercial" />
        </div>
        <div>
          <label className={label} htmlFor="org-area-color">Color del área</label>
          <input id="org-area-color" type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} className="h-10 w-20 cursor-pointer rounded-lg border border-slate-200 bg-white" />
        </div>
        <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end">
          {error && <p className="text-sm text-rose-700 sm:mr-auto">{error}</p>}
          <button type="button" disabled={busy} onClick={onCancel} className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-sm text-slate-700 sm:min-h-[36px]">Cancelar</button>
          <button type="submit" disabled={busy} className="min-h-[40px] rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 sm:min-h-[36px]">{busy ? "Guardando…" : "Guardar área"}</button>
        </div>
      </form>
    </Modal>
  );
}
