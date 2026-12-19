import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  LayoutGrid,
  QrCode,
  Settings,
  LogOut,
  Search,
  Eye,
  Check,
  X,
  Printer,
  PackageCheck,
  Trash2,
  Plus,
  ExternalLink,
  ShieldCheck,
  Menu,
  ArrowLeft,
  AlertTriangle,
} from 'lucide-react';
import {
  auth,
  authFetch,
  completeGoogleRedirectSignIn,
  describeAuthError,
  describeFirestoreError,
  logOut,
  signInWithGoogle,
  signInWithGoogleRedirect,
  type AuthErrorDetails,
  type ReadableFirestoreError,
} from '../lib/firebase.ts';
import {
  createShop,
  getMyShops,
  seedDemoOrdersForShop,
  slugifyShopName,
  subscribeShopOrders,
  updateOrderWorkflow,
} from '../lib/firestoreService.ts';
import { formatBytes, formatInr } from '../lib/pricing.ts';
import type {
  OrderStatus,
  PrintOrder,
  ShopConfig,
  UploadedFileMeta,
} from '../types/printease.ts';
import { StatusIndicator } from './StatusBadge.tsx';
import { ConfirmDialog } from './ConfirmDialog.tsx';
import { QrNfcManager } from './QrNfcManager.tsx';
import { ShopSettingsPanel } from './ShopSettingsPanel.tsx';

type AdminTab = 'orders' | 'qr' | 'settings';
type DateFilter = 'all' | 'today' | '7d';

const STATUS_TABS: Array<'All' | OrderStatus> = [
  'All',
  'Awaiting Approval',
  'Approved',
  'Printing',
  'Ready for Collection',
  'Rejected',
];

