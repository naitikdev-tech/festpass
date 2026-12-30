# FestPass

[Open the browser demo](https://naitikdev-tech.github.io/festpass/)

A seat booking project for a fictional campus concert. Select a seat, create a test account, reserve it and complete the simulated payment. Copy the pass code, sign out and open Organizer demo in the same browser. Try entering the code twice.

The GitHub Pages demo stores everything locally. Anyone can switch to organizer in that sandbox. Use made-up credentials. No real payments or personal information are needed.

## Shared version

Run from the project directory with Node.js 26. In PowerShell, set $env:STAFF_PASSWORD to a private test password of at least eight characters, then run `node server.mjs`. Open http://localhost:3000 in separate browsers to try multiple accounts. Sign in as `organizer` with the password you set. Run `node test.mjs` for the automated checks.

The server uses SQLite transactions to check and update reservations together. A hold expires after five minutes and is released on the next request. Failed payments and cancellations release seats immediately. Only the organizer can see the transaction list and admit a ticket once.

Both versions simulate payment. This is a college project. Before using it for a real event, add a payment provider with verified callbacks, rate limits, HTTPS with HTTPS=1, persistent hosting and load testing. The single event is stored as one JSON record for simplicity.

## Neon PostgreSQL

Run `npm ci` and then `npm start` with Node.js 26. The start script reads .env.local if present. Set DATABASE_URL to the pooled Neon connection string in the server environment. Keep this value and STAFF_PASSWORD private. Use HTTPS=1 behind an HTTPS host. Without DATABASE_URL the app uses local SQLite. The GitHub Pages site remains an independent browser demo.

The PostgreSQL adapter uses the festpass schema and locks the event row during changes. Run `npm test` to exercise the booking rules with isolated SQLite storage.
