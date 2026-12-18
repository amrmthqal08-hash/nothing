# Maison Al-Areeq — Egypt & GCC Luxury Parfumerie Platform

Full-stack Arabic (RTL) and English (LTR) luxury fragrance e-commerce platform serving Egypt and the GCC (Saudi Arabia, UAE, Kuwait, Qatar, Bahrain, and Oman) from an Egypt-registered merchant account.

## Key Capabilities

- **Bilingual Storefront**: Arabic (default RTL) and English (LTR) with dynamic pricing across `EGP`, `SAR`, `AED`, `KWD`, `QAR`, `BHD`, and `OMR`.
- **Olfactory Catalog & Scent Quiz**: Multi-variant fragrances (`30ml`, `50ml`, `100ml`), olfactory pyramid notes (top/heart/base), concentration filters, full-text search, and interactive fragrance finder.
- **Transactional Checkout & Interactive Delivery Map**: PostgreSQL-backed stock reservations, promo coupons, destination VAT/shipping calculation, Google Maps pin picker (`DeliveryMapPicker`) for precise delivery coordinates, Cash on Delivery, and Hosted Checkout external gateway adapters (**Amazon Payment Services** & **PayTabs Egypt**) with signed webhook verification.
- **7-State Refund Management & Financial Reconciliation**: Full and partial refund workflows (`refund_requested` → `refund_under_review` → `refund_approved` → `refund_processing` → `refund_succeeded` / `refund_failed` / `refund_rejected`), double-refund guards, minor-unit arithmetic, idempotency keys, and gateway reconciliation runs.
- **Customer Accounts & RBAC Admin Console**: Firebase Authentication with PostgreSQL profiles, saved addresses, wishlist, reviews, CMS pages, shipping zone management, coupon management, order fulfillment, and audit logging.

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, `@vis.gl/react-google-maps`
- **Backend**: Node.js, Express, Zod validation, security headers, rate limiting, HMAC/SHA webhook signature verification
- **Database**: PostgreSQL with Drizzle ORM (`src/db/schema.ts`)
- **Authentication & Authorization**: Firebase Auth + server-enforced RBAC sessions

## Getting Started

1. Copy `.env.example` to `.env` and configure PostgreSQL, `SESSION_SECRET`, `ADMIN_CLAIM_PASSCODE`, `VITE_GOOGLE_MAPS_API_KEY`, and your payment gateway credentials (`APS_*` or `PAYTABS_*`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Push the PostgreSQL schema:
   ```bash
   npx drizzle-kit push --config=src/db/drizzle.config.ts
   ```
4. Run in development (serves API + Vite on port `3000`):
   ```bash
   npm run dev
   ```
5. Build & run in production:
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```

## Scripts

- `npm run dev` — Start Express + Vite development server on port `3000`
- `npm run build` — Build frontend bundle into `dist/`
- `npm run lint` — TypeScript typecheck (`tsc --noEmit`)
- `npx tsx --test src/lib/pricing.test.ts src/lib/payments/payments.test.ts` — Run unit tests for pricing, currency, RBAC, quiz, security, payment adapters, and refund lifecycle
