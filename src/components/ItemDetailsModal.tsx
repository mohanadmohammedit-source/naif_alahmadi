import React, { useState, useMemo } from 'react';
import { X, Printer, Share2, Check, AlertCircle, CheckCircle2, Copy } from 'lucide-react';
import { DailySheet } from '../types';

export interface ItemDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  partyType: 'grocery' | 'supplier';
  partyName: string;
  partyCode?: string;
  partyId: string;
  date: string;
  dayName?: string;
  sheet?: DailySheet | null;
  postedAmount?: number;
}

export const ItemDetailsModal: React.FC<ItemDetailsModalProps> = ({
  isOpen,
  onClose,
  partyType,
  partyName,
  partyCode,
  partyId,
  date,
  dayName,
  sheet,
  postedAmount,
}) => {
  const [copied, setCopied] = useState(false);

  // Filter items specifically for this party (grocery or supplier) from the historical sheet
  const items = useMemo(() => {
    if (!sheet || !sheet.rows) return [];

    if (partyType === 'grocery') {
      return sheet.rows
        .filter((r) => (Number(r.quantities?.[partyId]) || 0) > 0)
        .map((r) => {
          const qty = Number(r.quantities[partyId]) || 0;
          const unitPrice = Number(r.costPrice) || 0;
          const subtotal = Math.round(qty * unitPrice * 100) / 100;
          return {
            id: r.id,
            name: r.itemName,
            unit: r.unit || 'وحدة',
            quantity: qty,
            unitPrice,
            subtotal,
          };
        });
    } else {
      // partyType === 'supplier'
      const cleanTargetName = (partyName || '').replace(' (مورد إضافي)', '').trim();
      return sheet.rows
        .filter((r) => {
          const cleanRowSupplier = (r.supplierName || '').replace(' (مورد إضافي)', '').trim();
          return (
            r.supplierId === partyId ||
            (!r.supplierId && (r.supplierName === partyName || cleanRowSupplier === cleanTargetName))
          );
        })
        .map((r) => {
          const sumGQty = Object.values(r.quantities || {}).reduce(
            (acc, q) => acc + (Number(q) || 0),
            0
          );
          const qty = (Number(r.totalQuantity) || 0) > 0 ? Number(r.totalQuantity) : sumGQty;
          const unitPrice = Number(r.costPrice) || 0;
          const subtotal = Math.round(qty * unitPrice * 100) / 100;
          return {
            id: r.id,
            name: r.itemName,
            unit: r.unit || 'وحدة',
            quantity: qty,
            unitPrice,
            subtotal,
          };
        })
        .filter((i) => i.quantity > 0);
    }
  }, [sheet, partyType, partyId, partyName]);

  const totalCalculated = useMemo(() => {
    return Math.round(items.reduce((sum, item) => sum + item.subtotal, 0) * 100) / 100;
  }, [items]);

  const totalQuantity = useMemo(() => {
    return Math.round(items.reduce((sum, item) => sum + item.quantity, 0) * 100) / 100;
  }, [items]);

  const discrepancy = useMemo(() => {
    if (postedAmount === undefined) return null;
    const diff = Math.round((totalCalculated - postedAmount) * 100) / 100;
    return diff !== 0 ? diff : null;
  }, [totalCalculated, postedAmount]);

  if (!isOpen) return null;

  const displayDay = dayName || sheet?.dayName || '';
  const dateFormatted = displayDay ? `${displayDay} — ${date}` : date;

  const handlePrint = () => {
    window.print();
  };

  const handleShare = async () => {
    const textLines = [
      `📋 *كشف تفصيل الأصناف*`,
      `الجهة: ${partyType === 'grocery' ? 'بصيرة البقالة' : 'المورد'}: ${partyName} ${partyCode ? `(${partyCode})` : ''}`,
      `التاريخ: ${dateFormatted}`,
      `---------------------------------`,
      ...items.map(
        (i, idx) =>
          `${idx + 1}. ${i.name} (${i.unit}): ${i.quantity} × ${i.unitPrice.toLocaleString()} = ${i.subtotal.toLocaleString()} ر.ي`
      ),
      `---------------------------------`,
      `إجمالي الأصناف: ${items.length}`,
      `إجمالي الكميات: ${totalQuantity}`,
      `الإجمالي النهائي: ${totalCalculated.toLocaleString()} ر.ي`,
      discrepancy !== null
        ? `⚠️ المبلغ المقيد بالحساب: ${postedAmount?.toLocaleString()} ر.ي (فرق: ${discrepancy.toLocaleString()} ر.ي)`
        : `✅ مطابق للحركة المقيدة في الحساب`,
    ];
    const text = textLines.join('\n');

    if (navigator.share) {
      try {
        await navigator.share({
          title: `كشف تفصيل الأصناف - ${partyName} - ${dateFormatted}`,
          text: text,
        });
        return;
      } catch (err) {
        // Fallback to clipboard if share was canceled or failed
      }
    }

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (err) {
      // Ignore
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-md overflow-y-auto">
      <div className="relative w-full max-w-3xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden my-6 max-h-[92vh] flex flex-col">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 bg-[#0c2461] text-white shrink-0 print:bg-white print:text-black print:border-b-2 print:border-black">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-400 text-[#0c2461] flex items-center justify-center font-black shadow-xs">
              📄
            </div>
            <div>
              <h3 className="font-bold text-base sm:text-lg flex items-center gap-2">
                <span>كشف تفصيل الأصناف</span>
                <span className="text-xs font-normal text-amber-200 bg-white/10 px-2 py-0.5 rounded-md">
                  {partyType === 'grocery' ? 'مسحوبات بقالة' : 'توريدات مورد'}
                </span>
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">
                <strong className="text-white font-bold">{partyName}</strong>
                {partyCode && <span className="mr-1">({partyCode})</span>}
                {' • '}
                <span className="font-mono text-amber-300">{dateFormatted}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-900 bg-amber-400 hover:bg-amber-300 rounded-xl transition-all shadow-xs cursor-pointer active:scale-95"
              title="طباعة الكشف التفصيلي"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-all shadow-xs cursor-pointer active:scale-95"
              title="مشاركة أو نسخ الكشف"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Share2 className="w-3.5 h-3.5" />}
              <span>{copied ? 'تم النسخ!' : 'مشاركة'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
              title="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-slate-50/50 print:bg-white print:p-0">
          {/* Metadata Card */}
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 mb-4 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-medium">الجهة:</span>
              <span className="font-bold text-slate-900 text-sm">{partyName}</span>
              {partyCode && (
                <span className="px-2 py-0.5 rounded-md bg-slate-100 font-mono font-bold text-slate-700">
                  {partyCode}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-medium">تاريخ الكشف:</span>
              <span className="font-bold font-mono text-slate-900">{dateFormatted}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-medium">حالة الكشف:</span>
              <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                كشف معتمد ومرحّل دفترياً
              </span>
            </div>
          </div>

          {/* Items Table */}
          {items.length === 0 ? (
            <div className="p-8 text-center bg-white rounded-2xl border border-dashed border-slate-300 text-slate-500 text-sm">
              <AlertCircle className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <span>لا توجد أصناف مسجلة لهذه الجهة في كشف هذا اليوم ({date}).</span>
              {postedAmount !== undefined && postedAmount > 0 && (
                <div className="mt-2 text-xs text-amber-700 font-bold">
                  المبلغ المسجل في كشف الحساب: {postedAmount.toLocaleString()} ر.ي
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto scrollbar-thin">
                <table className="w-full text-right border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-[#0c2461] text-white print:bg-slate-200 print:text-black">
                      <th className="p-2.5 text-center w-12 font-bold">#</th>
                      <th className="p-2.5 font-bold">الصنف (الوحدة)</th>
                      <th className="p-2.5 text-center font-bold w-28">الكمية المسجلة</th>
                      <th className="p-2.5 text-center font-bold w-28">سعر الوحدة</th>
                      <th className="p-2.5 text-center font-bold w-32 bg-[#1e3799] print:bg-slate-300">
                        الإجمالي الفرعي
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item, idx) => (
                      <tr
                        key={item.id || idx}
                        className={`border-b border-slate-100 ${
                          idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/70'
                        }`}
                      >
                        <td className="p-2.5 text-center font-mono text-slate-400">{idx + 1}</td>
                        <td className="p-2.5 font-bold text-slate-900">
                          {item.name}{' '}
                          <span className="text-[11px] font-normal text-slate-500">
                            ({item.unit})
                          </span>
                        </td>
                        <td className="p-2.5 text-center font-mono font-bold text-[#006266] tabular-nums text-sm">
                          {item.quantity}
                        </td>
                        <td className="p-2.5 text-center font-mono text-slate-700 tabular-nums">
                          {item.unitPrice.toLocaleString()} ر.ي
                        </td>
                        <td className="p-2.5 text-center font-mono font-bold text-slate-900 tabular-nums bg-slate-50/50">
                          {item.subtotal.toLocaleString()} ر.ي
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100/90 font-bold border-t-2 border-slate-300 text-slate-900">
                      <td colSpan={2} className="p-3 text-right">
                        الإجمالي ({items.length} أصناف):
                      </td>
                      <td className="p-3 text-center font-mono text-sm text-[#006266] tabular-nums">
                        {totalQuantity}
                      </td>
                      <td className="p-3 text-center text-slate-400">-</td>
                      <td className="p-3 text-center font-mono text-base text-[#0c2461] bg-amber-100/50 tabular-nums">
                        {totalCalculated.toLocaleString()} ر.ي
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* Audit & Discrepancy Banner */}
          <div className="mt-4">
            {discrepancy === null ? (
              <div className="flex items-center gap-2 p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-800 font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  مطابق تماماً للقيد المحاسبي في كشف الحساب: <strong>{totalCalculated.toLocaleString()} ر.ي</strong>
                </span>
              </div>
            ) : (
              <div className="flex items-start gap-2.5 p-3.5 bg-amber-50 border border-amber-300 rounded-2xl text-xs text-amber-900 font-medium shadow-xs">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-amber-950 mb-0.5">ملاحظة مطابقة محاسبية (للقراءة فقط):</div>
                  <div>
                    مجموع تفاصيل الأصناف المحفوظة: <strong className="font-mono">{totalCalculated.toLocaleString()} ر.ي</strong>{' '}
                    | المبلغ المقيد في كشف الحساب: <strong className="font-mono">{postedAmount?.toLocaleString()} ر.ي</strong>{' '}
                    (الفارق: <strong className="font-mono text-rose-700">{discrepancy > 0 ? `+${discrepancy.toLocaleString()}` : discrepancy.toLocaleString()} ر.ي</strong>).
                  </div>
                  <div className="text-[11px] text-amber-800 mt-1">
                    * تم عرض الأرقام التاريخية الأصلية كما هي دون تعديل أو مساس بأي سجل مالي.
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Bar */}
        <div className="px-6 py-3.5 bg-slate-100 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 shrink-0 print:hidden">
          <div className="flex items-center gap-2">
            <span>عدد الأصناف: <strong className="text-slate-900 font-mono">{items.length}</strong></span>
            <span>•</span>
            <span>إجمالي القيمة: <strong className="text-[#0c2461] font-mono font-bold text-sm">{totalCalculated.toLocaleString()} ر.ي</strong></span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold rounded-xl transition-colors cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
