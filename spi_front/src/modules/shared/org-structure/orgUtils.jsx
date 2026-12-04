import React, { useState } from "react";

export const GEO = { ec: "Ecuador", pe: "Perú", both: "Ecuador y Perú" };
export const GEO_COLOR = { ec: "#3fc9d6", pe: "#f2cf1d", both: "#72c55a" };
const AV_BG = ["bg-blue-100", "bg-sky-100", "bg-violet-100", "bg-emerald-100"];

// Roles que editan (mismos grupos que el guard del backend: talento_humano + gerencia; admin pasa siempre).
const EDITOR_ROLES = new Set([
  "talento_humano", "jefe_talento_humano", "jefe_de_talento_humano", "analista_talento_humano",
  "asistente_talento_humano", "auxiliar_talento_humano",
  "gerencia", "gerencia_general", "gerente_general", "director", "gerente",
  "admin", "administrador",
]);
export const canEditOrg = (user) => {
  const norm = (v) => String(v || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  const roles = [user?.role, user?.scope, ...(Array.isArray(user?.extra_roles) ? user.extra_roles : [])].map(norm);
  return roles.some((r) => EDITOR_ROLES.has(r));
};

export const initials = (name) =>
  String(name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
export const avatarBg = (name) => AV_BG[[...String(name || "")].reduce((a, c) => a + c.charCodeAt(0), 0) % AV_BG.length];
export const titleCase = (s) => String(s || "").toLowerCase().replace(/(^|\s)\p{L}/gu, (m) => m.toUpperCase());
export const normText = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Foto de perfil (Mi Perfil) o iniciales si no hay foto o no carga.
export function PersonFace({ holder, className = "h-full w-full", textClass = "text-base" }) {
  const [broken, setBroken] = useState(false);
  if (!holder) {
    return (
      <span className={`flex items-center justify-center rounded-full bg-slate-100 ${className}`}>
        <svg viewBox="0 0 24 24" className="h-[70%] w-[70%] text-slate-300" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="8" r="4.2" />
          <path d="M3.5 21c.8-4.3 4.2-7 8.5-7s7.7 2.7 8.5 7z" />
        </svg>
      </span>
    );
  }
  if (holder.avatar_url && !broken) {
    return (
      <img
        src={holder.avatar_url}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className={`rounded-full object-cover ${className}`}
      />
    );
  }
  return (
    <span className={`flex items-center justify-center rounded-full font-semibold text-blue-900 ${avatarBg(holder.name)} ${textClass} ${className}`}>
      {initials(holder.name)}
    </span>
  );
}
