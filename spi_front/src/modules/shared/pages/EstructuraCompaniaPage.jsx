import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FiBriefcase, FiEdit2, FiGlobe, FiLayers, FiMapPin, FiPlus, FiRefreshCw, FiSearch, FiShare2, FiUserX, FiUsers } from "react-icons/fi";
import { AnimatedTabs, PageHero, HeroButton } from "../../../core/ui/components/PageKit";
import ReasonModal from "../../../core/ui/components/ReasonModal";
import { useAuth } from "../../../core/auth/AuthContext";
import { useUI } from "../../../core/ui/UIContext";
import {
  createOrgLink, createOrgPosition, deleteOrgLink, deleteOrgPosition, getOrgStructure,
  saveOrgArea, updateOrgPosition, uploadOrgProfileDocument,
} from "../../../core/api/orgStructureApi";
import OrgCanvas from "../org-structure/OrgCanvas";
import PositionDrawer from "../org-structure/PositionDrawer";
import PositionFormModal, { AreaFormModal } from "../org-structure/PositionFormModal";
import { GEO_COLOR, PersonFace, canEditOrg, normText } from "../org-structure/orgUtils";
import "../org-structure/orgChart.css";

const errMsg = (e, fb) => e?.response?.data?.message || fb;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const GEO_FILTERS = [
  { key: "all", label: "Todos" },
  { key: "ec", label: "Ecuador" },
  { key: "pe", label: "Perú" },
  { key: "both", label: "Ambos" },
];

