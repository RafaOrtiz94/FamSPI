import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiArrowLeft, FiBriefcase, FiDownload, FiExternalLink, FiFileText, FiPackage, FiSearch, FiShield } from "react-icons/fi";
import {
  downloadBusinessCaseQualitySummary,
  getBusinessCaseQualitySummaryItems,
  getBusinessCaseQualitySummaryList,
} from "../../../core/api/businessCaseApi";
import { useUI } from "../../../core/ui/UIContext";
import { EmptyIllustrated, PageHero, SectionCard } from "../../../core/ui/components/PageKit";
import { toStatusLabel } from "../../../core/utils/workflowUi";

const TYPE_LABEL = { reagent: "Reactivo", reactivo: "Reactivo", calibrator: "Calibrador", calibrador: "Calibrador", control: "Control", material: "Material", consumable: "Consumible", consumible: "Consumible" };

// Vista de solo lectura para jefe_calidad y el rol sintetico bc_quality_summary:
// solo el resumen (producto + id del Sheets de origen), no el workspace completo del Business Case.
export default function BusinessCaseQualitySummary() {
  const { showToast } = useUI();
  const [businessCases, setBusinessCases] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [items, setItems] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingItems, setLoadingItems] = useState(false);
  const [listError, setListError] = useState(null);
  const [itemsError, setItemsError] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [search, setSearch] = useState("");
  const selectedBc = businessCases.find((bc) => bc.id === selectedId);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadBusinessCaseQualitySummary(selectedId);
      showToast("Excel descargado", "success");
    } catch {
      showToast("No se pudo descargar el Excel. Intenta de nuevo.", "error");
    } finally {
      setDownloading(false);
    }
  };

  useEffect(() => {
    getBusinessCaseQualitySummaryList()
      .then((data) => setBusinessCases(Array.isArray(data) ? data : []))
      .catch(() => setListError("No se pudo cargar la lista de Business Case. Recarga la página para intentarlo de nuevo."))
      .finally(() => setLoadingList(false));
  }, []);

  const loadItems = useCallback((id) => {
    setSelectedId(id);
    setLoadingItems(true);
    setItemsError(null);
    getBusinessCaseQualitySummaryItems(id)
      .then((data) => setItems(Array.isArray(data) ? data : []))
      .catch(() => setItemsError("No se pudo cargar el resumen de productos. Elige el caso otra vez para reintentar."))
      .finally(() => setLoadingItems(false));
  }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term ? businessCases.filter((bc) => String(bc.client_name || "").toLowerCase().includes(term)) : businessCases;
  }, [businessCases, search]);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 pb-24">
      <PageHero
        eyebrow="Calidad · Business Case"
        title="Resumen de productos por Business Case"
        subtitle="Elige un caso para ver qué productos lleva, con su ID de la hoja de origen y la cantidad anual. Solo lectura."
        icon={FiShield}
        accents={[FiPackage, FiFileText]}
        chips={[{ label: loadingList ? "Cargando casos…" : `${businessCases.length} casos`, icon: FiBriefcase }]}
      />

      {listError && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{listError}</div>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_1fr]">
        {/* Selector: en movil se oculta al elegir un caso */}
        <SectionCard
          icon={FiBriefcase}
          tone="bg-sky-50 text-sky-600"
          title="Business Case"
          subtitle="Toca uno para ver su resumen"
          className={selectedId ? "hidden lg:block" : ""}
          index={1}
        >
          <div className="p-3">
            <label className="relative mb-2 block">
              <span className="sr-only">Buscar cliente</span>
              <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar cliente"
                className="min-h-[40px] w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
              />
            </label>
            {loadingList ? (
              <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100" />)}</div>
            ) : filtered.length === 0 ? (
              <EmptyIllustrated icon={FiBriefcase} tone="slate" title={search ? "Ningún cliente coincide" : "Sin Business Case"} description={search ? "Prueba con otro nombre." : "Cuando haya casos con productos aparecerán aquí."} />
            ) : (
              <ul className="max-h-[60vh] space-y-1 overflow-y-auto">
                {filtered.map((bc) => (
                  <li key={bc.id}>
                    <button
                      type="button"
                      onClick={() => loadItems(bc.id)}
                      aria-current={selectedId === bc.id ? "true" : undefined}
                      className={`min-h-[48px] w-full rounded-xl px-3 py-2 text-left transition ${selectedId === bc.id ? "bg-blue-50 ring-1 ring-blue-100" : "hover:bg-slate-50"}`}
                    >
                      <span className={`block truncate text-sm font-semibold ${selectedId === bc.id ? "text-blue-800" : "text-slate-800"}`}>{bc.client_name || "Cliente sin nombre"}</span>
                      <span className="block text-xs text-slate-600">{toStatusLabel(bc.bc_stage || bc.status, "Sin estado")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </SectionCard>

        <SectionCard
          icon={FiPackage}
          tone="bg-indigo-50 text-indigo-600"
          title={selectedBc?.client_name || "Productos"}
          subtitle={selectedId && !loadingItems ? `${items.length} ${items.length === 1 ? "producto" : "productos"}` : "Elige un caso a la izquierda"}
          className={selectedId ? "" : "hidden lg:block"}
          index={2}
          actions={selectedId && !loadingItems ? (
            <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto">
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 lg:hidden"
              >
                <FiArrowLeft size={14} aria-hidden="true" /> Cambiar de caso
              </button>
              {selectedBc?.sheet_url ? (
                <a
                  href={selectedBc.sheet_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 active:scale-[0.97] sm:min-h-[36px]"
                >
                  <FiExternalLink size={14} aria-hidden="true" /> Abrir hoja
                </a>
              ) : (
                <span className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-200 px-4 text-sm text-slate-600 sm:min-h-[36px]" title="La hoja se crea cuando el caso llega a Determinaciones">
                  Hoja aún no creada
                </span>
              )}
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading || !items.length}
                title={!items.length ? "Este Business Case no tiene productos para descargar" : undefined}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[36px]"
              >
                <FiDownload size={14} aria-hidden="true" /> {downloading ? "Descargando…" : "Descargar Excel"}
              </button>
            </div>
          ) : null}
        >
          {!selectedId ? (
            <EmptyIllustrated icon={FiPackage} accents={[FiFileText]} tone="sky" title="Elige un Business Case" description="Toca un caso de la lista para ver sus productos y descargar el Excel." />
          ) : loadingItems ? (
            <div className="space-y-2 p-4">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-9 animate-pulse rounded-xl bg-slate-100" />)}</div>
          ) : itemsError ? (
            <div className="p-4"><div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{itemsError}</div></div>
          ) : items.length === 0 ? (
            <EmptyIllustrated icon={FiPackage} tone="slate" title="Sin productos con cantidad" description="Este caso todavía no tiene cantidades anuales registradas." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Producto</th>
                    <th className="px-4 py-2.5 text-left">ID en la hoja</th>
                    <th className="px-4 py-2.5 text-left">Tipo</th>
                    <th className="px-4 py-2.5 text-right">Cantidad anual</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, index) => (
                    <React.Fragment key={`${item.equipment_name}-${item.item_id || item.name}-${index}`}>
                      {item.equipment_name !== items[index - 1]?.equipment_name && (
                        <tr className="border-t border-slate-200 bg-sky-50">
                          <td colSpan={4} className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-sky-800">{item.equipment_name}</td>
                        </tr>
                      )}
                      <tr className="border-t border-slate-100 hover:bg-slate-50">
                        <td className="px-4 py-2.5 text-slate-800">{item.name}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-slate-700">{item.item_id || "—"}</td>
                        <td className="px-4 py-2.5 text-slate-600">{TYPE_LABEL[String(item.type || "").toLowerCase()] || item.type || "—"}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{Number(item.quantity || 0).toLocaleString("es-EC")}</td>
                      </tr>
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
