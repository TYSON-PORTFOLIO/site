(() => {
  let siteData = null;
  let activeRoomFilter = 'All';
  let activeGalleryFilter = 'All';
  let visibleGalleryItems = [];
  let lightboxIndex = 0;

  const isPreviewMode = new URLSearchParams(window.location.search).get('preview') === '1';

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function cleanDigits(phone) {
    const digits = String(phone || '918709864804').replace(/\D/g, '');
    if (digits.length === 10) return `91${digits}`;
    return digits || '918709864804';
  }

  function buildWhatsAppUrl(messageText) {
    const wa = siteData?.whatsapp || {};
    const phone = cleanDigits(wa.number);
    return `https://wa.me/${phone}?text=${encodeURIComponent(messageText || '')}`;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function loadSiteData() {
    const endpoint = isPreviewMode ? '/api/public/site?preview=1' : '/api/public/site';
    const res = await fetch(endpoint);
    if (!res.ok) throw new Error('Failed to load site data');
    siteData = await res.json();
    renderAll();
  }

  function renderAll() {
    if (!siteData) return;
    const { content, whatsapp, rooms, facilities, gallery, isPreview } = siteData;

    if (isPreview) {
      $('previewBanner')?.classList.remove('hidden');
    }

    // Header & Branding
    $('brandName').textContent = content.site_name;
    $('brandTagline').textContent = content.tagline;
    if (content.logo_url) {
      $('brandLogoImg').src = content.logo_url;
      $('brandLogoImg').classList.remove('hidden');
      $('brandMark').classList.add('hidden');
    } else {
      $('brandMark').textContent = (content.site_name || 'P').trim().charAt(0).toUpperCase();
      $('brandMark').classList.remove('hidden');
      $('brandLogoImg').classList.add('hidden');
    }

    // Topbar & Hero
    const telHref = `tel:+${cleanDigits(content.phone)}`;
    $('topbarAddress').textContent = content.address;
    $('topbarPhone').textContent = content.phone_display || content.phone;
    $('topbarPhoneLink').href = telHref;
    $('topbarRating').textContent = `${content.google_rating}/5 (${content.google_reviews_count} Reviews)`;

    $('heroRatingBadge').textContent = `Rated ${content.google_rating}/5 on Google · ${content.google_reviews_count} Reviews`;
    $('heroHeading').textContent = content.hero_heading;
    $('heroSubtitle').textContent = content.hero_subtitle;
    if (content.hero_image_url) {
      $('heroBg').style.backgroundImage = `linear-gradient(120deg, rgba(11, 27, 58, 0.94) 0%, rgba(19, 42, 84, 0.86) 55%, rgba(91, 33, 182, 0.72) 100%), url('${content.hero_image_url}')`;
    }
    $('heroWhatsappBtn').href = buildWhatsAppUrl(whatsapp.homepage_message || whatsapp.default_message);

    // Hero Card & Stats
    $('cardSiteName').textContent = content.site_name;
    $('cardRatingScore').textContent = content.google_rating;
    $('cardReviewCount').textContent = `${content.google_reviews_count} Google Reviews`;
    $('cardAddress').textContent = content.address;
    $('cardPhoneLink').textContent = content.phone;
    $('cardPhoneLink').href = telHref;
    $('cardHours').textContent = content.business_hours;
    $('cardCallBtn').href = telHref;
    $('cardMapsBtn').href = content.google_maps_url;

    $('statRating').textContent = `${content.google_rating}/5`;
    $('statReviews').textContent = String(content.google_reviews_count);

    // About Us
    $('aboutHeading').textContent = content.about_heading;
    $('aboutText').textContent = content.about_text;
    if (content.about_image_url) $('aboutImage').src = content.about_image_url;

    const rulesList = $('hostelRulesList');
    if (Array.isArray(content.hostel_rules) && content.hostel_rules.length) {
      rulesList.innerHTML = content.hostel_rules.map((r) => `<li>${escapeHtml(r)}</li>`).join('');
      $('hostelRulesBox').classList.remove('hidden');
    } else {
      $('hostelRulesBox').classList.add('hidden');
    }

    // Independent Boys & Girls Sections
    $('boysTitle').textContent = content.boys_title;
    $('boysDescription').textContent = content.boys_description;
    $('boysAvailabilityNote').textContent = content.boys_availability_note;
    $('boysWhatsappBtn').href = buildWhatsAppUrl(whatsapp.boys_message);

    $('girlsTitle').textContent = content.girls_title;
    $('girlsDescription').textContent = content.girls_description;
    $('girlsAvailabilityNote').textContent = content.girls_availability_note;
    $('girlsWhatsappBtn').href = buildWhatsAppUrl(whatsapp.girls_message);

    renderWingRooms('Boys', $('boysRoomList'), rooms);
    renderWingRooms('Girls', $('girlsRoomList'), rooms);

    // Rooms, Facilities, Gallery
    renderRooms(rooms);
    populateRoomSelect(rooms);
    renderFacilities(facilities);
    renderGallery(gallery);

    // Google Reviews
    $('reviewsScore').textContent = `${content.google_rating}/5`;
    $('reviewsCount').textContent = `Based on ${content.google_reviews_count} Reviews`;
    $('viewOnGoogleBtn').href = content.google_maps_url;

    // Inquiry Direct WhatsApp
    $('inquiryDirectWhatsappBtn').href = buildWhatsAppUrl(whatsapp.admission_message);

    // Contact & Footer
    $('contactAddressLead').textContent = content.address;
    $('contactSiteName').textContent = content.site_name;
    $('contactAddressText').textContent = content.address;
    $('contactPhoneLink').textContent = content.phone_display || content.phone;
    $('contactPhoneLink').href = telHref;
    $('contactWhatsappTextLink').textContent = whatsapp.number;
    $('contactWhatsappTextLink').href = buildWhatsAppUrl(whatsapp.contact_message);
    $('contactCallBtn').href = telHref;
    $('contactWhatsappBtn').href = buildWhatsAppUrl(whatsapp.contact_message);
    $('contactMapsBtn').href = content.google_maps_url;

    $('footerSiteName').textContent = content.site_name;
    $('footerAddress').textContent = content.address;
    $('footerPhone').textContent = content.phone;
    $('footerPhone').href = telHref;
    $('footerRating').textContent = `Google Rating: ${content.google_rating}/5 (${content.google_reviews_count} Reviews)`;

    // Floating WhatsApp
    const floatingEl = $('floatingWhatsapp');
    if (whatsapp.floating_enabled === false) {
      floatingEl.classList.add('hidden');
    } else {
      floatingEl.classList.remove('hidden');
      floatingEl.href = buildWhatsAppUrl(whatsapp.default_message);
    }
  }

  function renderWingRooms(wing, container, rooms) {
    const filtered = rooms.filter((r) => r.hostel_wing === wing || r.hostel_wing === 'Both');
    if (!filtered.length) {
      container.innerHTML = '<p class="text-muted">Contact management for room options.</p>';
      return;
    }
    container.innerHTML = filtered
      .map(
        (r) => `
        <div class="wing-room-chip">
          <strong>${escapeHtml(r.name)}</strong>
          <span>${escapeHtml(r.availability_status)}</span>
        </div>`
      )
      .join('');
  }

  function renderRooms(rooms) {
    const grid = $('roomsGrid');
    const filtered = rooms.filter((r) => {
      if (activeRoomFilter === 'All') return true;
      return r.hostel_wing === activeRoomFilter || r.hostel_wing === 'Both';
    });

    if (!filtered.length) {
      grid.innerHTML = '<p>No rooms match the selected filter.</p>';
      return;
    }

    const waTemplate = siteData?.whatsapp?.room_message || 'Namaste! I want details about {room_name}.';
    grid.innerHTML = filtered
      .map((room) => {
        const rentText = room.monthly_rent ? escapeHtml(room.monthly_rent) : 'Contact us for the latest room pricing.';
        const roomMsg = waTemplate.replace(/\{room_name\}/g, room.name);
        const waHref = buildWhatsAppUrl(roomMsg);
        const imgSrc = room.image_url || 'https://images.unsplash.com/photo-1555854877-bab0e564b8d5?auto=format&fit=crop&w=900&q=80';

        return `
        <article class="room-card">
          <div class="room-media">
            <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(room.name)} at Priyanka Girls and Boys Hostel" loading="lazy" />
            <span class="room-wing-pill">${escapeHtml(room.hostel_wing === 'Both' ? 'Boys & Girls' : `${room.hostel_wing} Hostel`)}</span>
            <span class="room-status-pill">${escapeHtml(room.availability_status)}</span>
          </div>
          <div class="room-body">
            <h3>${escapeHtml(room.name)}</h3>
            <p class="room-desc">${escapeHtml(room.description)}</p>
            <div class="room-price-box">
              <span class="room-price-label">MONTHLY RENT</span>
              <span class="room-price-val">${rentText}</span>
            </div>
            <div class="room-actions">
              <button type="button" class="btn btn-purple" data-inquire-room="${escapeHtml(room.name)}" data-inquire-wing="${escapeHtml(room.hostel_wing)}">
                <i class="fa-solid fa-file-pen" aria-hidden="true"></i> Inquire Now
              </button>
              <a href="${waHref}" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp" aria-label="Inquire on WhatsApp about ${escapeHtml(room.name)}">
                <i class="fa-brands fa-whatsapp" aria-hidden="true"></i>
              </a>
            </div>
          </div>
        </article>`;
      })
      .join('');
  }

  function populateRoomSelect(rooms) {
    const select = $('inqRoom');
    const prev = select.value;
    select.innerHTML =
      '<option value="">Any / Not Sure Yet</option>' +
      rooms.map((r) => `<option value="${escapeHtml(r.name)}">${escapeHtml(r.name)}</option>`).join('');
    if (prev) select.value = prev;
  }

  function renderFacilities(facilities) {
    const grid = $('facilitiesGrid');
    grid.innerHTML = facilities
      .map((fac) => {
        const active = Boolean(fac.is_active);
        return `
        <article class="facility-card ${active ? 'active' : ''}">
          <div class="facility-top">
            <span class="facility-icon" aria-hidden="true"><i class="fa-solid ${escapeHtml(fac.icon || 'fa-circle-check')}"></i></span>
            <span class="facility-status ${active ? 'facility-status--available' : 'facility-status--confirm'}">
              ${active ? 'Available' : 'Confirm with Management'}
            </span>
          </div>
          <h3>${escapeHtml(fac.name)}</h3>
          <p>${escapeHtml(fac.description)}</p>
        </article>`;
      })
      .join('');
  }

  function renderGallery(gallery) {
    const grid = $('galleryGrid');
    visibleGalleryItems = gallery.filter((g) => activeGalleryFilter === 'All' || g.category === activeGalleryFilter);

    if (!visibleGalleryItems.length) {
      grid.innerHTML = '<p>No photos in this category yet.</p>';
      return;
    }

    grid.innerHTML = visibleGalleryItems
      .map(
        (item, idx) => `
        <figure class="gallery-item" data-gallery-idx="${idx}" tabindex="0" role="button" aria-label="View image: ${escapeHtml(item.caption || item.category)}">
          <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.caption || item.category)}" loading="lazy" />
          <div class="gallery-overlay">
            <span class="gallery-cat">${escapeHtml(item.category)}</span>
            <figcaption class="gallery-caption">${escapeHtml(item.caption)}</figcaption>
          </div>
        </figure>`
      )
      .join('');
  }

  // Lightbox
  function openLightbox(idx) {
    if (!visibleGalleryItems.length) return;
    lightboxIndex = (idx + visibleGalleryItems.length) % visibleGalleryItems.length;
    const item = visibleGalleryItems[lightboxIndex];
    $('lightboxImg').src = item.image_url;
    $('lightboxImg').alt = item.caption || item.category;
    $('lightboxCaption').textContent = `${item.category}${item.caption ? ` — ${item.caption}` : ''}`;
    $('galleryLightbox').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeLightbox() {
    $('galleryLightbox').classList.add('hidden');
    document.body.style.overflow = '';
  }

  $('lightboxClose').addEventListener('click', closeLightbox);
  $('lightboxPrev').addEventListener('click', () => openLightbox(lightboxIndex - 1));
  $('lightboxNext').addEventListener('click', () => openLightbox(lightboxIndex + 1));

  $('galleryGrid').addEventListener('click', (e) => {
    const card = e.target.closest('.gallery-item');
    if (card) openLightbox(Number(card.dataset.galleryIdx));
  });

  $('galleryGrid').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const card = e.target.closest('.gallery-item');
      if (card) {
        e.preventDefault();
        openLightbox(Number(card.dataset.galleryIdx));
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    const lb = $('galleryLightbox');
    if (lb.classList.contains('hidden')) return;
    if (e.key === 'Escape') closeLightbox();
    if (e.key === 'ArrowLeft') openLightbox(lightboxIndex - 1);
    if (e.key === 'ArrowRight') openLightbox(lightboxIndex + 1);
  });

  // Filters
  $('roomFilterPills').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-room-filter]');
    if (!btn || !siteData) return;
    activeRoomFilter = btn.dataset.roomFilter;
    document.querySelectorAll('[data-room-filter]').forEach((b) => b.classList.toggle('active', b === btn));
    renderRooms(siteData.rooms);
  });

  $('galleryFilterPills').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-gallery-filter]');
    if (!btn || !siteData) return;
    activeGalleryFilter = btn.dataset.galleryFilter;
    document.querySelectorAll('[data-gallery-filter]').forEach((b) => b.classList.toggle('active', b === btn));
    renderGallery(siteData.gallery);
  });

  // Quick Pre-fill Inquiry Buttons (Boys / Girls / Room Cards)
  document.addEventListener('click', (e) => {
    const hostelBtn = e.target.closest('[data-inquire-hostel]');
    if (hostelBtn) {
      $('inqHostel').value = hostelBtn.dataset.inquireHostel;
      $('inquiry').scrollIntoView({ behavior: 'smooth' });
      $('inqFullName').focus({ preventScroll: true });
    }

    const roomBtn = e.target.closest('[data-inquire-room]');
    if (roomBtn) {
      const wing = roomBtn.dataset.inquireWing;
      if (wing === 'Boys') $('inqHostel').value = 'Boys Hostel';
      if (wing === 'Girls') $('inqHostel').value = 'Girls Hostel';
      $('inqRoom').value = roomBtn.dataset.inquireRoom;
      $('inquiry').scrollIntoView({ behavior: 'smooth' });
      $('inqFullName').focus({ preventScroll: true });
    }
  });

  // Admission Inquiry Form Submit
  $('admissionForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('inquiryError');
    const btn = $('inquirySubmitBtn');
    errEl.classList.add('hidden');

    const payload = {
      full_name: $('inqFullName').value.trim(),
      mobile_number: $('inqMobile').value.trim(),
      hostel_preference: $('inqHostel').value,
      room_preference: $('inqRoom').value,
      joining_date: $('inqJoiningDate').value,
      message: $('inqMessage').value.trim(),
      source: 'Admission Form'
    };

    if (payload.full_name.length < 2) {
      errEl.textContent = 'Please enter your full name (at least 2 characters).';
      errEl.classList.remove('hidden');
      return;
    }

    const digits = payload.mobile_number.replace(/\D/g, '');
    if (digits.length < 10) {
      errEl.textContent = 'Please enter a valid 10-digit mobile number.';
      errEl.classList.remove('hidden');
      return;
    }

    btn.disabled = true;
    try {
      const res = await fetch('/api/public/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Submission failed.');

      const waMsg = [
        'Namaste! 👋',
        `Maine aapki website par Admission Inquiry submit ki hai (Ref #${data.id}).`,
        `👤 Name: ${data.inquiry.full_name}`,
        `📱 Mobile: ${data.inquiry.mobile_number}`,
        `🏠 Hostel: ${data.inquiry.hostel_preference}`,
        data.inquiry.room_preference ? `🛏️ Room: ${data.inquiry.room_preference}` : '',
        data.inquiry.joining_date ? `📅 Joining Date: ${data.inquiry.joining_date}` : '',
        data.inquiry.message ? `💬 Message: ${data.inquiry.message}` : '',
        'Kripya mujhe room availability aur admission details batayein.'
      ]
        .filter(Boolean)
        .join('\n');

      $('inquirySuccessText').textContent = data.message;
      $('inquiryPostWhatsappBtn').href = buildWhatsAppUrl(waMsg);
      $('admissionForm').classList.add('hidden');
      $('inquirySuccess').classList.remove('hidden');
      $('admissionForm').reset();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });

  $('inquiryAnotherBtn').addEventListener('click', () => {
    $('inquirySuccess').classList.add('hidden');
    $('admissionForm').classList.remove('hidden');
  });

  // Quick Contact Form Submit
  $('quickContactForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const feedback = $('contactFormFeedback');
    const btn = $('contactSubmitBtn');
    feedback.className = 'form-feedback hidden';

    const payload = {
      full_name: $('contactName').value.trim(),
      mobile_number: $('contactPhone').value.trim(),
      hostel_preference: 'General Inquiry',
      message: $('contactMsg').value.trim(),
      source: 'Contact Form'
    };

    if (payload.full_name.length < 2 || payload.message.length < 2) {
      feedback.textContent = 'Please enter your name and message.';
      feedback.classList.remove('hidden');
      return;
    }

    btn.disabled = true;
    try {
      const res = await fetch('/api/public/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send message.');

      feedback.textContent = 'Thank you! Your message has been saved. Our hostel team will contact you soon.';
      feedback.classList.add('form-feedback--ok');
      feedback.classList.remove('hidden');
      $('quickContactForm').reset();
    } catch (err) {
      feedback.textContent = err.message;
      feedback.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });

  // Mobile Menu & Sticky Header Scrollspy
  const header = $('siteHeader');
  const navToggle = $('navToggle');
  const navClose = $('navClose');
  const navLinks = $('navLinks');
  const navBackdrop = $('navBackdrop');
  const navAnchors = Array.from(document.querySelectorAll('.nav-links .nav-link'));
  const sections = Array.from(document.querySelectorAll('main section[id]'));

  function setMenuOpen(open) {
    header.classList.toggle('menu-open', open);
    navLinks.classList.toggle('open', open);
    navBackdrop.classList.toggle('open', open);
    navToggle.setAttribute('aria-expanded', String(open));
    document.body.style.overflow = open ? 'hidden' : '';
  }

  navToggle.addEventListener('click', () => setMenuOpen(true));
  navClose.addEventListener('click', () => setMenuOpen(false));
  navBackdrop.addEventListener('click', () => setMenuOpen(false));
  document.querySelectorAll('.nav-links a').forEach((a) => a.addEventListener('click', () => setMenuOpen(false)));

  window.addEventListener(
    'scroll',
    () => {
      const y = window.scrollY || 0;
      header.classList.toggle('scrolled', y > 24);
      const offset = y + 140;
      let activeId = 'home';
      for (const sec of sections) {
        if (offset >= sec.offsetTop) activeId = sec.id;
      }
      for (const a of navAnchors) {
        a.classList.toggle('active', a.getAttribute('href') === `#${activeId}`);
      }
    },
    { passive: true }
  );

  loadSiteData().catch((err) => {
    console.error(err);
  });
})();
