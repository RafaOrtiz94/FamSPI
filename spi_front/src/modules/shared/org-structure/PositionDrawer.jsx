import React, { useEffect, useMemo, useRef, useState } from "react";
import { FiEdit2, FiExternalLink, FiFileText, FiMap, FiPlus, FiTrash2, FiUpload, FiX } from "react-icons/fi";
import { GEO, GEO_COLOR, PersonFace } from "./orgUtils";

const Section = ({ title, children }) => (
  <section className="flex flex-col gap-2">
    <h4 className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-600">{title}</h4>
    {children}
  </section>
);

export default function PositionDrawer({
  structure, positionId, canEdit, busy,
  onClose, onOpen, onShowInChart, onEdit, onAddChild, onDelete, onUploadDoc, onAddLink, onDeleteLink,
}) {
  const closeRef = useRef(null);
  const fileRef = useRef(null);
  const [linkForm, setLinkForm] = useState(null);
  const open = Boolean(positionId);

  const data = useMemo(() => {
    if (!positionId) return null;
    const byId = new Map(structure.positions.map((p) => [p.id, p]));
    const p = byId.get(positionId);
    if (!p) return null;
    const chain = [];
    for (let q = byId.get(p.parent_id); q; q = byId.get(q.parent_id)) chain.unshift(q);
    const reports = structure.positions.filter((x) => x.parent_id === p.id).sort((a, b) => a.sort - b.sort);
    const links = structure.links
      .filter((l) => l.from_position_id === p.id || l.to_position_id === p.id)
      .map((l) => ({ ...l, other: byId.get(l.from_position_id === p.id ? l.to_position_id : l.from_position_id) }))
      .filter((l) => l.other);
    const area = structure.areas.find((a) => a.id === p.area_id);
    return { p, chain, reports, links, area };
  }, [structure, positionId]);

  useEffect(() => {
    if (!open) return undefined;
    setLinkForm(null);
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, positionId, onClose]);

  const p = data?.p;
  const main = p?.holders?.[0] || null;
  const linkOptions = useMemo(
    () => (p ? structure.positions.filter((x) => x.id !== p.id && !data.links.some((l) => l.other.id === x.id)) : []),
    [structure, p, data]
  );

  return (
    <>
      <div
        className={`fixed inset-0 z-[99] bg-slate-900/30 transition-opacity ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-hidden={!open}
        aria-labelledby="org-drawer-title"
        className={`fixed inset-y-0 right-0 z-[100] flex w-full max-w-[440px] flex-col border-l border-slate-200 bg-white shadow-2xl transition-transform duration-300 ease-out motion-reduce:transition-none ${open ? "translate-x-0" : "translate-x-full"}`}
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        {p && (
          <>
            <header className="relative border-b border-slate-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 px-5 pb-4 pt-5">
              <button ref={closeRef} type="button" onClick={onClose} aria-label="Cerrar" className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50">
                <FiX size={18} />
              </button>
              <div className="flex items-center gap-4 pr-11">
                <span className="org-ring h-[84px] w-[84px] shrink-0 rounded-full p-[5px]" style={{ "--geo": GEO_COLOR[p.country] }}>
                  <span className="block h-full w-full overflow-hidden rounded-full border-2 border-white bg-white">
                    <PersonFace holder={main} textClass="text-2xl" />
                  </span>
                </span>
                <div className="min-w-0">
                  <h3 id="org-drawer-title" className="text-base font-semibold leading-snug text-indigo-950">{p.title}</h3>
                  {p.title_es && <p className="text-sm text-slate-600">{p.title_es}</p>}
                  <p className="mt-1 text-sm italic text-slate-700">{p.holders.length ? p.holders.map((h) => h.name).join(" · ") : "Cargo vacante"}</p>
                </div>
              </div>
              {data.chain.length > 0 && (
                <nav className="mt-3 flex flex-wrap items-center gap-1 text-xs text-slate-600" aria-label="Ruta hasta el cargo principal">
                  {data.chain.map((q) => (
                    <React.Fragment key={q.id}>
                      <button type="button" onClick={() => onOpen(q.id)} className="rounded-md px-1 py-0.5 text-blue-700 hover:bg-blue-50">{q.title}</button>
                      <span aria-hidden="true">›</span>
                    </React.Fragment>
                  ))}
                  <span className="font-semibold text-slate-800">{p.title}</span>
                </nav>
              )}
            </header>

            <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
              <div className="grid grid-cols-2 gap-2">
                {[
                  ["Área", data.area?.name_es || data.area?.name || "Dirección general"],
                  ["País", GEO[p.country]],
                  ["Reporta a", data.chain.length ? data.chain[data.chain.length - 1].title : "Directorio"],
                  ["Equipo directo", data.reports.length ? `${data.reports.length} ${data.reports.length === 1 ? "cargo" : "cargos"}` : "Sin reportes"],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                    <p className="text-xs uppercase tracking-wide text-slate-600">{k}</p>
                    <p className="text-sm font-semibold text-slate-900">{v}</p>
                  </div>
                ))}
              </div>

              <Section title="Perfil de cargo">
                {p.profile_doc_url ? (
                  <a href={p.profile_doc_url} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 hover:border-blue-400">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><FiFileText size={18} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{p.profile_doc_name || "Perfil de cargo"}</span>
                      <span className="text-xs text-slate-600">Abrir el documento</span>
                    </span>
                    <FiExternalLink className="text-slate-500" size={15} aria-hidden="true" />
                  </a>
                ) : (
                  <p className="text-sm text-slate-600">Talento Humano aún no ha subido el perfil de este cargo.</p>
                )}
                {canEdit && (
                  <>
                    <input
                      ref={fileRef}
                      id={`org-doc-${p.id}`}
                      type="file"
                      accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      className="hidden"
                      onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onUploadDoc(p, f); }}
                    />
                    <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="inline-flex min-h-[40px] w-max items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:min-h-[36px]">
                      <FiUpload size={14} /> {p.profile_doc_url ? "Reemplazar documento" : "Subir perfil de cargo"}
                    </button>
                  </>
                )}
              </Section>

              {p.mission && <Section title="Misión del cargo"><p className="text-sm text-slate-700">{p.mission}</p></Section>}
              {p.functions?.length > 0 && (
                <Section title="Funciones principales">
                  <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">{p.functions.map((f) => <li key={f}>{f}</li>)}</ul>
                </Section>
              )}
              {p.scope && <Section title="Alcance y decisiones"><p className="text-sm text-slate-700">{p.scope}</p></Section>}
              {!p.mission && !p.functions?.length && !p.scope && (
                <p className="rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-sm text-slate-600">
                  {canEdit ? "Completa la misión, funciones y alcance con «Editar cargo»." : "Talento Humano aún no ha completado la descripción de este cargo."}
                </p>
              )}

              {data.reports.length > 0 && (
                <Section title="Le reportan">
                  <div className="flex flex-wrap gap-1.5">
                    {data.reports.map((r) => (
                      <button key={r.id} type="button" onClick={() => onOpen(r.id)} className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 hover:border-blue-400 hover:text-blue-700">
                        {r.title} <span className="text-slate-500">· {r.holders[0]?.name || "Vacante"}{r.holders.length > 1 ? ` +${r.holders.length - 1}` : ""}</span>
                      </button>
                    ))}
                  </div>
                </Section>
              )}

              <Section title="Líneas de comunicación">
                {data.links.length ? (
                  <div className="flex flex-col gap-1.5">
                    {data.links.map((l) => (
                      <div key={l.id} className="flex items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2">
                        <button type="button" onClick={() => onOpen(l.other.id)} className="min-w-0 flex-1 text-left">
                          <span className="block text-xs font-semibold text-violet-800">↔ {l.other.title} <span className="font-normal text-violet-700">· {l.other.holders[0]?.name || "Vacante"}</span></span>
                          {l.description && <span className="text-xs text-slate-700">{l.description}</span>}
                        </button>
                        {canEdit && (
                          <button type="button" aria-label="Quitar línea de comunicación" disabled={busy} onClick={() => onDeleteLink(l)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50">
                            <FiTrash2 size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-slate-600">Sin líneas de comunicación registradas.</p>
                )}
                {canEdit && !linkForm && (
                  <button type="button" onClick={() => setLinkForm({ to: "", description: "" })} className="inline-flex min-h-[40px] w-max items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 sm:min-h-[36px]">
                    <FiPlus size={14} /> Agregar línea de comunicación
                  </button>
                )}
                {canEdit && linkForm && (
                  <form
                    className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!linkForm.to) return;
                      const ok = await onAddLink(p, Number(linkForm.to), linkForm.description);
                      if (ok) setLinkForm(null);
                    }}
                  >
                    <label className="text-xs font-semibold text-slate-600" htmlFor="org-link-to">Se coordina con</label>
                    <select id="org-link-to" required value={linkForm.to} onChange={(e) => setLinkForm({ ...linkForm, to: e.target.value })} className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-sm">
                      <option value="">Elige un cargo…</option>
                      {linkOptions.map((o) => (
                        <option key={o.id} value={o.id}>{o.title} — {o.holders[0]?.name || "Vacante"}</option>
                      ))}
                    </select>
                    <label className="text-xs font-semibold text-slate-600" htmlFor="org-link-desc">Para qué se coordinan (opcional)</label>
                    <input id="org-link-desc" maxLength={300} value={linkForm.description} onChange={(e) => setLinkForm({ ...linkForm, description: e.target.value })} placeholder="Ej. Pedidos y entregas de consumibles" className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-sm" />
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setLinkForm(null)} className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 sm:min-h-[36px]">Cancelar</button>
                      <button type="submit" disabled={busy || !linkForm.to} className="min-h-[40px] rounded-xl bg-blue-600 px-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 sm:min-h-[36px]">Guardar línea</button>
                    </div>
                  </form>
                )}
              </Section>
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3" style={{ paddingBottom: "calc(12px + env(safe-area-inset-bottom, 0px))" }}>
              {canEdit ? (
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => onEdit(p)} className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-600 px-3 text-sm font-semibold text-white hover:bg-blue-700 sm:min-h-[36px]"><FiEdit2 size={14} /> Editar cargo</button>
                  <button type="button" onClick={() => onAddChild(p)} className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50 sm:min-h-[36px]"><FiPlus size={14} /> Agregar cargo debajo</button>
                  {p.parent_id && (
                    <button
                      type="button"
                      disabled={data.reports.length > 0}
                      title={data.reports.length ? "Tiene personas a cargo: reasígnalas antes de eliminarlo" : undefined}
                      onClick={() => onDelete(p)}
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-rose-200 bg-white px-3 text-sm text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[36px]"
                    >
                      <FiTrash2 size={14} /> Eliminar
                    </button>
                  )}
                </div>
              ) : (
                <span className="text-xs text-slate-600">Lo actualiza Talento Humano</span>
              )}
              {p.area_id && (
                <button type="button" onClick={() => onShowInChart(p)} className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50 sm:min-h-[36px]">
                  <FiMap size={14} /> Ver en el organigrama
                </button>
              )}
            </footer>
          </>
        )}
      </aside>
    </>
  );
}
