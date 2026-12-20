import React, { useEffect, useMemo, useState } from "react";
import { FiFileText } from "react-icons/fi";
import api from "../../../core/api";
import { EmptyIllustrated } from "../../../core/ui/components/PageKit";
import QualityModuleWorkspace, { dateLabel } from "./QualityModuleWorkspace";

/*
 * Procedimiento de Calidad sobre la tabla comun calidad_registros.
 * Campos, estados y acciones vienen del backend (GET /calidad/registros/:module/definicion);
 * esta pagina solo aporta la presentacion: iconos, como se lee cada fila e indicadores.
 *
 * presentation = { eyebrow, title?, subtitle, icon, accents, kinds: { [kind]: { icon, description, empty, row(data, record) } }, indicators?(byKind), chips?(byKind) }
 */
const BASE = "/calidad/registros";

// La fila de la tabla comun trae los datos en `data`; las vistas reciben el registro "aplanado".
const flatten = (r) => ({ ...r.data, id: r.id, status: r.status, parent_id: r.parent_id, parent: r.parent_data || null, created_at: r.created_at, created_by: r.created_by_email });

export default function QualityRecordsModule({ module, presentation }) {
  const [definition, setDefinition] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    api.get(`${BASE}/${module}/definicion`)
      .then((r) => alive && setDefinition(r.data?.data || null))
      .catch(() => alive && setError(true));
    return () => { alive = false; };
  }, [module]);

  const config = useMemo(() => {
    if (!definition) return null;
    const kinds = Object.entries(definition.kinds);
    return {
      code: module.toLowerCase(),
      eyebrow: presentation.eyebrow || `${definition.procedure} · Calidad`,
      title: presentation.title || definition.title,
      subtitle: presentation.subtitle,
      icon: presentation.icon,
      accents: presentation.accents,
      chips: presentation.chips,
      indicators: presentation.indicators,
      adapter: {
        list: (l) => api.get(`${BASE}/${module}/${l.key}`).then((r) => (Array.isArray(r.data?.data) ? r.data.data : []).map(flatten)),
        create: (l, payload) => api.post(`${BASE}/${module}/${l.key}`, payload),
        update: (l, record, payload) => api.patch(`${BASE}/${module}/${l.key}/${record.id}`, payload),
        transition: (l, record, to, note) => api.put(`${BASE}/${module}/${l.key}/${record.id}/estado`, { toStatus: to, note }),
        history: (l, record) => api.get(`${BASE}/${module}/${l.key}/${record.id}/historial`).then((r) => (Array.isArray(r.data?.data) ? r.data.data : [])),
      },
      lanes: kinds.map(([key, k]) => {
        const view = presentation.kinds?.[key] || {};
        return {
          key,
          label: k.label,
          singular: k.singular,
          parentKind: k.parentKind || null,
          icon: view.icon || FiFileText,
          description: view.description,
          empty: view.empty || `Aún no hay ${k.label.toLowerCase()}`,
          formIntro: view.formIntro,
          statuses: k.statuses,
          actions: k.actions,
          fields: k.fields.map((f) => ({ ...f, wide: f.type === "url" || f.wide })),
          toPayload: (form) => Object.fromEntries(Object.entries(form).filter(([, v]) => v !== "" && v !== null && v !== undefined)),
          row: (r) => (view.row ? view.row(r) : { title: r[k.fields.find((f) => f.type === "text")?.name] || `${k.singular} ${r.id}`, detail: dateLabel(r.created_at) }),
        };
      }),
    };
  }, [definition, module, presentation]);

  if (error) {
    return (
      <div className="mx-auto w-full max-w-3xl rounded-3xl border border-rose-200 bg-rose-50">
        <EmptyIllustrated icon={FiFileText} tone="rose" title="No se pudo abrir este procedimiento" description="Recarga la página. Si sigue igual, avisa a TI." />
      </div>
    );
  }
  if (!config) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-5" aria-busy="true">
        <div className="h-36 animate-pulse rounded-3xl bg-slate-100" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />)}</div>
        <div className="h-64 animate-pulse rounded-3xl bg-slate-100" />
      </div>
    );
  }
  return <QualityModuleWorkspace config={config} />;
}
