import React from "react";
import LiveOperationalMap from "../../talento/components/attendance-reports/LiveOperationalMap";

// Vista del jefe de area: ubicacion en vivo de su equipo en salida operacional.
// El backend decide a quien ve (attendance.routes.js, LIVE_MAP_TEAM_SCOPES).
export default function TeamLiveMapPage() {
  return (
    <div className="flex flex-col gap-4 p-4 sm:p-6">
      <div>
        <div className="mb-1.5 inline-flex items-center rounded-full bg-[#F3F4F6] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
          Mi equipo
        </div>
        <h1 className="text-xl font-semibold tracking-tight text-[#1F2937]">Mapa en vivo del equipo</h1>
        <p className="text-xs text-[#6B7280]">Ultima ubicacion conocida de tu equipo en salida operacional.</p>
      </div>
      <LiveOperationalMap />
    </div>
  );
}
