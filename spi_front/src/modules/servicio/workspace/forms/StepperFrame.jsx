import React, { useEffect, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { FiCheck, FiChevronLeft, FiChevronRight, FiCheckCircle } from "react-icons/fi";
import Button from "../../../../core/ui/components/Button";
import "../../design/tokens.css";

/** Éxito: círculo que se llena, check que se dibuja y destellos que salen hacia afuera. */
export const SuccessIllustration = ({ className = "h-28 w-28" }) => {
  const reduce = useReducedMotion();
  const rays = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);
  return (
    <svg viewBox="0 0 120 120" className={className} role="img" aria-label="Registro completado">
      {rays.map((a, i) => (
        <motion.line
          key={i}
          x1={60 + Math.cos(a) * 40}
          y1={60 + Math.sin(a) * 40}
          x2={60 + Math.cos(a) * 52}
          y2={60 + Math.sin(a) * 52}
          style={{ stroke: i % 2 ? "var(--st-accent)" : "var(--st-success)", strokeWidth: 4, strokeLinecap: "round", fill: "none" }}
          initial={reduce ? false : { pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: reduce ? 1 : [0, 1, 0.35] }}
          transition={{ delay: 0.55 + i * 0.03, duration: 0.6 }}
        />
      ))}
      <motion.circle
        cx="60"
        cy="60"
        r="32"
        style={{ fill: "var(--st-success)", transformBox: "fill-box", transformOrigin: "center" }}
        initial={reduce ? false : { scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 15 }}
      />
      <motion.path
        d="M46 61 L56 71 L76 50"
        style={{ fill: "none", stroke: "#fff", strokeWidth: 7, strokeLinecap: "round", strokeLinejoin: "round" }}
        initial={reduce ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ delay: 0.3, duration: 0.45, ease: "easeOut" }}
      />
    </svg>
  );
};

