import React, { useEffect, useState } from 'react';
import { Save, Shield, Trash2, Printer } from 'lucide-react';
import type { PaperSize, ShopConfig } from '../types/printease.ts';
import { updateShopSettings } from '../lib/firestoreService.ts';
import { authFetch } from '../lib/firebase.ts';

const ALL_PAPER_SIZES: PaperSize[] = ['A4', 'A3', 'Letter', 'Legal'];

export function ShopSettingsPanel({
  shop,
  onShopUpdated,
  onToast,
}: {
  shop: ShopConfig;
  onShopUpdated: (next: ShopConfig) => void;
  onToast: (type: 'success' | 'error' | 'info', title: string, message?: string) => void;
}) {
  const [name, setName] = useState(shop.name);
  const [address, setAddress] = useState(shop.address);
  const [contactPhone, setContactPhone] = useState(shop.contactPhone);
  const [bwSingleRate, setBwSingleRate] = useState(shop.bwSingleRate);
  const [bwDoubleRate, setBwDoubleRate] = useState(shop.bwDoubleRate);
  const [colorSingleRate, setColorSingleRate] = useState(shop.colorSingleRate);
  const [colorDoubleRate, setColorDoubleRate] = useState(shop.colorDoubleRate);
  const [a3Multiplier, setA3Multiplier] = useState(shop.a3Multiplier);
  const [allowedSizes, setAllowedSizes] = useState<PaperSize[]>(shop.allowedSizes);
  const [maxFileSizeMb, setMaxFileSizeMb] = useState(shop.maxFileSizeMb);
  const [retentionHours, setRetentionHours] = useState(shop.retentionHours);
  const [saving, setSaving] = useState(false);

  const [storageInfo, setStorageInfo] = useState<{
    activeProvider: string;
    signedUrlTtlSeconds: number;
  } | null>(null);
  const [agentInfo, setAgentInfo] = useState<{
    printerName: string;
    status: string;
    note: string;
  } | null>(null);

  useEffect(() => {
    setName(shop.name);
    setAddress(shop.address);
    setContactPhone(shop.contactPhone);
    setBwSingleRate(shop.bwSingleRate);
    setBwDoubleRate(shop.bwDoubleRate);
    setColorSingleRate(shop.colorSingleRate);
    setColorDoubleRate(shop.colorDoubleRate);
    setA3Multiplier(shop.a3Multiplier);
    setAllowedSizes(shop.allowedSizes);
    setMaxFileSizeMb(shop.maxFileSizeMb);
    setRetentionHours(shop.retentionHours);
  }, [shop]);

  useEffect(() => {
    void fetch('/api/health')
      .then((r) => r.json())
      .then((d: { storage?: { activeProvider: string; signedUrlTtlSeconds: number } }) => {
        if (d.storage) setStorageInfo(d.storage);
      })
      .catch(() => {});

    void authFetch(`/api/agent/status/${encodeURIComponent(shop.shopId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { printerName: string; status: string; note: string } | null) => {
        if (d) setAgentInfo(d);
      })
      .catch(() => {});
  }, [shop.shopId]);

  const toggleSize = (size: PaperSize) => {
    setAllowedSizes((prev) => {
      if (prev.includes(size)) {
        if (prev.length === 1) return prev;
        return prev.filter((s) => s !== size);
      }
      return [...prev, size];
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await updateShopSettings(shop, {
        name: name.trim(),
        address: address.trim(),
        contactPhone: contactPhone.trim(),
        bwSingleRate: Number(bwSingleRate),
        bwDoubleRate: Number(bwDoubleRate),
        colorSingleRate: Number(colorSingleRate),
        colorDoubleRate: Number(colorDoubleRate),
        a3Multiplier: Number(a3Multiplier),
        allowedSizes,
        maxFileSizeMb: Number(maxFileSizeMb),
        retentionHours: Number(retentionHours),
      });
      onShopUpdated(updated);
      onToast('success', 'Shop settings saved', 'Customer storefront pricing updated immediately.');
    } catch {
      onToast('error', 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleRetentionSweep = async () => {
    try {
      const res = await authFetch('/api/retention/sweep', {
        method: 'POST',
        body: JSON.stringify({ shopId: shop.shopId }),
      });
      const json = (await res.json()) as { purgedFiles?: number };
      onToast(
        'info',
        'Retention sweep complete',
        `${json.purgedFiles || 0} expired document(s) deleted from private storage.`,
      );
    } catch {
      onToast('error', 'Retention sweep failed');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Shop Pricing, Privacy & Print Setup</h2>
        <p className="mt-1 text-sm text-slate-600">
          Changes save directly to your isolated shop profile and update your live customer upload page immediately.
        </p>
      </div>

      <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-6">
          {/* Shop Profile */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Shop Details</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Shop Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Shop Address</label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Contact Number</label>
              <input
                type="text"
                required
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Printing Rates */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Per-Page Rates (INR ₹)</h3>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  B&W Single-Sided (₹)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={500}
                  value={bwSingleRate}
                  onChange={(e) => setBwSingleRate(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  B&W Double-Sided (₹)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={500}
                  value={bwDoubleRate}
                  onChange={(e) => setBwDoubleRate(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Colour Single-Sided (₹)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={1000}
                  value={colorSingleRate}
                  onChange={(e) => setColorSingleRate(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Colour Double-Sided (₹)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={1000}
                  value={colorDoubleRate}
                  onChange={(e) => setColorDoubleRate(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  A3 Size Multiplier (e.g. 2x)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={1}
                  max={10}
                  value={a3Multiplier}
                  onChange={(e) => setA3Multiplier(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm tabular-nums"
                />
              </div>
              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1.5">
                  Supported Paper Sizes
                </span>
                <div className="flex flex-wrap gap-2">
                  {ALL_PAPER_SIZES.map((sz) => {
                    const active = allowedSizes.includes(sz);
                    return (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => toggleSize(sz)}
                        className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                          active
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {sz}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Upload & Retention Limits */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Upload Limits & Auto-Deletion Policy</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Max File Size (MB)
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={maxFileSizeMb}
                  onChange={(e) => setMaxFileSizeMb(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Auto-Delete Retention (Hours)
                </label>
                <input
                  type="number"
                  min={1}
                  max={168}
                  value={retentionHours}
                  onChange={(e) => setRetentionHours(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-xl inline-flex items-center gap-2 transition-colors disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Column: Storage Security & Simulated Print Agent */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-2.5">
              <Shield className="w-5 h-5 text-indigo-600" />
              <h3 className="text-base font-semibold text-slate-900">Private Storage & Retention</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Documents are isolated per shop in private storage and accessed exclusively via short-lived HMAC-signed URLs ({storageInfo?.signedUrlTtlSeconds || 120}s expiry). No permanent public links are ever generated.
            </p>
            <div className="pt-2 border-t border-slate-100 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Active Storage Backend</span>
                <span className="font-medium text-slate-900">
                  {storageInfo?.activeProvider || 'Private Ephemeral Server Vault (MVP)'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Tenant Isolation Key</span>
                <span className="font-mono text-slate-700">{shop.shopId}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleRetentionSweep()}
              className="mt-2 w-full min-h-[40px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Run Expired File Cleanup Now</span>
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Printer className="w-5 h-5 text-slate-700" />
                <h3 className="text-base font-semibold text-slate-900">Print Agent (Simulated MVP)</h3>
              </div>
              <span className="text-xs font-medium text-amber-700">Simulated</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {agentInfo?.note ||
                'Browsers cannot silently dispatch jobs to local OS printers. In production, a lightweight Python print agent on your shop PC polls approved jobs and cleans temp files after spooling.'}
            </p>
            <div className="pt-2 border-t border-slate-100 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Simulated Device</span>
                <span className="font-medium text-slate-900">
                  {agentInfo?.printerName || 'Canon imageRUNNER C3226i (Simulated)'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Agent State</span>
                <span className="font-medium text-emerald-700">
                  {agentInfo?.status || 'Connected (Simulated)'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
