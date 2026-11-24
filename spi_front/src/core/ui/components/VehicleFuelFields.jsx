import React, { useState } from "react";
import { FUEL_TYPE_OPTIONS, readVehicleFuelProfile, writeVehicleFuelProfile } from "../attendanceFlowUtils";

// Consumo promedio y tipo de combustible al cerrar la salida con vehiculo personal (opcional). Se recuerda en el
// dispositivo; los payloads de cierre (buildOperationalClosurePayload / buildOperationalTripClosePayload) lo envian.
export default function VehicleFuelFields({ inputClassName = "", labelClassName = "" }) {
  const [profile, setProfile] = useState(readVehicleFuelProfile);
  const update = (patch) => {
    const next = { ...profile, ...patch };
    setProfile(next);
    writeVehicleFuelProfile(next);
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <label htmlFor="vehicle-fuel-consumption" className={labelClassName}>Consumo promedio (L/100 km)</label>
        <input
          id="vehicle-fuel-consumption"
          type="number"
          min="2"
          max="40"
          step="0.1"
          inputMode="decimal"
          value={profile.consumption}
          onChange={(e) => update({ consumption: e.target.value })}
          className={inputClassName}
          placeholder="Ejemplo: 8.5 (opcional)"
        />
      </div>
      <div>
        <label htmlFor="vehicle-fuel-type" className={labelClassName}>Tipo de combustible</label>
        <select
          id="vehicle-fuel-type"
          value={profile.fuelType}
          onChange={(e) => update({ fuelType: e.target.value })}
          className={inputClassName}
        >
          <option value="">Sin indicar</option>
          {FUEL_TYPE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>
      <p className="text-[11px] text-slate-500 sm:col-span-2">
        Opcional. Con este dato, la factura de combustible de la salida se reconoce hasta lo calculado por los km recorridos.
      </p>
    </div>
  );
}
