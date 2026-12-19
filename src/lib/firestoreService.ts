import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, authFetch, handleFirestoreError, OperationType } from './firebase.ts';
import type {
  OrderStatus,
  OrderTrackingRecord,
  PrintAgentStatus,
  PrintOrder,
  ShopConfig,
  ShopPublicProfile,
} from '../types/printease.ts';

function randomHex(bytes = 6): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateOrderCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const part = (len: number) => {
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    return Array.from(arr, (b) => chars[b % chars.length]).join('');
  };
  return `PE-${part(4)}-${part(4)}`;
}

export function slugifyShopName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base.length >= 3 ? base : `print-shop-${randomHex(2)}`;
}

export async function getShopDirectoryBySlug(slug: string): Promise<ShopPublicProfile | null> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!/^[a-z0-9-]{3,64}$/.test(cleanSlug)) return null;
  const path = `shopDirectory/${cleanSlug}`;
  try {
    const snap = await getDoc(doc(db, 'shopDirectory', cleanSlug));
    if (!snap.exists()) return null;
    return snap.data() as ShopPublicProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listDemoShops(): Promise<ShopPublicProfile[]> {
  const path = 'shopDirectory';
  try {
    const q = query(collection(db, 'shopDirectory'), where('isDemo', '==', true), limit(6));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ShopPublicProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getMyShops(ownerUid: string): Promise<ShopConfig[]> {
  const path = 'shops';
  try {
    const q = query(collection(db, 'shops'), where('ownerUid', '==', ownerUid), limit(10));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ShopConfig);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function makeValidationError(message: string, code = 'validation/invalid-input'): Error {
  const err = new Error(message) as Error & { code?: string; rawMessage?: string };
  err.code = code;
  err.rawMessage = message;
  return err;
}

export async function createShop(params: {
  ownerUid: string;
  ownerEmail: string;
  name: string;
  slug: string;
  address: string;
  contactPhone: string;
  isDemo: boolean;
  preventDuplicateForOwner?: boolean;
}): Promise<ShopConfig> {
  const ownerUid = params.ownerUid.trim();
  const ownerEmail = params.ownerEmail.trim();
  const cleanName = params.name.trim();
  const cleanAddress = params.address.trim();
  const cleanPhone = params.contactPhone.trim();

  if (!ownerUid || !/^[a-zA-Z0-9_-]{3,128}$/.test(ownerUid)) {
    throw makeValidationError('Authenticated user ID is missing. Please sign in again.', 'unauthenticated');
  }
  if (!ownerEmail || ownerEmail.length < 3 || ownerEmail.length > 160) {
    throw makeValidationError('Your Google account must provide a valid email address.');
  }
  if (cleanName.length < 2 || cleanName.length > 100) {
    throw makeValidationError('Shop name must be between 2 and 100 characters.');
  }
  if (cleanAddress.length < 3 || cleanAddress.length > 240) {
    throw makeValidationError('Shop address must be between 3 and 240 characters.');
  }
  if (cleanPhone.length < 6 || cleanPhone.length > 24) {
    throw makeValidationError('Contact phone must be between 6 and 24 characters.');
  }

  // Prevent duplicate shop creation during initial onboarding / refresh races
  if (params.preventDuplicateForOwner) {
    const existingShops = await getMyShops(ownerUid);
    if (existingShops.length > 0) {
      return existingShops[0];
    }
  }

  const shopId = `shop_${randomHex(6)}`;
  const publicLinkToken = `tok_${randomHex(6)}`;
  const baseSlug = slugifyShopName(params.slug || cleanName);

  // Guarantee a unique shop slug without overwriting any existing shop
  let finalSlug = '';
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const candidate = attempt === 0 ? baseSlug : `${baseSlug.slice(0, 56)}-${randomHex(2)}`;
    const existingDir = await getShopDirectoryBySlug(candidate);
    if (!existingDir) {
      finalSlug = candidate;
      break;
    }
  }
  if (!finalSlug) {
    throw makeValidationError(
      'Could not reserve a unique shop link. Please try a different shop name.',
      'slug/conflict',
    );
  }

  const shopDocData: ShopConfig = {
    shopId,
    ownerUid,
    ownerEmail,
    slug: finalSlug,
    name: cleanName,
    address: cleanAddress,
    contactPhone: cleanPhone,
    bwSingleRate: 2,
    bwDoubleRate: 3,
    colorSingleRate: 10,
    colorDoubleRate: 18,
    a3Multiplier: 2,
    allowedSizes: ['A4', 'A3', 'Legal'],
    maxFileSizeMb: 20,
    retentionHours: 24,
    publicUploadEnabled: true,
    publicLinkToken,
    isDemo: params.isDemo,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const dirDocData: ShopPublicProfile = {
    shopId,
    ownerUid,
    slug: finalSlug,
    name: cleanName,
    address: cleanAddress,
    contactPhone: cleanPhone,
    bwSingleRate: shopDocData.bwSingleRate,
    bwDoubleRate: shopDocData.bwDoubleRate,
    colorSingleRate: shopDocData.colorSingleRate,
    colorDoubleRate: shopDocData.colorDoubleRate,
    a3Multiplier: shopDocData.a3Multiplier,
    allowedSizes: shopDocData.allowedSizes,
    maxFileSizeMb: shopDocData.maxFileSizeMb,
    publicUploadEnabled: shopDocData.publicUploadEnabled,
    publicLinkToken,
    isDemo: params.isDemo,
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'shops', shopId), shopDocData);
  batch.set(doc(db, 'shopDirectory', finalSlug), dirDocData);

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `shops/${shopId}`);
  }

  // Retrieve the persisted document so serverTimestamp() fields are resolved
  try {
    const savedSnap = await getDoc(doc(db, 'shops', shopId));
    if (savedSnap.exists()) {
      return savedSnap.data() as ShopConfig;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `shops/${shopId}`);
  }

  throw makeValidationError(
    'Shop creation completed, but the saved document could not be loaded back from Firestore.',
    'not-found',
  );
}

export async function updateShopSettings(
  currentShop: ShopConfig,
  updates: Partial<
    Pick<
      ShopConfig,
      | 'name'
      | 'address'
      | 'contactPhone'
      | 'bwSingleRate'
      | 'bwDoubleRate'
      | 'colorSingleRate'
      | 'colorDoubleRate'
      | 'a3Multiplier'
      | 'allowedSizes'
      | 'maxFileSizeMb'
      | 'retentionHours'
      | 'publicUploadEnabled'
      | 'publicLinkToken'
      | 'isDemo'
    >
  >,
): Promise<ShopConfig> {
  const merged: ShopConfig = {
    ...currentShop,
    ...updates,
    updatedAt: serverTimestamp(),
  };

  const dirMerged: ShopPublicProfile = {
    shopId: merged.shopId,
    ownerUid: merged.ownerUid,
    slug: merged.slug,
    name: merged.name,
    address: merged.address,
    contactPhone: merged.contactPhone,
    bwSingleRate: Number(merged.bwSingleRate),
    bwDoubleRate: Number(merged.bwDoubleRate),
    colorSingleRate: Number(merged.colorSingleRate),
    colorDoubleRate: Number(merged.colorDoubleRate),
    a3Multiplier: Number(merged.a3Multiplier),
    allowedSizes: merged.allowedSizes,
    maxFileSizeMb: Number(merged.maxFileSizeMb),
    publicUploadEnabled: Boolean(merged.publicUploadEnabled),
    publicLinkToken: merged.publicLinkToken,
    isDemo: Boolean(merged.isDemo),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'shops', currentShop.shopId), merged);
  batch.set(doc(db, 'shopDirectory', currentShop.slug), dirMerged);

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `shops/${currentShop.shopId}`);
  }

  return merged;
}

