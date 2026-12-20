import React, { useMemo, useState } from "react";
import { FiCheck, FiChevronDown, FiMinus, FiSearch, FiX } from "react-icons/fi";

// Selector de participantes segmentado por el organigrama: área → cargo → persona.
// Quien no ocupa un cargo del organigrama cae en "Fuera del organigrama",
// agrupado por el área escrita en su perfil laboral.

const OUTSIDE = "__outside__";

const personLabel = (c) => c.org_position || c.cargo || c.email || "";
export const pickPerson = (c) => ({ id: c.id, fullname: c.fullname, cargo: personLabel(c) });

function buildTree(collabs) {
  const areas = new Map();
  for (const c of collabs) {
    const inOrg = Boolean(c.org_area);
    const areaKey = inOrg ? c.org_area : OUTSIDE;
    if (!areas.has(areaKey)) {
      areas.set(areaKey, {
        key: areaKey,
        name: inOrg ? c.org_area : "Fuera del organigrama",
        nameEs: inOrg ? c.org_area_es : "Sin cargo asignado en /dashboard/estructura",
        sort: inOrg ? Number(c.org_area_sort ?? 0) : Number.MAX_SAFE_INTEGER,
        groups: new Map(),
        people: [],
      });
    }
    const area = areas.get(areaKey);
    const groupKey = inOrg ? c.org_position : (c.area?.trim() || "Sin área en el perfil");
    if (!area.groups.has(groupKey)) {
      area.groups.set(groupKey, {
        key: `${areaKey}::${groupKey}`,
        name: groupKey,
        nameEs: inOrg ? c.org_position_es : "Área del perfil",
        people: [],
      });
    }
    area.groups.get(groupKey).people.push(c);
    area.people.push(c);
  }
  return [...areas.values()]
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
    .map((a) => ({ ...a, groups: [...a.groups.values()].sort((x, y) => x.name.localeCompare(y.name)) }));
}

function TriCheck({ state }) {
  const cls =
    state === "all" ? "border-blue-600 bg-blue-600 text-white"
      : state === "some" ? "border-blue-300 bg-blue-50 text-blue-600"
      : "border-slate-300 bg-white text-transparent";
  return (
    <span className={`flex h-5 w-5 flex-none items-center justify-center rounded-md border-2 ${cls}`} aria-hidden="true">
      {state === "some" ? <FiMinus size={12} /> : <FiCheck size={12} />}
    </span>
  );
}

