export type PaperSize = 'A4' | 'A3' | 'Letter' | 'Legal';
export type ColorMode = 'bw' | 'color';
export type DuplexMode = 'single' | 'double';

export type OrderStatus =
  | 'Submitted'
  | 'Awaiting Approval'
  | 'Approved'
  | 'Printing'
  | 'Ready for Collection'
  | 'Rejected';

export type PrintAgentStatus =
  | 'Idle'
  | 'Queued (Simulated)'
  | 'Spooling (Simulated)'
  | 'Printed (Simulated)';

export interface ShopConfig {
  shopId: string;
  ownerUid: string;
  ownerEmail: string;
  slug: string;
  name: string;
  address: string;
  contactPhone: string;
  bwSingleRate: number;
  bwDoubleRate: number;
  colorSingleRate: number;
  colorDoubleRate: number;
  a3Multiplier: number;
  allowedSizes: PaperSize[];
  maxFileSizeMb: number;
  retentionHours: number;
  publicUploadEnabled: boolean;
  publicLinkToken: string;
  isDemo: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ShopPublicProfile {
  shopId: string;
  ownerUid: string;
  slug: string;
  name: string;
  address: string;
  contactPhone: string;
  bwSingleRate: number;
  bwDoubleRate: number;
  colorSingleRate: number;
  colorDoubleRate: number;
  a3Multiplier: number;
  allowedSizes: PaperSize[];
  maxFileSizeMb: number;
  publicUploadEnabled: boolean;
  publicLinkToken: string;
  isDemo: boolean;
  updatedAt?: unknown;
}

export interface PrintOrder {
  orderId: string;
  orderCode: string;
  shopId: string;
  shopSlug: string;
  shopName: string;
  customerName: string;
  customerPhone: string;
  copies: number;
  colorMode: ColorMode;
  duplexMode: DuplexMode;
  paperSize: PaperSize;
  pageRange: string;
  totalPages: number;
  estimatedCostInr: number;
  filesCount: number;
  fileIds: string[];
  fileNames?: string[];
  status: OrderStatus;
  rejectionReason: string;
  printAgentStatus: PrintAgentStatus;
  filesPurged: boolean;
  isDemo: boolean;
  retentionExpiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderTrackingRecord {
  orderCode: string;
  orderId: string;
  shopId: string;
  shopName: string;
  status: OrderStatus;
  copies: number;
  colorMode: ColorMode;
  duplexMode: DuplexMode;
  paperSize: PaperSize;
  totalPages: number;
  estimatedCostInr: number;
  filesCount: number;
  rejectionReason: string;
  filesPurged: boolean;
  updatedAt: string;
}

export interface UploadedFileMeta {
  fileId: string;
  shopId: string;
  orderId: string;
  originalName: string;
  ext: 'pdf' | 'docx' | 'jpg' | 'jpeg' | 'png';
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  docxPreviewText: string;
  purged: boolean;
  purgedReason?: string;
  createdAt: string;
  retentionExpiresAt: string;
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  message?: string;
}
