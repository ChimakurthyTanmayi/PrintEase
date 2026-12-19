import React, { useEffect, useMemo, useState } from 'react';
import { PDFDocument } from 'pdf-lib';
import {
  UploadCloud,
  FileText,
  Image as ImageIcon,
  Eye,
  Trash2,
  ArrowLeft,
  ShieldCheck,
  CheckCircle2,
  Minus,
  Plus,
  X,
  Lock,
} from 'lucide-react';
import {
  getShopDirectoryBySlug,
  submitCustomerPrintOrder,
} from '../lib/firestoreService.ts';
import {
  calculateEstimatedPriceInr,
  countPagesFromRange,
  formatBytes,
  formatInr,
} from '../lib/pricing.ts';
import type {
  ColorMode,
  DuplexMode,
  PaperSize,
  ShopPublicProfile,
} from '../types/printease.ts';

interface StagedFile {
  id: string;
  file: File;
  ext: string;
  previewUrl: string;
  detectedPages: number;
  docxPreviewText?: string;
}

const ALLOWED_EXTS = ['pdf', 'docx', 'jpg', 'jpeg', 'png'];

export function CustomerShopPage({
  slug,
  linkToken,
  onBack,
  onToast,
}: {
  slug: string;
  linkToken?: string;
  onBack: () => void;
  onToast: (type: 'success' | 'error' | 'info', title: string, message?: string) => void;
}) {
  const [shop, setShop] = useState<ShopPublicProfile | null>(null);
  const [loadingShop, setLoadingShop] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const [previewFile, setPreviewFile] = useState<StagedFile | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [copies, setCopies] = useState(1);
  const [colorMode, setColorMode] = useState<ColorMode>('bw');
  const [duplexMode, setDuplexMode] = useState<DuplexMode>('single');
  const [paperSize, setPaperSize] = useState<PaperSize>('A4');
  const [pageRange, setPageRange] = useState('All');

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedOrder, setSubmittedOrder] = useState<{
    estimatedCostInr: number;
    filesCount: number;
  } | null>(null);

  const [errorKind, setErrorKind] = useState<'not_found' | 'network' | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    const cleanSlug = slug.trim().toLowerCase();
    const load = async () => {
      setLoadingShop(true);
      setLoadError('');
      setErrorKind(null);
      if (!cleanSlug) {
        setShop(null);
        setErrorKind('not_found');
        setLoadError('No print shop was specified in this link. Please scan the shop’s QR code again.');
        setLoadingShop(false);
        return;
      }
      try {
        const profile = await getShopDirectoryBySlug(cleanSlug);
        if (!active) return;
        if (!profile) {
          setErrorKind('not_found');
          setLoadError('This print shop does not exist or its QR link has been changed.');
          setShop(null);
        } else {
          setShop(profile);
          if (profile.allowedSizes.length > 0 && !profile.allowedSizes.includes('A4')) {
            setPaperSize(profile.allowedSizes[0]);
          }
          document.title = `${profile.name} — PrintEase`;
        }
      } catch {
        if (active) {
          setErrorKind('network');
          setLoadError('Unable to load print shop details. Check your internet connection and try again.');
        }
      } finally {
        if (active) setLoadingShop(false);
      }
    };
    void load();
    return () => {
      active = false;
      document.title = 'PrintEase — Smart Print Shop Management Platform';
    };
  }, [slug, reloadKey]);

  useEffect(() => {
    return () => {
      for (const sf of stagedFiles) {
        URL.revokeObjectURL(sf.previewUrl);
      }
    };
  }, [stagedFiles]);

  const totalDetectedPages = useMemo(
    () => stagedFiles.reduce((sum, f) => sum + f.detectedPages, 0),
    [stagedFiles],
  );

  const effectivePages = useMemo(() => {
    if (stagedFiles.length === 0) return 0;
    return countPagesFromRange(pageRange, totalDetectedPages);
  }, [stagedFiles.length, pageRange, totalDetectedPages]);

  const priceBreakdown = useMemo(() => {
    if (!shop || effectivePages === 0) {
      return { perPageRate: 0, sizeMultiplier: 1, totalInr: 0 };
    }
    return calculateEstimatedPriceInr({
      shop,
      colorMode,
      duplexMode,
      paperSize,
      effectivePages,
      copies,
    });
  }, [shop, colorMode, duplexMode, paperSize, effectivePages, copies]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || !shop) return;
    const incoming = Array.from(fileList);

    if (stagedFiles.length + incoming.length > 10) {
      onToast('error', 'Too many files', 'You can attach up to 10 documents per print order.');
      return;
    }

    const maxBytes = shop.maxFileSizeMb * 1024 * 1024;
    const nextStaged: StagedFile[] = [];

    for (const file of incoming) {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (!ALLOWED_EXTS.includes(ext)) {
        onToast('error', 'Unsupported format', `"${file.name}" must be PDF, DOCX, JPG, JPEG, or PNG.`);
        continue;
      }
      if (file.size > maxBytes) {
        onToast('error', 'File too large', `"${file.name}" exceeds the ${shop.maxFileSizeMb} MB limit.`);
        continue;
      }

      let detectedPages = 1;
      let docxPreviewText: string | undefined;

      if (ext === 'pdf') {
        try {
          const buf = await file.arrayBuffer();
          const pdf = await PDFDocument.load(buf, { ignoreEncryption: true });
          detectedPages = Math.max(1, pdf.getPageCount());
        } catch {
          detectedPages = 1;
        }
      } else if (ext === 'docx') {
        try {
          const fd = new FormData();
          fd.append('file', file);
          const resp = await fetch('/api/files/preview-docx', { method: 'POST', body: fd });
          if (resp.ok) {
            const data = (await resp.json()) as { text?: string; estimatedPages?: number };
            docxPreviewText = data.text || 'DOCX document ready for printing.';
            detectedPages = data.estimatedPages || 1;
          }
        } catch {
          docxPreviewText = 'DOCX document attached and ready for printing.';
        }
      }

      nextStaged.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        ext,
        previewUrl: URL.createObjectURL(file),
        detectedPages,
        docxPreviewText,
      });
    }

    if (nextStaged.length > 0) {
      setStagedFiles((prev) => [...prev, ...nextStaged]);
    }
  };

  const removeFile = (id: string) => {
    setStagedFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  };

  const linkRevoked = Boolean(
    shop && linkToken && shop.publicLinkToken && linkToken !== shop.publicLinkToken,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop) return;
    if (stagedFiles.length === 0) {
      onToast('error', 'No files attached', 'Please upload at least one PDF, DOCX, or image.');
      return;
    }
    if (!customerName.trim()) {
      onToast('error', 'Name required', 'Please enter your name so the counter can identify your order.');
      return;
    }

    setSubmitting(true);
    try {
      await submitCustomerPrintOrder({
        shop,
        linkToken,
        files: stagedFiles.map((s) => s.file),
        customerName,
        customerPhone,
        copies,
        colorMode,
        duplexMode,
        paperSize,
        pageRange,
        effectivePages,
        estimatedCostInr: priceBreakdown.totalInr,
      });
      setSubmittedOrder({
        estimatedCostInr: priceBreakdown.totalInr,
        filesCount: stagedFiles.length,
      });
      setStagedFiles([]);
      onToast(
        'success',
        'Print request sent',
        'Please wait while the shop owner reviews it.',
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to submit print order';
      onToast('error', 'Submission failed', msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingShop) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full text-center">
          <div className="w-8 h-8 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="mt-4 text-sm font-medium text-slate-700">Loading print shop storefront...</p>
        </div>
      </div>
    );
  }

  if (loadError || !shop) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full">
          <div className="w-11 h-11 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-700">
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-900">
            {errorKind === 'network' ? 'Connection Problem' : 'Print Shop Not Found'}
          </h2>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            {loadError || 'This print shop link could not be found.'}
          </p>
          {slug && (
            <p className="mt-3 text-xs font-mono text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 break-all">
              /shop/{slug}
            </p>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            {errorKind === 'network' && (
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="px-4 py-2.5 text-sm font-medium text-white bg-indigo-600 rounded-xl hover:bg-indigo-700 transition-colors"
              >
                Try Again
              </button>
            )}
            <button
              type="button"
              onClick={onBack}
              className={`px-4 py-2.5 text-sm font-medium rounded-xl transition-colors ${
                errorKind === 'network'
                  ? 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                  : 'text-white bg-indigo-600 hover:bg-indigo-700'
              }`}
            >
              Back to PrintEase
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!shop.publicUploadEnabled || linkRevoked) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full">
          <div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700">
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-900">
            {linkRevoked ? 'QR / NFC Link Expired' : 'Uploads Temporarily Paused'}
          </h2>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            {linkRevoked
              ? `${shop.name} regenerated their public QR/NFC upload link. Please scan the latest QR stand at the shop counter.`
              : `${shop.name} has paused remote document uploads. Please ask at the counter for assistance.`}
          </p>
          <button
            type="button"
            onClick={onBack}
            className="mt-6 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
          >
            Return to PrintEase
          </button>
        </div>
      </div>
    );
  }

  if (submittedOrder) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 max-w-lg w-full">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h1 className="mt-4 text-2xl font-bold text-slate-900">Print Request Sent</h1>
          <p className="mt-2.5 text-sm text-slate-700 leading-relaxed">
            Your print request has been sent to the shop. Please wait while the shop owner reviews it.
          </p>

          <div className="mt-6 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-sm">
            <div className="flex items-center justify-between text-slate-600">
              <span>Shop</span>
              <span className="font-medium text-slate-900">{shop.name}</span>
            </div>
            <div className="flex items-center justify-between text-slate-600">
              <span>Documents Sent</span>
              <span className="font-medium text-slate-900 tabular-nums">
                {submittedOrder.filesCount} file{submittedOrder.filesCount > 1 ? 's' : ''}
              </span>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-slate-700">
              <span>Estimated Payable at Counter</span>
              <span className="font-bold text-slate-900 tabular-nums">
                {formatInr(submittedOrder.estimatedCostInr)}
              </span>
            </div>
          </div>

          <div className="mt-6 flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={() => setSubmittedOrder(null)}
              className="flex-1 min-h-[44px] px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-xl transition-colors"
            >
              Send Another File
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-24 lg:pb-12">
      {/* Compact Sticky Shop Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to home"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
                {shop.name}
              </h1>
              <p className="text-xs text-slate-500 truncate">
                {shop.address} · {shop.contactPhone}
              </p>
            </div>
          </div>
          <span className="text-xs text-slate-500 whitespace-nowrap shrink-0 hidden sm:inline">
            Direct QR Upload
          </span>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Upload & Document List */}
          <div className="lg:col-span-7 space-y-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900">1. Upload Documents</h2>
                <span className="text-xs text-slate-500">
                  PDF, DOCX, JPG, PNG · Max {shop.maxFileSizeMb} MB each
                </span>
              </div>

              <label
                onDragEnter={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDragging(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!isDragging) setIsDragging(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setIsDragging(false);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDragging(false);
                  void handleFilesSelected(e.dataTransfer.files);
                }}
                className={`mt-4 flex flex-col items-center justify-center border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-colors ${
                  isDragging
                    ? 'border-indigo-600 bg-indigo-50/70'
                    : 'border-slate-300 hover:border-indigo-500 bg-slate-50/70 hover:bg-indigo-50/30'
                }`}
              >
                <input
                  type="file"
                  multiple
                  accept=".pdf,.docx,.jpg,.jpeg,.png"
                  onChange={(e) => void handleFilesSelected(e.target.files)}
                  className="sr-only"
                />
                <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <UploadCloud className="w-6 h-6" />
                </div>
                <p className="mt-3 text-sm font-medium text-slate-900">
                  {isDragging ? 'Drop your files to attach' : 'Drag & drop files here, or tap to browse'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  No WhatsApp or login required · Up to 10 documents per job
                </p>
              </label>

              {stagedFiles.length > 0 && (
                <div className="mt-5 divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {stagedFiles.map((item) => (
                    <div
                      key={item.id}
                      className="p-3.5 bg-white flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                          {['jpg', 'jpeg', 'png'].includes(item.ext) ? (
                            <ImageIcon className="w-4 h-4" />
                          ) : (
                            <FileText className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">
                            {item.file.name}
                          </p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {item.ext.toUpperCase()} · {formatBytes(item.file.size)} ·{' '}
                            {item.detectedPages} pg{item.detectedPages > 1 ? 's' : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewFile(item)}
                          className="min-h-[40px] px-2.5 text-xs font-medium text-indigo-600 hover:bg-indigo-50 rounded-lg inline-flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFile(item.id)}
                          aria-label={`Remove ${item.file.name}`}
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-600 leading-relaxed">
                <span className="font-medium text-slate-900">Privacy Guarantee:</span> Files are encrypted in private ephemeral storage, never shared publicly, and automatically purged after printing or expiry.
              </div>
            </div>
          </div>

          {/* Right Column: Print Preferences + Customer Info + Price */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
              <h2 className="text-base font-semibold text-slate-900">2. Print Settings</h2>

              {/* Colour vs B&W */}
              <div>
                <span className="block text-xs font-medium text-slate-700 mb-2">Ink Mode</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setColorMode('bw')}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-left transition-colors ${
                      colorMode === 'bw'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="block text-sm font-medium">Black & White</span>
                    <span className="block text-xs text-slate-500 tabular-nums">
                      From {formatInr(shop.bwSingleRate)}/pg
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setColorMode('color')}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-left transition-colors ${
                      colorMode === 'color'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="block text-sm font-medium">Full Colour</span>
                    <span className="block text-xs text-slate-500 tabular-nums">
                      From {formatInr(shop.colorSingleRate)}/pg
                    </span>
                  </button>
                </div>
              </div>

              {/* Single vs Double-sided */}
              <div>
                <span className="block text-xs font-medium text-slate-700 mb-2">Sides</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDuplexMode('single')}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-sm font-medium transition-colors ${
                      duplexMode === 'single'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Single-sided
                  </button>
                  <button
                    type="button"
                    onClick={() => setDuplexMode('double')}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-sm font-medium transition-colors ${
                      duplexMode === 'double'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Double-sided
                  </button>
                </div>
              </div>

              {/* Paper Size */}
              <div>
                <span className="block text-xs font-medium text-slate-700 mb-2">Paper Size</span>
                <div className="flex flex-wrap gap-2">
                  {shop.allowedSizes.map((size) => (
                    <button
                      key={size}
                      type="button"
                      onClick={() => setPaperSize(size)}
                      className={`min-h-[44px] px-4 rounded-xl border text-sm font-medium transition-colors ${
                        paperSize === size
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {size}
                      {size === 'A3' ? ` (${shop.a3Multiplier}x)` : ''}
                    </button>
                  ))}
                </div>
              </div>

              {/* Copies & Page Range */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="block text-xs font-medium text-slate-700 mb-1.5">Copies</span>
                  <div className="flex items-center border border-slate-300 rounded-xl overflow-hidden bg-white">
                    <button
                      type="button"
                      onClick={() => setCopies((c) => Math.max(1, c - 1))}
                      aria-label="Decrease copies"
                      className="min-h-[44px] w-11 flex items-center justify-center text-slate-600 hover:bg-slate-100"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={copies}
                      onChange={(e) => setCopies(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
                      className="w-full text-center text-sm font-semibold text-slate-900 tabular-nums focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setCopies((c) => Math.min(500, c + 1))}
                      aria-label="Increase copies"
                      className="min-h-[44px] w-11 flex items-center justify-center text-slate-600 hover:bg-slate-100"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Page Range (PDF)
                  </label>
                  <input
                    type="text"
                    value={pageRange}
                    onChange={(e) => setPageRange(e.target.value)}
                    placeholder="All or 1-4, 7"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {stagedFiles.length > 0 && !stagedFiles.some((f) => f.ext === 'pdf') && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Applies when printing PDF files.
                    </p>
                  )}
                </div>
              </div>

              {/* Customer Details */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <h2 className="text-base font-semibold text-slate-900">3. Your Details</h2>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Full Name <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Ananya Rao"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Phone Number (optional)
                  </label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="+91 98XXX XXXXX"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Price Summary & Submit */}
              <div className="pt-4 border-t border-slate-200">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>
                    {effectivePages} pg × {copies} cop{copies > 1 ? 'ies' : 'y'} ·{' '}
                    {formatInr(priceBreakdown.perPageRate)}/pg
                    {priceBreakdown.sizeMultiplier > 1 ? ` × ${priceBreakdown.sizeMultiplier}x A3` : ''}
                  </span>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between">
                  <span className="text-sm font-medium text-slate-700">Estimated Total</span>
                  <span className="text-2xl font-bold text-slate-900 tabular-nums">
                    {formatInr(priceBreakdown.totalInr)}
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={submitting || stagedFiles.length === 0}
                  className="hidden lg:flex w-full mt-5 min-h-[48px] items-center justify-center rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
                >
                  {submitting ? 'Encrypting & Submitting...' : 'Submit Print Request'}
                </button>
              </div>
            </div>
          </div>

          {/* Mobile Sticky Bottom CTA (within 15% cap) */}
          <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-4 py-3 flex items-center justify-between gap-4">
            <div>
              <span className="text-xs text-slate-500 block">Estimated Total</span>
              <span className="text-lg font-bold text-slate-900 tabular-nums">
                {formatInr(priceBreakdown.totalInr)}
              </span>
            </div>
            <button
              type="submit"
              disabled={submitting || stagedFiles.length === 0}
              className="flex-1 max-w-[220px] min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
            >
              {submitting ? 'Submitting...' : 'Submit Print Request'}
            </button>
          </div>
        </form>
      </main>

      {/* Pre-Submit Document Preview Modal */}
      {previewFile && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">
                  {previewFile.file.name}
                </p>
                <p className="text-xs text-slate-500">
                  {previewFile.ext.toUpperCase()} · {previewFile.detectedPages} page
                  {previewFile.detectedPages > 1 ? 's' : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewFile(null)}
                aria-label="Close preview"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 p-4 flex items-center justify-center min-h-[360px]">
              {['jpg', 'jpeg', 'png'].includes(previewFile.ext) && (
                <img
                  src={previewFile.previewUrl}
                  alt={previewFile.file.name}
                  className="max-h-[68vh] w-auto rounded-lg shadow-sm bg-white"
                />
              )}
              {previewFile.ext === 'pdf' && (
                <iframe
                  title={previewFile.file.name}
                  src={previewFile.previewUrl}
                  className="w-full h-[68vh] rounded-lg bg-white border border-slate-200"
                />
              )}
              {previewFile.ext === 'docx' && (
                <div className="w-full h-full max-h-[68vh] overflow-auto bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed font-sans">
                  {previewFile.docxPreviewText || 'DOCX text preview unavailable.'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
