# Food orders website: notes for Claude Code

- One restaurant, delivery only. Cash on delivery, or card and wallet through PayTabs. This folder used to hold a fashion marketplace; its full copy is in `../fashion-shop-backup-2026-12-23`. In Jira project FASH, the label `food-orders` marks the stories for this website; stories without it are the old fashion marketplace, and `not-needed` marks old ones that were never built.
- Plain Node.js (>= 22.13), no npm dependencies: `node:http`, `node:sqlite`, `node:crypto`. The only browser JavaScript is `public/shop.js` and `public/admin.js` (order alerts); every page must also work without it.
- Start: `npm start` (port 3100; EShop uses 3000). Test: `npm test`.
- Every POST form needs `csrfField(ctx)`. Escape all output with `h()`. Parameterized SQL only.
- Everything under `/admin` is protected in `src/app.js`. The admin role is only given in `src/seed.js`. Admin pages use `adminPage()`.
- The content policy blocks inline styles and scripts. Put styles in `public/style.css`.
- Money is in cents; show it with `money()`. The currency is USD, chosen by the user, set in `src/config.js`. EGP also works (`test/currency.test.js`). Change an order's status only through `move()` in `src/orders.js`: it checks who may do it and sends emails.
- Name, phone, delivery fee, smallest order, opening hours and the pause switch are in `src/restaurant.js` (one JSON setting), and the admin changes them. `openState()` decides whether orders are accepted; hours use this computer's clock.
- A size has the full price and an extra is added to it. Orders copy names and prices, so menu changes never alter old orders.
- Dishes come from `src/samples.js` and their photos from `src/sample-photos.js`, each added once; `NO_SAMPLES=1` skips them. Schema changes need a migration: `data/` holds real accounts.
- Reviews: only through `src/reviews.js` (delivered dishes, once each). Never add made-up reviews. Show only the first name.
- Uploads: `post(url, fn, { files: true })` gives `ctx.files`. Always pass them through `photos.clean()`, which checks the type and removes location data. Show dishes with `picture()`.
- Arabic: pages and emails are written in English and translated at the end by `src/arabic.js`. Add the Arabic of every new text to `src/arabic-words.js`; `test/arabic.test.js` finds missing ones. Put `translate="no"` on text people typed (names, addresses, notes, reviews). The restaurant's own words are in the table `words`.
- Discounts: check a code only with `problem()` in `src/discounts.js`. The order keeps the amount and the code.
- Online payment: `src/paytabs.js` talks to PayTabs, `src/payments.js` has the rules. An order is placed only in `check()`, after PayTabs itself confirms the amount; never trust `/pay/return` or `/pay/callback`. Refunds: `addRefund()` inside `tx()`, then `sendRefund()`, which looks up a refund before sending it again. Orders are written only by `orders.place()`. The account is in `data/payments.json`; never print its server key. Try it with `npm run demo` (port 3101, pretend payments).
- GitHub: https://github.com/5it00/Foodwebsite is public. Never add `data/` or `.claude/`.
- Emails go through `data/email.json`, else to `data/outbox`. Never print its password. Policy texts are the restaurant's to approve.
- Daily database backup: `src/backup.js`, in `data/backup/daily`.
