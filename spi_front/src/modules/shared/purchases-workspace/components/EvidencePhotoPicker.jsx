import React, { useRef, useState } from 'react';
import { FiCamera, FiLoader, FiX } from 'react-icons/fi';

const MAX_SIDE = 1600;

/** Reduce la foto en el navegador (máx. 1600 px, JPEG) para no enviar archivos de varios MB. */
export const downscaleImage = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = reject;
  reader.onload = () => {
    const img = new Image();
    img.onerror = reject;
    img.onload = () => {
      const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const name = String(file.name || 'foto').replace(/\.[^.]+$/, '') + '.jpg';
      resolve({ name, type: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.85) });
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
});

/** Selector de una foto de evidencia con vista previa; value = { name, type, data } | null. */
const EvidencePhotoPicker = ({ label, value, onChange, disabled = false }) => {
  const inputRef = useRef(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const pick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Selecciona una imagen.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      onChange(await downscaleImage(file));
    } catch {
      setError('No se pudo leer la imagen.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-ink-slate">{label}</span>
      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={pick} disabled={disabled} />
      {value?.data ? (
        <div className="relative overflow-hidden rounded-xl border border-slate-200">
          <img src={value.data} alt={label} className="h-32 w-full object-cover" />
          <button
            type="button"
            onClick={() => onChange(null)}
            disabled={disabled}
            aria-label={`Quitar ${label}`}
            className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white"
          >
            <FiX size={14} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled || loading}
          className="flex h-32 flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-300 text-sm font-medium text-slate-500 transition-colors hover:border-action-blue hover:text-action-blue disabled:opacity-50"
        >
          {loading ? <FiLoader className="animate-spin" size={18} /> : <FiCamera size={18} />}
          {loading ? 'Procesando…' : 'Tomar o subir foto'}
        </button>
      )}
      {error ? <span className="text-xs text-red-600">{error}</span> : null}
    </div>
  );
};

export default EvidencePhotoPicker;
