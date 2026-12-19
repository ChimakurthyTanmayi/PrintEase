import React, { useCallback, useEffect, useState } from 'react';
import {
  QrCode,
  ShieldCheck,
  Printer,
  ArrowRight,
  FileCheck2,
  Clock,
  Store,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ToastContainer } from './components/ToastContainer.tsx';
import { CustomerShopPage } from './components/CustomerShopPage.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { listDemoShops } from './lib/firestoreService.ts';
import { formatInr } from './lib/pricing.ts';
import type { ShopPublicProfile, ToastItem } from './types/printease.ts';

type RouteView =
  | { name: 'home' }
  | { name: 'shop'; slug: string; linkToken?: string }
  | { name: 'admin' };

function parseLocation(): RouteView {
  const path = window.location.pathname;
  const search = new URLSearchParams(window.location.search);

  if (path === '/shop' || path.startsWith('/shop/')) {
    const rawSegment = path.startsWith('/shop/')
      ? path.slice('/shop/'.length).split('/')[0] || ''
      : '';
    let decoded = rawSegment;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      decoded = rawSegment;
    }
    const slug = decoded.trim().toLowerCase();
    const linkToken = search.get('t') || undefined;
    return { name: 'shop', slug, linkToken };
  }

  if (path === '/admin' || path.startsWith('/admin/')) {
    return { name: 'admin' };
  }

  return { name: 'home' };
}

