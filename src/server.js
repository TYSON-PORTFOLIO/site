const fs = require('node:fs');
const path = require('node:path');
require('./env').loadEnv();
const express = require('express');
const { db, UPLOAD_DIR, initDatabase } = require('./db');
const { getValidSession } = require('./auth');
const publicRoutes = require('./routes/public');
const adminRoutes = require('./routes/admin');

const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const PORT = Number.parseInt(process.env.PORT, 10) || 3000;

initDatabase();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Security Headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// API Routes
app.use('/api/public', publicRoutes);
app.use('/api/admin', adminRoutes);

// Health Check (verifies Express + SQLite for Render healthCheckPath)
app.get('/api/health', (_req, res) => {
  try {
    db.prepare('SELECT 1 AS ok').get();
    return res.json({ ok: true, database: 'connected', timestamp: new Date().toISOString() });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// SEO: robots.txt
app.get('/robots.txt', (req, res) => {
  const origin = `${req.protocol}://${req.get('host')}`;
  res.type('text/plain').send(
    `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/admin/\n\nSitemap: ${origin}/sitemap.xml\n`
  );
});

// SEO: sitemap.xml
app.get('/sitemap.xml', (req, res) => {
  const origin = `${req.protocol}://${req.get('host')}`;
  const now = new Date().toISOString().split('T')[0];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${origin}/</loc>
    <lastmod>${now}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>`);
});

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Serve Public Index with Server-Injected SEO + Verified JSON-LD
app.get('/', (req, res) => {
  const indexPath = path.join(PUBLIC_DIR, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');

  try {
    const wantsPreview = req.query.preview === '1';
    const session = wantsPreview ? getValidSession(db, req) : null;
    const isPreview = Boolean(wantsPreview && session);
    const row = db.prepare('SELECT draft_json, published_json FROM site_content WHERE id = 1').get();
    const content = JSON.parse(isPreview ? row.draft_json : row.published_json);

    const origin = `${req.protocol}://${req.get('host')}`;
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'LodgingBusiness',
      name: content.site_name,
      description: content.seo_description,
      url: origin,
      telephone: content.phone,
      address: {
        '@type': 'PostalAddress',
        streetAddress: 'Pani Tanki, N. College, Boring Road, Anandpuri',
        addressLocality: 'Patna',
        addressRegion: 'Bihar',
        postalCode: '800013',
        addressCountry: 'IN'
      },
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: Number.parseFloat(content.google_rating) || 4.6,
        reviewCount: Number.parseInt(content.google_reviews_count, 10) || 19,
        bestRating: 5
      },
      hasMap: content.google_maps_url
    };

    html = html
      .replace('__SEO_TITLE__', escapeHtmlAttr(content.seo_title))
      .replace('__SEO_DESCRIPTION__', escapeHtmlAttr(content.seo_description))
      .replace('__SEO_KEYWORDS__', escapeHtmlAttr(content.seo_keywords))
      .replace('__JSON_LD__', JSON.stringify(jsonLd).replace(/</g, '\\u003c'));
  } catch (err) {
    console.error('SEO injection fallback:', err);
  }

  res.type('html').send(html);
});

// Serve Admin Dashboard (/admin)
app.get(['/admin', '/admin/'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(PUBLIC_DIR, 'admin.html'));
});

// Serve uploaded images (supports external persistent disk via STORAGE_DIR)
app.use('/uploads', express.static(UPLOAD_DIR));

// Static Assets (after custom `/` handler so SEO placeholders are always populated)
app.use(express.static(PUBLIC_DIR, { index: false }));

// JSON Error Handler
app.use((err, _req, res, _next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Priyanka Hostel server running at http://0.0.0.0:${PORT}`);
    console.log(`Owner Admin Dashboard: http://0.0.0.0:${PORT}/admin`);
  });
}

module.exports = { app };
