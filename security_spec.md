# PrintEase Firestore Security Specification

## 1. Data Invariants
1. **Multi-Tenant Shop Isolation**: A shop owner (`ownerUid`) can only read, update, or delete their own `/shops/{shopId}` document, their own `/shopDirectory/{slug}` storefront entry, and orders inside `/shops/{shopId}/orders/{orderId}`.
2. **No Cross-Tenant List Scraping**: `/shops` and `/shops/{shopId}/orders` only allow `list` when `resource.data.ownerUid == request.auth.uid` (for `/shops`) or when `isShopOwner(shopId)` (for `/shops/{shopId}/orders`). `/orderTracking` explicitly forbids `list`. `/shopDirectory` only allows `list` for `resource.data.isDemo == true`.
3. **Immutable Ownership & Timestamps**: `ownerUid`, `shopId`, and `createdAt` cannot be mutated after creation. Server timestamp `request.time` is enforced on `createdAt` and `updatedAt` for authenticated shop writes.
4. **Customer Order Integrity**: Unauthenticated customer order creation is allowed ONLY when the referenced `/shopDirectory/{shopSlug}` exists, matches `shopId`, and has `publicUploadEnabled == true`, and ONLY with initial status `Awaiting Approval`, `printAgentStatus == 'Idle'`, and `filesPurged == false`.
5. **Atomic Order + Tracking Creation**: Creating `/orderTracking/{orderCode}` requires `existsAfter(/databases/$(database)/documents/shops/$(incoming().shopId)/orders/$(incoming().orderId))` so tracking records cannot be orphaned or spoofed.
6. **PII Isolation**: `/orderTracking/{orderCode}` contains zero customer PII (no phone numbers, no email, no customer name, no file URLs).

## 2. The "Dirty Dozen" Attack Payloads
1. **Cross-Tenant Shop Read**: Shop B owner attempts `get(/shops/shop_A)` -> `PERMISSION_DENIED`.
2. **Cross-Tenant Order List**: Shop B owner attempts `list(/shops/shop_A/orders)` -> `PERMISSION_DENIED`.
3. **Privilege Escalation (Owner Spoofing)**: Attacker creates `/shops/shop_X` with `ownerUid: "victim_uid"` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: Attacker includes ghost key `isSuperAdmin: true` on `/shops/{shopId}` or `/shops/{shopId}/orders/{orderId}` -> `PERMISSION_DENIED`.
5. **Customer Self-Approval Attack**: Customer creates order with `status: "Approved"` or `printAgentStatus: "Printed (Simulated)"` -> `PERMISSION_DENIED`.
6. **Disabled Link Upload**: Customer creates order targeting a shop with `publicUploadEnabled: false` -> `PERMISSION_DENIED`.
7. **Orphaned Tracking Record**: Attacker creates `/orderTracking/PE-FAKE-9999` without an atomic `/shops/{shopId}/orders/{orderId}` write -> `PERMISSION_DENIED`.
8. **Order Tracking Enumeration**: Unauthenticated user attempts `list(/orderTracking)` -> `PERMISSION_DENIED`.
9. **ID Poisoning**: Attacker passes a 1KB path ID or slash-injected ID -> `PERMISSION_DENIED`.
10. **PII Exposure on Tracking**: Attacker attempts to write `customerPhone` into `/orderTracking/{orderCode}` -> `PERMISSION_DENIED`.
11. **Non-Owner Status Tampering**: Unauthenticated user or another shop owner attempts `update(/shops/shop_A/orders/ord_1)` -> `PERMISSION_DENIED`.
12. **Unverified Email Admin Write**: Authenticated user with `email_verified: false` attempts to create or update a shop -> `PERMISSION_DENIED`.
