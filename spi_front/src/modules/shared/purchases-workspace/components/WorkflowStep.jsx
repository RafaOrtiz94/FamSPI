/**
 * WorkflowStep
 *
 * Envuelve un bloque de acción dentro de un tab y le asigna uno de cuatro estados:
 *   • completed — ya fue realizado; encabezado verde, contenido colapsado y opaco
 *   • active    — es el paso del usuario actual; borde azul, contenido siempre visible
 *   • waiting   — es el paso de otro rol; borde ámbar, contenido visible pero sin acciones propias
 *   • pending   — prerrequisitos incompletos; gris, sin contenido
 *
 * Props:
 *   stepNumber      int      — número visible del paso (1, 2, 3…)
 *   title           string   — etiqueta del paso
 *   actor           string   — rol responsable (ej. "Jefe Técnico")
 *   status          string   — 'completed' | 'active' | 'waiting' | 'pending'
 *   completedAt     string   — ISO timestamp opcional; se muestra formateado
 *   children        node     — contenido del paso (formularios, FileUploadZone, etc.)
 *   defaultExpanded bool     — si el paso completado comienza expandido (default false)
 */

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { FiCheck, FiCheckCircle, FiChevronDown, FiClock, FiLock, FiMaximize2, FiZap } from 'react-icons/fi';
import Modal from '../../../../core/ui/components/Modal';

const EASE = [0.23, 1, 0.32, 1];

