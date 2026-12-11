import React, { useState } from "react";
import { FUEL_TYPE_OPTIONS, readVehicleFuelProfile, writeVehicleFuelProfile } from "../attendanceFlowUtils";
import QuickChoiceChips from "./QuickChoiceChips";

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
        <span className={labelClassName}>Tipo de combustible</span>
        {/* Pocas opciones: botones tocables en vez de un desplegable. Tocar la elegida la quita. */}
        <QuickChoiceChips
          ariaLabel="Tipo de combustible"
          options={FUEL_TYPE_OPTIONS}
          value={profile.fuelType}
          onPick={(fuelType) => update({ fuelType: profile.fuelType === fuelType ? "" : fuelType })}
        />
      </div>
      <p className="text-xs text-slate-600 sm:col-span-2">
        Opcional. Con este dato, la factura de combustible de la salida se reconoce hasta lo calculado por los km recorridos.
      </p>
    </div>
  );
}
