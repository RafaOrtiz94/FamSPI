import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FiUsers } from "react-icons/fi";
import { GEO_COLOR, PersonFace } from "./orgUtils";

const DOT = "1 6";
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function NodeCard({ p, index, dim, selected, ping, extCount, onOpen }) {
  const holders = p.holders || [];
  const vacant = holders.length === 0;
  const multi = holders.length > 1;
  return (
    <button
      type="button"
      data-node={p.id}
      onClick={() => onOpen(p.id)}
      style={{ "--geo": GEO_COLOR[p.country] || GEO_COLOR.ec, "--i": index }}
      aria-label={`${p.title}, ${vacant ? "vacante" : holders.map((h) => h.name).join(", ")}`}
      className={`org-node group relative flex w-full items-center text-left transition duration-200 sm:w-[256px] ${dim ? "opacity-30" : ""} ${ping ? "org-ping" : ""} hover:-translate-y-0.5 focus-visible:outline-none`}
    >
      {multi ? (
        <span className="org-ring-multi relative z-[2] flex shrink-0 rounded-full px-1.5 py-[5px]">
          {holders.slice(0, 3).map((h, i) => (
            <span key={h.id || h.name} className={`h-[50px] w-[50px] overflow-hidden rounded-full border-2 border-white bg-white shadow ${i ? "-ml-3.5" : ""}`}>
              <PersonFace holder={h} textClass="text-sm" />
            </span>
          ))}
        </span>
      ) : (
        <span className="org-ring relative z-[2] h-[68px] w-[68px] shrink-0 rounded-full p-[5px]">
          <span className="block h-full w-full overflow-hidden rounded-full border-2 border-white bg-white shadow">
            <PersonFace holder={holders[0] || null} />
          </span>
        </span>
      )}
      <span
        className={`-ml-3.5 flex min-h-[54px] min-w-0 flex-1 flex-col justify-center rounded-xl border-[1.5px] py-2 pl-6 pr-3 transition ${
          vacant ? "border-dashed border-slate-300 bg-slate-50" : "border-slate-300 bg-white"
        } ${selected ? "border-blue-500 shadow-lg shadow-blue-100" : "group-hover:border-blue-500 group-hover:shadow-lg group-hover:shadow-blue-100 group-focus-visible:border-blue-500"}`}
      >
        <span className="text-[13px] font-semibold leading-tight text-indigo-950">{p.title}</span>
        {vacant ? (
          <span className="mt-1 w-max rounded-full border border-slate-300 bg-white px-2 text-xs font-semibold tracking-wide text-slate-600">Vacante</span>
        ) : (
          <span className="mt-0.5 break-words text-xs italic text-slate-700">{holders.map((h) => h.name).join(" · ")}</span>
        )}
      </span>
      {extCount > 0 && (
        <span className="absolute -right-2 -top-2 rounded-full bg-violet-600 px-1.5 text-xs font-semibold text-white" title="Se coordina con otras áreas">
          ↔ {extCount}
        </span>
      )}
    </button>
  );
}

