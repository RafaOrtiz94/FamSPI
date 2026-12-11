import React, { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiAlertCircle,
  FiCheckCircle,
  FiCpu,
  FiImage,
  FiMapPin,
  FiRefreshCw,
  FiShield,
  FiTag,
} from "react-icons/fi";
import famLogo from "../../../assets/famproject_logo.png";
import { getPublicTiAsset } from "../api/tiAssetsPublicApi";
import { EmptyIllustrated, PageHero, SectionCard, fadeUp } from "../../../core/ui/components/PageKit";

const STATUS_LABELS = {
  available: "Disponible",
  assigned: "Asignado",
  unassigned: "Sin asignar",
  damaged: "Dañado",
  in_maintenance: "En mantenimiento",
  retired: "Retirado",
  inactive: "Inactivo",
};

const STATUS_TONES = {
  available: "bg-emerald-50 text-emerald-700",
  assigned: "bg-blue-50 text-blue-700",
  unassigned: "bg-slate-100 text-slate-600",
  damaged: "bg-rose-50 text-rose-700",
  in_maintenance: "bg-amber-50 text-amber-700",
  retired: "bg-slate-100 text-slate-600",
  inactive: "bg-slate-100 text-slate-600",
};

const DetailRow = ({ label, value }) => (
  <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
    <p className="mt-1 break-words text-sm font-semibold text-slate-900">{value || "—"}</p>
  </div>
);

// Pagina publica del QR de un activo TI (esqueleto E): sin navegacion, un solo objetivo.
export default function TIAssetPublicLookupPage() {
  const { assetCode = "" } = useParams();
  const reduce = useReducedMotion();
  const [asset, setAsset] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const decodedCode = useMemo(() => {
    try {
      return decodeURIComponent(assetCode);
    } catch (_error) {
      return assetCode;
    }
  }, [assetCode]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    getPublicTiAsset(decodedCode)
      .then((data) => {
        if (!active) return;
        setAsset(data);
      })
      .catch((requestError) => {
        if (!active) return;
        setError(requestError?.response?.data?.message || "No se pudo consultar el activo TI.");
        setAsset(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [decodedCode]);

  const status = asset?.status;
  const custodyDetails =
    asset?.custody_type === "client" ? (
      <>
        <DetailRow label="Cliente asignado" value={asset?.client_name} />
        <DetailRow label="Dirección del cliente" value={asset?.client_address} />
        <DetailRow label="Ubicación / sede" value={asset?.location_label} />
      </>
    ) : asset?.custody_type === "warehouse" ? (
      <>
        <DetailRow label="Bodega" value={asset?.warehouse_code} />
        <DetailRow label="Dirección de la bodega" value={asset?.warehouse_address || asset?.location_label} />
        <DetailRow label="Sección" value={asset?.warehouse_section} />
        <DetailRow label="Percha" value={asset?.warehouse_shelf} />
      </>
    ) : (
      <DetailRow label="Ubicación" value={asset?.location_label} />
    );

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900 sm:px-6">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <motion.img {...fadeUp(reduce)} src={famLogo} alt="FamProject" className="h-10 w-auto self-start" />

        <PageHero
          eyebrow="Consulta pública"
          title="Activo TI"
          subtitle="Información actual del equipo, consultada en FamSPI con su código QR."
          icon={FiCpu}
          accents={[FiTag, FiMapPin]}
          chips={[!loading && !error ? { icon: FiShield, label: "Código verificado" } : null]}
        />

        {loading ? (
          <div className="space-y-3" aria-busy="true">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-600">
              <FiRefreshCw className="animate-spin" size={16} aria-hidden="true" /> Consultando el activo…
            </div>
            <div className="h-28 animate-pulse rounded-3xl bg-slate-100" />
            <div className="h-48 animate-pulse rounded-3xl bg-slate-100" />
          </div>
        ) : error ? (
          <div role="alert" className="rounded-3xl border border-rose-200 bg-rose-50">
            <EmptyIllustrated
              icon={FiAlertCircle}
              tone="rose"
              title="No se pudo verificar el activo"
              description={`${error} Revisa que el código del QR esté completo o pide ayuda a TI.`}
            />
          </div>
        ) : (
          <>
            <SectionCard
              index={1}
              icon={FiCpu}
              tone="bg-sky-50 text-sky-600"
              title={asset?.name || "Activo TI"}
              subtitle={asset?.asset_code || decodedCode}
              actions={
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${STATUS_TONES[status] || "bg-slate-100 text-slate-600"}`}>
                  {STATUS_LABELS[status] || status || "Sin estado"}
                </span>
              }
            >
              <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
                <DetailRow label="Marca y modelo" value={[asset?.brand, asset?.model].filter(Boolean).join(" ")} />
                <DetailRow label="Número de serie" value={asset?.serial_number} />
                <DetailRow label="IMEI" value={asset?.imei} />
                <DetailRow label="Estado físico" value={asset?.physical_condition_score ? `${asset.physical_condition_score} de 10` : null} />
                <DetailRow label="Estado funcional" value={asset?.functional_condition_score ? `${asset.functional_condition_score} de 10` : null} />
                <DetailRow label="Quién lo tiene" value={asset?.custody_label} />
                {custodyDetails}
                <DetailRow label="Última actualización" value={asset?.updated_at ? new Date(asset.updated_at).toLocaleString("es-EC") : null} />
              </div>
            </SectionCard>

            {asset?.initial_condition_photos?.length > 0 && (
              <SectionCard
                index={2}
                icon={FiImage}
                tone="bg-indigo-50 text-indigo-600"
                title="Fotos de registro"
                subtitle={`${asset.initial_condition_photos.length} foto${asset.initial_condition_photos.length !== 1 ? "s" : ""} tomadas al registrar el equipo`}
              >
                <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
                  {asset.initial_condition_photos.map((photo) => (
                    <a
                      key={photo.index}
                      href={photo.url}
                      target="_blank"
                      rel="noreferrer"
                      className="group overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 transition hover:shadow-md hover:shadow-sky-100"
                    >
                      <img
                        src={photo.url}
                        alt={`Foto de registro ${photo.index}`}
                        className="h-44 w-full object-cover transition-transform group-hover:scale-[1.02]"
                        loading="lazy"
                      />
                      <div className="px-3 py-2 text-xs font-semibold text-slate-600">Foto {photo.index}</div>
                    </a>
                  ))}
                </div>
              </SectionCard>
            )}

            <p className="flex items-center justify-center gap-1.5 pb-2 text-xs text-slate-600">
              <FiCheckCircle size={12} aria-hidden="true" /> Datos de solo lectura. Para cambiarlos, contacta al equipo de TI.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
