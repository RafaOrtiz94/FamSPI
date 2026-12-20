// Aviso al entrar a SPI: documentos del perfil que faltan, vencieron, pidió TH o están por firmar.
// Se puede ocultar por la sesión; vuelve a aparecer en la siguiente mientras siga pendiente.
import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { FiAlertTriangle, FiX } from "react-icons/fi";
import { fetchMyPendingDocuments, PROFILE_DOCUMENTS_CHANGED } from "../../api/userProfileApi";

const DISMISS_KEY = "spi_pending_docs_dismissed";

export default function PendingDocumentsBanner() {
  const navigate = useNavigate();
  const location = useLocation();
  const [pending, setPending] = useState(null);
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem(DISMISS_KEY) === "1");

  const load = useCallback(() => {
    fetchMyPendingDocuments().then(setPending).catch(() => setPending(null));
  }, []);

  useEffect(() => {
    load();
    window.addEventListener(PROFILE_DOCUMENTS_CHANGED, load);
    return () => window.removeEventListener(PROFILE_DOCUMENTS_CHANGED, load);
  }, [load]);

  const count = pending?.count || 0;
  // El layout recibe la ruta de fondo cuando Mi perfil se abre como modal: se mira la URL real.
  if (!count || dismissed || window.location.pathname.startsWith("/dashboard/mi-perfil")) return null;

  const toSign = pending.items.filter((i) => i.status === "to_sign").length;
  const names = pending.items.slice(0, 3).map((i) => i.label).join(", ");
  const dismiss = () => { sessionStorage.setItem(DISMISS_KEY, "1"); setDismissed(true); };

  return (
    <div role="status" className="mb-4 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 sm:flex-row sm:items-center">
      <span className="flex min-w-0 flex-1 items-start gap-2">
        <FiAlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0">
          <span className="font-semibold">
            {count === 1 ? "Tienes 1 documento pendiente" : `Tienes ${count} documentos pendientes`}
            {toSign ? ` (${toSign} por firmar)` : ""}.
          </span>{" "}
          <span className="break-words">{names}{pending.items.length > 3 ? "…" : ""}</span>
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => navigate("/dashboard/mi-perfil", { state: { backgroundLocation: location } })}
          className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] sm:flex-none"
        >
          Revisar mis documentos
        </button>
        <button type="button" onClick={dismiss} aria-label="Ocultar aviso por esta sesión" title="Ocultar por esta sesión"
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-amber-700 transition hover:bg-amber-100">
          <FiX className="h-4 w-4" aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}