function PrintEaseApp() {
  const [route, setRoute] = useState<RouteView>(() => parseLocation());
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [demoShops, setDemoShops] = useState<ShopPublicProfile[]>([]);
  const [loadingDemos, setLoadingDemos] = useState(true);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const navigate = useCallback((to: RouteView, urlPath: string) => {
    window.history.pushState({}, '', urlPath);
    setRoute(to);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parseLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (route.name !== 'home') return;
    let active = true;
    setLoadingDemos(true);
    listDemoShops()
      .then((list) => {
        if (active) setDemoShops(list);
      })
      .catch(() => {
        if (active) setDemoShops([]);
      })
      .finally(() => {
        if (active) setLoadingDemos(false);
      });
    return () => {
      active = false;
    };
  }, [route.name]);

  const addToast = useCallback(
    (type: 'success' | 'error' | 'info', title: string, message?: string) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, title, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    [],
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const openCustomerShop = useCallback(
    (slug: string) => {
      const cleanSlug = slug.trim().toLowerCase();
      if (!cleanSlug) return;
      navigate({ name: 'shop', slug: cleanSlug }, `/shop/${encodeURIComponent(cleanSlug)}`);
    },
    [navigate],
  );

  return (
    <>
      {route.name === 'shop' && (
        <CustomerShopPage
          slug={route.slug}
          linkToken={route.linkToken}
          onBack={() => navigate({ name: 'home' }, '/')}
          onToast={addToast}
        />
      )}

      {route.name === 'admin' && (
        <AdminDashboard
          onBackHome={() => navigate({ name: 'home' }, '/')}
          onOpenCustomerShop={openCustomerShop}
          onToast={addToast}
        />
      )}

      {route.name === 'home' && (
        <div className="min-h-screen bg-slate-50 flex flex-col">
          {/* 3-Zone Top Bar Contract */}
          <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
            <div className="max-w-7xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  navigate({ name: 'home' }, '/');
                }}
                className="text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 font-display"
              >
                PrintEase
              </a>

              <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
                <a
                  href="#workflow"
                  className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                >
                  Workflow
                </a>
                <a
                  href="#demo-shops"
                  className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                >
                  Demo Shops
                </a>
                <a
                  href="#privacy"
                  className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                >
                  Privacy Vault
                </a>
              </nav>

              <div className="shrink-0">
                <button
                  type="button"
                  onClick={() => navigate({ name: 'admin' }, '/admin')}
                  className="px-4 py-2 text-xs sm:text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Shop Admin
                </button>
              </div>
            </div>
          </header>

          {/* Hero Split */}
          <main className="flex-1">
            <section className="max-w-7xl mx-auto px-4 sm:px-8 py-12 lg:py-16">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
                <div className="lg:col-span-6 flex flex-col justify-center">
                  <p className="text-xs font-semibold text-indigo-700 tracking-wide">
                    Smart Print Shop Operations · India
                  </p>
                  <h1 className="mt-3 text-3xl sm:text-5xl font-bold text-slate-900 tracking-tight leading-[1.1] text-balance">
                    Skip the WhatsApp queue at your local print shop.
                  </h1>
                  <p className="mt-4 text-base text-slate-600 leading-relaxed max-w-xl">
                    Every print shop gets a unique QR code and NFC counter link. Walk-in customers simply scan the code, upload PDFs, DOCX, or photos directly, preview pages, see exact INR pricing, and send their request straight to the counter—with no logins, codes, or WhatsApp chats.
                  </p>

                  <div className="mt-8 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => navigate({ name: 'admin' }, '/admin')}
                      className="min-h-[46px] px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-2 transition-colors"
                    >
                      <span>Open Shop Owner Console</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <span className="text-xs text-slate-500">
                      Sign in with Google to register your shop or launch a Demo Shop
                    </span>
                  </div>
                </div>

                {/* Right Hero Visual */}
                <div className="lg:col-span-6">
                  <div className="h-full min-h-[320px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-200">
                    {!heroImgFailed ? (
                      <img
                        src="/src/assets/images/hero_print_studio_1797572616840.jpg"
                        alt="PrintEase counter QR and NFC stand beside stacked architectural prints"
                        referrerPolicy="no-referrer"
                        onError={() => setHeroImgFailed(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-slate-100 to-indigo-50 flex flex-col items-center justify-center p-8 text-center">
                        <QrCode className="w-12 h-12 text-indigo-600" />
                        <p className="mt-3 text-sm font-semibold text-slate-900">
                          QR & NFC Counter Workflow
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Active Demo Shops Directory */}
            <section id="demo-shops" className="border-t border-slate-200 bg-white py-12">
              <div className="max-w-7xl mx-auto px-4 sm:px-8">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">Active Demo Storefronts</h2>
                    <p className="mt-1 text-sm text-slate-600">
                      Test the unauthenticated customer upload flow directly on any demo print shop below.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate({ name: 'admin' }, '/admin')}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                  >
                    Create or Manage Your Shop →
                  </button>
                </div>

                {loadingDemos ? (
                  <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-5">
                    <div className="h-36 bg-slate-100 rounded-2xl animate-pulse" />
                    <div className="h-36 bg-slate-100 rounded-2xl animate-pulse" />
                  </div>
                ) : demoShops.length === 0 ? (
                  <div className="mt-6 bg-slate-50 border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-4">
                      <div className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-indigo-600 shrink-0">
                        <Store className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          No Demo Storefront Active Yet
                        </h3>
                        <p className="mt-1 text-xs text-slate-600 max-w-lg">
                          Sign in on the Shop Admin console and click "Create Demo Shop (Demo Data)" to spin up a live demo shop with sample orders and a scannable QR upload link.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate({ name: 'admin' }, '/admin')}
                      className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
                    >
                      Launch Demo Shop
                    </button>
                  </div>
                ) : (
                  <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {demoShops.map((shop) => (
                      <div
                        key={shop.shopId}
                        className="border border-slate-200 rounded-2xl p-5 bg-slate-50/50 flex flex-col justify-between gap-4"
                      >
                        <div className="flex items-start gap-3.5">
                          <img
                            src="/src/assets/images/shop_kora_emblem_1797572617423.jpg"
                            alt={shop.name}
                            referrerPolicy="no-referrer"
                            className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs text-indigo-700 font-medium">
                              Demo Data · /shop/{shop.slug}
                            </p>
                            <h3 className="text-base font-semibold text-slate-900 truncate">
                              {shop.name}
                            </h3>
                            <p className="text-xs text-slate-500 truncate">{shop.address}</p>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
                          <span className="text-xs text-slate-600 tabular-nums">
                            B&W {formatInr(shop.bwSingleRate)}/pg · Colour{' '}
                            {formatInr(shop.colorSingleRate)}/pg
                          </span>
                          <button
                            type="button"
                            onClick={() => openCustomerShop(shop.slug)}
                            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg whitespace-nowrap shrink-0"
                          >
                            Upload Documents
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* 3-Step Workflow */}
            <section id="workflow" className="max-w-7xl mx-auto px-4 sm:px-8 py-14">
              <h2 className="text-xl font-bold text-slate-900">How PrintEase Works</h2>
              <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-white border border-slate-200 rounded-2xl p-6">
                  <QrCode className="w-6 h-6 text-indigo-600" />
                  <h3 className="mt-4 text-base font-semibold text-slate-900">
                    01. Scan QR or Tap NFC
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Customers open the shop's dedicated upload URL straight from their phone browser without installing an app or logging in.
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-6">
                  <FileCheck2 className="w-6 h-6 text-indigo-600" />
                  <h3 className="mt-4 text-base font-semibold text-slate-900">
                    02. Preview & Price Estimate
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Automatic PDF page counting, DOCX/image preview, paper size selection, and transparent INR cost calculation before submission.
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-2xl p-6">
                  <Printer className="w-6 h-6 text-indigo-600" />
                  <h3 className="mt-4 text-base font-semibold text-slate-900">
                    03. Approve, Print & Collect
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Shop owners receive real-time orders, inspect files via short-lived signed URLs, and update status through to Ready for Collection.
                  </p>
                </div>
              </div>
            </section>

            {/* Privacy Vault Section */}
            <section id="privacy" className="border-t border-slate-200 bg-white py-12">
              <div className="max-w-7xl mx-auto px-4 sm:px-8 grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
                <div>
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-700">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Privacy-First Ephemeral Architecture</span>
                  </div>
                  <h2 className="mt-2 text-2xl font-bold text-slate-900">
                    No customer documents left sitting on shop PCs.
                  </h2>
                  <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                    Unlike WhatsApp Web downloads that accumulate in a shop's Downloads folder forever, PrintEase validates file signatures, isolates files per tenant shop, issues 120-second signed preview URLs, and purges rejected and expired jobs automatically.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <Clock className="w-5 h-5 text-indigo-600" />
                    <h3 className="mt-2.5 text-sm font-semibold text-slate-900">
                      120s Signed URLs
                    </h3>
                    <p className="mt-1 text-xs text-slate-600">
                      Zero permanent public document links. Access requires shop owner verification.
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <ShieldCheck className="w-5 h-5 text-indigo-600" />
                    <h3 className="mt-2.5 text-sm font-semibold text-slate-900">
                      Auto-Expiry Retention
                    </h3>
                    <p className="mt-1 text-xs text-slate-600">
                      Configurable retention hours plus instant purge when a job is rejected.
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </main>

          <footer className="border-t border-slate-200 bg-slate-50 py-6">
            <div className="max-w-7xl mx-auto px-4 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
              <span>PrintEase · Multi-Tenant Smart Print Shop Platform</span>
              <span>Simulated print agent active in MVP mode</span>
            </div>
          </footer>
        </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PrintEaseApp />
    </ErrorBoundary>
  );
}
