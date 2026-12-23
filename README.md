# Food orders website

Customers order food from one restaurant and pay cash when it is delivered.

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

Prices use $; change `CURRENCY` in `src/config.js`.

## What works

- Customers: menu by section, search, vegetarian filter, sizes, extras, a note for the kitchen, cart, checkout, order tracking, addresses, reviews after delivery. They can cancel until cooking starts. Everything is in English and Arabic.
- Restaurant: a page of active orders that updates by itself, order steps (New, Preparing, On the way, Delivered), cancel with a reason, sold-out switch, menu, sections, customers, opening hours, a switch to pause orders, discount codes, sales reports (also for Excel), and a sound and email for each new order.

Not built: card and wallet payments, separate logins for drivers.

## Send real emails

Until you do this, emails are only saved as text files in `data/outbox`.

1. Copy `docs/email.example.json` to `data/email.json` and fill in the details from your email service. Keep that file private.
2. In the admin pages, open **Restaurant > Email** and send yourself a test email.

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
| `public/admin.js` | New-order alerts |
| `src/photos.js` | Photo checks and storage |
| `src/app.js`, `src/db.js` | Pages, sessions, form protection, database tables |
| `data/` | Database, photos, admin login and emails. Never share this folder. |
