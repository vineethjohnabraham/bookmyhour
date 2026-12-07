# Put bookmyhour live on cPanel (bookmytime.in)

This takes about 20 minutes. You need your cPanel login and the file `bookmyhour-deploy.zip`.
Each step says where to click in cPanel.

---

## 1. Check the MySQL database and user

You already created the database `rydelabs35_bookmytime` and the user `rydelabs35_bookmytime-admin`.

1. cPanel → **MySQL® Databases**.
2. Under **Current Users**, check that `rydelabs35_bookmytime-admin` is listed. cPanel sometimes shortens or changes user names, so use the exact name shown here in step 5.
3. Under **Add User To Database**: choose the user and the database → **Add** → tick **ALL PRIVILEGES** → **Make Changes**.
   (If the user already shows under the database in **Current Databases** with privileges, this is done.)
4. Since the password was shared in chat: use **Change Password** next to the user to set a new one, and use the new one in step 5.

You don't need to create any tables. The app creates them by itself the first time it starts.

## 2. Turn on HTTPS for the domain

1. cPanel → **SSL/TLS Status**.
2. Tick `bookmytime.in` and `www.bookmytime.in` → **Run AutoSSL**. Wait until both show a green padlock.

## 3. Upload and extract the zip

1. cPanel → **File Manager** → open your home folder (`/home/<your cPanel user>`). Use your home folder, **not** `public_html`.
2. **Upload** → choose `bookmyhour-deploy.zip` → wait for 100% → go back.
3. Right-click the zip → **Extract** → Extract to your home folder.
   You now have a folder `bookmyhour` with `server.js`, `app.cjs`, `package.json`, `public/` and more inside.
4. Delete the zip afterwards (optional).

## 4. Create the Node.js app

1. cPanel → **Setup Node.js App** → **Create Application**.
2. Fill in:
   | Field | Value |
   |---|---|
   | Node.js version | **22.x** if offered, otherwise **20.x** (20.11 or newer) |
   | Application mode | **Production** |
   | Application root | `bookmyhour` |
   | Application URL | `bookmytime.in` (leave the path box empty) |
   | Application startup file | `app.cjs` |
3. Click **Create**. cPanel shows a command at the top like
   `source /home/<user>/nodevenv/bookmyhour/22/bin/activate && cd /home/<user>/bookmyhour`. Keep it for later.

## 5. Add the settings (.env)

In **File Manager**, open the `bookmyhour` folder:

1. Click **Settings** (top right) → tick **Show Hidden Files** → Save.
2. Right-click `.env.example` → **Copy** → name the copy `.env`.
3. Right-click `.env` → **Edit**, and fill it in:

```
NODE_ENV=production
APP_URL=https://bookmytime.in
SESSION_SECRET=<paste 40+ random letters and numbers>

DB_HOST=localhost
DB_PORT=3306
DB_NAME=rydelabs35_bookmytime
DB_USER=rydelabs35_bookmytime-admin
DB_PASSWORD=<your MySQL password>

SEED_DEMO=false

SMTP_HOST=mail.bookmytime.in
SMTP_PORT=465
SMTP_USER=no-reply@bookmytime.in
SMTP_PASS=<password of that mailbox, see step 7>
MAIL_FROM=bookmytime.in <no-reply@bookmytime.in>
```

- `DB_HOST` is `localhost` because the database is on the same server.
- To show the sample practitioners while you demo the site, set `SEED_DEMO=true` before the first start. They're only added to an empty database.
- Save and close.

## 6. Install and start

1. Back in **Setup Node.js App**, click the pencil (edit) icon on your app.
2. Click **Run NPM Install** and wait until it says it finished.
3. Click **Restart** (or Start App).
4. Open **https://bookmytime.in**. The home page should load. The first load can take a few seconds while the tables are created.

If you see an error page instead:
- Open **File Manager** → `bookmyhour` → look for `stderr.log`. The first lines say what's wrong.
- `Access denied for user`: the user or password in `.env` is wrong, or the user wasn't added to the database (step 1.3).
- `Cannot find module`: run **Run NPM Install** again, then **Restart**.

**Terminal option:** if your cPanel has **Terminal**, you can paste the command from step 4.3 and then run `npm install --omit=dev` and `npm run mysql:setup` to check the database connection.

## 7. Email (so confirmations and calendar invites arrive)

1. cPanel → **Email Accounts** → **Create** → `no-reply@bookmytime.in` with a strong password.
2. Put that password in `SMTP_PASS` in `.env` (step 5), then **Restart** the app.
3. Optional but recommended: cPanel → **Email Deliverability** → **Repair** any problems for bookmytime.in. This sets up SPF and DKIM so emails don't land in spam.

Test it: on the site use **Log in → Forgot password?** with your own email. The email should arrive within a minute.

## 8. Final checks

- [ ] https://bookmytime.in loads with the padlock.
- [ ] Sign up with a real email, and the confirmation email arrives.
- [ ] Add a session and weekly hours on **Profile**.
- [ ] From another account, book it. Both people get an email with a calendar invite, and the time shows as taken.
- [ ] On a booking, **Add to calendar → Google Calendar** opens Google Calendar with the event filled in.
- [ ] Open https://bookmytime.in/sitemap.xml and submit it in [Google Search Console](https://search.google.com/search-console).

## Admin page

There are two ways in:

- **Superadmin (recommended):** in **Setup Node.js App → Environment variables** add `SUPERADMIN_ID` (for example `superadmin`) and `SUPERADMIN_PASSWORD` (a long password only you know), then **Restart**. Log in with the ID in the **Email** box and that password, then open **https://bookmyhour.in/admin** or **Admin** in your account menu. The superadmin is hidden from Explore, can't be changed or deleted from the admin page, and only the password in the environment variable works for it. To change the password, change the variable and restart.
- **Your own member account:** the email in `ADMIN_EMAIL`, once that email is confirmed.

- **Overview:** members, practitioners, bookings by status, messages, reviews and top localities.
- **People:** search everyone. Use **Edit** to change any profile, **Password** to set a new one or email a reset link, **Log in as** to see the site as that person and answer their bookings and messages (use **Back to admin** at the top to return), and the bin icon to delete an account.
- **Bookings:** every booking with practitioner and client, with **Cancel** for open bookings.
- **Sample practitioners:** creates 100 practitioners across north Bengaluru. They log in as `dummy+001@bookmyhour.in` … `dummy+100@bookmyhour.in` with the password you type on that page (it is not stored in the code). No mailbox is needed: emails meant for them are sent to your `ADMIN_EMAIL`, marked with which sample practitioner they are for. **Delete all sample accounts** removes them in one go.

## Updating the site later

1. In File Manager open the `bookmyhour` folder, **Upload** the new zip there, then right-click it → **Extract** into `/home/<user>/bookmyhour`. The zip has the files at the top level, so they land directly in that folder and replace the old ones. Your `.env`, `data/` and the database are not in the zip, so they stay as they are.
2. Delete the zip.
3. **Setup Node.js App** → **Run NPM Install** (only needed when `package.json` changed) → **Restart**, then open the site once. The restart happens on that first visit.

## Good to know

- **Profile photos** are saved in `bookmyhour/data/uploads`. Include that folder in your backups, along with the database. cPanel → **Backup** can download both.
- **Live chat** uses WebSockets where the server allows it. On shared hosting it may fall back to regular requests, which still works, just a little less instantly.
- **Changing the domain later** (for example to bookmyhour.in): update `APP_URL`, point the app's **Application URL** at the new domain, then restart.
