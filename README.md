# Food orders website

Customers order food from one restaurant. They pay cash when it is delivered, or online by card or mobile wallet when you connect a PayTabs account.

## Start it

Double-click **start-website** and keep the window open. Your browser opens http://localhost:3100.
Or run `npm start` in this folder. You need Node.js 22.13 or newer. There is nothing to install.

## Before you take real orders

Log in as admin (the login is in `data/admin-login.txt`; keep that file private), then:

1. **Restaurant**: enter the name, phone, delivery area, fee, smallest order and opening hours. You can also list the only areas you deliver to.
2. **Menu**: replace the sample dishes, prices and allergens with the real ones, and add photos.
3. **Restaurant > Arabic**: write the Arabic for your own dishes and texts.
4. **Restaurant > Policies**: read the four policy texts and change them to match what you really do. They are drafts, not legal advice.
5. **Restaurant > Email**: connect your email service (see below).
6. **Restaurant > Payments**: connect PayTabs if you want card and wallet payment (see below).

Prices are in US dollars ($). The currency is in `src/config.js`; Egyptian pounds (EGP) are ready there too. PayTabs must accept it for your account. Changing the currency doesn't change the numbers in the menu.

## What works

- Customers: menu by section, search, vegetarian filter, sizes, extras, a note for the kitchen, cart, checkout, order tracking, addresses, reviews after delivery. They can cancel until cooking starts. Everything is in English and Arabic.
- Restaurant: a page of active orders that updates by itself, order steps (New, Preparing, On the way, Delivered), cancel with a reason, sold-out switch, menu, sections, customers, opening hours, a switch to pause orders, discount codes, sales reports (also for Excel), and a sound and email for each new order.

- Online payment: card and mobile wallet on PayTabs' own page. Cancelling a paid order sends the money back, and staff can send back a part.

Not built: separate logins for drivers.

## Send real emails

Until you do this, emails are only saved as text files in `data/outbox`.

1. Copy `docs/email.example.json` to `data/email.json` and fill in the details from your email service. Keep that file private.
2. In the admin pages, open **Restaurant > Email** and send yourself a test email.

## Card and wallet payment

Until you do this, customers can only pay in cash.

1. Open an account with PayTabs. Ask them for a test account first, and ask them to turn on the wallets you want.
2. Copy `docs/payments.example.json` to `data/payments.json` and fill in your region, profile ID and server key. Keep that file private.
   - `region`: saudi, uae, egypt, oman, jordan, kuwait, iraq, morocco, qatar or global.
   - `card` and `wallet`: the PayTabs names of the ways to pay, like `creditcard`, `mada`, `applepay` or `stcpay`. Use `[]` to turn one off.
3. Put the website on a real https address and start it with `BASE_URL` set to that address.
4. Make a small order yourself, pay it, and send the money back from the order's page.

The code was tested only with a pretend PayTabs, so step 4 matters. To see how it looks without an account, run `npm run demo` and open http://localhost:3101. No real money moves there.

## Backups

While the website runs, it saves a copy of the database every day in `data/backup/daily` and keeps the last 14. They are on the same computer, so also copy the `data` folder to another place.

## The old fashion shop

The complete fashion shop, with its data, is in the folder `fashion-shop-backup-2026-12-23` beside this one. It also uses port 3100, so stop this website before starting that one.

## Where things are

| Path | Contents |
|---|---|
| `src/routes/menu.js`, `src/cart.js`, `src/menu.js` | Home, menu, search, dishes, cart |
| `src/routes/checkout.js`, `src/orders.js` | Checkout, orders, addresses |
| `src/routes/accounts.js` | Sign up, log in, password, my details |
| `src/routes/reviews.js`, `src/reviews.js` | Reviews |
| `src/routes/admin*.js`, `src/restaurant.js` | The restaurant's pages, opening hours and settings |
| `src/samples.js`, `src/sample-photos.js` | Sample dishes, and their photos from Unsplash ([credits](docs/photo-credits.md)) |
| `src/discounts.js`, `src/policies.js`, `src/backup.js` | Discount codes, policy texts, daily backup |
| `src/arabic.js`, `src/arabic-words.js` | Arabic version and its dictionary |
| `src/mailer.js`, `src/smtp.js` | Emails |
| `src/payments.js`, `src/paytabs.js`, `src/routes/pay.js`, `src/routes/admin-payments.js` | Online payment and refunds |
| `test/demo.js`, `test/pretend-paytabs.js` | The demo and its pretend payment company |
| `public/admin.js` | New-order alerts |
| `src/photos.js` | Photo checks and storage |
| `src/app.js`, `src/db.js` | Pages, sessions, form protection, database tables |
| `data/` | Database, photos, admin login and emails. Never share this folder. |
