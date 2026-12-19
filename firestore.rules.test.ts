/**
 * Verification specification for PrintEase Firestore Security Rules (Dirty Dozen Payloads).
 * Executed against Firestore Emulator or audited statically with @firebase/eslint-plugin-security-rules.
 */
export const dirtyDozenSecurityCases = [
  { id: 1, name: 'Cross-Tenant Shop Read', path: '/shops/shop_a', op: 'get', actor: 'shop_b_owner', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Cross-Tenant Order List', path: '/shops/shop_a/orders', op: 'list', actor: 'shop_b_owner', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Owner UID Spoofing on Shop Create', path: '/shops/shop_x', op: 'create', actor: 'attacker', payload: { ownerUid: 'victim_uid' }, expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Shadow Field Injection', path: '/shops/shop_a', op: 'update', actor: 'shop_a_owner', payload: { ghostField: true }, expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Customer Self-Approval Attack', path: '/shops/shop_a/orders/ord_1', op: 'create', actor: 'anon', payload: { status: 'Approved' }, expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Disabled Public Upload Bypass', path: '/shops/shop_disabled/orders/ord_2', op: 'create', actor: 'anon', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Orphaned Tracking Record', path: '/orderTracking/PE-FAKE-1234', op: 'create', actor: 'anon', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Order Tracking List Scraping', path: '/orderTracking', op: 'list', actor: 'anon', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'ID Poisoning (oversized ID)', path: '/shops/' + 'a'.repeat(200), op: 'get', actor: 'shop_a_owner', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'PII Injection into Tracking', path: '/orderTracking/PE-1111-2222', op: 'create', actor: 'anon', payload: { customerPhone: '+919999999999' }, expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Non-Owner Order Status Tampering', path: '/shops/shop_a/orders/ord_1', op: 'update', actor: 'shop_b_owner', payload: { status: 'Ready for Collection' }, expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Unverified Email Admin Write', path: '/shops/shop_unverified', op: 'create', actor: 'unverified_user', expected: 'PERMISSION_DENIED' },
];
