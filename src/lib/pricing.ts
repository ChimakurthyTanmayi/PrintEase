import type { ColorMode, DuplexMode, PaperSize, ShopPublicProfile } from '../types/printease.ts';

/**
 * Parses page ranges such as "All", "1-5", "1, 3-6, 9" against totalAvailablePages.
 * Returns exact unique page count within [1..totalAvailablePages].
 */
export function countPagesFromRange(rangeInput: string, totalAvailablePages: number): number {
  const maxPage = Math.max(1, totalAvailablePages);
  const trimmed = rangeInput.trim().toLowerCase();
  if (!trimmed || trimmed === 'all') {
    return maxPage;
  }

  const selected = new Set<number>();
  const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);

  for (const part of parts) {
    if (part.includes('-')) {
      const [startStr, endStr] = part.split('-').map((s) => s.trim());
      const start = Number(startStr);
      const end = Number(endStr);
      if (Number.isInteger(start) && Number.isInteger(end) && start >= 1 && end >= start) {
        const clampedEnd = Math.min(end, maxPage);
        for (let p = start; p <= clampedEnd; p++) {
          selected.add(p);
        }
      }
    } else {
      const page = Number(part);
      if (Number.isInteger(page) && page >= 1 && page <= maxPage) {
        selected.add(page);
      }
    }
  }

  return selected.size > 0 ? selected.size : maxPage;
}

export function calculateEstimatedPriceInr(params: {
  shop: Pick<
    ShopPublicProfile,
    'bwSingleRate' | 'bwDoubleRate' | 'colorSingleRate' | 'colorDoubleRate' | 'a3Multiplier'
  >;
  colorMode: ColorMode;
  duplexMode: DuplexMode;
  paperSize: PaperSize;
  effectivePages: number;
  copies: number;
}): { perPageRate: number; sizeMultiplier: number; totalInr: number } {
  const { shop, colorMode, duplexMode, paperSize, effectivePages, copies } = params;

  let perPageRate = shop.bwSingleRate;
  if (colorMode === 'bw' && duplexMode === 'double') perPageRate = shop.bwDoubleRate;
  if (colorMode === 'color' && duplexMode === 'single') perPageRate = shop.colorSingleRate;
  if (colorMode === 'color' && duplexMode === 'double') perPageRate = shop.colorDoubleRate;

  const sizeMultiplier = paperSize === 'A3' ? shop.a3Multiplier : 1;
  const rawTotal = effectivePages * Math.max(1, copies) * perPageRate * sizeMultiplier;
  const totalInr = Math.round(rawTotal * 100) / 100;

  return { perPageRate, sizeMultiplier, totalInr };
}

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
