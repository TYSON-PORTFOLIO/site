const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const tempDbPath = path.join(os.tmpdir(), `priyanka-hostel-test-${Date.now()}.db`);
process.env.HOSTEL_DB_PATH = tempDbPath;

const { hashPassword } = require('../src/auth');
const TEST_ADMIN_PASS = 'TestAdminPass123';
process.env.ADMIN_PASSWORD_HASH = hashPassword(TEST_ADMIN_PASS);

const { app } = require('../src/server');

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

async function runTests() {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  let cookieHeader = '';
  let csrfToken = '';

  async function req(urlPath, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (cookieHeader) headers.Cookie = cookieHeader;
    if (csrfToken && opts.method && opts.method !== 'GET' && !opts.skipCsrf) {
      headers['X-CSRF-Token'] = csrfToken;
    }
    const res = await fetch(`${baseUrl}${urlPath}`, { ...opts, headers });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const pair = setCookie.split(';')[0];
      if (pair.endsWith('=')) {
        cookieHeader = '';
      } else {
        cookieHeader = pair;
      }
    }
    return res;
  }

  try {
    // 1. SEO, Health Check & Reverse-Proxy HTTPS
    const healthRes = await req('/api/health');
    assert.equal(healthRes.status, 200);
    const healthBody = await healthRes.json();
    assert.equal(healthBody.ok, true);
    assert.equal(healthBody.database, 'connected');

    const homeRes = await req('/');
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.match(homeHtml, /Priyanka Girls and Boys Hostel/);
    assert.match(homeHtml, /LodgingBusiness/);

    const robotsRes = await req('/robots.txt');
    assert.equal(robotsRes.status, 200);
    assert.match(await robotsRes.text(), /Disallow: \/admin/);

    const sitemapRes = await req('/sitemap.xml', { headers: { 'X-Forwarded-Proto': 'https' } });
    assert.equal(sitemapRes.status, 200);
    const sitemapText = await sitemapRes.text();
    assert.match(sitemapText, /<urlset/);
    assert.match(sitemapText, /https:\/\//);

    // 2. Public Site Data Truthfulness
    const siteRes = await req('/api/public/site');
    assert.equal(siteRes.status, 200);
    const site = await siteRes.json();
    assert.equal(site.isPreview, false);
    assert.equal(site.content.google_rating, '4.6');
    assert.equal(site.content.google_reviews_count, 19);
    assert.equal(site.rooms.length, 5);
    assert.equal(site.rooms[0].monthly_rent, null);
    assert.equal(site.facilities.length, 9);
    assert.ok(site.facilities.every((f) => f.is_active === 0));

    // 3. Inquiry Validation & DB Save
    const badInq = await req('/api/public/inquiries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ full_name: 'A', mobile_number: '123' })
    });
    assert.equal(badInq.status, 400);

    const goodInq = await req('/api/public/inquiries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Rahul Kumar',
        mobile_number: '9876543210',
        hostel_preference: 'Boys Hostel',
        room_preference: 'Double Sharing Room',
        joining_date: '2026-07-01',
        message: 'Looking for room near N. College'
      })
    });
    assert.equal(goodInq.status, 201);
    const inqData = await goodInq.json();
    assert.equal(inqData.ok, true);
    assert.equal(inqData.inquiry.mobile_number, '+91 98765 43210');

    // 4. Protected Admin Route Rejection
    const unauthDash = await req('/api/admin/dashboard');
    assert.equal(unauthDash.status, 401);

    // 5. Admin Login & CSRF Enforcement
    const badLogin = await req('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' })
    });
    assert.equal(badLogin.status, 401);

    const loginRes = await req('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: TEST_ADMIN_PASS })
    });
    assert.equal(loginRes.status, 200);
    const loginBody = await loginRes.json();
    csrfToken = loginBody.csrfToken;
    assert.ok(csrfToken);

    const noCsrf = await req('/api/admin/content/publish', { method: 'POST', skipCsrf: true });
    assert.equal(noCsrf.status, 403);

    // 6. Draft -> Preview -> Publish -> Cancel Workflow
    const saveDraft = await req('/api/admin/content/draft', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hero_heading: 'Draft Heading Check' })
    });
    assert.equal(saveDraft.status, 200);

    const liveBeforePublish = await (await req('/api/public/site')).json();
    assert.equal(liveBeforePublish.content.hero_heading, 'Your Comfortable Stay Starts Here');

    const previewData = await (await req('/api/public/site?preview=1')).json();
    assert.equal(previewData.isPreview, true);
    assert.equal(previewData.content.hero_heading, 'Draft Heading Check');

    const cancelDraft = await req('/api/admin/content/cancel', { method: 'POST' });
    assert.equal(cancelDraft.status, 200);
    const previewAfterCancel = await (await req('/api/public/site?preview=1')).json();
    assert.equal(previewAfterCancel.content.hero_heading, 'Your Comfortable Stay Starts Here');

    // 7. Room CRUD & Facilities Toggle
    const addRoomRes = await req('/api/admin/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Deluxe Single',
        category: 'Single Sharing',
        hostel_wing: 'Girls',
        monthly_rent: '₹7,500 / month',
        availability_status: 'Available'
      })
    });
    assert.equal(addRoomRes.status, 201);
    const addedRoom = (await addRoomRes.json()).room;

    const delRoomRes = await req(`/api/admin/rooms/${addedRoom.id}`, { method: 'DELETE' });
    assert.equal(delRoomRes.status, 200);

    // 8. Gallery Image Upload & Delete
    const fd = new FormData();
    fd.append('category', 'Rooms');
    fd.append('caption', 'Test Upload Room');
    fd.append('image', new Blob([TINY_PNG], { type: 'image/png' }), 'test.png');
    const galUpload = await req('/api/admin/gallery', { method: 'POST', body: fd });
    assert.equal(galUpload.status, 201);
    const uploadedItem = (await galUpload.json()).item;
    assert.match(uploadedItem.image_url, /^\/uploads\//);

    const galDel = await req(`/api/admin/gallery/${uploadedItem.id}`, { method: 'DELETE' });
    assert.equal(galDel.status, 200);

    // 9. Inquiry Management + WhatsApp Settings + Backup + Password Change + Logout
    const inqList = await (await req('/api/admin/inquiries?hostel=Boys%20Hostel&search=Rahul')).json();
    assert.equal(inqList.inquiries.length, 1);

    const patchInq = await req(`/api/admin/inquiries/${inqData.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Confirmed', owner_notes: 'Visited with parents' })
    });
    assert.equal(patchInq.status, 200);

    const backupRes = await req('/api/admin/backups', { method: 'POST' });
    assert.equal(backupRes.status, 201);
    const backupBody = await backupRes.json();
    // Clean up test backup file
    const backupFile = path.join(__dirname, '..', 'backups', backupBody.fileName);
    if (fs.existsSync(backupFile)) fs.unlinkSync(backupFile);

    const passChange = await req('/api/admin/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: TEST_ADMIN_PASS, newPassword: 'NewStrongPassword99' })
    });
    assert.equal(passChange.status, 200);
    csrfToken = (await passChange.json()).csrfToken;

    const logoutRes = await req('/api/admin/logout', { method: 'POST' });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await req('/api/admin/dashboard');
    assert.equal(afterLogout.status, 401);

    // 10. Verify ADMIN_RESET_FROM_ENV + plain ADMIN_PASSWORD_HASH auto-hashing fallback
    process.env.ADMIN_PASSWORD_HASH = 'RenderPlainPass123';
    process.env.ADMIN_RESET_FROM_ENV = 'true';
    const { initDatabase } = require('../src/db');
    initDatabase();
    const resetLogin = await req('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'RenderPlainPass123' })
    });
    assert.equal(resetLogin.status, 200);

    console.log('ALL 10 API INTEGRATION & SECURITY TESTS PASSED!');
  } finally {
    server.close();
    for (const ext of ['', '-wal', '-shm']) {
      if (fs.existsSync(`${tempDbPath}${ext}`)) {
        try {
          fs.unlinkSync(`${tempDbPath}${ext}`);
        } catch {
          // ignore cleanup lock
        }
      }
    }
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