export async function regenerateShopSlug(currentShop: ShopConfig): Promise<ShopConfig> {
  const baseSlug = slugifyShopName(currentShop.slug.replace(/-[a-f0-9]{4}$/, '')).slice(0, 36);
  const newSlug = `${baseSlug}-${randomHex(2)}`;

  const merged: ShopConfig = {
    ...currentShop,
    slug: newSlug,
    updatedAt: serverTimestamp(),
  };

  const dirMerged: ShopPublicProfile = {
    shopId: merged.shopId,
    ownerUid: merged.ownerUid,
    slug: newSlug,
    name: merged.name,
    address: merged.address,
    contactPhone: merged.contactPhone,
    bwSingleRate: Number(merged.bwSingleRate),
    bwDoubleRate: Number(merged.bwDoubleRate),
    colorSingleRate: Number(merged.colorSingleRate),
    colorDoubleRate: Number(merged.colorDoubleRate),
    a3Multiplier: Number(merged.a3Multiplier),
    allowedSizes: merged.allowedSizes,
    maxFileSizeMb: Number(merged.maxFileSizeMb),
    publicUploadEnabled: Boolean(merged.publicUploadEnabled),
    publicLinkToken: merged.publicLinkToken,
    isDemo: Boolean(merged.isDemo),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'shops', currentShop.shopId), merged);
  batch.set(doc(db, 'shopDirectory', newSlug), dirMerged);
  if (currentShop.slug !== newSlug) {
    batch.delete(doc(db, 'shopDirectory', currentShop.slug));
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `shops/${currentShop.shopId}`);
  }

  return merged;
}

