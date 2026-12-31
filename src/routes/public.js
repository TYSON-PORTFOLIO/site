const express = require('express');
const { db } = require('../db');
const { getValidSession } = require('../auth');

const router = express.Router();

const inquiryRateLimits = new Map();
function checkInquiryRateLimit(ip) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const entry = inquiryRateLimits.get(ip) || { count: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  entry.count += 1;
  inquiryRateLimits.set(ip, entry);
  return entry.count <= 20;
}

function cleanStr(val, max = 1000) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, max);
}

function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    const ten = digits.slice(2);
    return `+91 ${ten.slice(0, 5)} ${ten.slice(5)}`;
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    const ten = digits.slice(1);
    return `+91 ${ten.slice(0, 5)} ${ten.slice(5)}`;
  }
  return null;
}

router.get('/site', (req, res) => {
  try {
    const wantsPreview = req.query.preview === '1';
    const session = wantsPreview ? getValidSession(db, req) : null;
    const isPreview = Boolean(wantsPreview && session);

    const siteRow = db.prepare('SELECT draft_json, published_json FROM site_content WHERE id = 1').get();
    const waRow = db.prepare('SELECT draft_json, published_json FROM whatsapp_settings WHERE id = 1').get();

    const content = JSON.parse(isPreview ? siteRow.draft_json : siteRow.published_json);
    const whatsapp = JSON.parse(isPreview ? waRow.draft_json : waRow.published_json);

    const rooms = db.prepare('SELECT * FROM rooms ORDER BY sort_order ASC, id ASC').all();
    const facilities = db.prepare('SELECT * FROM facilities ORDER BY sort_order ASC, id ASC').all();
    const gallery = db.prepare('SELECT * FROM gallery ORDER BY sort_order ASC, id DESC').all();

    return res.json({
      isPreview,
      content,
      whatsapp,
      rooms,
      facilities,
      gallery
    });
  } catch (err) {
    console.error('Error loading public site data:', err);
    return res.status(500).json({ error: 'Failed to load website data.' });
  }
});

router.post('/inquiries', (req, res) => {
  try {
    if (!checkInquiryRateLimit(req.ip || 'unknown')) {
      return res.status(429).json({ error: 'Too many inquiries submitted recently. Please wait a few minutes or contact us on WhatsApp.' });
    }
    const fullName = cleanStr(req.body?.full_name, 100);
    const rawPhone = cleanStr(req.body?.mobile_number, 30);
    const hostelPreference = cleanStr(req.body?.hostel_preference, 40) || 'General Inquiry';
    const roomPreference = cleanStr(req.body?.room_preference, 100);
    const joiningDate = cleanStr(req.body?.joining_date, 40);
    const message = cleanStr(req.body?.message, 1500);
    const source = cleanStr(req.body?.source, 40) || 'Admission Form';

    if (fullName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
    }

    const normalizedPhone = normalizePhone(rawPhone);
    if (!normalizedPhone) {
      return res.status(400).json({
        error: 'Please enter a valid 10-digit Indian mobile number (e.g., 9876543210 or +91 98765 43210).'
      });
    }

    const allowedHostels = ['Boys Hostel', 'Girls Hostel', 'General Inquiry'];
    const safeHostel = allowedHostels.includes(hostelPreference) ? hostelPreference : 'General Inquiry';

    const result = db
      .prepare(
        `INSERT INTO inquiries
         (full_name, mobile_number, hostel_preference, room_preference, joining_date, message, source, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'New')`
      )
      .run(fullName, normalizedPhone, safeHostel, roomPreference, joiningDate, message, source);

    return res.status(201).json({
      ok: true,
      id: Number(result.lastInsertRowid),
      inquiry: {
        full_name: fullName,
        mobile_number: normalizedPhone,
        hostel_preference: safeHostel,
        room_preference: roomPreference,
        joining_date: joiningDate,
        message
      },
      message: 'Your inquiry has been saved successfully. Our hostel team will reach out shortly.'
    });
  } catch (err) {
    console.error('Error saving inquiry:', err);
    return res.status(500).json({ error: 'Could not save your inquiry. Please try again or contact us on WhatsApp.' });
  }
});

module.exports = router;
