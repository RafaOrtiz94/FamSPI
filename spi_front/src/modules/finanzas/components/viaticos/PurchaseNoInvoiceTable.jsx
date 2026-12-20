import React from 'react';
import { FiFileText, FiEdit2, FiTrash2, FiCheck, FiX } from 'react-icons/fi';
import { useState } from 'react';
import { useConfirmDialog } from '../../../../core/ui/components/ReasonModal';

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
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
      isWithCard ? 'bg-sky-50 text-sky-700' : 'bg-amber-50 text-amber-700'
    }`}>
      {getExpenseModeLabel(value)}
    </span>
  );
};

export default function PurchaseNoInvoiceTable({ purchases = [], onUpdate = null, onDelete = null }) {
  const [confirm, confirmDialog] = useConfirmDialog();
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState({});
  if (!purchases.length) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-200 py-8 text-center">
        <FiFileText className="h-8 w-8 text-slate-300" />
        <p className="text-xs text-slate-600">No hay compras sin factura registradas</p>
      </div>
    );
  }

  return (
    <>
      {confirmDialog}
    <div className="overflow-x-auto rounded-2xl border border-slate-200">
      <table className="w-full">
        <thead className="bg-slate-50">
          <tr>
            <th className="px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">Fecha</th>
            <th className="px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">Descripcion</th>
            <th className="px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">Modo</th>
            <th className="px-3 py-2.5 text-right text-xs font-semibold uppercase tracking-wide text-slate-600">Total</th>
            <th className="px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">Liquidacion</th>
            <th className="px-3 py-2.5 text-center text-xs font-semibold uppercase tracking-wide text-slate-600">Archivo</th>
            <th className="px-3 py-2.5 text-center text-xs font-semibold uppercase tracking-wide text-slate-600">Acciones</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {purchases.map((purchase) => {
            const isWithCard = purchase.expense_mode === 'with_card';
            const editing = editingId === purchase.id;
            if (editing) return <tr key={purchase.id} className="bg-sky-50">
              <td className="px-3 py-2"><input type="date" value={draft.purchase_date || ''} onChange={e => setDraft({...draft, purchase_date:e.target.value})} className="w-full rounded border px-2 py-1 text-xs" /></td>
              <td className="px-3 py-2"><input value={draft.description || ''} onChange={e => setDraft({...draft, description:e.target.value})} className="w-full rounded border px-2 py-1 text-xs" /><input value={draft.justification || ''} onChange={e => setDraft({...draft, justification:e.target.value})} className="mt-1 w-full rounded border px-2 py-1 text-xs" /></td>
              <td className="px-3 py-2"><select value={draft.expense_mode || ''} onChange={e => setDraft({...draft, expense_mode:e.target.value})} className="rounded border px-2 py-1 text-xs"><option value="with_card">Con tarjeta</option><option value="without_card">Sin tarjeta</option></select></td>
              <td className="px-3 py-2"><input type="number" step="0.01" value={draft.total || ''} onChange={e => setDraft({...draft, total:e.target.value})} className="w-full rounded border px-2 py-1 text-xs text-right" /></td>
              <td colSpan="2" className="px-3 py-2 text-center"><button type="button" onClick={() => { onUpdate?.(purchase.id, {...draft, total:Number(draft.total)}); setEditingId(null); }} className="mr-2 text-emerald-700"><FiCheck size={15} /></button><button type="button" onClick={() => setEditingId(null)} className="text-slate-600"><FiX size={15} /></button></td>
            </tr>;
            return (
              <tr key={purchase.id} className="bg-white transition-colors hover:bg-slate-50">
                <td className="px-3 py-2.5 font-mono text-xs text-slate-900">{fmtDate(purchase.purchase_date)}</td>
                <td className="px-3 py-2.5 max-w-[260px]">
                  <p className="truncate text-xs text-slate-900">{purchase.description}</p>
                  {purchase.justification && (
                    <p className="mt-0.5 truncate text-xs text-slate-600">{purchase.justification}</p>
                  )}
                </td>
                <td className="px-3 py-2.5"><ExpenseModeBadge value={purchase.expense_mode} /></td>
                <td className="px-3 py-2.5 text-right font-mono text-sm font-semibold text-slate-900">{toMoney(purchase.total)}</td>
                <td className="px-3 py-2.5 text-xs text-slate-600">
                  {isWithCard ? 'Pago al banco' : 'Devolucion'}
                </td>
                <td className="px-3 py-2.5 text-center">
                  {purchase.file_id ? (
                    <button
                      className="cursor-pointer text-slate-600 transition hover:text-sky-700 focus:outline-none"
                      title="Ver justificante"
                    >
                      <FiFileText size={14} />
                    </button>
                  ) : (
                    <span className="text-slate-300">—</span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-center"><button type="button" title="Editar" onClick={() => { setEditingId(purchase.id); setDraft({ description:purchase.description || '', justification:purchase.justification || '', purchase_date:String(purchase.purchase_date || '').slice(0,10), expense_mode:purchase.expense_mode || 'without_card', total:purchase.total || '' }); }} className="mr-2 text-slate-600 hover:text-sky-700"><FiEdit2 size={14} /></button><button type="button" title="Eliminar" onClick={async () => { if (await confirm({ title: 'Eliminar compra sin factura', description: `Vas a quitar «${purchase.description || 'esta compra'}» del viático.`, confirmLabel: 'Eliminar', destructive: true })) onDelete?.(purchase.id); }} className="text-slate-600 hover:text-rose-700"><FiTrash2 size={14} /></button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    </>
  );
}