export async function seedDemoOrdersForShop(shop: ShopConfig): Promise<void> {
  const now = Date.now();
  const iso = (offsetMins: number) => new Date(now + offsetMins * 60_000).toISOString();
  const retIso = new Date(now + (shop.retentionHours || 24) * 3600_000).toISOString();

  const sampleSpecs = [
    {
      orderId: `ord_demo_${randomHex(5)}`,
      orderCode: generateOrderCode(),
      customerName: 'Aarav Sharma (Demo)',
      customerPhone: '+91 98201 44120',
      copies: 2,
      colorMode: 'color' as const,
      duplexMode: 'double' as const,
      paperSize: 'A4' as const,
      pageRange: 'All',
      totalPages: 6,
      fileName: 'BTech_Final_Project_Abstract.pdf',
      title: 'B.Tech Final Year Project Abstract',
      subtitle: 'Submitted by Aarav Sharma (Demo Data)',
      status: 'Awaiting Approval' as OrderStatus,
      rejectionReason: '',
      printAgentStatus: 'Idle' as PrintAgentStatus,
      filesPurged: false,
      offsetMins: -12,
    },
    {
      orderId: `ord_demo_${randomHex(5)}`,
      orderCode: generateOrderCode(),
      customerName: 'Meera Nair (Demo)',
      customerPhone: '+91 98450 77219',
      copies: 1,
      colorMode: 'bw' as const,
      duplexMode: 'single' as const,
      paperSize: 'A3' as const,
      pageRange: '1-4',
      totalPages: 4,
      fileName: 'Indiranagar_Site_FloorPlan_Rev3.pdf',
      title: 'Architectural Floor Plan Rev 3',
      subtitle: 'Submitted by Meera Nair (Demo Data)',
      status: 'Approved' as OrderStatus,
      rejectionReason: '',
      printAgentStatus: 'Queued (Simulated)' as PrintAgentStatus,
      filesPurged: false,
      offsetMins: -38,
    },
    {
      orderId: `ord_demo_${randomHex(5)}`,
      orderCode: generateOrderCode(),
      customerName: 'Rohan Kulkarni (Demo)',
      customerPhone: '',
      copies: 5,
      colorMode: 'bw' as const,
      duplexMode: 'double' as const,
      paperSize: 'A4' as const,
      pageRange: 'All',
      totalPages: 8,
      fileName: 'CA_Audit_Working_Papers_Q3.pdf',
      title: 'Chartered Accountancy Working Papers',
      subtitle: 'Submitted by Rohan Kulkarni (Demo Data)',
      status: 'Ready for Collection' as OrderStatus,
      rejectionReason: '',
      printAgentStatus: 'Printed (Simulated)' as PrintAgentStatus,
      filesPurged: false,
      offsetMins: -95,
    },
    {
      orderId: `ord_demo_${randomHex(5)}`,
      orderCode: generateOrderCode(),
      customerName: 'Priya Verma (Demo)',
      customerPhone: '+91 97112 30884',
      copies: 10,
      colorMode: 'color' as const,
      duplexMode: 'single' as const,
      paperSize: 'A4' as const,
      pageRange: 'All',
      totalPages: 2,
      fileName: 'Diwali_Event_Flyer_Draft.pdf',
      title: 'Community Event Flyer Proof',
      subtitle: 'Submitted by Priya Verma (Demo Data)',
      status: 'Rejected' as OrderStatus,
      rejectionReason: 'Low-resolution margin bleed detected; customer asked to re-export PDF.',
      printAgentStatus: 'Idle' as PrintAgentStatus,
      filesPurged: true,
      offsetMins: -150,
    },
  ];

  // Create real PDF files inside Private Vault for non-purged demo orders
  const activeItems = sampleSpecs.filter((s) => !s.filesPurged);
  const seedResp = await authFetch('/api/demo/seed-files', {
    method: 'POST',
    body: JSON.stringify({
      shopId: shop.shopId,
      items: activeItems.map((item) => ({
        orderId: item.orderId,
        title: item.title,
        subtitle: item.subtitle,
        fileName: item.fileName,
        pageCount: item.totalPages,
        retentionHours: shop.retentionHours || 24,
      })),
    }),
  });

  if (!seedResp.ok) {
    throw new Error('Failed to create demo PDF files in private vault');
  }
  const { created } = (await seedResp.json()) as { created: Record<string, string[]> };

  const batch = writeBatch(db);
  for (const s of sampleSpecs) {
    const rate =
      s.colorMode === 'color'
        ? s.duplexMode === 'double'
          ? shop.colorDoubleRate
          : shop.colorSingleRate
        : s.duplexMode === 'double'
          ? shop.bwDoubleRate
          : shop.bwSingleRate;
    const mult = s.paperSize === 'A3' ? shop.a3Multiplier : 1;
    const estimatedCostInr = Math.round(s.totalPages * s.copies * rate * mult * 100) / 100;
    const fileIds = created[s.orderId] || [`file_purged_${randomHex(4)}`];

    const orderDoc: PrintOrder = {
      orderId: s.orderId,
      orderCode: s.orderCode,
      shopId: shop.shopId,
      shopSlug: shop.slug,
      shopName: shop.name,
      customerName: s.customerName,
      customerPhone: s.customerPhone,
      copies: s.copies,
      colorMode: s.colorMode,
      duplexMode: s.duplexMode,
      paperSize: s.paperSize,
      pageRange: s.pageRange,
      totalPages: s.totalPages,
      estimatedCostInr,
      filesCount: 1,
      fileIds,
      fileNames: [s.fileName],
      status: s.status,
      rejectionReason: s.rejectionReason,
      printAgentStatus: s.printAgentStatus,
      filesPurged: s.filesPurged,
      isDemo: true,
      retentionExpiresAt: retIso,
      createdAt: iso(s.offsetMins),
      updatedAt: iso(s.offsetMins + 2),
    };

    const trackingDoc: OrderTrackingRecord = {
      orderCode: s.orderCode,
      orderId: s.orderId,
      shopId: shop.shopId,
      shopName: shop.name,
      status: s.status,
      copies: s.copies,
      colorMode: s.colorMode,
      duplexMode: s.duplexMode,
      paperSize: s.paperSize,
      totalPages: s.totalPages,
      estimatedCostInr,
      filesCount: 1,
      rejectionReason: s.rejectionReason,
      filesPurged: s.filesPurged,
      updatedAt: iso(s.offsetMins + 2),
    };

    batch.set(doc(db, 'shops', shop.shopId, 'orders', s.orderId), orderDoc);
    batch.set(doc(db, 'orderTracking', s.orderCode), trackingDoc);
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `shops/${shop.shopId}/orders`);
  }
}