const formatTS = (iso) => {
  if (!iso) return null;
  try {
    return new Intl.DateTimeFormat('es-EC', {
      day: 'numeric', month: 'short',
      hour: '2-digit', minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return null;
  }
};

const WorkflowStep = ({
  stepNumber,
  title,
  actor,
  status = 'pending',   // 'completed' | 'active' | 'waiting' | 'pending'
  completedAt,
  children,
  defaultExpanded = false,
  pendingHint = null,    // por qué sigue bloqueado, cuando depende de un paso de otra pestaña
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  // "Abrir en grande": el contenido del paso (formularios, cargas, documentos) se ve en un modal
  // amplio. Mientras esta abierto no se renderiza tambien inline (evita ids/inputs duplicados).
  const [modalOpen, setModalOpen] = useState(false);

  const isDone    = status === 'completed';
  const isActive  = status === 'active';
  const isWaiting = status === 'waiting';
  const isPending = status === 'pending';

  const ts = formatTS(completedAt);

  /* ─── contenedor externo ─────────────────────────────────────────── */
  const containerClass = [
    'rounded-2xl border transition-all duration-200 overflow-hidden',
    isDone    ? 'bg-white border-emerald-100'
    : isActive  ? 'bg-white border-blue-300 ring-4 ring-blue-50 shadow-sm'
    : isWaiting ? 'bg-amber-50/40 border-amber-200'
    : /* pending */ 'bg-white/70 border-dashed border-slate-200',
  ].join(' ');

  /* ─── burbuja numérica ───────────────────────────────────────────── */
  const bubbleClass = [
    'w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-sm font-semibold transition-colors duration-200',
    isDone    ? 'bg-emerald-50 text-emerald-600'
    : isActive  ? 'bg-blue-600 text-white shadow-sm shadow-blue-200'
    : isWaiting ? 'bg-amber-100 text-amber-700'
    : /* pending */ 'bg-slate-100 text-slate-400',
  ].join(' ');

  const isExpandable = isDone || isWaiting;
  const bodyVisible = isActive || (isExpandable && expanded);

  return (
    <div className={containerClass}>

      {/* ── Encabezado del paso ──────────────────────────────────────── */}
      <div
        role={isExpandable ? 'button' : undefined}
        tabIndex={isExpandable ? 0 : undefined}
        aria-expanded={isExpandable ? expanded : undefined}
        onClick={isExpandable ? () => setExpanded((v) => !v) : undefined}
        onKeyDown={isExpandable ? (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setExpanded((v) => !v);
          }
        } : undefined}
        className={[
          'flex items-center gap-3 px-3 py-3 sm:px-5',
          isExpandable ? 'cursor-pointer select-none' : 'cursor-default',
        ].join(' ')}
      >
        {/* Burbuja */}
        <div className={bubbleClass}>
          {isDone ? <FiCheck size={16} /> : isWaiting ? <FiClock size={15} /> : isPending ? <FiLock size={14} /> : stepNumber}
        </div>

        {/* Título + actor */}
        <div className="flex-1 min-w-0">
          <p className={[
            'text-sm font-semibold leading-tight',
            isDone    ? 'text-slate-700'
            : isActive  ? 'text-slate-900'
            : isWaiting ? 'text-amber-900'
            : 'text-slate-500',
          ].join(' ')}>
            {title}
          </p>
          {actor && (
            <p className={`text-[11px] mt-0.5 ${isWaiting ? 'text-amber-700' : 'text-slate-500'}`}>
              Responsable: {actor}
            </p>
          )}
        </div>

        {/* Badge de estado + flecha */}
        <div className="flex items-center gap-1.5 shrink-0">
          {bodyVisible && children && (
            <button
              type="button"
              onClick={(event) => { event.stopPropagation(); setModalOpen(true); }}
              title="Abrir este paso en grande"
              aria-label={`Abrir en grande: ${title}`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-sky-50 hover:text-blue-600 cursor-pointer"
            >
              <FiMaximize2 size={13} />
            </button>
          )}
          {isDone ? (
            <>
              {ts && (
                <span className="text-[11px] text-slate-500 tabular-nums hidden sm:inline">{ts}</span>
              )}
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-semibold px-2 py-0.5 rounded-full bg-emerald-50">
                <FiCheckCircle size={10} /> <span className="hidden sm:inline">Realizado</span>
              </span>
              <FiChevronDown
                size={14}
                className={`text-slate-400 transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
              />
            </>
          ) : isActive ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-blue-600 text-white">
              <FiZap size={10} /> <span className="hidden sm:inline">Te toca</span>
            </span>
          ) : isWaiting ? (
            <>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">
                <FiClock size={10} /> <span className="hidden sm:inline">Esperando</span>
              </span>
              <FiChevronDown
                size={14}
                className={`text-amber-400 transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
              />
            </>
          ) : (
            /* pending */
            <span className="hidden text-[11px] font-medium text-slate-400 sm:inline">Bloqueado</span>
          )}
        </div>
      </div>

      {/* ── Contenido del paso ───────────────────────────────────────── */}
      <AnimatePresence initial={false}>
        {bodyVisible && !modalOpen && (
          <motion.div
            key="step-body"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: EASE }}
            className="overflow-hidden"
          >
            <div className={[
              'px-4 pb-5 border-t sm:px-5',
              isDone    ? 'border-emerald-50'
              : isWaiting ? 'border-amber-100'
              : 'border-slate-100',
            ].join(' ')}>
              {/* Banner "en manos de otro rol" para waiting */}
              {isWaiting && (
                <div className="mt-3 mb-3 flex items-center gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  <FiClock size={12} className="shrink-0 text-amber-600" />
                  <span>
                    Este paso está en manos de <strong>{actor}</strong>. Puedes seguir el avance aquí.
                  </span>
                </div>
              )}
              <div className="mt-4">
                {children}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Portal: los contenedores animados (framer-motion) usan transform y atraparian el fixed del modal. */}
      {modalOpen && bodyVisible && createPortal(
        <Modal
          open
          onClose={() => setModalOpen(false)}
          title={`${typeof stepNumber !== 'undefined' ? `${stepNumber}. ` : ''}${title}`}
          maxWidth="max-w-5xl"
        >
          {actor && <p className="mb-4 text-xs text-slate-500">Responsable: {actor}</p>}
          {children}
        </Modal>,
        document.body,
      )}

      {/* ── Mensaje de paso pendiente ─────────────────────────────────── */}
      {isPending && (
        <div className="px-4 pb-3 sm:px-5">
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <FiLock size={11} />
            {pendingHint || 'Disponible cuando los pasos anteriores estén completados'}
          </p>
        </div>
      )}
    </div>
  );
};

export default WorkflowStep;
