import { AlertTriangle, ArrowLeftRight, ArrowUpRight, Check, XCircle } from 'lucide-react';
import { BinderStatus } from '../types';
import { isBinderOverdue } from '../lib/imageUtils';

interface StatusIndicatorProps {
  status: BinderStatus;
  dueDate?: string | null;
  borrower?: string | null;
}

export function StatusIndicator({ status, dueDate, borrower }: StatusIndicatorProps) {
  const overdue = isBinderOverdue(status, dueDate ?? null);

  if (overdue) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>Overdue{borrower ? ` · ${borrower}` : ''}</span>
      </span>
    );
  }

  switch (status) {
    case 'available':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>Available</span>
        </span>
      );
    case 'borrowed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
          <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          <span>Borrowed{borrower ? ` · ${borrower}` : ''}</span>
        </span>
      );
    case 'relocated':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 whitespace-nowrap">
          <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
          <span>Relocated</span>
        </span>
      );
    case 'missing':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Missing</span>
        </span>
      );
  }
}
