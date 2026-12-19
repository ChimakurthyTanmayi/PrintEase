import {
  CheckCircle2,
  Clock,
  Printer,
  PackageCheck,
  XCircle,
  Send,
} from 'lucide-react';
import type { OrderStatus } from '../types/printease.ts';

export function StatusIndicator({ status }: { status: OrderStatus }) {
  switch (status) {
    case 'Submitted':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 whitespace-nowrap">
          <Send className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span>Submitted</span>
        </span>
      );
    case 'Awaiting Approval':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>Awaiting Approval</span>
        </span>
      );
    case 'Approved':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
          <span>Approved</span>
        </span>
      );
    case 'Printing':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 whitespace-nowrap">
          <Printer className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          <span>Printing</span>
        </span>
      );
    case 'Ready for Collection':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
          <PackageCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>Ready for Collection</span>
        </span>
      );
    case 'Rejected':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
          <span>Rejected</span>
        </span>
      );
  }
}
