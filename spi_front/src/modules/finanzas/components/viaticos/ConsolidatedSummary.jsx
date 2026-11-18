import React from 'react';
import { FiFileText } from 'react-icons/fi';

const toMoney = (v) =>
  new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
    .format(Number.isFinite(Number(v)) ? Number(v) : 0);

const surfaceClass = 'rounded-2xl border border-fam-border bg-fam-surface ';

export default function ConsolidatedSummary({ allowance = {} }) {
  const sri = Number(allowance.total_sri_invoices) || 0;
  const manual = Number(allowance.total_manual_notes) || 0;
  const purchases = Number(allowance.total_purchases_no_invoice) || 0;
  const consolidated = Number(allowance.total_consolidated) || 0;
  const excludedKmExpenses = Number(allowance.excluded_km_expense_amount) || 0;
  const kmReimbursement = Number(allowance.km_reimbursement_amount) || 0;
  const payable = Number(allowance.amount) || 0;
  const deducible = Number(allowance.deducible_10_percent) || 0;
  const kmRateApplied = allowance.km_rate_applied !== null && allowance.km_rate_applied !== undefined && String(allowance.km_rate_applied).trim() !== "";
  const isEmpty = sri === 0 && manual === 0 && purchases === 0;

  return (
    <div className={`${surfaceClass} p-5`}>
      <p className="mb-4 text-sm font-semibold text-fam-text">Resumen de gastos</p>

      {isEmpty ? (
        <div className="flex flex-col items-center gap-2 py-4 text-center">
          <FiFileText className="h-8 w-8 text-slate-300" />
          <p className="text-xs text-fam-muted">Sin documentos registrados aún</p>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-fam-muted">Total facturas SRI</span>
              <span className="font-mono text-sm text-fam-text">{toMoney(sri)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-fam-muted">Total notas manuales</span>
              <span className="font-mono text-sm text-fam-text">{toMoney(manual)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-fam-muted">Total compras sin factura</span>
              <span className="font-mono text-sm text-fam-text">{toMoney(purchases)}</span>
            </div>
          </div>

          <div className="my-4 border-t border-fam-border" />

          {(excludedKmExpenses > 0 || kmReimbursement > 0) && (
            <div className="mb-4 space-y-2 rounded-xl border border-indigo-100 bg-fam-info-bg px-3 py-2.5">
              {excludedKmExpenses > 0 && <div className="flex items-center justify-between"><span className="text-xs font-medium text-fam-warning">Facturas no reembolsables ({kmRateApplied ? "con tarifa por km solo cuentan alimentacion y hospedaje" : "segun validacion"})</span><span className="font-mono text-sm font-semibold text-fam-warning">− {toMoney(excludedKmExpenses)}</span></div>}
              {kmReimbursement > 0 && <div className="flex items-center justify-between"><span className="text-xs font-medium text-fam-info">Liquidacion por kilometraje</span><span className="font-mono text-sm font-semibold text-fam-info">+ {toMoney(kmReimbursement)}</span></div>}
            </div>
          )}

          <div className="flex items-baseline justify-between">
            <span className="text-sm font-semibold text-fam-text">Total liquidable</span>
            <span className="font-mono text-xl font-bold text-fam-text">{toMoney(payable || consolidated)}</span>
          </div>

          {deducible > 0 && (
            <div className="mt-3 flex items-center justify-between rounded-xl bg-fam-warning-bg px-3 py-2">
              <span className="text-xs font-medium text-fam-warning">Deducible 10%</span>
              <span className="font-mono text-sm font-semibold text-fam-warning">{toMoney(deducible)}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
