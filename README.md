# PrintEase – Smart Print Shop Management Platform

PrintEase eliminates WhatsApp and email document clutter at local printing shops by giving every shop a unique QR code, an NFC-ready upload URL, a privacy-first ephemeral document vault, and a real-time multi-tenant admin dashboard.

---

## Implemented vs. Simulated Features (MVP Transparency)

| Feature | Status | Details |
| :--- | :--- | :--- |
| **Multi-Tenant Shop Isolation** | **Implemented** | Enforced in `firestore.rules` (`ownerUid == request.auth.uid`) and verified server-side via Firebase ID token + Firestore REST ownership checks. |
| **Customer Upload & Preview** | **Implemented** | Supports PDF (with `pdf-lib` page counting), DOCX (with `mammoth` text preview), JPG, JPEG, and PNG without customer login. |
| **Private File Vault & Signed URLs** | **Implemented** | Files stored in `.private-vault/<shopId>/<orderId>/` (never publicly served), magic-byte validated, accessed strictly via 120s HMAC-SHA256 signed URLs. |
| **Automatic Retention Cleanup** | **Implemented** | Background sweep deletes expired files every 60s; rejecting an order purges its documents immediately. |
| **QR Code & NFC Link Manager** | **Implemented** | Generates real scannable QR PNG/SVG downloads, copyable NFC URI links, link enable/disable toggle, and token rotation. |
| **Real-Time Order Tracking** | **Implemented** | Firestore `onSnapshot` + WebSocket (`/ws`) room broadcasts for live customer order status and admin new-order notifications. |
| **Physical Printer Connection** | **Simulated (MVP)** | Clearly labeled **Simulated (MVP)** in the UI (`server/printAgent.ts`). No fake hardware claims are made. |

---

## Project Structure

```
├── server.ts                  # Express API server, Vite middleware, HTTP + WS server (port 3000)
├── server/
│   ├── auth.ts                # Firebase ID token verification & shop ownership enforcement
│   ├── storage.ts             # Private ephemeral vault, magic-byte validation, signed URLs, retention sweep
│   ├── ws.ts                  # WebSocket rooms for shop dashboards & customer order tracking
│   └── printAgent.ts          # Simulated MVP print agent status
├── src/
│   ├── App.tsx                # Landing hub & client router (/shop/:slug, /track/:code, /admin)
│   ├── lib/
│   │   ├── firebase.ts        # Firebase SDK setup, startup check, structured Firestore error handler
│   │   ├── firestoreService.ts# Multi-tenant Firestore operations & demo data seeder
│   │   └── pricing.ts         # Page-range parser & INR rate calculator
│   └── components/
│       ├── CustomerShopPage.tsx
│       ├── OrderTrackerPage.tsx
│       ├── AdminDashboard.tsx
│       ├── QrNfcManager.tsx
│       ├── ShopSettingsPanel.tsx
│       └── ...
├── firestore.rules            # Hardened multi-tenant Firestore security rules
├── firebase-blueprint.json    # Schema blueprint for Firestore collections
└── .env.example               # Environment variable placeholders
```

---

## Running Locally & Testing the Workflow

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Start the development server** (runs Express + WebSockets + Vite on port `3000`):
   ```bash
   npm run dev
   ```
3. **End-to-End Test Walkthrough**:
   - Open `http://localhost:3000` and click **Shop Admin**.
   - Sign in with Google via the Firebase Auth popup.
   - Click **Create Demo Shop (Demo Data)** to initialize your isolated demo shop with 4 sample orders and real generated PDFs.
   - Open **QR & NFC Link** to preview/download the QR code or click **Preview Customer Upload Page** (`/shop/kora-print-hub?t=...`).
   - Upload a PDF, DOCX, or JPG/PNG file, preview it, adjust copies/colour/sides/page range, enter your name, and submit.
   - Copy your Order ID (`PE-XXXX-XXXX`) and click **Track Live Order Status**.
   - Switch back to **Shop Admin**, inspect the incoming order, open the 120s signed document preview, click **Approve Job** -> **Print (Simulated)** -> **Ready for Pickup**, and watch the Customer Tracker update in real time.

---

## Configuring Private Cloud Object Storage (S3 / Supabase)

In production, configure private object storage so ephemeral files are never stored on local container disks:

1. **S3-Compatible (AWS S3 / Cloudflare R2 / MinIO)**:
   - Create a private bucket with **Block All Public Access** enabled.
   - Set an Object Lifecycle Rule to expire objects after `24–72` hours as a defense-in-depth safety net.
   - Set `STORAGE_PROVIDER="s3"` plus `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY` in server environment variables.
2. **Supabase Storage**:
   - Create a **Private** bucket named `printease-documents` (disable Public bucket toggle).
   - Provide `STORAGE_PROVIDER="supabase"`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY` exclusively on the server (never expose `SERVICE_ROLE_KEY` with `VITE_` prefix).

---

## Future Local Python Print Agent Integration

Browsers cannot silently dispatch print jobs to local OS printers due to browser security sandboxes. To automate printing on the shop owner's Windows/macOS/Linux counter PC:

1. **Architecture**: A lightweight Python CLI/tray service (`printease-agent.py`) runs on the shop counter PC using `pywin32` (Windows) or `pycups` (macOS/Linux).
2. **Authentication**: Each shop generates a scoped machine API key hashed in Firestore/server config.
3. **Polling & Execution Loop**:
   - Poll `GET /api/agent/jobs/approved` with the shop's agent token.
   - Receive approved job metadata and a 60-second signed download URL.
   - Stream the document to a temporary memory-backed or `tempfile.NamedTemporaryFile` path.
   - Dispatch to the OS print spooler with the customer's exact `copies`, `duplexMode`, and `paperSize` flags.
   - Report `Printing` -> `Ready for Collection` via `POST /api/agent/jobs/:orderId/status`.
   - Securely delete the local temporary file immediately after spooling (`os.remove(tmp_path)`).
