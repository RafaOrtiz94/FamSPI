import React, { createContext, useContext } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  FiActivity, FiAward, FiBookOpen, FiBox, FiCalendar, FiCheckCircle, FiClipboard, FiClock, FiFileText,
  FiGitCommit, FiGlobe, FiGrid, FiMail, FiPackage, FiPenTool, FiSearch, FiShield, FiTool, FiTrendingUp,
  FiTruck, FiUsers, FiZap,
} from 'react-icons/fi';
import IconIllustration from '../../../../../core/ui/components/IconIllustration';
import { SectionCard, fadeUp } from '../../../../../core/ui/components/PageKit';
import TabBadge from '../../components/TabBadge';

/*
 * Piezas comunes de las pestañas del expediente (skill diseno-ui-spi, esqueleto C):
 * cabecera de etapa ilustrada con responsable y "Te toca aquí", tarjetas de sección
 * y cuerpo con el mismo espaciado en todas las pestañas.
 */

export const STAGE_META = {
  resumen:         { icon: FiActivity,   accents: [FiCheckCircle, FiClock, FiZap],     tone: 'sky',     responsible: null },
  comercial:       { icon: FiTrendingUp, accents: [FiUsers, FiFileText],               tone: 'sky',     responsible: 'Asesor / Backoffice Comercial' },
  flujo_comercial: { icon: FiTrendingUp, accents: [FiPenTool, FiUsers, FiFileText],    tone: 'sky',     responsible: 'Asesor / Backoffice Comercial' },
  cumplimiento:    { icon: FiClipboard,  accents: [FiCheckCircle, FiFileText],         tone: 'sky',     responsible: 'ACP Comercial' },
  disponibilidad:  { icon: FiSearch,     accents: [FiBox, FiMail, FiCheckCircle],      tone: 'sky',     responsible: 'Jefe de Operaciones' },
  acp:             { icon: FiGlobe,      accents: [FiCalendar, FiCheckCircle],         tone: 'sky',     responsible: 'ACP Comercial · Jefe de Operaciones' },
  contrato:        { icon: FiFileText,   accents: [FiPenTool, FiShield, FiCheckCircle], tone: 'sky',    responsible: 'Backoffice / ACP Comercial' },
  logistica:       { icon: FiTruck,      accents: [FiPackage, FiCalendar, FiCheckCircle], tone: 'amber', responsible: 'Logística / Operaciones' },
  tecnica:         { icon: FiTool,       accents: [FiClipboard, FiCalendar, FiCheckCircle], tone: 'sky',  responsible: 'Servicio Técnico' },
  entrenamiento:   { icon: FiBookOpen,   accents: [FiUsers, FiAward, FiCheckCircle],   tone: 'emerald', responsible: 'Servicio Técnico / Comercial' },
  insumos:         { icon: FiGrid,       accents: [FiPackage, FiTruck, FiActivity],    tone: 'sky',     responsible: 'ACP Comercial / Operaciones' },
  timeline:        { icon: FiGitCommit,  accents: [FiClock, FiCalendar],               tone: 'slate',   responsible: null },
  auditoria:       { icon: FiShield,     accents: [FiClipboard, FiClock],              tone: 'slate',   responsible: null },
};

// Lo provee PurchaseExpedienteDetail: próxima acción del usuario y estado de cada etapa.
const StageContext = createContext({});
export const StageProvider = StageContext.Provider;
export const useStageInfo = () => useContext(StageContext);

/**
 * Cabecera de cada pestaña.
 * stage: id de la pestaña (clave de STAGE_META) · status: estado para TabBadge · actions: botones opcionales.
 */
export function StageHeader({ stage, title, subtitle, status, badgeLabel, badgeVariant, actions, children }) {
  const reduce = useReducedMotion();
  const meta = STAGE_META[stage] || STAGE_META.resumen;
  const { nextAction, waitingState } = useStageInfo();
  const isMine = nextAction?.tabId === stage;
  return (
    <motion.section
      {...fadeUp(reduce)}
      className="relative overflow-hidden rounded-3xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 px-4 py-4 sm:px-6"
    >
      <div className="pointer-events-none absolute -right-14 -top-14 h-40 w-40 rounded-full bg-sky-200/40 blur-3xl" aria-hidden="true" />
      <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center">
        <IconIllustration icon={meta.icon} accents={meta.accents} tone={meta.tone} size="sm" className="hidden sm:block" />
        <div className="min-w-0 flex-1">
          {meta.responsible && (
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-700">Responsable · {meta.responsible}</p>
          )}
          <h2 className="mt-0.5 text-lg font-semibold text-slate-900 sm:text-xl">{title}</h2>
          {subtitle && <p className="mt-0.5 max-w-2xl text-sm text-slate-600">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
          {actions}
          {(status || badgeLabel || badgeVariant) && <TabBadge status={status} variant={badgeVariant} label={badgeLabel} className="!text-[11px] !px-2.5 !py-1" />}
        </div>
      </div>
      {isMine && nextAction?.description && (
        <div className={`relative mt-3 flex items-start gap-2 rounded-2xl border px-3 py-2 text-sm ${
          nextAction.urgent ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-blue-100 bg-white text-blue-800'
        }`}>
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${nextAction.urgent ? 'bg-amber-100 text-amber-600' : 'bg-blue-600 text-white'}`}>
            <FiZap size={13} />
          </span>
          <span><strong className="font-semibold">Te toca aquí:</strong> {nextAction.description}</span>
        </div>
      )}
      {!isMine && !nextAction && waitingState && stage !== 'resumen' && stage !== 'timeline' && (
        <p className="relative mt-3 flex items-center gap-2 text-xs text-slate-500">
          <FiClock size={12} /> En espera de {waitingState.waitingFor}: {waitingState.description}
        </p>
      )}
      {children && <div className="relative mt-3">{children}</div>}
    </motion.section>
  );
}

/** Tarjeta de sección dentro de una pestaña (SectionCard del kit con cuerpo acolchado). */
export function StageCard({ icon, tone, title, subtitle, actions, children, index = 1, className = '', bodyClassName = 'p-5' }) {
  return (
    <SectionCard icon={icon} tone={tone} title={title} subtitle={subtitle} actions={actions} index={index} className={className}>
      <div className={bodyClassName}>{children}</div>
    </SectionCard>
  );
}

/** Contenedor de cada pestaña: cabecera + bloques con el mismo espaciado. */
export function StageLayout({ children, className = '' }) {
  return <div className={`flex min-w-0 flex-col gap-4 ${className}`}>{children}</div>;
}