/** Progreso: barra que avanza + chips de paso (los ya hechos se pueden revisar). */
const StepProgress = ({ steps, currentStep, completedSteps, onStepClick }) => {
  const railRef = useRef(null);
  useEffect(() => {
    const active = railRef.current?.querySelector('[data-active="true"]');
    active?.scrollIntoView?.({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [currentStep]);
  const reachable = (index) => index <= Math.max(...completedSteps, -1) + 1;
  const pct = ((currentStep + 1) / steps.length) * 100;
  return (
    <div className="space-y-3">
      <div className="h-1.5 overflow-hidden rounded-full" style={{ background: "var(--st-surface-sunken)" }}>
        <motion.div className="h-full rounded-full" style={{ background: "var(--st-accent)" }} initial={false} animate={{ width: `${pct}%` }} transition={{ type: "spring", stiffness: 120, damping: 20 }} />
      </div>
      <div ref={railRef} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {steps.map((step, index) => {
          const done = completedSteps.has(index) && index !== currentStep;
          const active = index === currentStep;
          const canGo = reachable(index);
          return (
            <button
              key={step.id || index}
              type="button"
              data-active={active}
              disabled={!canGo}
              onClick={() => canGo && onStepClick?.(index)}
              title={step.title}
              className="flex shrink-0 items-center gap-1.5 rounded-full border py-1 pl-1 pr-3 text-xs font-semibold transition-colors disabled:cursor-not-allowed"
              style={{
                borderColor: active ? "var(--st-accent)" : done ? "var(--st-success)" : "var(--st-border)",
                background: active ? "var(--st-accent-soft)" : "var(--st-surface)",
                color: active ? "var(--st-accent-strong)" : done ? "var(--st-success)" : canGo ? "var(--st-text-muted)" : "var(--st-text-faint)",
              }}
            >
              <span
                className="flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold"
                style={{ background: active ? "var(--st-accent)" : done ? "var(--st-success)" : "var(--st-surface-sunken)", color: active || done ? "#fff" : "inherit" }}
              >
                {done ? <FiCheck size={11} /> : index + 1}
              </span>
              <span className="max-w-[160px] truncate">{step.short || step.title}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/**
 * Marco común de los formularios de campo por pasos: progreso, título del paso, contenido con
 * transición, y navegación fija abajo. El formulario (react-hook-form) lo maneja cada stepper.
 */
export const StepperFrame = ({
  title,
  subtitle,
  steps,
  currentStep,
  completedSteps,
  onStepClick,
  onPrev,
  onNext,
  onSubmit,
  submitting = false,
  submitLabel = "Completar registro",
  showTitle = true,
  maxWidth = "max-w-4xl",
  extra = null,
  children,
}) => {
  const reduce = useReducedMotion();
  const step = steps[currentStep] || {};
  const isLast = currentStep === steps.length - 1;
  return (
    <div className={`st-scope st-form mx-auto w-full ${maxWidth} space-y-5`}>
      {showTitle && title ? (
        <div>
          <h2 className="text-xl font-semibold" style={{ color: "var(--st-text)" }}>{title}</h2>
          {subtitle ? <p className="mt-0.5 text-sm" style={{ color: "var(--st-text-muted)" }}>{subtitle}</p> : null}
        </div>
      ) : null}
      <StepProgress steps={steps} currentStep={currentStep} completedSteps={completedSteps} onStepClick={onStepClick} />
      <form onSubmit={onSubmit} className="space-y-5">
        <AnimatePresence mode="wait">
          <motion.section
            key={currentStep}
            initial={reduce ? false : { opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: -24 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="rounded-[var(--st-radius-lg)] border p-4 sm:p-6"
            style={{ borderColor: "var(--st-border)", background: "var(--st-surface)", boxShadow: "var(--st-shadow-card)" }}
          >
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--st-accent)" }}>Paso {currentStep + 1} de {steps.length}</p>
            <h3 className="mt-1 text-lg font-semibold" style={{ color: "var(--st-text)" }}>{step.title}</h3>
            {step.description ? <p className="mt-0.5 text-sm" style={{ color: "var(--st-text-muted)" }}>{step.description}</p> : null}
            <div className="mt-5">{children}</div>
          </motion.section>
        </AnimatePresence>
        {extra}
        <div className="sticky bottom-0 z-[1] -mx-1 flex items-center justify-between gap-2 rounded-[var(--st-radius-lg)] border px-3 py-2.5" style={{ borderColor: "var(--st-border)", background: "var(--st-surface)", boxShadow: "var(--st-shadow-raised)" }}>
          <Button type="button" variant="secondary" leftIcon={FiChevronLeft} onClick={onPrev} disabled={currentStep === 0}>Anterior</Button>
          <span className="hidden text-xs sm:block" style={{ color: "var(--st-text-faint)" }}>{Math.round(((currentStep + 1) / steps.length) * 100)}% del formulario</span>
          {isLast ? (
            <Button type="submit" leftIcon={FiCheckCircle} loading={submitting}>{submitLabel}</Button>
          ) : (
            <Button type="button" rightIcon={FiChevronRight} onClick={onNext}>Siguiente</Button>
          )}
        </div>
      </form>
    </div>
  );
};

/** Pantalla de cierre: ilustración de éxito, mensaje, resumen y acción para empezar otro registro. */
export const StepperDone = ({ title = "¡Registro completado!", message, children, actionLabel, onAction, actionIcon }) => (
  <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="st-scope st-form mx-auto w-full max-w-3xl space-y-5 text-center">
    <SuccessIllustration className="mx-auto h-32 w-32" />
    <div>
      <h2 className="text-2xl font-semibold" style={{ color: "var(--st-text)" }}>{title}</h2>
      {message ? <p className="mt-1 text-sm" style={{ color: "var(--st-text-muted)" }}>{message}</p> : null}
    </div>
    {children ? (
      <div className="rounded-[var(--st-radius-lg)] border p-5 text-left" style={{ borderColor: "var(--st-border)", background: "var(--st-surface)" }}>{children}</div>
    ) : null}
    {onAction ? (
      <div className="flex justify-center">
        <Button leftIcon={actionIcon} onClick={onAction}>{actionLabel}</Button>
      </div>
    ) : null}
  </motion.div>
);
