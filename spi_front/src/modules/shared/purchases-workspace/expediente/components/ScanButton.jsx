import React, { useEffect, useRef, useState } from "react";
import { FiCamera, FiX } from "react-icons/fi";

// Escaneo con la camara del celular via BarcodeDetector (Chrome/Android, Safari reciente).
// Si el navegador no lo soporta no se muestra: los lectores de mano escriben en el input como teclado.
const supported = typeof window !== "undefined" && "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia;

const ScanButton = ({ onResult, label = "Escanear" }) => {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(null);
  const videoRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    let stream = null;
    let timer = null;
    let stopped = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (stopped) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const detector = new window.BarcodeDetector();
        timer = setInterval(async () => {
          try {
            const [code] = await detector.detect(videoRef.current);
            if (code?.rawValue) {
              onResult(code.rawValue);
              setOpen(false);
            }
          } catch {
            // frame sin codigo
          }
        }, 300);
      } catch {
        setError("No se pudo abrir la camara");
      }
    })();
    return () => {
      stopped = true;
      clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [open, onResult]);

  if (!supported) return null;
  return (
    <>
      <button type="button" onClick={() => { setError(null); setOpen(true); }} aria-label={label} title={label}
        className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-slate-300 text-ink-slate hover:bg-paper-white">
        <FiCamera size={14} />
      </button>
      {open && (
        <div className="fixed inset-0 z-[90] flex flex-col items-center justify-center bg-black/80 p-4" role="dialog" aria-label="Escaner">
          <video ref={videoRef} className="max-h-[70vh] w-full max-w-md rounded-2xl" muted playsInline />
          <p className="mt-3 text-sm text-white">{error || "Apunta al codigo del empaque (DataMatrix / codigo de barras)"}</p>
          <button type="button" onClick={() => setOpen(false)} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-2xl bg-white px-4 text-sm font-semibold">
            <FiX /> Cerrar
          </button>
        </div>
      )}
    </>
  );
};

export default ScanButton;
