import React from 'react';
import { FiFileText } from 'react-icons/fi';

const toMoney = (value) =>
  new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
    .format(Number.isFinite(Number(value)) ? Number(value) : 0);

const fmtDate = (value) => {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('es-EC');
};

const getExpenseModeLabel = (value) => {
  if (value === 'with_card') return 'Con tarjeta';
  if (value === 'without_card') return 'Sin tarjeta';
  return 'Sin definir';
};

const ExpenseModeBadge = ({ value }) => {
  const isWithCard = value === 'with_card';
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
      isWithCard ? 'bg-fam-info-bg text-fam-info' : 'bg-fam-warning-bg text-fam-warning'
    }`}>
      {getExpenseModeLabel(value)}
    </span>
  );
};

export default function PurchaseNoInvoiceTable({ purchases = [] }) {
  if (!purchases.length) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-fam-border py-8 text-center">
        <FiFileText className="h-8 w-8 text-slate-300" />
        <p className="text-xs text-fam-muted">No hay compras sin factura registradas</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-fam-border">
      <table className="w-full">
        <thead className="bg-fam-subtle">
          <tr>
            <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-fam-muted">Fecha</th>
            <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-fam-muted">Descripcion</th>
            <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-fam-muted">Modo</th>
            <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-fam-muted">Total</th>
            <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-fam-muted">Liquidacion</th>
            <th className="px-3 py-2.5 text-center text-[11px] font-semibold uppercase tracking-wide text-fam-muted">Archivo</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-fam-border">
          {purchases.map((purchase) => {
            const isWithCard = purchase.expense_mode === 'with_card';
            return (
              <tr key={purchase.id} className="bg-fam-surface transition-colors hover:bg-fam-subtle">
                <td className="px-3 py-2.5 font-mono text-xs text-fam-text">{fmtDate(purchase.purchase_date)}</td>
                <td className="px-3 py-2.5 max-w-[260px]">
                  <p className="truncate text-xs text-fam-text">{purchase.description}</p>
                  {purchase.justification && (
                    <p className="mt-0.5 truncate text-[10px] text-fam-muted">{purchase.justification}</p>
                  )}
                </td>
                <td className="px-3 py-2.5"><ExpenseModeBadge value={purchase.expense_mode} /></td>
                <td className="px-3 py-2.5 text-right font-mono text-sm font-semibold text-fam-text">{toMoney(purchase.total)}</td>
                <td className="px-3 py-2.5 text-xs text-fam-muted">
                  {isWithCard ? 'Pago al banco' : 'Devolucion'}
                </td>
                <td className="px-3 py-2.5 text-center">
                  {purchase.file_id ? (
                    <button
                      className="cursor-pointer text-fam-muted transition hover:text-fam-info focus:outline-none"
                      title="Ver justificante"
                    >
                      <FiFileText size={14} />
                    </button>
                  ) : (
                    <span className="text-slate-300">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
