# FestPass

[Open the deployed app](https://festpass-kihd.onrender.com/) · [Razorpay Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/)

Afterglow is a fictional college concert with 100 numbered seats (A1–J10). Each pass costs ₹199. Reservations last five minutes. Use test data only.

## Try it

Choose a seat, register a username and password, then reserve the seat. Complete checkout and save the QR pass as a PDF. Sign in on a second device with the same account to retrieve it. Organizers sign in as organizer using a private staff password. At the gate, upload a QR photo or paste its code, then press Validate & check in. Verify the student's name against their campus ID before admission. A QR is a bearer credential, so don't share it.

## Setup

Use Node.js 26 and run these commands from the repository root.

```
npm ci
npm test
npm start
```

Open http://localhost:3000. Local development uses SQLite in fest.db. Put configuration in an ignored .env.local file or the host's private environment settings.

| Variable | Purpose |
| --- | --- |
| STAFF_PASSWORD | Private organizer password, at least eight characters. Use a long random value. |
| DATABASE_URL | Pooled Neon PostgreSQL URL for persistent shared storage. Requires permission to create the festpass schema and tables. |
| HTTPS | Set to 1 on Render for secure session cookies. Omit for local HTTP. |
| RAZORPAY_KEY_ID | Razorpay test key starting with rzp_test_ |
| RAZORPAY_KEY_SECRET | Corresponding private test secret, server only |
| PORT | Optional, defaults to 3000 |

On Render use a Node web service with npm ci as the build command and npm start as the start command. Redeploy after changes. GitHub Pages forwards visitors to Render.

## Payment setup and limitations

Without both keys the app runs a clearly marked practice checkout. Practice transactions do not contact Razorpay. Adding a valid pair and restarting enables Razorpay Test Mode and disables practice payments. Live keys and partial configurations stop startup. Separate event records isolate practice passes, Razorpay passes and the original demo. Switching modes does not migrate bookings.

Enable automatic capture in the Razorpay test dashboard. The server creates an INR order for 19900 paise, reuses its ID for retries and verifies the checkout HMAC using the stored order ID. It fetches the payment from Razorpay and checks the order, currency, amount, captured state and refund amount. A browser success message alone cannot issue a pass.

A missed callback can be recovered using Check payment. A background loop checks recent unpaid gateway orders every 30 seconds while the server is awake, up to one hour after expiry. Staff can recheck older orders. Failure or dismissal allows retry within the original deadline. If confirmation reaches the server after expiry or cancellation, it requests a full test refund instead of reclaiming a seat. Refund pending stays visible until Razorpay reports the full refund. Failed refunds and externally initiated reversals require manual review in the provider dashboard. The free host can sleep, delaying checks. A production service would need durable reconciliation jobs and signed webhooks.

## Design and edge cases

- Scrypt with per-user salts protects student passwords. Random HttpOnly SameSite cookies identify 24-hour sessions. The reserved organizer name cannot be registered. Only staff can read the transaction list and redeem a code.
- The server checks the deadline on each read and write. The browser clock is adjusted using server time. Closing a tab does not extend the reservation.
- PostgreSQL locks the event row during changes. SQLite uses an immediate transaction. Concurrent requests for a seat are serialized and only the first valid request wins. One active reservation per account limits repeat holds. This does not prevent people creating multiple accounts.
- The seat map refreshes every five seconds. Availability can change before confirmation. The server checks again under the lock. Payment network calls happen outside the lock.
- Only a confirmed payment gets a random ticket ID. Repeated confirmations reuse it. Two gate scans compete for the same state change from Paid to Entered. Manual code entry works when a photo is unreadable.
- A single event record keeps the demo simple but serializes writes and grows with history. This has not been production load-tested. For larger events use indexed reservation rows, unique active-seat constraints, rate limits and verified student accounts.

## Verification

npm test uses in-memory SQLite and mocked gateway responses. It checks competing reservations, seat limits, expiry, role restrictions, QR decoding, duplicate payment notifications, mismatched amounts, signature failures, late refund handling, repeat admission and logout. An end-to-end Razorpay Test Mode run still needs valid test credentials. No real money should be used.