export function AdminDashboard({
  onBackHome,
  onOpenCustomerShop,
  onToast,
}: {
  onBackHome: () => void;
  onOpenCustomerShop: (slug: string) => void;
  onToast: (type: 'success' | 'error' | 'info', title: string, message?: string) => void;
}) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authError, setAuthError] = useState<AuthErrorDetails | null>(null);

  const [shops, setShops] = useState<ShopConfig[]>([]);
  const [activeShop, setActiveShop] = useState<ShopConfig | null>(null);
  const [loadingShops, setLoadingShops] = useState(false);
  const [shopsLoadError, setShopsLoadError] = useState<ReadableFirestoreError | null>(null);
  const [shopsReloadKey, setShopsReloadKey] = useState(0);

  // Onboarding / Register New Shop Form State
  const [onboardingBusy, setOnboardingBusy] = useState(false);
  const [shopFormError, setShopFormError] = useState<ReadableFirestoreError | null>(null);
  const [showNewShopModal, setShowNewShopModal] = useState(false);
  const [newShopName, setNewShopName] = useState('');
  const [newShopAddress, setNewShopAddress] = useState('');
  const [newShopPhone, setNewShopPhone] = useState('');

  // Dashboard State
  const [tab, setTab] = useState<AdminTab>('orders');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [orders, setOrders] = useState<PrintOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | OrderStatus>('All');
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');

  // Selected Order & Document Preview State
  const [selectedOrder, setSelectedOrder] = useState<PrintOrder | null>(null);
  const [orderFiles, setOrderFiles] = useState<UploadedFileMeta[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [signedPreview, setSignedPreview] = useState<{
    file: UploadedFileMeta;
    url: string;
    expiresAt: string;
  } | null>(null);

  // Confirm Dialogs
  const [rejectTarget, setRejectTarget] = useState<PrintOrder | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<PrintOrder | null>(null);

  useEffect(() => {
    let mounted = true;
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (u) setAuthError(null);
    });

    completeGoogleRedirectSignIn().catch((error) => {
      if (!mounted) return;
      const err = error as { code?: string; message?: string };
      console.error('Firebase Google Sign-in Error:', err?.code, err?.message, error);
      const details = describeAuthError(error);
      setAuthError(details);
      if (details.isCancelled) {
        onToast('info', details.userTitle, `${details.code}: ${details.userMessage}`);
      } else {
        onToast('error', details.userTitle, `${details.code}: ${details.userMessage}`);
      }
    });

    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    if (!authReady || !user) {
      setShops([]);
      setActiveShop(null);
      setShopsLoadError(null);
      return;
    }
    let mounted = true;
    const load = async () => {
      setLoadingShops(true);
      setShopsLoadError(null);
      try {
        const myShops = await getMyShops(user.uid);
        if (!mounted) return;
        setShops(myShops);
        if (myShops.length > 0) {
          setActiveShop((prev) =>
            prev && myShops.some((s) => s.shopId === prev.shopId) ? prev : myShops[0],
          );
        } else {
          setActiveShop(null);
        }
      } catch (error) {
        if (!mounted) return;
        const details = describeFirestoreError(error);
        setShopsLoadError(details);
        onToast('error', details.userTitle, `${details.code}: ${details.userMessage}`);
      } finally {
        if (mounted) setLoadingShops(false);
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, [authReady, user, shopsReloadKey]);

  // Firestore real-time subscription for active shop orders
  useEffect(() => {
    if (!authReady || !user || !activeShop) {
      setOrders([]);
      return;
    }
    setOrdersLoading(true);
    const unsub = subscribeShopOrders(
      activeShop.shopId,
      (list) => {
        setOrders(list);
        setOrdersLoading(false);
        setSelectedOrder((prev) =>
          prev ? list.find((o) => o.orderId === prev.orderId) || null : null,
        );
      },
      () => {
        setOrdersLoading(false);
        onToast('error', 'Order sync error', 'Check your shop access permissions.');
      },
    );
    return unsub;
  }, [authReady, user, activeShop?.shopId]);

  // WebSocket real-time notification toast when new customer order arrives
  useEffect(() => {
    if (!user || !activeShop) return;
    let ws: WebSocket | null = null;
    let active = true;

    const connect = async () => {
      try {
        const token = await user.getIdToken();
        if (!active) return;
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
        ws.onopen = () => {
          ws?.send(
            JSON.stringify({
              type: 'subscribe:shop',
              shopId: activeShop.shopId,
              token,
            }),
          );
        };
        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data as string) as {
              type?: string;
              orderCode?: string;
              customerName?: string;
            };
            if (msg.type === 'order:created') {
              onToast(
                'info',
                `New print job: ${msg.orderCode}`,
                `Submitted by ${msg.customerName || 'Customer'}`,
              );
            }
          } catch {
            // Ignore
          }
        };
      } catch {
        // Ignore WS connection errors
      }
    };

    void connect();
    return () => {
      active = false;
      ws?.close();
    };
  }, [user, activeShop?.shopId]);

  // Load vault files metadata when an order is inspected
  useEffect(() => {
    if (!selectedOrder || !activeShop) {
      setOrderFiles([]);
      setSignedPreview(null);
      return;
    }
    let mounted = true;
    setSignedPreview(null);
    setFilesLoading(true);
    void authFetch(
      `/api/shops/${encodeURIComponent(activeShop.shopId)}/orders/${encodeURIComponent(
        selectedOrder.orderId,
      )}/files`,
    )
      .then((r) => (r.ok ? r.json() : { files: [] }))
      .then((data: { files?: UploadedFileMeta[] }) => {
        if (mounted) setOrderFiles(data.files || []);
      })
      .catch(() => {
        if (mounted) setOrderFiles([]);
      })
      .finally(() => {
        if (mounted) setFilesLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [selectedOrder?.orderId, selectedOrder?.filesPurged, activeShop?.shopId]);

  const handleSignIn = async () => {
    if (signingIn) return;
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (error) {
      const err = error as { code?: string; message?: string };
      console.error('Firebase Google Sign-in Error:', err?.code, err?.message, error);
      const details = describeAuthError(error);
      setAuthError(details);
      if (details.isCancelled) {
        onToast('info', details.userTitle, `${details.code}: ${details.userMessage}`);
      } else {
        onToast('error', details.userTitle, `${details.code}: ${details.userMessage}`);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleRedirectSignIn = async () => {
    if (signingIn) return;
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogleRedirect();
    } catch (error) {
      const err = error as { code?: string; message?: string };
      console.error('Firebase Google Sign-in Error:', err?.code, err?.message, error);
      const details = describeAuthError(error);
      setAuthError(details);
      onToast('error', details.userTitle, `${details.code}: ${details.userMessage}`);
      setSigningIn(false);
    }
  };

  const handleCreateCustomShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || onboardingBusy) return;
    setShopFormError(null);

    const cleanName = newShopName.trim();
    const cleanAddress = newShopAddress.trim();
    const cleanPhone = newShopPhone.trim();

    if (cleanName.length < 2 || cleanName.length > 100) {
      setShopFormError({
        code: 'validation/invalid-name',
        message: 'Shop name must be between 2 and 100 characters.',
        userTitle: 'Invalid shop name',
        userMessage: 'Shop name must be between 2 and 100 characters.',
      });
      return;
    }
    if (cleanAddress.length < 3 || cleanAddress.length > 240) {
      setShopFormError({
        code: 'validation/invalid-address',
        message: 'Shop address must be between 3 and 240 characters.',
        userTitle: 'Invalid shop address',
        userMessage: 'Shop address must be between 3 and 240 characters.',
      });
      return;
    }
    if (cleanPhone.length < 6 || cleanPhone.length > 24) {
      setShopFormError({
        code: 'validation/invalid-phone',
        message: 'Contact phone must be between 6 and 24 characters.',
        userTitle: 'Invalid phone number',
        userMessage: 'Contact phone must be between 6 and 24 characters.',
      });
      return;
    }

    setOnboardingBusy(true);
    try {
      const created = await createShop({
        ownerUid: user.uid,
        ownerEmail: user.email || '',
        name: cleanName,
        slug: slugifyShopName(cleanName),
        address: cleanAddress,
        contactPhone: cleanPhone,
        isDemo: false,
        preventDuplicateForOwner: !showNewShopModal,
      });
      setShops((prev) =>
        prev.some((s) => s.shopId === created.shopId) ? prev : [created, ...prev],
      );
      setActiveShop(created);
      setNewShopName('');
      setNewShopAddress('');
      setNewShopPhone('');
      setShopFormError(null);
      setShowNewShopModal(false);
      setTab('qr');
      onToast('success', 'Print shop ready', `${created.name} · /shop/${created.slug}`);
    } catch (error) {
      const details = describeFirestoreError(error);
      setShopFormError(details);
      onToast('error', details.userTitle, `${details.code}: ${details.userMessage}`);
    } finally {
      setOnboardingBusy(false);
    }
  };

  const handleLaunchDemoSandbox = async () => {
    if (!user || onboardingBusy) return;
    setOnboardingBusy(true);
    setShopFormError(null);
    let createdShop: ShopConfig | null = null;
    try {
      createdShop = await createShop({
        ownerUid: user.uid,
        ownerEmail: user.email || '',
        name: 'Kora Digital Press (Demo)',
        slug: 'kora-print-hub',
        address: '100 Feet Road, Indiranagar, Bengaluru 560038',
        contactPhone: '+91 80 4123 8899',
        isDemo: true,
      });
      setShops((prev) =>
        prev.some((s) => s.shopId === createdShop!.shopId) ? prev : [createdShop!, ...prev],
      );
      setActiveShop(createdShop);
      await seedDemoOrdersForShop(createdShop);
      onToast(
        'success',
        'Demo shop & sample orders ready',
        'Explore approvals, PDF previews, and QR code downloads.',
      );
    } catch (error) {
      const details = describeFirestoreError(error);
      if (createdShop) {
        onToast(
          'info',
          'Demo shop created (sample PDFs unavailable)',
          'Your shop is saved in Firestore, but sample PDFs require the backend server API.',
        );
      } else {
        setShopFormError(details);
        onToast('error', details.userTitle, `${details.code}: ${details.userMessage}`);
      }
    } finally {
      setOnboardingBusy(false);
    }
  };

  const openSignedPreview = async (file: UploadedFileMeta) => {
    if (!activeShop || !selectedOrder) return;
    if (file.purged) {
      onToast('info', 'File purged', 'This file was deleted per your retention policy.');
      return;
    }
    try {
      if (file.ext === 'docx') {
        setSignedPreview({
          file,
          url: '',
          expiresAt: new Date(Date.now() + 120_000).toISOString(),
        });
        return;
      }
      const res = await authFetch('/api/files/sign-url', {
        method: 'POST',
        body: JSON.stringify({
          shopId: activeShop.shopId,
          orderId: selectedOrder.orderId,
          fileId: file.fileId,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Could not sign file URL');
      }
      const data = (await res.json()) as { url: string; expiresAt: string };
      setSignedPreview({ file, url: data.url, expiresAt: data.expiresAt });
    } catch (err) {
      onToast('error', 'Preview unavailable', err instanceof Error ? err.message : undefined);
    }
  };

  const handleStatusChange = async (
    order: PrintOrder,
    nextStatus: OrderStatus,
    rejectionReason = '',
  ) => {
    if (!activeShop) return;
    try {
      await updateOrderWorkflow({
        shopId: activeShop.shopId,
        order,
        status: nextStatus,
        rejectionReason,
      });
      onToast('success', `Order ${order.orderCode}`, `Updated status to ${nextStatus}`);
    } catch {
      onToast('error', 'Failed to update order status');
    }
  };

  const handlePurgeOrderFiles = async (order: PrintOrder) => {
    if (!activeShop) return;
    try {
      await updateOrderWorkflow({
        shopId: activeShop.shopId,
        order,
        status: order.status,
        rejectionReason: order.rejectionReason,
        purgeFiles: true,
      });
      onToast('info', 'Files purged', `Deleted uploaded files for ${order.orderCode}`);
    } catch {
      onToast('error', 'Failed to purge files');
    }
  };

  const stats = useMemo(() => {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    let todayCount = 0;
    let awaiting = 0;
    let activePrinting = 0;
    let completed = 0;
    let revenueInr = 0;

    for (const o of orders) {
      if (o.createdAt.startsWith(todayPrefix)) todayCount += 1;
      if (o.status === 'Awaiting Approval' || o.status === 'Submitted') awaiting += 1;
      if (o.status === 'Approved' || o.status === 'Printing') activePrinting += 1;
      if (o.status === 'Ready for Collection') completed += 1;
      if (o.status !== 'Rejected') revenueInr += o.estimatedCostInr || 0;
    }

    return { todayCount, awaiting, activePrinting, completed, revenueInr };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayStr = new Date().toISOString().slice(0, 10);
    const sevenDaysAgo = Date.now() - 7 * 86400_000;

    return orders.filter((o) => {
      if (statusFilter !== 'All' && o.status !== statusFilter) return false;
      if (dateFilter === 'today' && !o.createdAt.startsWith(todayStr)) return false;
      if (dateFilter === '7d' && new Date(o.createdAt).getTime() < sevenDaysAgo) return false;
      if (q) {
        const fileNamesText = (o.fileNames || []).join(' ');
        const hay = `${o.orderCode} ${o.customerName} ${o.customerPhone} ${fileNamesText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, statusFilter, dateFilter, searchQuery]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Unauthenticated Shop Owner Auth Screen (Log in / Register Account)
  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to PrintEase</span>
          </button>

          <h1 className="mt-5 text-2xl font-bold text-slate-900">Shop Owner Console</h1>

          <div className="mt-5 grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError(null);
              }}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                authMode === 'login'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Log in
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('register');
                setAuthError(null);
              }}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                authMode === 'register'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Register Account
            </button>
          </div>

          <p className="mt-4 text-sm text-slate-600 leading-relaxed">
            {authMode === 'login'
              ? 'Sign in with your Google account to access your isolated shop dashboard, review uploaded documents, and approve print jobs.'
              : 'Create a new shop owner account with Google—no password to remember. Right after signing in, you can register your print shop, set INR rates, and download your unique QR code.'}
          </p>

          {authError && (
            <div
              role="alert"
              className="mt-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1.5"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold text-rose-950">{authError.userTitle}</p>
                  <p className="leading-relaxed">{authError.userMessage}</p>
                  <p className="font-mono text-[11px] text-rose-700 break-all">
                    Error code: {authError.code}
                  </p>
                </div>
              </div>
              {authError.canRetryWithRedirect && (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void handleRedirectSignIn()}
                  className="mt-2 w-full py-2 px-3 rounded-lg bg-white border border-rose-300 text-rose-800 font-semibold hover:bg-rose-100 transition-colors disabled:opacity-60"
                >
                  Continue with Redirect Sign-In
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={() => void handleSignIn()}
            className="mt-6 w-full min-h-[48px] px-5 py-3 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-60"
          >
            {signingIn
              ? authMode === 'login'
                ? 'Signing in...'
                : 'Creating account...'
              : authMode === 'login'
                ? 'Log in with Google'
                : 'Register with Google'}
          </button>

          <p className="mt-3 text-[11px] text-slate-500 text-center">
            First-time Google sign-in automatically registers your owner account.
          </p>

          <div className="mt-5 pt-5 border-t border-slate-100 flex items-start gap-2.5 text-xs text-slate-500">
            <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
            <span>
              Multi-tenant isolation enforced: every shop has its own isolated queue, settings, and customer documents.
            </span>
          </div>
        </div>
      </div>
    );
  }

  // Loading shops for authenticated owner
  if (loadingShops) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 gap-3">
        <div className="w-8 h-8 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium text-slate-700">Loading your print shop...</p>
      </div>
    );
  }

  // Failed to query owner shops -> show real error & retry (avoid duplicate creation)
  if (shopsLoadError && !activeShop) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          <div className="w-11 h-11 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-700">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">{shopsLoadError.userTitle}</h2>
          <p className="text-sm text-slate-600 leading-relaxed">{shopsLoadError.userMessage}</p>
          <p className="font-mono text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 break-all">
            Error code: {shopsLoadError.code}
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShopsReloadKey((k) => k + 1)}
              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-xl"
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={() => void logOut()}
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-xl"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Authenticated User with No Shop Yet -> Onboarding Wizard
  if (!activeShop) {
    return (
      <div className="min-h-screen bg-slate-50 py-12 px-4 sm:px-6">
        <div className="max-w-3xl mx-auto">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to PrintEase</span>
            </button>
            <button
              type="button"
              onClick={() => void logOut()}
              className="text-xs font-medium text-slate-500 hover:text-slate-900"
            >
              Sign out ({user.email})
            </button>
          </div>

          <div className="mt-6 grid grid-cols-1 md:grid-cols-12 gap-6">
            {/* Quick Demo Sandbox */}
            <div className="md:col-span-5 bg-indigo-600 text-white rounded-2xl p-6 flex flex-col justify-between">
              <div>
                <span className="text-xs font-medium text-indigo-200">Fastest Evaluation</span>
                <h2 className="mt-2 text-xl font-bold">Launch Demo Print Shop</h2>
                <p className="mt-2 text-sm text-indigo-100 leading-relaxed">
                  Creates your isolated demo shop with 4 realistic Indian print orders, real previewable PDFs, and a live QR/NFC upload link.
                </p>
              </div>
              <button
                type="button"
                disabled={onboardingBusy}
                onClick={() => void handleLaunchDemoSandbox()}
                className="mt-6 w-full min-h-[44px] px-4 py-2.5 bg-white text-indigo-700 hover:bg-indigo-50 text-sm font-semibold rounded-xl transition-colors disabled:opacity-60"
              >
                {onboardingBusy ? 'Setting up Demo Shop...' : 'Create Demo Shop (Demo Data)'}
              </button>
            </div>

            {/* Real Shop Registration */}
            <form
              onSubmit={handleCreateCustomShop}
              className="md:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
            >
              <h2 className="text-lg font-bold text-slate-900">Or Register Your Print Shop</h2>

              {shopFormError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1"
                >
                  <p className="font-semibold text-rose-950">{shopFormError.userTitle}</p>
                  <p>{shopFormError.userMessage}</p>
                  <p className="font-mono text-[11px] text-rose-700 break-all">
                    Error code: {shopFormError.code}
                  </p>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Shop Name (2–100 chars)
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={newShopName}
                  onChange={(e) => {
                    setNewShopName(e.target.value);
                    if (shopFormError) setShopFormError(null);
                  }}
                  placeholder="e.g. Balaji Xerox & Digital Prints"
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {newShopName.trim() && (
                  <p className="mt-1 text-xs text-slate-500 font-mono">
                    Public URL: /shop/{slugifyShopName(newShopName)}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Shop Address (3–240 chars)
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={240}
                  value={newShopAddress}
                  onChange={(e) => {
                    setNewShopAddress(e.target.value);
                    if (shopFormError) setShopFormError(null);
                  }}
                  placeholder="Shop 14, Ground Floor, FC Road, Pune"
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Contact Phone (6–24 chars)
                </label>
                <input
                  type="tel"
                  required
                  minLength={6}
                  maxLength={24}
                  value={newShopPhone}
                  onChange={(e) => {
                    setNewShopPhone(e.target.value);
                    if (shopFormError) setShopFormError(null);
                  }}
                  placeholder="+91 98230 11223"
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <button
                type="submit"
                disabled={onboardingBusy}
                className="w-full min-h-[44px] px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                {onboardingBusy && (
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                )}
                <span>{onboardingBusy ? 'Creating Shop...' : 'Create My Print Shop'}</span>
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-white border-r border-slate-200 flex-col justify-between p-5">
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBackHome}
              className="text-lg font-bold tracking-tight text-slate-900"
            >
              PrintEase
            </button>
            <span className="text-xs text-slate-400">Admin</span>
          </div>

          {activeShop && (
            <div>
              <label className="block text-xs text-slate-500 mb-1">Active Shop</label>
              <select
                value={activeShop.shopId}
                onChange={(e) => {
                  const found = shops.find((s) => s.shopId === e.target.value);
                  if (found) setActiveShop(found);
                }}
                className="w-full px-3 py-2 text-sm font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {shops.map((s) => (
                  <option key={s.shopId} value={s.shopId}>
                    {s.name}
                  </option>
                ))}
              </select>
              {activeShop.isDemo && (
                <p className="mt-1.5 text-xs text-indigo-700 font-medium">
                  Demo Shop · Sample Data Active
                </p>
              )}
            </div>
          )}

          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => setTab('orders')}
              className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-sm font-medium flex items-center justify-between transition-colors ${
                tab === 'orders'
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <LayoutGrid className="w-4 h-4" />
                <span>Orders Queue</span>
              </span>
              {stats.awaiting > 0 && (
                <span className="text-xs font-mono font-semibold text-indigo-700 tabular-nums">
                  {stats.awaiting}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setTab('qr')}
              className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-sm font-medium flex items-center gap-2.5 transition-colors ${
                tab === 'qr'
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <QrCode className="w-4 h-4" />
              <span>QR & NFC Link</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('settings')}
              className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-sm font-medium flex items-center gap-2.5 transition-colors ${
                tab === 'settings'
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Settings className="w-4 h-4" />
              <span>Shop Settings</span>
            </button>
          </nav>

          {activeShop && (
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <button
                type="button"
                onClick={() => onOpenCustomerShop(activeShop.slug)}
                className="w-full min-h-[40px] px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl flex items-center justify-between"
              >
                <span>Open Customer Page</span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </button>
              <button
                type="button"
                disabled={onboardingBusy}
                onClick={() => setShowNewShopModal(true)}
                className="w-full min-h-[40px] px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 rounded-xl flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Register New Shop</span>
              </button>
              <button
                type="button"
                disabled={onboardingBusy}
                onClick={() => void handleLaunchDemoSandbox()}
                className="w-full min-h-[40px] px-3 py-2 text-xs font-medium text-indigo-700 hover:bg-indigo-50 rounded-xl flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Another Demo Shop</span>
              </button>
            </div>
          )}
        </div>

        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div className="text-xs text-slate-500">
            <p className="font-medium text-slate-700 truncate">{user.displayName || user.email}</p>
            <p className="truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void logOut()}
            className="w-full min-h-[40px] px-3 py-2 text-xs font-medium text-slate-600 hover:text-rose-700 hover:bg-rose-50 rounded-xl flex items-center gap-2 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Context Bar */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-8 h-16 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle menu"
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>{activeShop?.name || 'Print Shop'}</span>
                <span aria-hidden="true">/</span>
                <span className="text-slate-900 font-medium">
                  {tab === 'orders' ? 'Orders Queue' : tab === 'qr' ? 'QR & NFC Link' : 'Settings'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline-block text-xs text-slate-500">
              Print Agent: Simulated (MVP)
            </span>
            {activeShop && (
              <button
                type="button"
                onClick={() => onOpenCustomerShop(activeShop.slug)}
                className="px-3.5 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap"
              >
                Customer Upload URL
              </button>
            )}
          </div>
        </header>

        {/* Mobile Nav Bar */}
        {mobileMenuOpen && (
          <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-3 space-y-2">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setTab('orders');
                  setMobileMenuOpen(false);
                }}
                className={`flex-1 py-2 text-xs font-medium rounded-lg ${
                  tab === 'orders' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-700'
                }`}
              >
                Orders
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('qr');
                  setMobileMenuOpen(false);
                }}
                className={`flex-1 py-2 text-xs font-medium rounded-lg ${
                  tab === 'qr' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-700'
                }`}
              >
                QR & NFC
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('settings');
                  setMobileMenuOpen(false);
                }}
                className={`flex-1 py-2 text-xs font-medium rounded-lg ${
                  tab === 'settings' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-700'
                }`}
              >
                Settings
              </button>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
              <button type="button" onClick={onBackHome} className="text-slate-600">
                Home
              </button>
              <button type="button" onClick={() => void logOut()} className="text-rose-600">
                Sign Out
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          {activeShop && tab === 'qr' && (
            <QrNfcManager
              shop={activeShop}
              onShopUpdated={(next) => {
                setActiveShop(next);
                setShops((prev) => prev.map((s) => (s.shopId === next.shopId ? next : s)));
              }}
              onOpenCustomerShop={onOpenCustomerShop}
              onToast={onToast}
            />
          )}

          {activeShop && tab === 'settings' && (
            <ShopSettingsPanel
              shop={activeShop}
              onShopUpdated={(next) => {
                setActiveShop(next);
                setShops((prev) => prev.map((s) => (s.shopId === next.shopId ? next : s)));
              }}
              onToast={onToast}
            />
          )}

          {activeShop && tab === 'orders' && (
            <div className="space-y-6">
              {/* KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <span className="text-xs text-slate-500">Today's Orders</span>
                  <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {stats.todayCount}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <span className="text-xs text-slate-500">Pending Approval</span>
                  <p className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">
                    {stats.awaiting}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <span className="text-xs text-slate-500">Approved & Printing</span>
                  <p className="mt-1 text-2xl font-bold text-indigo-700 tabular-nums">
                    {stats.activePrinting}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-4">
                  <span className="text-xs text-slate-500">Completed</span>
                  <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
                    {stats.completed}
                  </p>
                </div>
                <div className="col-span-2 sm:col-span-1 bg-white border border-slate-200 rounded-2xl p-4">
                  <span className="text-xs text-slate-500">Total Revenue</span>
                  <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                    {formatInr(stats.revenueInr)}
                  </p>
                </div>
              </div>

              {/* Printer Connection Status */}
              <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                    <Printer className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900">
                      Local Print Agent: Simulated
                    </p>
                    <p className="text-xs text-slate-500">
                      No physical printer connected. Approved jobs queue here for the future Python desktop print agent.
                    </p>
                  </div>
                </div>
                <span className="text-xs font-medium text-slate-600 tabular-nums whitespace-nowrap shrink-0">
                  {orders.filter((o) => o.status === 'Approved').length} approved &amp; queued
                </span>
              </div>

              {/* Filter Toolbar */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
                  {STATUS_TABS.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        statusFilter === st
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search order ID, name..."
                      className="pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl w-full sm:w-52 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <select
                    value={dateFilter}
                    onChange={(e) => setDateFilter(e.target.value as DateFilter)}
                    className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="all">All Dates</option>
                    <option value="today">Today</option>
                    <option value="7d">Last 7 Days</option>
                  </select>
                </div>
              </div>

              {/* Orders Table */}
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                {ordersLoading ? (
                  <div className="p-8 space-y-3">
                    <div className="h-10 bg-slate-100 rounded-lg animate-pulse" />
                    <div className="h-10 bg-slate-100 rounded-lg animate-pulse" />
                    <div className="h-10 bg-slate-100 rounded-lg animate-pulse" />
                  </div>
                ) : filteredOrders.length === 0 ? (
                  <div className="p-12 text-center">
                    <p className="text-sm font-semibold text-slate-900">No print orders match</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Share your QR code or open the Customer Upload URL to submit a test order.
                    </p>
                    <button
                      type="button"
                      onClick={() => onOpenCustomerShop(activeShop.slug)}
                      className="mt-4 px-4 py-2 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl"
                    >
                      Open Customer Upload Page
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                          <th className="py-3 px-4">Documents &amp; Customer</th>
                          <th className="py-3 px-4">Print Spec</th>
                          <th className="py-3 px-4 text-right">Amount</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {filteredOrders.map((order) => {
                          const docSummary =
                            order.fileNames && order.fileNames.length > 0
                              ? order.fileNames.join(', ')
                              : `${order.filesCount} file${order.filesCount > 1 ? 's' : ''}`;
                          const isPending =
                            order.status === 'Awaiting Approval' || order.status === 'Submitted';

                          return (
                            <tr
                              key={order.orderId}
                              onClick={() => setSelectedOrder(order)}
                              className="hover:bg-slate-50 cursor-pointer transition-colors"
                            >
                              <td className="py-3.5 px-4 max-w-[280px]">
                                <p className="font-medium text-slate-900 truncate" title={docSummary}>
                                  {docSummary}
                                </p>
                                <p className="text-xs text-slate-500 truncate">
                                  {order.customerName} ·{' '}
                                  {new Date(order.createdAt).toLocaleString([], {
                                    month: 'short',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                  {order.isDemo ? ' · Demo Data' : ''}
                                </p>
                              </td>
                              <td className="py-3.5 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                                {order.totalPages} pg × {order.copies} · {order.paperSize} ·{' '}
                                {order.colorMode === 'color' ? 'Colour' : 'B&W'} ·{' '}
                                {order.duplexMode === 'double' ? 'Double' : 'Single'}
                              </td>
                              <td className="py-3.5 px-4 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                {formatInr(order.estimatedCostInr)}
                              </td>
                              <td className="py-3.5 px-4 whitespace-nowrap">
                                <StatusIndicator status={order.status} />
                                {order.status === 'Approved' && (
                                  <span className="block text-[11px] text-slate-500 mt-0.5">
                                    Queued for agent (simulated)
                                  </span>
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {isPending && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void handleStatusChange(order, 'Approved');
                                        }}
                                        className="px-2.5 py-1.5 text-xs font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg whitespace-nowrap"
                                      >
                                        Approve
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setRejectTarget(order);
                                        }}
                                        className="px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg whitespace-nowrap"
                                      >
                                        Reject
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedOrder(order);
                                    }}
                                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>Preview</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Order Inspector & Document Preview Modal */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <h3 className="text-base font-bold text-slate-900 font-mono">
                    {selectedOrder.orderCode}
                  </h3>
                  <StatusIndicator status={selectedOrder.status} />
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedOrder.customerName} · {selectedOrder.customerPhone || 'No phone provided'} ·{' '}
                  {new Date(selectedOrder.createdAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                aria-label="Close inspector"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left: Job Specs & Actions */}
              <div className="lg:col-span-5 space-y-5">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Paper Size & Sides</span>
                    <span className="font-medium text-slate-900">
                      {selectedOrder.paperSize} ·{' '}
                      {selectedOrder.duplexMode === 'double' ? 'Double-sided' : 'Single-sided'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Ink Mode</span>
                    <span className="font-medium text-slate-900">
                      {selectedOrder.colorMode === 'color' ? 'Full Colour' : 'Black & White'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Pages & Range</span>
                    <span className="font-medium text-slate-900 tabular-nums">
                      {selectedOrder.totalPages} pg ({selectedOrder.pageRange})
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Copies</span>
                    <span className="font-medium text-slate-900 tabular-nums">
                      {selectedOrder.copies}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-200 text-sm">
                    <span className="font-medium text-slate-700">Estimated Cost</span>
                    <span className="font-bold text-slate-900 tabular-nums">
                      {formatInr(selectedOrder.estimatedCostInr)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-1">
                    <span className="text-slate-500">Print Agent (Simulated)</span>
                    <span className="font-medium text-indigo-700">
                      {selectedOrder.printAgentStatus}
                    </span>
                  </div>
                </div>

                {/* Files List */}
                <div>
                  <h4 className="text-xs font-semibold text-slate-700 mb-2">
                    Attached Documents (Private Vault)
                  </h4>
                  {filesLoading ? (
                    <p className="text-xs text-slate-500">Loading document metadata...</p>
                  ) : selectedOrder.filesPurged || orderFiles.every((f) => f.purged) ? (
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                      Documents have been permanently deleted under the privacy retention policy.
                    </div>
                  ) : orderFiles.length === 0 ? (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                      Vault files not found on this ephemeral instance (container restarted or expired).
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {orderFiles.map((f) => (
                        <div
                          key={f.fileId}
                          className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-slate-900 truncate">
                              {f.originalName}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {f.ext.toUpperCase()} · {formatBytes(f.sizeBytes)} · {f.pageCount} pg
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void openSignedPreview(f)}
                            className="px-3 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg inline-flex items-center gap-1 shrink-0"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Preview</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Workflow Buttons */}
                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={selectedOrder.status === 'Approved'}
                      onClick={() => void handleStatusChange(selectedOrder, 'Approved')}
                      className="min-h-[42px] px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
                    >
                      <Check className="w-4 h-4" />
                      <span>Approve Job</span>
                    </button>
                    <button
                      type="button"
                      disabled={selectedOrder.status === 'Rejected'}
                      onClick={() => setRejectTarget(selectedOrder)}
                      className="min-h-[42px] px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
                    >
                      <X className="w-4 h-4" />
                      <span>Reject & Purge</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleStatusChange(selectedOrder, 'Printing')}
                      className="min-h-[42px] px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5"
                    >
                      <Printer className="w-4 h-4" />
                      <span>Print (Simulated)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleStatusChange(selectedOrder, 'Ready for Collection')}
                      className="min-h-[42px] px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5"
                    >
                      <PackageCheck className="w-4 h-4" />
                      <span>Ready for Pickup</span>
                    </button>
                  </div>

                  {!selectedOrder.filesPurged && (
                    <button
                      type="button"
                      onClick={() => setPurgeTarget(selectedOrder)}
                      className="w-full min-h-[38px] px-3 py-2 text-xs font-medium text-slate-600 hover:text-rose-700 hover:bg-rose-50 rounded-xl inline-flex items-center justify-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Documents From Vault Now</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Right: Signed Document Preview Pane */}
              <div className="lg:col-span-7 bg-slate-100 border border-slate-200 rounded-xl flex flex-col overflow-hidden min-h-[420px]">
                {signedPreview ? (
                  <>
                    <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-900 truncate">
                        {signedPreview.file.originalName}
                      </span>
                      <span className="text-slate-500 whitespace-nowrap">
                        Short-lived signed preview (120s TTL)
                      </span>
                    </div>
                    <div className="flex-1 p-3 flex items-center justify-center overflow-auto">
                      {signedPreview.file.ext === 'pdf' && (
                        <iframe
                          title={signedPreview.file.originalName}
                          src={signedPreview.url}
                          className="w-full h-[460px] bg-white rounded-lg border border-slate-200"
                        />
                      )}
                      {['jpg', 'jpeg', 'png'].includes(signedPreview.file.ext) && (
                        <img
                          src={signedPreview.url}
                          alt={signedPreview.file.originalName}
                          className="max-h-[460px] w-auto rounded-lg shadow-sm bg-white"
                        />
                      )}
                      {signedPreview.file.ext === 'docx' && (
                        <div className="w-full h-[460px] overflow-auto bg-white rounded-lg border border-slate-200 p-5 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                          {signedPreview.file.docxPreviewText ||
                            'DOCX document preview text unavailable.'}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center p-6">
                    <Eye className="w-8 h-8 text-slate-400" />
                    <p className="mt-2 text-sm font-medium text-slate-700">
                      Select a document to preview
                    </p>
                    <p className="mt-1 text-xs text-slate-500 max-w-xs">
                      Generates a temporary 120-second signed URL without saving files permanently to your computer.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(rejectTarget)}
        title={`Reject Print Request?`}
        description="Rejecting this job marks it as Rejected and permanently deletes the uploaded documents from private storage."
        confirmLabel="Reject & Purge Files"
        confirmTone="danger"
        requireReason
        reasonPlaceholder="e.g. Corrupted PDF font, or low-resolution scan."
        onConfirm={(reason) => {
          const target = rejectTarget;
          setRejectTarget(null);
          if (target) void handleStatusChange(target, 'Rejected', reason);
        }}
        onCancel={() => setRejectTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(purgeTarget)}
        title="Delete Uploaded Documents?"
        description="This permanently removes the customer's documents from the private vault while keeping the order invoice record."
        confirmLabel="Purge Files Now"
        confirmTone="danger"
        onConfirm={() => {
          const target = purgeTarget;
          setPurgeTarget(null);
          if (target) void handlePurgeOrderFiles(target);
        }}
        onCancel={() => setPurgeTarget(null)}
      />

      {/* Register New Shop Modal */}
      {showNewShopModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateCustomShop}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Register New Print Shop</h3>
              <button
                type="button"
                onClick={() => {
                  setShowNewShopModal(false);
                  setShopFormError(null);
                }}
                aria-label="Close modal"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {shopFormError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-1"
              >
                <p className="font-semibold text-rose-950">{shopFormError.userTitle}</p>
                <p>{shopFormError.userMessage}</p>
                <p className="font-mono text-[11px] text-rose-700 break-all">
                  Error code: {shopFormError.code}
                </p>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Shop Name (2–100 chars)
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={newShopName}
                onChange={(e) => {
                  setNewShopName(e.target.value);
                  if (shopFormError) setShopFormError(null);
                }}
                placeholder="e.g. Balaji Xerox & Digital Prints"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {newShopName.trim() && (
                <p className="mt-1 text-xs text-slate-500 font-mono">
                  QR URL: /shop/{slugifyShopName(newShopName)}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Shop Address (3–240 chars)
              </label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={240}
                value={newShopAddress}
                onChange={(e) => {
                  setNewShopAddress(e.target.value);
                  if (shopFormError) setShopFormError(null);
                }}
                placeholder="Shop 14, Ground Floor, FC Road, Pune"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Contact Phone (6–24 chars)
              </label>
              <input
                type="tel"
                required
                minLength={6}
                maxLength={24}
                value={newShopPhone}
                onChange={(e) => {
                  setNewShopPhone(e.target.value);
                  if (shopFormError) setShopFormError(null);
                }}
                placeholder="+91 98230 11223"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowNewShopModal(false);
                  setShopFormError(null);
                }}
                className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={onboardingBusy}
                className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl transition-colors disabled:opacity-60 inline-flex items-center gap-2"
              >
                {onboardingBusy && (
                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                )}
                <span>{onboardingBusy ? 'Creating Shop...' : 'Create Print Shop'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