export default function OrgCanvas({ structure, area, geo, showComm, selectedId, pingId, onOpen, onArea }) {
  const innerRef = useRef(null);
  const [hoverId, setHoverId] = useState(null);
  const [paths, setPaths] = useState({ list: [] });

  const { byId, kidsOf, root, areaById, links } = useMemo(() => {
    const byId = new Map(structure.positions.map((p) => [p.id, p]));
    const kids = new Map();
    structure.positions.forEach((p) => {
      if (!p.parent_id) return;
      const list = kids.get(p.parent_id) || [];
      list.push(p);
      kids.set(p.parent_id, list);
    });
    kids.forEach((l) => l.sort((a, b) => a.sort - b.sort || a.id - b.id));
    return {
      byId,
      kidsOf: (id) => kids.get(id) || [],
      root: structure.positions.find((p) => !p.parent_id),
      areaById: new Map(structure.areas.map((a) => [a.id, a])),
      links: structure.links,
    };
  }, [structure]);

  const commOf = useCallback(
    (id) => links.filter((l) => l.from_position_id === id || l.to_position_id === id)
      .map((l) => byId.get(l.from_position_id === id ? l.to_position_id : l.from_position_id)).filter(Boolean),
    [links, byId]
  );

  const geoOk = (p) => geo === "all" || p.country === geo || (geo !== "both" && p.country === "both");

  const lit = useMemo(() => {
    if (!hoverId) return null;
    const set = new Set([hoverId]);
    for (let p = byId.get(hoverId); p?.parent_id; p = byId.get(p.parent_id)) set.add(p.parent_id);
    const down = (id) => kidsOf(id).forEach((k) => { set.add(k.id); down(k.id); });
    down(hoverId);
    commOf(hoverId).forEach((o) => set.add(o.id));
    return set;
  }, [hoverId, byId, kidsOf, commOf]);

  const areaObj = area === "overview" ? null : areaById.get(Number(area));
  const heads = root && areaObj ? kidsOf(root.id).filter((k) => k.area_id === areaObj.id) : [];

  // Cargos de otras áreas con los que se coordina el área visible.
  const external = useMemo(() => {
    if (!showComm || !areaObj) return [];
    const m = new Map();
    links.forEach((l) => {
      const a = byId.get(l.from_position_id), b = byId.get(l.to_position_id);
      if (!a || !b) return;
      if (a.area_id === areaObj.id && b.area_id !== areaObj.id && b.parent_id) m.set(b.id, b);
      if (b.area_id === areaObj.id && a.area_id !== areaObj.id && a.parent_id) m.set(a.id, a);
    });
    return [...m.values()];
  }, [showComm, areaObj, links, byId]);

  let counter = 1; // 0 es el cargo raíz
  const renderBranch = (p) => {
    const kids = kidsOf(p.id);
    const ext = commOf(p.id).filter((o) => o.area_id !== p.area_id && o.parent_id).length;
    return (
      <li key={p.id}>
        <NodeCard
          p={p}
          index={counter++}
          dim={(lit && !lit.has(p.id)) || (!lit && !geoOk(p))}
          selected={selectedId === p.id}
          ping={pingId === p.id}
          extCount={areaObj ? ext : 0}
          onOpen={onOpen}
        />
        {kids.length > 0 && <ul>{kids.map(renderBranch)}</ul>}
      </li>
    );
  };

  // Curvas punteadas de las líneas de comunicación
  useLayoutEffect(() => {
    const inner = innerRef.current;
    if (!inner) return undefined;
    const draw = () => {
      if (!showComm || window.innerWidth < 720) { setPaths({ list: [] }); return; }
      const box = inner.getBoundingClientRect();
      const out = [];
      if (!areaObj) {
        const pairs = new Map();
        links.forEach((l) => {
          const a = byId.get(l.from_position_id)?.area_id, b = byId.get(l.to_position_id)?.area_id;
          if (!a || !b || a === b) return;
          const k = [a, b].sort((x, y) => x - y).join("|");
          pairs.set(k, (pairs.get(k) || 0) + 1);
        });
        pairs.forEach((n, k) => {
          const [a, b] = k.split("|");
          const ea = inner.querySelector(`[data-area-card="${a}"]`), eb = inner.querySelector(`[data-area-card="${b}"]`);
          if (!ea || !eb) return;
          const ra = ea.getBoundingClientRect(), rb = eb.getBoundingClientRect();
          const A = { x: ra.left + ra.width / 2 - box.left, y: ra.bottom - box.top - 4 };
          const B = { x: rb.left + rb.width / 2 - box.left, y: rb.bottom - box.top - 4 };
          const low = Math.max(A.y, B.y) + 40 + Math.abs(A.x - B.x) * 0.12;
          out.push({ key: k, d: `M${A.x},${A.y} C${A.x},${low} ${B.x},${low} ${B.x},${B.y}`, width: 1.5 + n * 0.6 });
        });
      } else {
        links.forEach((l) => {
          const ex = inner.querySelector(`[data-node="${l.from_position_id}"]`) || inner.querySelector(`[data-ghost="${l.from_position_id}"]`);
          const ey = inner.querySelector(`[data-node="${l.to_position_id}"]`) || inner.querySelector(`[data-ghost="${l.to_position_id}"]`);
          if (!ex || !ey) return;
          const gx = ex.hasAttribute("data-ghost"), gy = ey.hasAttribute("data-ghost");
          if (gx && gy) return;
          const node = gx ? ey : ex, other = gx ? ex : ey;
          const rn = node.getBoundingClientRect(), ro = other.getBoundingClientRect();
          const a = { x: rn.right - box.left, y: rn.top + rn.height / 2 - box.top };
          const toGhost = gx || gy;
          const b = { x: (toGhost ? ro.left : ro.right) - box.left, y: ro.top + ro.height / 2 - box.top };
          const dx = toGhost ? Math.max(60, (b.x - a.x) / 2) : 70;
          const d = toGhost
            ? `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`
            : `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x + dx},${b.y} ${b.x},${b.y}`;
          out.push({ key: l.id, d, width: 2, end: b });
        });
      }
      setPaths({ list: out });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(inner);
    window.addEventListener("resize", draw);
    return () => { ro.disconnect(); window.removeEventListener("resize", draw); };
  }, [showComm, areaObj, links, byId, structure, external.length]);

  const svg = (
    <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
      {paths.list.map((p) => (
        <g key={p.key}>
          <path d={p.d} fill="none" stroke="#8b5cf6" strokeWidth={p.width} strokeDasharray={DOT} strokeLinecap="round" opacity="0.85" />
          {p.end && <circle cx={p.end.x} cy={p.end.y} r="3.5" fill="#8b5cf6" />}
        </g>
      ))}
    </svg>
  );

  if (!root) return null;

  if (!areaObj) {
    return (
      <div ref={innerRef} className="relative flex flex-col items-center px-3 pb-8 pt-6 sm:px-5" style={{ paddingBottom: showComm ? 120 : undefined }}>
        <div className="relative pb-7 after:absolute after:bottom-0 after:left-1/2 after:h-7 after:border-l-2 after:border-dashed after:border-[#b8c6d8] max-sm:after:hidden">
          <ul className="org-tree"><li><NodeCard p={root} index={0} dim={!geoOk(root)} selected={selectedId === root.id} onOpen={onOpen} extCount={0} /></li></ul>
        </div>
        <div className="org-overview-bus grid w-full grid-cols-1 gap-4 pt-7 sm:grid-cols-2 lg:grid-cols-4">
          {structure.areas.map((a, i) => {
            const ps = structure.positions.filter((p) => p.area_id === a.id);
            const head = kidsOf(root.id).find((k) => k.area_id === a.id);
            const people = [...new Map(ps.flatMap((p) => p.holders).map((h) => [h.user_id || h.name, h])).values()];
            const g = { ec: 0, pe: 0, both: 0 };
            ps.forEach((p) => { g[p.country] = (g[p.country] || 0) + 1; });
            const headHolder = head?.holders?.[0];
            return (
              <button
                key={a.id}
                type="button"
                data-area-card={a.id}
                onClick={() => onArea(String(a.id))}
                style={{ animationDelay: `${i * 55}ms` }}
                className="org-node org-area-card relative flex flex-col gap-3 rounded-3xl border border-slate-200 bg-white p-4 text-left transition hover:-translate-y-1 hover:border-blue-400 hover:shadow-lg hover:shadow-sky-100"
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold leading-snug text-indigo-950">{a.name}</span>
                    {a.name_es && <span className="text-xs text-slate-600">{a.name_es}</span>}
                  </span>
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white" style={{ background: a.color }}>
                    <FiUsers size={18} aria-hidden="true" />
                  </span>
                </span>
                <span className="flex items-center gap-2.5">
                  <span className="h-10 w-10 shrink-0 overflow-hidden rounded-full border-[3px]" style={{ borderColor: GEO_COLOR[head?.country] || GEO_COLOR.ec }}>
                    <PersonFace holder={headHolder || null} textClass="text-xs" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-slate-800">{head?.title || "Sin responsable"}</span>
                    <span className="text-xs text-slate-600">{headHolder?.name || "Vacante"}</span>
                  </span>
                </span>
                <span className="flex items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="flex">
                    {people.slice(0, 5).map((h, k) => (
                      <span key={h.user_id || h.name} className={`h-7 w-7 overflow-hidden rounded-full border-2 border-white ${k ? "-ml-2" : ""}`}>
                        <PersonFace holder={h} textClass="text-[11px]" />
                      </span>
                    ))}
                    {people.length > 5 && <span className="-ml-2 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-slate-100 text-[11px] font-semibold text-slate-600">+{people.length - 5}</span>}
                  </span>
                  <span className="text-right">{plural(ps.length, "cargo", "cargos")} · {plural(ps.filter((p) => !p.holders.length).length, "vacante", "vacantes")}</span>
                </span>
                <span className="flex h-1.5 overflow-hidden rounded-full bg-slate-100" title="Cargos por país">
                  {["ec", "pe", "both"].map((k) => (ps.length ? <i key={k} style={{ width: `${(g[k] / ps.length) * 100}%`, background: GEO_COLOR[k] }} /> : null))}
                </span>
              </button>
            );
          })}
        </div>
        {svg}
      </div>
    );
  }

  return (
    <div className="org-stage overflow-x-auto overflow-y-hidden px-3 py-6 sm:px-6" onPointerLeave={() => setHoverId(null)}>
      <div
        ref={innerRef}
        className="relative flex w-full flex-col items-stretch gap-6 sm:w-max sm:min-w-full sm:flex-row sm:items-center sm:gap-14"
        onPointerOver={(e) => {
          const n = e.target.closest?.("[data-node]");
          setHoverId(n ? Number(n.dataset.node) : null);
        }}
      >
        {heads.length === 0 ? (
          <p className="text-sm text-slate-600">Esta área aún no tiene cargos.</p>
        ) : (
          <ul className="org-tree">
            <li>
              <NodeCard p={root} index={0} dim={(lit && !lit.has(root.id)) || (!lit && !geoOk(root))} selected={selectedId === root.id} onOpen={onOpen} extCount={0} />
              <ul>{heads.map(renderBranch)}</ul>
            </li>
          </ul>
        )}
        {external.length > 0 && (
          <div className="flex flex-col gap-3 rounded-2xl border-[1.5px] border-dashed border-violet-300 bg-violet-50/70 p-3">
            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-violet-700">Se coordina con otras áreas</p>
            {external.map((o) => {
              const h = o.holders[0];
              return (
                <button
                  key={o.id}
                  type="button"
                  data-ghost={o.id}
                  onClick={() => onOpen(o.id)}
                  className="flex w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-left hover:border-violet-400 sm:w-[230px]"
                >
                  <span className="h-9 w-9 shrink-0 overflow-hidden rounded-full border-2" style={{ borderColor: GEO_COLOR[o.country] }}>
                    <PersonFace holder={h || null} textClass="text-xs" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold leading-tight text-indigo-950">{o.title}</span>
                    <span className="text-xs text-slate-600">{areaById.get(o.area_id)?.name_es || "Dirección"} · {h?.name || "Vacante"}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {svg}
      </div>
    </div>
  );
}
