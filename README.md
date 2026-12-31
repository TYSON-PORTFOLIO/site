# Priyanka Girls and Boys Hostel — Full-Stack Website & Owner Admin Dashboard

Complete full-stack hostel website, admission inquiry system, WhatsApp integration, and owner admin panel for **Priyanka Girls and Boys Hostel** (Pani Tanki, N. College, Boring Road, Anandpuri, Patna, Bihar 800013).

## Project Folder Structure

```text
tyson/
├── package.json              # Node.js dependencies & scripts
├── README.md                 # Setup, credentials, backup & deployment guide
├── .gitignore
├── src/
│   ├── server.js             # Express server, security headers, SEO injection (/robots.txt, /sitemap.xml)
│   ├── db.js                 # Node built-in SQLite (node:sqlite) schema, seeding & online backup
│   ├── auth.js               # scrypt password hashing, HttpOnly sessions & CSRF validation
│   ├── upload.js             # Multer image upload handler (JPG/PNG/WebP, 5 MB limit)
│   └── routes/
│       ├── public.js         # Public website API, ?preview=1 support, inquiry submission
│       └── admin.js          # Protected /api/admin/* endpoints for owner management
├── public/
│   ├── index.html            # Public website (White, Navy Blue & Purple theme)
│   ├── admin.html            # Mobile-friendly Owner Admin Dashboard (/admin)
│   ├── css/
│   │   ├── main.css          # Public styles
│   │   └── admin.css         # Admin dashboard styles
│   ├── js/
│   │   ├── main.js           # Public interactivity, WhatsApp builder, lightbox, form validation
│   │   └── admin.js          # Admin SPA, draft/publish workflow, CRUD, backups
│   └── uploads/              # Uploaded hostel/room/gallery images
├── data/
│   └── hostel.db             # Auto-created persistent SQLite database
├── backups/                  # SQLite backups created from Admin -> Security & Backups
└── tests/
    └── api.test.js           # Automated API integration & security verification tests
```

## Installation & Running Locally

### Prerequisites
- **Node.js v22.5+ or v24+/v26+** (uses built-in `node:sqlite` with zero native build tools required)

### Steps
1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the application:
   ```bash
   npm start
   ```
   Or for development with auto-reload:
   ```bash
   npm run dev
   ```
3. Open in your browser:
   - **Public Website:** `http://localhost:3000/`
   - **Owner Admin Panel:** `http://localhost:3000/admin`

## Owner Admin Authentication & Encrypted `.env`

Admin passwords are **never stored in plain text** anywhere — neither in SQLite nor in `.env`:

1. Generate an encrypted (`scrypt` salted hash) password for `.env` or Render:
   ```bash
   npm run hash-password -- "YourStrongPassword123"
   ```
2. Copy `.env.example` to `.env` (gitignored) and paste the output `ADMIN_PASSWORD_HASH=...`.
3. On first boot without `ADMIN_PASSWORD_HASH`, the server generates a random one-time password, saves its `scrypt` hash into both SQLite and `.env`, and prints the one-time password once in the server console.
4. When you change your password inside `/admin` → **Security & Backups**, both SQLite and local `.env` are automatically updated with the new `scrypt` hash.

## Key Features Implemented

- **Public Website (`/`):**
  - Modern White, Navy Blue & Purple UI responsive across Android, iOS, tablets, and desktops.
  - Independent **Boys Hostel** and **Girls Hostel** sections.
  - **Rooms & Pricing** with filter tabs; rooms without an owner-set price automatically display `"Contact us for the latest room pricing."`
  - **Facilities & Amenities** showing owner-activated facilities as `"Available"` and unconfirmed ones as `"Confirm with Management"`.
  - **Photo Gallery** with category filtering and full-screen Lightbox viewer.
  - **Verified Google Rating (`4.6/5` · `19 Reviews`)** and `"View on Google"` link without fabricated testimonials.
  - **Admission Inquiry System** + **Quick Contact Form** saving to SQLite with validation and post-submit WhatsApp handoff.
  - **Floating WhatsApp Icon** (`+91 87098 64804`) + context-specific WhatsApp messages for Homepage, Boys, Girls, Rooms, Admission, and Contact.
  - **SEO:** Server-injected meta tags, `LodgingBusiness` JSON-LD schema, `/robots.txt`, and `/sitemap.xml`.

- **Owner Admin Dashboard (`/admin`):**
  - Scrypt-hashed passwords, HttpOnly session cookies, CSRF protection, and login rate limiting.
  - **Draft -> Preview -> Publish -> Cancel** workflow for Website Content and WhatsApp Settings.
  - Full CRUD for **Rooms**, **Facilities**, **Gallery Photos** (upload, replace, caption, delete), and **Admission Inquiries** (search, filter, status, private owner notes).
  - **One-Click SQLite Backup, Download & Integrity-Checked Restore**.

## Deployment Instructions

### Option 1: Deploy on Render (Recommended — 1-Click Blueprint)

This repository includes [render.yaml](render.yaml) and [.node-version](.node-version) (`22.14.0`) pre-configured for Render:

1. Go to [Render Dashboard](https://dashboard.render.com/) → **New +** → **Blueprint**.
2. Connect your GitHub repository `https://github.com/TYSON-PORTFOLIO/site`.
3. Render automatically detects `render.yaml`:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
   - **Node Version:** `22.14.0` (built-in `node:sqlite`)
4. Generate your encrypted `ADMIN_PASSWORD_HASH` locally via `npm run hash-password -- "YourStrongPassword123"` and paste that `salt:hash` value into `ADMIN_PASSWORD_HASH` when Render prompts during Blueprint setup (so even Render never stores your plain-text password).
5. Once live, open `https://<your-service>.onrender.com/admin` and log in with `admin` and your password.

> **Important (Persistent Storage on Render):**
> - On Render's **Free** plan, the local container disk resets whenever the service spins down or redeploys.
> - To keep inquiries, room edits, and uploaded photos permanently across deploys on a **Starter+** plan: attach a **Render Disk** mounted at `/var/data` and add the environment variable `STORAGE_DIR=/var/data`.

### Option 2: Manual Render Web Service

- **Runtime:** Node (`NODE_VERSION=22.14.0`)
- **Build Command:** `npm install`
- **Start Command:** `npm start`
- **Health Check Path:** `/api/health`
- **Environment Variables:**
  - `NODE_ENV=production`
  - `NODE_VERSION=22.14.0`
  - `ADMIN_PASSWORD_HASH=<generated-scrypt-hash>`

### Option 3: VPS (Ubuntu / Nginx + PM2)

1. Set environment variables: `PORT=3000`, `ADMIN_PASSWORD_HASH=<generated-scrypt-hash>`, and optionally `STORAGE_DIR=/var/data/priyanka-hostel`.
2. Run `npm install --omit=dev && npm start` (or `pm2 start src/server.js --name priyanka-hostel`).
3. Place Nginx or Caddy in front with HTTPS (Let's Encrypt) proxying to `127.0.0.1:3000`.
4. Schedule periodic backups or use **Admin -> Security & Backups -> Create Backup**.