export default function EstructuraCompaniaPage() {
  const { user } = useAuth();
  const { showToast } = useUI();
  const canEdit = canEditOrg(user);
  const [params, setParams] = useSearchParams();
  const area = params.get("area") || "overview";

  const [structure, setStructure] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [geo, setGeo] = useState("all");
  const [showComm, setShowComm] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [pingId, setPingId] = useState(null);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState(null); // { mode, position?, parent? }
  const [areaForm, setAreaForm] = useState(null); // { area? }
  const [confirm, setConfirm] = useState(null); // { kind, item }
  const searchRef = useRef(null);

  const load = useCallback(async () => {
    setError("");
    try {
      setStructure(await getOrgStructure());
    } catch (e) {
      setError(errMsg(e, "No pudimos cargar la estructura de la compañía. Intenta con Actualizar."));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const goArea = useCallback((key, focusId) => {
    setParams(key === "overview" ? {} : { area: key }, { replace: true });
    if (focusId) {
      setPingId(focusId);
      setTimeout(() => {
        document.querySelector(`[data-node="${focusId}"]`)?.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
      }, 120);
      setTimeout(() => setPingId(null), 2600);
    }
  }, [setParams]);

  const stats = useMemo(() => {
    if (!structure) return null;
    const people = new Set(structure.positions.flatMap((p) => p.holders.map((h) => h.user_id || h.name)));
    return {
      areas: structure.areas.length,
      positions: structure.positions.length,
      people: people.size,
      vacant: structure.positions.filter((p) => !p.holders.length).length,
    };
  }, [structure]);

  const results = useMemo(() => {
    const t = normText(query.trim());
    if (!structure || t.length < 2) return [];
    return structure.positions
      .filter((p) => normText([p.title, p.title_es, ...p.holders.map((h) => h.name)].join(" ")).includes(t))
      .slice(0, 8);
  }, [structure, query]);

  const areaObj = structure?.areas.find((a) => String(a.id) === area) || null;
  const areaPositions = areaObj ? structure.positions.filter((p) => p.area_id === areaObj.id) : [];

  const tabs = useMemo(() => (structure ? [
    { key: "overview", label: "Vista general", icon: FiLayers },
    ...structure.areas.map((a) => ({ key: String(a.id), label: a.name_es || a.name, count: structure.positions.filter((p) => p.area_id === a.id).length })),
  ] : []), [structure]);

  const run = async (fn, okMsg) => {
    setBusy(true);
    try {
      await fn();
      if (okMsg) showToast(okMsg, "success");
      await load();
      return true;
    } catch (e) {
      showToast(errMsg(e, "No se pudo guardar el cambio."), "error");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openPosition = (id) => setSelectedId(id);
  const closeDrawer = useCallback(() => setSelectedId(null), []);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 pb-24">
      <PageHero
        eyebrow="Vista general · FamProject"
        title="Estructura de la compañía"
        subtitle="Conoce quién ocupa cada cargo, qué hace, a quién reporta y con quién se coordina. Toca a cualquier persona para ver el alcance de su posición."
        icon={FiUsers}
        accents={[FiBriefcase, FiShare2]}
        chips={stats ? [
          { icon: FiLayers, label: `${stats.areas} áreas` },
          { icon: FiBriefcase, label: `${stats.positions} cargos` },
          { icon: FiUsers, label: `${stats.people} personas` },
          stats.vacant ? { icon: FiUserX, label: `${stats.vacant} vacantes` } : null,
        ] : []}
        actions={(
          <>
            <HeroButton icon={FiRefreshCw} onClick={() => { setLoading(true); load(); }}>Actualizar</HeroButton>
            {canEdit && <HeroButton icon={FiPlus} primary onClick={() => setAreaForm({ area: null })}>Agregar área</HeroButton>}
          </>
        )}
      />

      {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      <div className="flex flex-col gap-3 rounded-3xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <div className="relative w-full sm:max-w-sm" ref={searchRef}>
          <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={16} aria-hidden="true" />
          <input
            id="org-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") setQuery(""); }}
            placeholder="Busca una persona o un cargo"
            aria-label="Buscar persona o cargo"
            className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-blue-400 focus:outline-none"
          />
          {query.trim().length >= 2 && (
            <div className="absolute left-0 right-0 top-12 z-30 max-h-80 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
              {results.length === 0 ? (
                <p className="px-3 py-2 text-sm text-slate-600">No encontramos ese nombre o cargo.</p>
              ) : results.map((p) => {
                const a = structure.areas.find((x) => x.id === p.area_id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => { setQuery(""); goArea(p.area_id ? String(p.area_id) : "overview", p.id); setSelectedId(p.id); }}
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-slate-50"
                  >
                    <span className="h-9 w-9 shrink-0 overflow-hidden rounded-full"><PersonFace holder={p.holders[0] || null} textClass="text-xs" /></span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-900">{p.holders.map((h) => h.name).join(" · ") || "Vacante"}</span>
                      <span className="block truncate text-xs text-slate-600">{p.title} · {a?.name_es || a?.name || "Dirección general"}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1" role="group" aria-label="Filtrar por país">
            {GEO_FILTERS.map((g) => (
              <button
                key={g.key}
                type="button"
                aria-pressed={geo === g.key}
                onClick={() => setGeo(g.key)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-xs ${geo === g.key ? "bg-blue-50 font-semibold text-blue-700" : "text-slate-600 hover:bg-slate-50"}`}
              >
                {g.key !== "all" && <i className="h-2.5 w-2.5 rounded-full" style={{ background: GEO_COLOR[g.key] }} />}
                {g.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-pressed={showComm}
            onClick={() => setShowComm((v) => !v)}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-3 text-sm ${showComm ? "border-violet-400 bg-violet-50 font-semibold text-violet-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}
          >
            <FiShare2 size={15} /> Líneas de comunicación
          </button>
        </div>
      </div>

      {structure && <AnimatedTabs tabs={tabs} active={area} onChange={(k) => goArea(k)} layoutId="org-areas" />}

      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
        <header className="flex flex-col gap-2 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900">{areaObj ? `${areaObj.name}${areaObj.name_es ? ` · ${areaObj.name_es}` : ""}` : "Vista general"}</h2>
            <p className="text-xs text-slate-600">
              {areaObj
                ? [
                  plural(areaPositions.length, "cargo", "cargos"),
                  plural(new Set(areaPositions.flatMap((p) => p.holders.map((h) => h.user_id || h.name))).size, "persona", "personas"),
                  plural(areaPositions.filter((p) => !p.holders.length).length, "vacante", "vacantes"),
                ].join(" · ")
                : "Elige un área para ver su organigrama completo."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5"><FiMapPin size={12} aria-hidden="true" />País:</span>
            {[["ec", "Ecuador"], ["pe", "Perú"], ["both", "Ambos"]].map(([k, l]) => (
              <span key={k} className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full" style={{ background: GEO_COLOR[k] }} />{l}</span>
            ))}
            <span className="inline-flex items-center gap-1.5"><svg width="22" height="6" aria-hidden="true"><path d="M1 3h20" stroke="#8b5cf6" strokeWidth="2" strokeDasharray="1 4" strokeLinecap="round" /></svg>Se coordina con</span>
            {canEdit && areaObj && (
              <button type="button" onClick={() => setAreaForm({ area: areaObj })} className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <FiEdit2 size={13} /> Editar área
              </button>
            )}
          </div>
        </header>
        {loading && !structure ? (
          <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-40 animate-pulse rounded-3xl bg-slate-100" />)}
          </div>
        ) : structure ? (
          <OrgCanvas
            structure={structure}
            area={area}
            geo={geo}
            showComm={showComm}
            selectedId={selectedId}
            pingId={pingId}
            onOpen={openPosition}
            onArea={(k) => goArea(k)}
          />
        ) : null}
        {areaObj && !areaPositions.length && canEdit && (
          <div className="px-5 pb-5">
            <button
              type="button"
              onClick={() => setForm({ mode: "create", parent: { ...structure.positions.find((p) => !p.parent_id), area_id: areaObj.id } })}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
            >
              <FiPlus size={14} /> Agregar el responsable del área
            </button>
          </div>
        )}
      </section>

      <p className="flex items-center gap-2 text-xs text-slate-600">
        <FiGlobe size={13} aria-hidden="true" />
        {canEdit
          ? "Toca un cargo para editarlo, subir su perfil de cargo o definir sus líneas de comunicación."
          : "La foto de cada persona viene de su Mi Perfil. Talento Humano mantiene la estructura actualizada."}
      </p>

      {structure && (
        <PositionDrawer
          structure={structure}
          // Los formularios (Modal) van por debajo del panel: se oculta mientras están abiertos y vuelve después.
          positionId={form || areaForm || confirm ? null : selectedId}
          canEdit={canEdit}
          busy={busy}
          onClose={closeDrawer}
          onOpen={openPosition}
          onShowInChart={(p) => { setSelectedId(null); goArea(String(p.area_id), p.id); }}
          onEdit={(p) => setForm({ mode: "edit", position: p })}
          onAddChild={(p) => setForm({ mode: "create", parent: p })}
          onDelete={(p) => setConfirm({ kind: "position", item: p })}
          onDeleteLink={(l) => setConfirm({ kind: "link", item: l })}
          onUploadDoc={(p, file) => run(() => uploadOrgProfileDocument(p.id, file), "Perfil de cargo subido")}
          onAddLink={(p, toId, description) => run(() => createOrgLink({ from_position_id: p.id, to_position_id: toId, description }), "Línea de comunicación agregada")}
        />
      )}

      <PositionFormModal
        open={Boolean(form)}
        mode={form?.mode}
        position={form?.position}
        parent={form?.parent}
        structure={structure}
        busy={busy}
        onCancel={() => setForm(null)}
        onSave={async (body) => {
          const ok = await run(
            () => (form.mode === "edit" ? updateOrgPosition(form.position.id, body) : createOrgPosition(body)),
            form.mode === "edit" ? "Cargo actualizado" : "Cargo agregado"
          );
          if (ok) setForm(null);
        }}
      />

      <AreaFormModal
        open={Boolean(areaForm)}
        area={areaForm?.area}
        busy={busy}
        onCancel={() => setAreaForm(null)}
        onSave={async (body) => {
          const ok = await run(() => saveOrgArea(areaForm.area?.id, body), areaForm.area ? "Área actualizada" : "Área agregada");
          if (ok) setAreaForm(null);
        }}
      />

      <ReasonModal
        open={Boolean(confirm)}
        title={confirm?.kind === "position" ? "Eliminar cargo" : "Quitar línea de comunicación"}
        description={confirm?.kind === "position"
          ? `Se eliminará «${confirm.item.title}» del organigrama, junto con sus personas asignadas y líneas de comunicación. No se puede deshacer.`
          : confirm ? `Se quitará la coordinación con «${confirm.item.other?.title}».` : ""}
        confirmLabel={confirm?.kind === "position" ? "Eliminar cargo" : "Quitar línea"}
        destructive
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const { kind, item } = confirm;
          const ok = await run(
            () => (kind === "position" ? deleteOrgPosition(item.id) : deleteOrgLink(item.id)),
            kind === "position" ? "Cargo eliminado" : "Línea de comunicación quitada"
          );
          if (ok) { setConfirm(null); if (kind === "position") setSelectedId(null); }
        }}
      />
    </div>
  );
}
