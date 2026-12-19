import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  Power,
  Smartphone,
  QrCode as QrIcon,
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  X,
  Globe,
} from 'lucide-react';
import type { ShopConfig } from '../types/printease.ts';
import {
  getShopDirectoryBySlug,
  regenerateShopSlug,
  updateShopSettings,
} from '../lib/firestoreService.ts';
import {
  buildShopUploadUrl,
  inspectPublicUrl,
  normalizeBaseUrl,
  resolveShopBaseUrl,
} from '../lib/publicUrl.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

const CUSTOM_DOMAIN_KEY = 'printease_custom_public_base_url';

interface ServerConfigResponse {
  publicAppUrl?: string;
  isProduction?: boolean;
  isPubliclyAccessible?: boolean;
  warning?: string | null;
}

interface TestReport {
  checkedAt: string;
  url: string;
  isPubliclyAccessible: boolean;
  urlWarning?: string;
  shopExists: boolean;
  shopActive: boolean;
  error?: string;
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea fallback
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function QrNfcManager({
  shop,
  onShopUpdated,
  onOpenCustomerShop,
  onToast,
}: {
  shop: ShopConfig;
  onShopUpdated: (next: ShopConfig) => void;
  onOpenCustomerShop: (slug: string) => void;
  onToast: (type: 'success' | 'error' | 'info', title: string, message?: string) => void;
}) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrSvg, setQrSvg] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [confirmToggle, setConfirmToggle] = useState(false);

  const [serverPublicAppUrl, setServerPublicAppUrl] = useState<string | null>(null);
  const [isServerProduction, setIsServerProduction] = useState<boolean>(false);
  const [configLoaded, setConfigLoaded] = useState(false);

  const [customBaseUrl, setCustomBaseUrl] = useState<string>(() => {
    try {
      return localStorage.getItem(CUSTOM_DOMAIN_KEY) || '';
    } catch {
      return '';
    }
  });
  const [draftBaseUrl, setDraftBaseUrl] = useState(customBaseUrl);
  const [editingBaseUrl, setEditingBaseUrl] = useState(false);
  const [baseUrlError, setBaseUrlError] = useState('');

  const [testingQr, setTestingQr] = useState(false);
  const [testReport, setTestReport] = useState<TestReport | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/config')
      .then((r) => {
        if (!r.ok) return null;
        const ct = r.headers.get('content-type') || '';
        return ct.includes('application/json') ? r.json() : null;
      })
      .then((data: ServerConfigResponse | null) => {
        if (!active || !data) return;
        setServerPublicAppUrl(data.publicAppUrl || null);
        setIsServerProduction(Boolean(data.isProduction));
      })
      .catch(() => {
        // Fallback to client env/origin resolution
      })
      .finally(() => {
        if (active) setConfigLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const vitePublicAppUrl =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_PUBLIC_APP_URL || null;

  const resolved = useMemo(
    () =>
      resolveShopBaseUrl({
        customBaseUrl: customBaseUrl || null,
        vitePublicAppUrl,
        serverPublicAppUrl,
        windowOrigin: typeof window !== 'undefined' ? window.location.origin : null,
      }),
    [customBaseUrl, vitePublicAppUrl, serverPublicAppUrl],
  );

  const publicUrl = useMemo(
    () => buildShopUploadUrl(resolved.baseUrl, shop.slug),
    [resolved.baseUrl, shop.slug],
  );

  useEffect(() => {
    let mounted = true;
    const renderQr = async () => {
      if (!publicUrl || (!publicUrl.startsWith('http://') && !publicUrl.startsWith('https://'))) {
        setQrDataUrl('');
        setQrSvg('');
        return;
      }
      try {
        const [pngUrl, svgText] = await Promise.all([
          QRCode.toDataURL(publicUrl, {
            width: 800,
            margin: 3,
            errorCorrectionLevel: 'M',
            color: { dark: '#0f172a', light: '#ffffff' },
          }),
          QRCode.toString(publicUrl, {
            type: 'svg',
            width: 320,
            margin: 3,
            errorCorrectionLevel: 'M',
            color: { dark: '#0f172a', light: '#ffffff' },
          }),
        ]);
        if (mounted) {
          setQrDataUrl(pngUrl);
          setQrSvg(svgText);
        }
      } catch {
        if (mounted) {
          setQrDataUrl('');
          setQrSvg('');
        }
      }
    };
    void renderQr();
    return () => {
      mounted = false;
    };
  }, [publicUrl]);

  const handleCopyLink = async () => {
    const ok = await copyTextSafe(publicUrl);
    if (ok) {
      onToast('success', 'Link copied', publicUrl);
    } else {
      onToast('error', 'Could not copy automatically', 'Select and copy the URL shown below.');
    }
  };

  const handleSaveCustomBaseUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setBaseUrlError('');
    const trimmed = draftBaseUrl.trim();
    if (!trimmed) {
      setCustomBaseUrl('');
      try {
        localStorage.removeItem(CUSTOM_DOMAIN_KEY);
      } catch {
        // Ignore storage error
      }
      setEditingBaseUrl(false);
      onToast('info', 'Reset to automatic URL', 'Using configured app URL.');
      return;
    }

    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const normalized = normalizeBaseUrl(withProtocol);
    if (!normalized) {
      setBaseUrlError('Enter a valid HTTPS URL (e.g. https://printease.yourdomain.com).');
      return;
    }
    const check = inspectPublicUrl(normalized);
    if (!check.isPubliclyAccessible) {
      setBaseUrlError(
        check.reason || 'That URL is not publicly accessible from customer phones.',
      );
      return;
    }

    setCustomBaseUrl(normalized);
    setDraftBaseUrl(normalized);
    try {
      localStorage.setItem(CUSTOM_DOMAIN_KEY, normalized);
    } catch {
      // Ignore storage error
    }
    setEditingBaseUrl(false);
    onToast('success', 'Production URL updated', `QR code now encodes ${normalized}/shop/${shop.slug}`);
  };

  const handleTestQrCode = async () => {
    setTestingQr(true);
    const urlCheck = inspectPublicUrl(publicUrl);
    try {
      const dir = await getShopDirectoryBySlug(shop.slug);
      setTestReport({
        checkedAt: new Date().toLocaleTimeString(),
        url: publicUrl,
        isPubliclyAccessible: urlCheck.isPubliclyAccessible,
        urlWarning: urlCheck.reason,
        shopExists: Boolean(dir),
        shopActive: Boolean(dir && dir.publicUploadEnabled),
      });
    } catch {
      setTestReport({
        checkedAt: new Date().toLocaleTimeString(),
        url: publicUrl,
        isPubliclyAccessible: urlCheck.isPubliclyAccessible,
        urlWarning: urlCheck.reason,
        shopExists: false,
        shopActive: false,
        error: 'Could not verify shop directory record in Firestore.',
      });
    } finally {
      setTestingQr(false);
    }
  };

  const handleDownloadPng = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `${shop.slug}-printease-qr.png`;
    link.click();
    onToast('success', 'QR Code downloaded', 'Saved high-resolution PNG for counter printing.');
  };

  const handleDownloadSvg = () => {
    if (!qrSvg) return;
    const blob = new Blob([qrSvg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${shop.slug}-printease-qr.svg`;
    link.click();
    URL.revokeObjectURL(url);
    onToast('success', 'QR Vector downloaded', 'Saved scalable SVG for signage.');
  };

  const handleRegenerateLink = async () => {
    setConfirmRegenerate(false);
    setBusy(true);
    try {
      const updated = await regenerateShopSlug(shop);
      onShopUpdated(updated);
      setTestReport(null);
      onToast(
        'success',
        'Public link regenerated',
        `New URL active: /shop/${updated.slug}. Replace any old printed QR codes.`,
      );
    } catch {
      onToast('error', 'Failed to regenerate link');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePublic = async () => {
    setConfirmToggle(false);
    setBusy(true);
    try {
      const nextState = !shop.publicUploadEnabled;
      const updated = await updateShopSettings(shop, { publicUploadEnabled: nextState });
      onShopUpdated(updated);
      setTestReport(null);
      onToast(
        'info',
        nextState ? 'Public uploads enabled' : 'Public uploads paused',
        nextState
          ? 'Customers can scan and submit print jobs.'
          : 'New uploads via QR/NFC are now blocked.',
      );
    } catch {
      onToast('error', 'Failed to update upload link status');
    } finally {
      setBusy(false);
    }
  };

  const sourceLabel =
    resolved.source === 'custom'
      ? 'Custom Production Domain'
      : resolved.source === 'env'
        ? 'Configured VITE_PUBLIC_APP_URL'
        : resolved.source === 'server'
          ? 'Configured Server URL'
          : 'Current Browser Origin';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">QR Code & NFC Upload Link</h2>
        <p className="mt-1 text-sm text-slate-600">
          Customers scan this QR code or tap your NFC sticker to open your shop upload page directly—no login or app required.
        </p>
      </div>

      {/* Honest Warning when current URL is NOT publicly accessible from another phone */}
      {configLoaded && !resolved.validation.isPubliclyAccessible && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 sm:p-5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-900 leading-relaxed space-y-1.5 flex-1 min-w-0">
            <p className="font-semibold text-sm text-amber-950">
              This QR code currently points to a non-public URL
            </p>
            <p>
              {resolved.validation.reason ||
                'A deployed HTTPS production URL is required before another phone can open this QR code.'}
            </p>
            <p className="text-amber-800">
              Current base URL: <code className="font-mono font-semibold break-all">{resolved.baseUrl || '(none)'}</code>
              {!isServerProduction ? ' · Running in development mode.' : ''}
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraftBaseUrl(customBaseUrl);
                  setBaseUrlError('');
                  setEditingBaseUrl(true);
                }}
                className="px-3 py-1.5 bg-amber-900 hover:bg-amber-950 text-white text-xs font-medium rounded-lg transition-colors"
              >
                Set Production Domain
              </button>
              <span className="text-[11px] text-amber-800">
                Or publish the app publicly and set <code className="font-mono">PUBLIC_APP_URL</code> / <code className="font-mono">VITE_PUBLIC_APP_URL</code>.
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Optional Production Base URL Override Editor */}
      {editingBaseUrl && (
        <form
          onSubmit={handleSaveCustomBaseUrl}
          className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Production Base URL Override
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setEditingBaseUrl(false)}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              Cancel
            </button>
          </div>
          <p className="text-xs text-slate-600">
            Enter your deployed HTTPS domain so generated QR codes open on customers’ phones even when you print standees from a laptop.
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={draftBaseUrl}
              onChange={(e) => {
                setDraftBaseUrl(e.target.value);
                setBaseUrlError('');
              }}
              placeholder="https://printease.yourdomain.com"
              className="flex-1 min-w-0 min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="submit"
              className="min-h-[42px] px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl whitespace-nowrap"
            >
              Apply URL
            </button>
          </div>
          {baseUrlError && <p className="text-xs text-rose-600">{baseUrlError}</p>}
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Counter QR Preview Card */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col items-center text-center">
          <div className="w-full max-w-[270px] border border-slate-200 rounded-2xl p-5 bg-slate-50">
            <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-indigo-700">
              <QrIcon className="w-4 h-4" />
              <span>Scan to Print</span>
            </div>
            <p className="mt-1 text-sm font-bold text-slate-900 truncate">{shop.name}</p>

            <div className="mt-4 bg-white p-3 rounded-xl border border-slate-200 inline-block">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code for ${shop.name}`}
                  className="w-48 h-48 object-contain"
                />
              ) : (
                <div className="w-48 h-48 flex items-center justify-center text-xs text-slate-400">
                  Generating QR...
                </div>
              )}
            </div>

            <p className="mt-3 text-xs text-slate-500 font-mono truncate">
              /shop/{shop.slug}
            </p>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5 w-full">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={!qrDataUrl}
              className="flex-1 min-h-[42px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>Download PNG</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadSvg}
              disabled={!qrSvg}
              className="flex-1 min-h-[42px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>Download SVG</span>
            </button>
          </div>
        </div>

        {/* NFC URL & Controls */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Encoded QR & NFC Upload URL
                  </h3>
                  <p className="text-xs text-slate-500">
                    Source: {sourceLabel}
                    {' · '}
                    <button
                      type="button"
                      onClick={() => {
                        setDraftBaseUrl(customBaseUrl || '');
                        setBaseUrlError('');
                        setEditingBaseUrl(true);
                      }}
                      className="text-indigo-600 hover:text-indigo-700 font-medium underline-offset-2 hover:underline"
                    >
                      Change Domain
                    </button>
                  </p>
                </div>
              </div>
              <span
                className={`text-xs font-semibold whitespace-nowrap ${
                  shop.publicUploadEnabled ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {shop.publicUploadEnabled ? 'Link Active' : 'Link Disabled'}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
              <code className="text-xs font-mono text-slate-800 break-all">{publicUrl}</code>
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Link</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                disabled={testingQr}
                onClick={() => void handleTestQrCode()}
                className="min-h-[42px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                <span>{testingQr ? 'Testing QR...' : 'Test QR Code'}</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenCustomerShop(shop.slug)}
                className="min-h-[42px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Preview Upload Page</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmRegenerate(true)}
                className="min-h-[42px] px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Regenerate Link</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmToggle(true)}
                className={`min-h-[42px] px-4 py-2 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50 ${
                  shop.publicUploadEnabled
                    ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200'
                    : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                <span>{shop.publicUploadEnabled ? 'Disable Public Link' : 'Enable Public Link'}</span>
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6">
            <h3 className="text-sm font-semibold text-slate-900">NFC Programming Guide</h3>
            <ol className="mt-2.5 space-y-1.5 text-xs text-slate-600 list-decimal list-inside leading-relaxed">
              <li>Use any smartphone NFC writer app (such as NFC Tools) with an NTAG215 counter sticker.</li>
              <li>Add a URL / URI record and paste the exact public shop URL shown above.</li>
              <li>Lock or place the sticker beside your QR stand. Customers tap and upload without installing any app or logging in.</li>
            </ol>
          </div>
        </div>
      </div>

      {/* Test QR Code Verification Modal */}
      {testReport && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-slate-900">QR Code Verification</h3>
              <button
                type="button"
                onClick={() => setTestReport(null)}
                aria-label="Close test report"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-[11px] font-medium text-slate-500">URL encoded in QR code</p>
              <code className="mt-1 block text-xs font-mono text-slate-900 break-all">
                {testReport.url}
              </code>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-start gap-2.5">
                {testReport.isPubliclyAccessible ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-semibold text-slate-900">
                    {testReport.isPubliclyAccessible
                      ? 'Publicly accessible domain'
                      : 'Not publicly accessible from another phone'}
                  </p>
                  {testReport.urlWarning && (
                    <p className="text-slate-600 mt-0.5">{testReport.urlWarning}</p>
                  )}
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                {testReport.shopExists && testReport.shopActive ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-semibold text-slate-900">
                    {testReport.error
                      ? 'Could not verify shop directory'
                      : testReport.shopExists && testReport.shopActive
                        ? 'Shop storefront is active for public uploads'
                        : testReport.shopExists
                          ? 'Shop found, but public uploads are paused'
                          : 'Shop slug not found in public directory'}
                  </p>
                  {testReport.error && (
                    <p className="text-slate-600 mt-0.5">{testReport.error}</p>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl inline-flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Link</span>
              </button>
              <a
                href={testReport.url}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open QR URL</span>
              </a>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmRegenerate}
        title="Regenerate Public Upload Link?"
        description="This creates a new /shop/ URL for your storefront and immediately stops the previous QR code and NFC URL from resolving. Replace previously printed QR standees with the new code."
        confirmLabel="Regenerate Link"
        confirmTone="danger"
        onConfirm={() => void handleRegenerateLink()}
        onCancel={() => setConfirmRegenerate(false)}
      />

      <ConfirmDialog
        open={confirmToggle}
        title={shop.publicUploadEnabled ? 'Pause Public Uploads?' : 'Re-enable Public Uploads?'}
        description={
          shop.publicUploadEnabled
            ? 'Customers scanning your QR or NFC tag will see a message that remote uploads are temporarily paused.'
            : 'Customers scanning your QR or NFC tag will immediately be able to upload and submit print requests.'
        }
        confirmLabel={shop.publicUploadEnabled ? 'Disable Link' : 'Enable Link'}
        confirmTone={shop.publicUploadEnabled ? 'danger' : 'indigo'}
        onConfirm={() => void handleTogglePublic()}
        onCancel={() => setConfirmToggle(false)}
      />
    </div>
  );
}
