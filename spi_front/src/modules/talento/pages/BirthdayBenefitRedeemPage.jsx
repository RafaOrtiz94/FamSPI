import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { FiGift, FiXCircle } from "react-icons/fi";
import { useAuth } from "../../../core/auth/AuthContext";
import { resolverQrCumpleanos } from "../../../core/api/permisosApi";
import IconIllustration from "../../../core/ui/components/IconIllustration";

const PERMISOS_CUMPLE = "/dashboard/talento-humano/permisos?tab=cumpleanos";

// Destino del QR de la tarjeta de cumpleaños: valida la tarjeta y lleva a Permisos > Cumpleaños,
// donde vive todo el flujo (coordinación y elección del día).
export default function BirthdayBenefitRedeemPage() {
  const { token } = useParams();
  const navigate = useNavigate();
  const { isAuthenticated, loading } = useAuth();
  const [error, setError] = useState("");

  useEffect(() => {
    if (loading) return;
    if (!isAuthenticated) {
      navigate(`/login?returnUrl=${encodeURIComponent(`/cumpleanos/canje/${token}`)}`, { replace: true });
      return;
    }
    resolverQrCumpleanos(token)
      .then(() => navigate(PERMISOS_CUMPLE, { replace: true }))
      .catch((e) => setError(e?.response?.data?.message || "No pudimos validar la tarjeta. Intenta de nuevo en unos segundos."));
  }, [loading, isAuthenticated, navigate, token]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-4">
      <div className="w-full max-w-2xl rounded-3xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 p-6 text-center sm:p-8">
        <div className="mx-auto mb-4 flex justify-center">
          <IconIllustration icon={error ? FiXCircle : FiGift} tone={error ? "rose" : "sky"} size="lg" />
        </div>
        {error ? (
          <>
            <h1 className="text-xl font-semibold text-slate-900 sm:text-2xl">Tarjeta no disponible</h1>
            <p className="mt-2 text-sm text-slate-600">{error}</p>
            <Link to={PERMISOS_CUMPLE} className="mt-5 inline-flex min-h-[40px] items-center justify-center rounded-xl bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700">
              Ir a mi día libre por cumpleaños
            </Link>
          </>
        ) : (
          <>
            <h1 className="text-xl font-semibold text-slate-900 sm:text-2xl">Abriendo tu día libre por cumpleaños…</h1>
            <p className="mt-2 text-sm text-slate-600">Te llevamos a Permisos y vacaciones.</p>
          </>
        )}
      </div>
    </div>
  );
}