export function subscribeShopOrders(
  shopId: string,
  onData: (orders: PrintOrder[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = `shops/${shopId}/orders`;
  const q = query(
    collection(db, 'shops', shopId, 'orders'),
    orderBy('createdAt', 'desc'),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as PrintOrder));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    },
  );
}

export async function updateOrderWorkflow(params: {
  shopId: string;
  order: PrintOrder;
  status: OrderStatus;
  rejectionReason?: string;
  printAgentStatus?: PrintAgentStatus;
  purgeFiles?: boolean;
}): Promise<void> {
  const { shopId, order, status, rejectionReason = '', printAgentStatus, purgeFiles } = params;
  const nowIso = new Date().toISOString();

  let shouldPurge = Boolean(purgeFiles);
  if (status === 'Rejected') {
    shouldPurge = true;
  }

  if (shouldPurge && !order.filesPurged) {
    try {
      await authFetch('/api/files/purge', {
        method: 'POST',
        body: JSON.stringify({
          shopId,
          orderId: order.orderId,
          reason: status === 'Rejected' ? 'Order rejected' : 'Manual/retention purge',
        }),
      });
    } catch {
      // Continue updating order status
    }
  }

  const nextAgentStatus =
    printAgentStatus ??
    (status === 'Approved'
      ? 'Queued (Simulated)'
      : status === 'Printing'
        ? 'Spooling (Simulated)'
        : status === 'Ready for Collection'
          ? 'Printed (Simulated)'
          : order.printAgentStatus);

  const nextFilesPurged = order.filesPurged || shouldPurge;

  const updatedOrder: PrintOrder = {
    ...order,
    status,
    rejectionReason,
    printAgentStatus: nextAgentStatus,
    filesPurged: nextFilesPurged,
    updatedAt: nowIso,
  };

  const updatedTracking: OrderTrackingRecord = {
    orderCode: order.orderCode,
    orderId: order.orderId,
    shopId: order.shopId,
    shopName: order.shopName,
    status,
    copies: order.copies,
    colorMode: order.colorMode,
    duplexMode: order.duplexMode,
    paperSize: order.paperSize,
    totalPages: order.totalPages,
    estimatedCostInr: order.estimatedCostInr,
    filesCount: order.filesCount,
    rejectionReason,
    filesPurged: nextFilesPurged,
    updatedAt: nowIso,
  };

  const batch = writeBatch(db);
  batch.update(doc(db, 'shops', shopId, 'orders', order.orderId), {
    status: updatedOrder.status,
    rejectionReason: updatedOrder.rejectionReason,
    printAgentStatus: updatedOrder.printAgentStatus,
    filesPurged: updatedOrder.filesPurged,
    updatedAt: updatedOrder.updatedAt,
  });
  batch.update(doc(db, 'orderTracking', order.orderCode), {
    status: updatedTracking.status,
    rejectionReason: updatedTracking.rejectionReason,
    filesPurged: updatedTracking.filesPurged,
    updatedAt: updatedTracking.updatedAt,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `shops/${shopId}/orders/${order.orderId}`);
  }

  // Broadcast live update over WebSocket
  try {
    await authFetch('/api/events/order-updated', {
      method: 'POST',
      body: JSON.stringify({
        shopId,
        orderId: order.orderId,
        orderCode: order.orderCode,
        status,
        printAgentStatus: nextAgentStatus,
      }),
    });
  } catch {
    // Non-blocking WebSocket notification
  }
}

