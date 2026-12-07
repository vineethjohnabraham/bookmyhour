# bookmyhour.in

Book an hour with personal trainers, mentors, tarot readers, sound healers, yoga teachers and more.
Members list their skills, set their weekly hours and get booked. Everyone can browse members
by skill, city and locality, book a time slot, and chat through live direct messages.

## Run it

Needs **Node.js 22.13 or newer** on your computer (local runs use Node's built-in SQLite; tested on Node 26).
The live site uses MySQL and runs on Node 20.11 or newer.

```powershell
npm install
npm start
```

Open http://localhost:3000. For development with auto-restart: `npm run dev`.

**Databases.** With `DB_HOST` set in `.env`, the app uses that MySQL/MariaDB database and creates its tables on start (`db/mysql-schema.sql`). Without it, it uses a local SQLite file, `data/bookmyhour.db`. Both use the same code (`db.js`).

On first start an empty database fills with 18 sample members (not in production unless `SEED_DEMO=true`).
`npm run seed` wipes the database and restores the sample data.

**Sample accounts** (local demo data only, password `demo1234`):

| Email | Role |
|---|---|
| `ananya@example.com` | Client with bookings and chats |
| `arjun@example.com` | Personal trainer |
| `rhea@example.com` | Tarot reader (has a pending request) |
| `kabir@example.com` | Sound healer |

All sample members use `@example.com` emails.

## Settings (.env)

Copy `.env.example` to `.env` and fill in what you need. The app loads it automatically (`env.js`).

**Email.** Without SMTP settings, emails (verification, password reset) are saved to the **dev mailbox** at http://localhost:3000/dev/outbox (only on this computer, and never in production). To send real email, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM` from any provider (Google Workspace, Zoho, Amazon SES, Brevo…), plus `APP_URL` so links point at your site.

## Features

- **Members directory**: everyone who has registered, with skills, interests, city, locality, ratings and filters (category, city, online or in person, offering vs. learning).
- **Profiles**: about, sessions offered (price, length, online/in person), usual hours, reviews.
- **Booking**: pick a session, a day and a free hourly slot. The client *requests* the slot and the provider accepts or declines. Double-booking is prevented, and there is no payment yet (settled between members).
- **Accounts**: email and password (no Google sign-in), email confirmation (reminder banner + resend), "Forgot password?" with a 1-hour, single-use emailed link, and change password under Profile. Resetting or changing a password logs out other devices. Reset requests are rate-limited, and the reply never reveals whether an email has an account.
- **Calendar blocking**: a requested time is blocked straight away for everyone else, even if two people book it at the same moment.
  - Both people get an email with a calendar invite. Gmail, Outlook and iPhone add it automatically: pencilled in while pending, confirmed when accepted, removed if declined or cancelled.
  - Each booking has **Add to calendar**: a Google Calendar link (opens Google Calendar with the event filled in) or an .ics file for Apple, Outlook and others. **Profile → Calendar** also offers a private link to add all bookings at once. The site never connects to anyone's calendar account.
  - **iPhone, Mac, Outlook or any other app** can subscribe to a private link that stays up to date.
  - Each booking also has **Add to calendar** buttons (`calendar.js`, `public/js/calendar-ui.js`).
- **Logins last 30 days and survive restarts**: sessions are stored in the database (`session-store.js`). Expired ones are swept hourly, and `npm run seed` logs everyone out.
- **Live DMs** (Socket.IO): booking requests, confirmations and cancellations also show up in the chat.
- **Admin page** (`/admin`, for the superadmin set by `SUPERADMIN_ID` / `SUPERADMIN_PASSWORD`, or the email in `ADMIN_EMAIL`): site numbers, every member (edit, set or reset password, log in as, delete), every booking (cancel), and one-click sample practitioners across north Bengaluru (`demo-data.js`, `admin.js`).
- **Location search**: people type their area and pick a real place from OpenStreetMap (Photon, free, no API key; `places.js`). Only picked places are accepted (each result is signed), outlying towns count as their metro city (Yelahanka → Bengaluru), and the city filters list every city members use.
- **Local search pages** (`seo.js`): every practice, city and area with practitioners gets a page, e.g. `/yoga-classes/bengaluru`, `/personal-trainers/bengaluru/hennur`, `/city/bengaluru`, `/practice/pottery-classes/bengaluru`. The pages include the list of practitioners, prices, an FAQ and related links, all sent as HTML with breadcrumbs, a list and FAQ structured data, and are linked from the home page (Popular searches), profiles and the sitemap.
- **SEO**:
  - Profiles are sent with their full text: bio, sessions with prices and reviews.
  - Profiles carry Person and Offer/Service structured data and breadcrumbs; the home page carries Organization and WebSite (with a search box).
  - The sitemap includes profile photos.
  - Pages have per-page link previews.
  - Profiles with nothing to book are kept out of search results.
  - Search Console and Bing verification can be set in `.env`.
- **Practices**: members can add a practice that isn't listed (when adding a session or joining); it's saved and offered to everyone from then on, with typo and synonym matching to avoid duplicates (`categories.js`). Admins can rename or remove them.
- **Page links**: members choose a link like `bookmyhour.in/priya-yoga` at sign-up or in their profile, checked live for availability (`handles.js`), and share it with Share / Copy / WhatsApp.
- **Recurring bookings**: when booking, choose One time, Weekly or Every 2 weeks and 2 to 12 sessions. The form shows which dates are free (busy ones are skipped), the practitioner can accept or decline the whole series at once, either person can cancel one session or all upcoming ones, and both get one email whose calendar invite holds every session.
- **My bookings**: upcoming and past bookings, accept/decline/cancel, and a review once a session has happened.
- **My profile**: edit details, upload a profile photo, add/edit/remove skills, set weekly hours.
- **Profile photos**: the browser crops the picked JPG/PNG/WebP to a square (biased to the top for portraits) and shrinks it to 480px JPEG before upload. The server accepts only JPEG up to 2 MB, checks the file signature, saves it as `data/uploads/u<id>-<random>.jpg`, and deletes the old file on replace or remove. Members without a photo show their initials.
- Bright, playful look: white rounded panels on a royal-blue frame, Plus Jakarta Sans, black pill buttons with an arrow circle, colourful category tiles, a phone mock-up in the hero and flat illustrations drawn in code (`public/js/art.js`). Logo: a yellow "hour coin" clock (`public/img/logo-mark.svg`). A moon/sun button switches between light and dark themes, remembered per browser.
- Built for all ages and phones:
  - Large tap targets and a text-size button (Aa / Aa+ / Aa++).
  - A bottom tab bar, and dialogs that slide up as bottom sheets.
  - A sticky "Book a time" bar on profiles.
  - 16px form fields, so iPhones don't zoom in.
  - Room for notched screens, and support for reduced motion.
- Colours live in CSS variables at the top of `public/css/styles.css` (`--accent` is the orange).

## Structure

```
server.js        Express API + Socket.IO + pages with SEO tags
app.cjs          startup file for cPanel (Passenger)
env.js           loads .env
db.js            database layer: MySQL (DB_HOST set) or SQLite
db/mysql-schema.sql  MySQL tables
calendar.js      calendar invites (.ics), add-to-calendar links, subscribe feed
session-store.js logins stored in the database
seed.js          sample data (`npm run seed`)
admin.js         admin API (/api/admin/*)
demo-data.js     100 sample Bengaluru practitioners for the admin page
constants.js     categories, cities, session lengths
time.js          date helpers (Asia/Kolkata by default)
public/          single-page frontend (vanilla JS modules, no build step)
  js/views/      home, explore, profile+booking, messages, bookings, edit-profile
```

## Before going live on bookmyhour.in

- Set `SESSION_SECRET` and `NODE_ENV=production` (secure cookies) and serve over HTTPS behind a proxy.
  Without `SESSION_SECRET`, a secret is generated once and kept in `data/session-secret`. Keep that file private.
- Sample members and the sample-account shortcut only appear when demo data is on (`SEED_DEMO`, on by default outside production).
- Set up SMTP for real email and set APP_URL, then add payments (e.g. Razorpay), booking reminders and broader rate limiting.

## Clean URLs and SEO

Pages use normal addresses (`/explore?category=yoga`, `/member/12`) with no `#`.
The server sends every page its own title, description, canonical link and
link-preview tags, and member pages also include schema.org data. It also serves
`/robots.txt` and `/sitemap.xml`. Submit `https://bookmyhour.in/sitemap.xml` in
Google Search Console. Old `#/` links still work. To show a picture when
links are shared, add a 1200×630 `public/img/og-image.png`.

## Going live

Step-by-step cPanel instructions for bookmytime.in are in **[DEPLOY-CPANEL.md](DEPLOY-CPANEL.md)**.
