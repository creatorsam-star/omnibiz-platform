# OmniBiz

OmniBiz is an early-stage, mobile-friendly business management platform for organising products, orders, customers and payment records.

## Current modules

- **Dashboard** — overview of locally saved products, orders, customers, payment records and low-stock items.
- **Products** — add and remove products with prices and stock quantities.
- **Orders** — create orders and update their status.
- **Customers** — keep basic customer records and view order history.
- **Payments** — manually record payment information for bookkeeping. This is not a payment gateway or bank verification.

## Run the current preview

1. Open or download this repository.
2. Open `index.html` in a modern browser, or serve the folder with a simple static web server.
3. Open `dashboard.html` to see the business overview.
4. Add test records in the Products, Orders, Customers and Payments sections.

The pages use browser `localStorage`. Records remain in the same browser profile on the same device and are not synchronised, backed up or protected by user accounts. Clearing browser data can erase them. Use sample data only until secure cloud storage is implemented.

## Important limitations

- No sign-in or multi-user accounts yet.
- No cloud database or cross-device synchronisation yet.
- No live card or bank-transfer collection, bank connection or automatic payment verification.
- Payment records are entered manually and must not be treated as confirmation that money was received.
- Do not enter card numbers, PINs, passwords, OTPs or banking login details.
- Do not put API secret keys or private credentials in frontend files or commit them to this repository.

## Development roadmap

1. Complete the responsive frontend modules.
2. Add a secure backend, database, user authentication and access controls.
3. Add verified payment-provider checkout and server-side payment confirmation, subject to provider availability and merchant approval.
4. Add integrations such as messaging, social commerce and file storage where supported.
5. Add automated tests, deployment checks, backups and production monitoring.

## Cost approach

Development is being kept as close to zero-cost as possible. A production service may still incur costs for hosting, database usage, payment processing, messaging, AI/API usage and domain registration. Confirm current provider pricing and free-tier limits before launch.

## Project status

This repository is a working frontend prototype, not yet a production-ready business service.