export async function getOrderTrackingByCode(orderCode: string): Promise<OrderTrackingRecord | null> {
  const cleanCode = orderCode.trim().toUpperCase();
  if (!/^[A-Z0-9-]{6,32}$/.test(cleanCode)) return null;
  const path = `orderTracking/${cleanCode}`;
  try {
    const snap = await getDoc(doc(db, 'orderTracking', cleanCode));
    if (!snap.exists()) return null;
    return snap.data() as OrderTrackingRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function submitCustomerPrintOrder(params: {
  shop: ShopPublicProfile;
  linkToken?: string;
  files: File[];
  customerName: string;
  customerPhone: string;
  copies: number;
  colorMode: 'bw' | 'color';
  duplexMode: 'single' | 'double';
  paperSize: 'A4' | 'A3' | 'Letter' | 'Legal';
  pageRange: string;
  effectivePages: number;
  estimatedCostInr: number;
}): Promise<{ orderCode: string; orderId: string }> {
  const orderId = `ord_${randomHex(8)}`;
  const orderCode = generateOrderCode();

  // 1. Upload documents into Private Ephemeral Vault
  const formData = new FormData();
  formData.append('shopSlug', params.shop.slug);
  formData.append('orderId', orderId);
  if (params.linkToken) {
    formData.append('linkToken', params.linkToken);
  }
  for (const file of params.files) {
    formData.append('files', file);
  }

  const uploadRes = await fetch('/api/files/upload', {
    method: 'POST',
    body: formData,
  });

  if (!uploadRes.ok) {
    const errBody = (await uploadRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || 'Document upload failed');
  }

  const uploadJson = (await uploadRes.json()) as {
    files: Array<{ fileId: string; originalName: string; retentionExpiresAt: string }>;
  };
  const fileIds = uploadJson.files.map((f) => f.fileId);
  const fileNames = uploadJson.files.map((f, idx) =>
    (f.originalName || params.files[idx]?.name || `document_${idx + 1}`).slice(0, 140),
  );
  const retentionExpiresAt =
    uploadJson.files[0]?.retentionExpiresAt ||
    new Date(Date.now() + 24 * 3600_000).toISOString();

  const nowIso = new Date().toISOString();

  // 2. Atomically create Shop Order + non-PII OrderTracking record in Firestore
  const orderDoc: PrintOrder = {
    orderId,
    orderCode,
    shopId: params.shop.shopId,
    shopSlug: params.shop.slug,
    shopName: params.shop.name,
    customerName: params.customerName.trim(),
    customerPhone: params.customerPhone.trim(),
    copies: params.copies,
    colorMode: params.colorMode,
    duplexMode: params.duplexMode,
    paperSize: params.paperSize,
    pageRange: params.pageRange.trim() || 'All',
    totalPages: params.effectivePages,
    estimatedCostInr: params.estimatedCostInr,
    filesCount: params.files.length,
    fileIds,
    fileNames,
    status: 'Awaiting Approval',
    rejectionReason: '',
    printAgentStatus: 'Idle',
    filesPurged: false,
    isDemo: false,
    retentionExpiresAt,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const trackingDoc: OrderTrackingRecord = {
    orderCode,
    orderId,
    shopId: params.shop.shopId,
    shopName: params.shop.name,
    status: 'Awaiting Approval',
    copies: params.copies,
    colorMode: params.colorMode,
    duplexMode: params.duplexMode,
    paperSize: params.paperSize,
    totalPages: params.effectivePages,
    estimatedCostInr: params.estimatedCostInr,
    filesCount: params.files.length,
    rejectionReason: '',
    filesPurged: false,
    updatedAt: nowIso,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'shops', params.shop.shopId, 'orders', orderId), orderDoc);
  batch.set(doc(db, 'orderTracking', orderCode), trackingDoc);

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `shops/${params.shop.shopId}/orders/${orderId}`);
  }

  // 3. Broadcast WebSocket event to shop owner dashboard
  void fetch('/api/events/order-created', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      shopId: params.shop.shopId,
      orderCode,
      orderId,
      customerName: orderDoc.customerName,
      estimatedCostInr: orderDoc.estimatedCostInr,
    }),
  });

  return { orderCode, orderId };
}
