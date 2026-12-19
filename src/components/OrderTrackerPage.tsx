import React, { useEffect, useState } from 'react';
import {
  Search,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Printer,
  PackageCheck,
  XCircle,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { getOrderTrackingByCode } from '../lib/firestoreService.ts';
import { formatInr } from '../lib/pricing.ts';
import type { OrderStatus, OrderTrackingRecord } from '../types/printease.ts';
import { StatusIndicator } from './StatusBadge.tsx';

const STEPS: Array<{ status: OrderStatus; label: string; desc: string }> = [
  { status: 'Submitted', label: 'Submitted', desc: 'Documents uploaded to private vault' },
  { status: 'Awaiting Approval', label: 'Awaiting Approval', desc: 'Shop owner is reviewing your job' },
  { status: 'Approved', label: 'Approved', desc: 'Queued for printing at shop counter' },
  { status: 'Printing', label: 'Printing', desc: 'Currently printing your documents' },
  { status: 'Ready for Collection', label: 'Ready for Collection', desc: 'Pick up at the shop counter' },
];

function getStepIndex(status: OrderStatus): number {
  if (status === 'Submitted') return 0;
  if (status === 'Awaiting Approval') return 1;
  if (status === 'Approved') return 2;
  if (status === 'Printing') return 3;
  if (status === 'Ready for Collection') return 4;
  return -1;
}

export function OrderTrackerPage({
  initialOrderCode = '',
  onBack,
}: {
  initialOrderCode?: string;
  onBack: () => void;
}) {
  const [codeInput, setCodeInput] = useState(initialOrderCode);
  const [record, setRecord] = useState<OrderTrackingRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);

  const loadOrder = async (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    setLoading(true);
    setNotFound(false);
    try {
      const found = await getOrderTrackingByCode(clean);
      if (!found) {
        setRecord(null);
        setNotFound(true);
      } else {
        setRecord(found);
      }
    } catch {
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialOrderCode) {
      setCodeInput(initialOrderCode);
      void loadOrder(initialOrderCode);
    }
  }, [initialOrderCode]);

  // Real-time WebSocket tracking subscription for active orderCode
  useEffect(() => {
    if (!record?.orderCode) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

    ws.onopen = () => {
      setWsConnected(true);
      ws.send(JSON.stringify({ type: 'subscribe:order', orderCode: record.orderCode }));
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as {
          type?: string;
          orderCode?: string;
          status?: OrderStatus;
          updatedAt?: string;
        };
        if (msg.type === 'order:status' && msg.orderCode === record.orderCode && msg.status) {
          void loadOrder(record.orderCode);
        }
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onclose = () => setWsConnected(false);

    return () => {
      ws.close();
    };
  }, [record?.orderCode]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void loadOrder(codeInput);
  };

  const activeIdx = record ? getStepIndex(record.status) : -1;

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to PrintEase</span>
        </button>

        <div className="mt-4 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Track Print Order</h1>
          <p className="mt-1 text-sm text-slate-600">
            Enter your unique Order ID (for example <span className="font-mono text-slate-800">PE-8492-XK9M</span>) to check live progress.
          </p>

          <form onSubmit={handleSubmit} className="mt-5 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="PE-XXXX-XXXX"
                className="w-full pl-10 pr-4 min-h-[44px] rounded-xl border border-slate-300 text-sm font-mono uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="px-6 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {loading ? 'Checking...' : 'Check Status'}
            </button>
          </form>

          {notFound && (
            <div className="mt-6 p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-600">
              No order found matching <span className="font-mono font-semibold text-slate-900">{codeInput}</span>. Please double-check the Order ID from your submission receipt.
            </div>
          )}

          {record && (
            <div className="mt-8 border-t border-slate-200 pt-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-slate-900 text-sm">{record.orderCode}</span>
                    <span aria-hidden="true">·</span>
                    <span>{record.shopName}</span>
                    {wsConnected && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-700 font-medium">Live updates active</span>
                      </>
                    )}
                  </div>
                  <div className="mt-2">
                    <StatusIndicator status={record.status} />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void loadOrder(record.orderCode)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh</span>
                </button>
              </div>

              {record.status === 'Rejected' ? (
                <div className="mt-6 p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-3">
                  <XCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-rose-900">Print job rejected by shop</p>
                    <p className="mt-1 text-sm text-rose-800">
                      {record.rejectionReason || 'No reason provided. Please speak with the shop counter.'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="mt-6 space-y-4">
                  {STEPS.map((step, index) => {
                    const completed = index <= activeIdx;
                    const current = index === activeIdx;
                    return (
                      <div key={step.status} className="flex items-start gap-3.5">
                        <div
                          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 border ${
                            completed
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'bg-white border-slate-300 text-slate-400'
                          }`}
                        >
                          {step.status === 'Ready for Collection' ? (
                            <PackageCheck className="w-3.5 h-3.5" />
                          ) : step.status === 'Printing' ? (
                            <Printer className="w-3.5 h-3.5" />
                          ) : step.status === 'Awaiting Approval' ? (
                            <Clock className="w-3.5 h-3.5" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="flex-1 pb-2">
                          <p
                            className={`text-sm font-medium ${
                              current
                                ? 'text-indigo-700'
                                : completed
                                  ? 'text-slate-900'
                                  : 'text-slate-400'
                            }`}
                          >
                            {step.label}
                          </p>
                          <p className="text-xs text-slate-500">{step.desc}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="mt-6 pt-5 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                <div>
                  <span className="text-xs text-slate-500 block">Files & Pages</span>
                  <span className="font-medium text-slate-900 tabular-nums">
                    {record.filesCount} file{record.filesCount > 1 ? 's' : ''} · {record.totalPages} pg
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">Copies</span>
                  <span className="font-medium text-slate-900 tabular-nums">{record.copies}</span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">Print Spec</span>
                  <span className="font-medium text-slate-900">
                    {record.paperSize} · {record.colorMode === 'color' ? 'Colour' : 'B&W'} ·{' '}
                    {record.duplexMode === 'double' ? '2-sided' : '1-sided'}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">Estimated Total</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatInr(record.estimatedCostInr)}
                  </span>
                </div>
              </div>

              <div className="mt-5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2.5 text-xs text-slate-600">
                <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>
                  {record.filesPurged
                    ? 'Your uploaded files have been permanently deleted from the private vault.'
                    : 'Your files are stored in private ephemeral storage and automatically deleted after printing or expiry.'}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
