const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync, backup } = require('node:sqlite');
const { hashPassword } = require('./auth');
const { upsertEnvVar } = require('./env');

const ROOT_DIR = path.resolve(__dirname, '..');
const STORAGE_DIR = process.env.STORAGE_DIR ? path.resolve(process.env.STORAGE_DIR) : ROOT_DIR;
const DATA_DIR = path.join(STORAGE_DIR, 'data');
const BACKUP_DIR = path.join(STORAGE_DIR, 'backups');
const UPLOAD_DIR = process.env.STORAGE_DIR ? path.join(STORAGE_DIR, 'uploads') : path.join(ROOT_DIR, 'public', 'uploads');
const DB_PATH = process.env.HOSTEL_DB_PATH ? path.resolve(process.env.HOSTEL_DB_PATH) : path.join(DATA_DIR, 'hostel.db');

for (const dir of [DATA_DIR, BACKUP_DIR, UPLOAD_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

const DEFAULT_SITE_CONTENT = {
  site_name: 'Priyanka Girls and Boys Hostel',
  tagline: 'Anandpuri · Boring Road · Patna',
  logo_url: '',
  hero_heading: 'Your Comfortable Stay Starts Here',
  hero_subtitle: 'Find a comfortable place to stay at Priyanka Girls and Boys Hostel, Anandpuri, Patna.',
  hero_image_url: 'https://images.unsplash.com/photo-1555854877-bab0e564b8d5?auto=format&fit=crop&w=1800&q=80',
  about_heading: 'A Student Stay Near Boring Road, Anandpuri',
  about_text:
    'Priyanka Girls and Boys Hostel is located at Pani Tanki, N. College, Boring Road, Anandpuri, Patna, Bihar 800013. We offer accommodation options for both boys and girls in a convenient Patna location. Prospective students and parents can contact our team directly to check current room availability, monthly fees, and admission requirements.',
  about_image_url: 'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?auto=format&fit=crop&w=1200&q=80',
  boys_title: 'Boys Hostel Accommodation',
  boys_description:
    'Accommodation option for male students located at Pani Tanki, N. College, Boring Road, Anandpuri, Patna. Reach out to check current room category availability, monthly charges, and admission formalities.',
  boys_availability_note: 'Contact management to confirm current Boys Hostel bed availability.',
  girls_title: 'Girls Hostel Accommodation',
  girls_description:
    'Accommodation option for female students located at Pani Tanki, N. College, Boring Road, Anandpuri, Patna. Connect with our team for current room availability, fee details, and admission guidance.',
  girls_availability_note: 'Contact management to confirm current Girls Hostel bed availability.',
  hostel_rules: [
    'Please contact hostel management directly for current admission rules, required identity documents, and visiting hours.',
    'Room availability and monthly rent depend on the selected sharing category and current occupancy.'
  ],
  address: 'Pani Tanki, N. College, Boring Road, Anandpuri, Patna, Bihar 800013',
  phone: '+91 87098 64804',
  phone_display: '087098 64804',
  business_hours: 'Contact management for visiting & admission hours',
  google_rating: '4.6',
  google_reviews_count: 19,
  google_maps_url: 'https://www.google.com/maps/search/?api=1&query=Priyanka+Girls+and+Boys+Hostel+Patna+Bihar',
  seo_title: 'Priyanka Girls and Boys Hostel | Boys & Girls Hostel in Anandpuri, Boring Road Patna',
  seo_description:
    'Priyanka Girls and Boys Hostel at Pani Tanki, N. College, Boring Road, Anandpuri, Patna, Bihar 800013. Rated 4.6/5 from 19 Google reviews. Inquire for Boys & Girls hostel rooms and admission.',
  seo_keywords:
    'Girls Hostel in Patna, Boys Hostel in Patna, Student Hostel in Anandpuri, Hostel near Boring Road Patna, Priyanka Girls and Boys Hostel'
};

const DEFAULT_WHATSAPP_SETTINGS = {
  number: '+91 87098 64804',
  floating_enabled: true,
  default_message: `Namaste! 👋

Maine aapki Priyanka Girls and Boys Hostel ki website dekhi hai.

Mujhe aapke hostel ke baare mein kuch information chahiye.

🏠 Boys / Girls Hostel availability
🛏️ Room options
💰 Monthly fees
🍽️ Food and mess details
📍 Location
📝 Admission process

Kripya mujhe complete details bata dijiye.

Thank you! 😊`,
  homepage_message: `Namaste! 👋

Main Priyanka Girls and Boys Hostel, Anandpuri, Patna mein accommodation ke baare mein jaankari chahta/chahti hoon. Kripya available rooms aur admission details share karein.`,
  boys_message: `Namaste! 👋

Mujhe Priyanka Girls and Boys Hostel (Anandpuri, Patna) ke Boys Hostel mein room availability, monthly rent aur admission process ke baare mein details chahiye.`,
  girls_message: `Namaste! 👋

Mujhe Priyanka Girls and Boys Hostel (Anandpuri, Patna) ke Girls Hostel mein room availability, monthly rent aur admission process ke baare mein details chahiye.`,
  room_message: `Namaste! 👋

Mujhe Priyanka Girls and Boys Hostel mein "{room_name}" room category ki current availability aur monthly pricing ke baare mein details chahiye.`,
  admission_message: `Namaste! 👋

Main Priyanka Girls and Boys Hostel mein admission lena chahta/chahti hoon. Kripya joining process, required documents aur fee structure batayein.`,
  contact_message: `Namaste! 👋

Main Priyanka Girls and Boys Hostel, Pani Tanki, Boring Road, Patna ke baare mein baat karna chahta/chahti hoon.`
};

function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      admin_id INTEGER NOT NULL,
      csrf_token TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS site_content (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      draft_json TEXT NOT NULL,
      published_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      published_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS whatsapp_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      draft_json TEXT NOT NULL,
      published_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      published_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      hostel_wing TEXT NOT NULL DEFAULT 'Both',
      description TEXT NOT NULL DEFAULT '',
      monthly_rent TEXT DEFAULT NULL,
      availability_status TEXT NOT NULL DEFAULT 'Inquire for Availability',
      image_url TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS facilities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key_slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT 'fa-circle-check',
      description TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS gallery (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL,
      is_representative INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS inquiries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      mobile_number TEXT NOT NULL,
      hostel_preference TEXT NOT NULL,
      room_preference TEXT NOT NULL DEFAULT '',
      joining_date TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'Admission Form',
      status TEXT NOT NULL DEFAULT 'New',
      owner_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedInitialData();
}

function isValidScryptHash(val) {
  return typeof val === 'string' && /^[0-9a-f]{32}:[0-9a-f]{128}$/i.test(val.trim());
}

function resolveEnvPasswordHash() {
  const rawHashEnv = (process.env.ADMIN_PASSWORD_HASH || '').trim();
  if (isValidScryptHash(rawHashEnv)) {
    return { passwordHash: rawHashEnv, generated: null };
  }
  if (rawHashEnv.length >= 8) {
    console.warn('[SECURITY] ADMIN_PASSWORD_HASH was plain text; hashing with scrypt before storing in SQLite.');
    return { passwordHash: hashPassword(rawHashEnv), generated: null };
  }
  if (process.env.ADMIN_INITIAL_PASSWORD && process.env.ADMIN_INITIAL_PASSWORD.length >= 8) {
    return { passwordHash: hashPassword(process.env.ADMIN_INITIAL_PASSWORD), generated: null };
  }
  return null;
}

function seedInitialData() {
  const adminCount = db.prepare('SELECT COUNT(*) AS count FROM admins').get().count;
  const fromEnv = resolveEnvPasswordHash();

  if (adminCount === 0) {
    let passwordHash = '';
    if (fromEnv) {
      passwordHash = fromEnv.passwordHash;
    } else {
      const generated = crypto.randomBytes(12).toString('base64url');
      passwordHash = hashPassword(generated);
      upsertEnvVar('ADMIN_PASSWORD_HASH', passwordHash);
      console.log('==========================================================');
      console.log('[FIRST BOOT] Admin account initialized (username: admin)');
      console.log(`[FIRST BOOT] One-time password: ${generated}`);
      console.log('[FIRST BOOT] Encrypted hash saved to .env and SQLite.');
      console.log('==========================================================');
    }
    db.prepare('INSERT INTO admins (username, password_hash) VALUES (?, ?)').run('admin', passwordHash);
  } else if (process.env.ADMIN_RESET_FROM_ENV === 'true' && fromEnv) {
    db.prepare("UPDATE admins SET password_hash = ?, updated_at = datetime('now') WHERE username = 'admin'").run(
      fromEnv.passwordHash
    );
    db.prepare('DELETE FROM sessions').run();
    console.log('[SECURITY] Admin password reset from environment variable.');
  }

  const contentCount = db.prepare('SELECT COUNT(*) AS count FROM site_content').get().count;
  if (contentCount === 0) {
    const payload = JSON.stringify(DEFAULT_SITE_CONTENT);
    db.prepare('INSERT INTO site_content (id, draft_json, published_json) VALUES (1, ?, ?)').run(payload, payload);
  }

  const waCount = db.prepare('SELECT COUNT(*) AS count FROM whatsapp_settings').get().count;
  if (waCount === 0) {
    const payload = JSON.stringify(DEFAULT_WHATSAPP_SETTINGS);
    db.prepare('INSERT INTO whatsapp_settings (id, draft_json, published_json) VALUES (1, ?, ?)').run(payload, payload);
  }

  const roomCount = db.prepare('SELECT COUNT(*) AS count FROM rooms').get().count;
  if (roomCount === 0) {
    const insertRoom = db.prepare(`
      INSERT INTO rooms (name, category, hostel_wing, description, monthly_rent, availability_status, image_url, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const seedRooms = [
      [
        'Single Sharing Room',
        'Single Sharing',
        'Both',
        'Private single-occupancy room option for students seeking dedicated personal study and living space.',
        null,
        'Inquire for Availability',
        'https://images.unsplash.com/photo-1540518614846-7eded433c457?auto=format&fit=crop&w=900&q=80',
        1
      ],
      [
        'Double Sharing Room',
        'Double Sharing',
        'Both',
        'Two-student sharing room option designed for comfortable everyday student living near Boring Road.',
        null,
        'Inquire for Availability',
        'https://images.unsplash.com/photo-1595526114035-0d45ed16cfbf?auto=format&fit=crop&w=900&q=80',
        2
      ],
      [
        'Triple Sharing Room',
        'Triple Sharing',
        'Both',
        'Three-student sharing room option suited for students looking for a budget-friendly stay.',
        null,
        'Inquire for Availability',
        'https://images.unsplash.com/photo-1555854877-bab0e564b8d5?auto=format&fit=crop&w=900&q=80',
        3
      ],
      [
        'AC Room',
        'AC Room',
        'Both',
        'Air-conditioned room category; inquire with hostel management for current wing availability and tariff.',
        null,
        'Inquire for Availability',
        'https://images.unsplash.com/photo-1618773928121-c32242e63f39?auto=format&fit=crop&w=900&q=80',
        4
      ],
      [
        'Non-AC Room',
        'Non-AC Room',
        'Both',
        'Standard ventilated non-AC student room category. Contact management for current occupancy and pricing.',
        null,
        'Inquire for Availability',
        'https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?auto=format&fit=crop&w=900&q=80',
        5
      ]
    ];
    for (const r of seedRooms) insertRoom.run(...r);
  }

  const facilityCount = db.prepare('SELECT COUNT(*) AS count FROM facilities').get().count;
  if (facilityCount === 0) {
    const insertFac = db.prepare(`
      INSERT INTO facilities (key_slug, name, icon, description, is_active, sort_order)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const seedFacilities = [
      ['food-and-mess', 'Food and Mess', 'fa-utensils', 'Meal and mess arrangements — confirm current menu and timings with management.', 0, 1],
      ['wi-fi', 'Wi-Fi', 'fa-wifi', 'Internet connectivity for study and online classes — confirm current availability.', 0, 2],
      ['clean-rooms', 'Clean Rooms', 'fa-broom', 'Housekeeping and room cleanliness standards — confirm schedule during inquiry.', 0, 3],
      ['drinking-water', 'Drinking Water', 'fa-glass-water', 'Filtered drinking water access — confirm details directly with management.', 0, 4],
      ['laundry', 'Laundry', 'fa-shirt', 'Laundry options or washing area access — confirm availability and terms.', 0, 5],
      ['parking', 'Parking', 'fa-square-parking', 'Two-wheeler or cycle parking — confirm space availability on inquiry.', 0, 6],
      ['security', 'Security', 'fa-shield-halved', 'Hostel safety and entry guidelines — confirm exact arrangements with management.', 0, 7],
      ['study-environment', 'Study Environment', 'fa-book-open-reader', 'Quiet atmosphere suitable for student preparation — ask management on visit.', 0, 8],
      ['ac-facilities', 'AC Facilities', 'fa-snowflake', 'Air-conditioned room options — confirm room-wise availability and charges.', 0, 9]
    ];
    for (const f of seedFacilities) insertFac.run(...f);
  }

  const galleryCount = db.prepare('SELECT COUNT(*) AS count FROM gallery').get().count;
  if (galleryCount === 0) {
    const insertGal = db.prepare(`
      INSERT INTO gallery (category, caption, image_url, is_representative, sort_order)
      VALUES (?, ?, ?, ?, ?)
    `);
    const seedGallery = [
      ['Boys Hostel', 'Boys Hostel room setup (representative preview — upload real photo in Admin)', 'https://images.unsplash.com/photo-1555854877-bab0e564b8d5?auto=format&fit=crop&w=1000&q=80', 1, 1],
      ['Girls Hostel', 'Girls Hostel room setup (representative preview — upload real photo in Admin)', 'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?auto=format&fit=crop&w=1000&q=80', 1, 2],
      ['Rooms', 'Student bedroom and study setup (representative preview)', 'https://images.unsplash.com/photo-1595526114035-0d45ed16cfbf?auto=format&fit=crop&w=1000&q=80', 1, 3],
      ['Common Areas', 'Shared common space (representative preview)', 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=1000&q=80', 1, 4],
      ['Food and Dining', 'Dining area preview (representative preview)', 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1000&q=80', 1, 5]
    ];
    for (const g of seedGallery) insertGal.run(...g);
  }
}

async function createDatabaseBackup(label = 'manual') {
  const safeLabel = String(label).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'manual';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `hostel-${safeLabel}-${stamp}.db`;
  const destPath = path.join(BACKUP_DIR, fileName);
  await backup(db, destPath);
  return { fileName, destPath };
}

function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const fullPath = path.join(BACKUP_DIR, f);
      const stat = fs.statSync(fullPath);
      return {
        fileName: f,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString()
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

module.exports = {
  db,
  DB_PATH,
  BACKUP_DIR,
  UPLOAD_DIR,
  DEFAULT_SITE_CONTENT,
  DEFAULT_WHATSAPP_SETTINGS,
  initDatabase,
  createDatabaseBackup,
  listBackups
};