export default function TrainingPeoplePicker({ collabs, loading, selected, onChange }) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(() => new Set());

  const tree = useMemo(() => buildTree(collabs), [collabs]);
  const selectedIds = useMemo(() => new Set(selected.map((s) => s.id)), [selected]);

  const stateOf = (people) => {
    const n = people.filter((p) => selectedIds.has(p.id)).length;
    return n === 0 ? "none" : n === people.length ? "all" : "some";
  };
  const countSel = (people) => people.filter((p) => selectedIds.has(p.id)).length;

  const setMany = (people, on) => {
    if (on) onChange([...selected, ...people.filter((p) => !selectedIds.has(p.id)).map(pickPerson)]);
    else {
      const ids = new Set(people.map((p) => p.id));
      onChange(selected.filter((s) => !ids.has(s.id)));
    }
  };
  const toggleGroup = (people) => setMany(people, stateOf(people) !== "all");
  const togglePerson = (c) => setMany([c], !selectedIds.has(c.id));
  const toggleOpen = (key) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const q = search.trim().toLowerCase();
  const results = q
    ? collabs.filter((c) => [c.fullname, c.email, c.org_area, c.org_position, c.cargo, c.area]
        .some((v) => String(v || "").toLowerCase().includes(q)))
    : [];

  const summary = tree
    .map((a) => ({ key: a.key, name: a.name, n: countSel(a.people) }))
    .filter((a) => a.n > 0);

  const renderPerson = (c, sub, indent) => (
    <button
      key={c.id}
      type="button"
      onClick={() => togglePerson(c)}
      aria-pressed={selectedIds.has(c.id)}
      className={`flex min-h-[44px] w-full items-center gap-3 border-t border-slate-100 py-2 pr-4 text-left transition-colors ${indent} ${selectedIds.has(c.id) ? "bg-blue-50/60" : "hover:bg-slate-50"}`}
    >
      <TriCheck state={selectedIds.has(c.id) ? "all" : "none"} />
      <span className="min-w-0 flex-1">
        <span className="block line-clamp-2 text-sm text-slate-800">{c.fullname}</span>
        {sub && <span className="block truncate text-xs text-slate-600">{sub}</span>}
      </span>
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <FiSearch size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            placeholder="Busca persona, área o cargo…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <span className={`flex-none rounded-full px-3 py-1 text-xs font-semibold ${selected.length ? "bg-blue-600 text-white" : "bg-slate-200 text-slate-600"}`}>
          {selected.length} {selected.length === 1 ? "persona" : "personas"}
        </span>
      </div>

      {/* Resumen por área */}
      {summary.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-blue-100 bg-blue-50/60 p-2.5">
          {summary.map((a) => (
            <span key={a.key} className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white py-1 pl-3 pr-1 text-xs font-medium text-blue-700">
              {a.name} · {a.n}
              <button type="button" aria-label={`Quitar ${a.name}`}
                onClick={() => setMany(tree.find((t) => t.key === a.key).people, false)}
                className="rounded-full p-1 text-blue-400 hover:bg-rose-50 hover:text-rose-600">
                <FiX size={12} />
              </button>
            </span>
          ))}
          <button type="button" onClick={() => onChange([])}
            className="ml-auto rounded-full px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50">
            Quitar todos
          </button>
        </div>
      )}

      <div className="max-h-[50dvh] overflow-y-auto rounded-2xl sm:max-h-[22rem] border border-slate-200 bg-white">
        {loading ? (
          <div className="space-y-2 p-3">
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-100" />)}
          </div>
        ) : q ? (
          results.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-600">No encontramos a nadie con esa búsqueda.</p>
          ) : (
            results.slice(0, 100).map((c) => (
              renderPerson(c, [c.org_area || "Fuera del organigrama", personLabel(c)].filter(Boolean).join(" · "), "pl-4")
            ))
          )
        ) : tree.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-600">No hay colaboradores disponibles.</p>
        ) : (
          tree.map((area) => {
            const aOpen = open.has(area.key);
            const n = countSel(area.people);
            return (
              <div key={area.key} className="border-b border-slate-100 last:border-0">
                <div className={`flex min-h-[52px] items-center ${area.key === OUTSIDE ? "bg-amber-50/40" : "bg-slate-50/70"}`}>
                  <button type="button" onClick={() => toggleGroup(area.people)}
                    aria-label={`Seleccionar toda el área ${area.name}`}
                    className="flex items-center justify-center self-stretch pl-4 pr-3">
                    <TriCheck state={stateOf(area.people)} />
                  </button>
                  <button type="button" onClick={() => toggleOpen(area.key)} aria-expanded={aOpen}
                    className="flex min-w-0 flex-1 items-center gap-2 self-stretch py-2 pr-4 text-left">
                    <span className="min-w-0 flex-1">
                      <span className="block line-clamp-2 text-sm font-semibold text-slate-900">{area.name}</span>
                      {area.nameEs && <span className="block truncate text-xs text-slate-600">{area.nameEs}</span>}
                    </span>
                    <span className={`flex-none rounded-full px-2 py-0.5 text-xs font-semibold ${n ? "bg-blue-600 text-white" : "bg-slate-200 text-slate-600"}`}>
                      {n ? `${n} de ${area.people.length}` : area.people.length}
                    </span>
                    <FiChevronDown size={16} className={`flex-none text-slate-500 transition-transform ${aOpen ? "rotate-180" : ""}`} />
                  </button>
                </div>

                {aOpen && area.groups.map((g) => {
                  const gOpen = open.has(g.key);
                  const gn = countSel(g.people);
                  return (
                    <div key={g.key} className="border-t border-slate-100">
                      <div className="flex min-h-[48px] items-center">
                        <button type="button" onClick={() => toggleGroup(g.people)}
                          aria-label={`Seleccionar cargo ${g.name}`}
                          className="flex items-center justify-center self-stretch pl-9 pr-3">
                          <TriCheck state={stateOf(g.people)} />
                        </button>
                        <button type="button" onClick={() => toggleOpen(g.key)} aria-expanded={gOpen}
                          className="flex min-w-0 flex-1 items-center gap-2 self-stretch py-2 pr-4 text-left">
                          <span className="min-w-0 flex-1">
                            <span className="block line-clamp-2 text-sm font-medium text-slate-800">{g.name}</span>
                            {g.nameEs && <span className="block truncate text-xs text-slate-600">{g.nameEs}</span>}
                          </span>
                          <span className="flex-none text-xs text-slate-600">{gn ? `${gn}/${g.people.length}` : g.people.length}</span>
                          <FiChevronDown size={14} className={`flex-none text-slate-400 transition-transform ${gOpen ? "rotate-180" : ""}`} />
                        </button>
                      </div>
                      {gOpen && g.people.map((c) => (
                        renderPerson(c, area.key === OUTSIDE ? (c.cargo || c.email) : null, "pl-14")
                      ))}
                    </div>
                  );
                })}
              </div>
            );
          })
        )}
      </div>
      <p className="text-xs text-slate-600">
        Marca un área completa o ábrela para elegir solo ciertos cargos o personas.
      </p>
    </div>
  );
}
