(() => {
  let csrfToken = '';
  let contentState = null;
  let whatsappState = null;
  let roomsCache = [];
  let facilitiesCache = [];
  let galleryCache = [];

  const $ = (id) => document.getElementById(id);

  function toast(msg, type = 'ok') {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    $('toastStack').appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function api(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.method && options.method !== 'GET' && csrfToken) {
      headers['X-CSRF-Token'] = csrfToken;
    }
    if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      showLogin();
      throw new Error(data.error || 'Session expired. Please log in again.');
    }
    if (!res.ok) {
      throw new Error(data.error || 'Request failed.');
    }
    return data;
  }

  function showLogin() {
    $('adminShell').classList.add('hidden');
    $('loginScreen').classList.remove('hidden');
  }

  function showShell(username) {
    $('loginScreen').classList.add('hidden');
    $('adminShell').classList.remove('hidden');
    $('adminUsernameLabel').textContent = username || 'admin';
  }

  // --- Auth ---
  async function checkSession() {
    try {
      const data = await fetch('/api/admin/session').then((r) => r.json());
      if (data.authenticated) {
        csrfToken = data.csrfToken;
        showShell(data.username);
        await loadAllTabs();
      } else {
        showLogin();
      }
    } catch {
      showLogin();
    }
  }

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('loginError');
    errEl.classList.add('hidden');

    try {
      const data = await api('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({
          username: $('loginUsername').value.trim(),
          password: $('loginPassword').value
        })
      });
      csrfToken = data.csrfToken;
      showShell(data.username);
      toast('Signed in successfully.');
      await loadAllTabs();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  $('logoutBtn').addEventListener('click', async () => {
    try {
      await api('/api/admin/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    csrfToken = '';
    $('loginForm').reset();
    showLogin();
  });

  // --- Navigation Tabs & Mobile Sidebar ---
  const TAB_META = {
    overview: ['Dashboard Overview', 'Monitor inquiries and manage your live hostel website.'],
    inquiries: ['Admission & Contact Inquiries', 'Search, filter, update status, and add private owner notes.'],
    content: ['Website Content Editor', 'Save draft edits, preview privately, and publish to the live site.'],
    rooms: ['Rooms & Pricing Management', 'Add, edit, delete room categories, monthly rent, and availability.'],
    facilities: ['Facilities & Amenities', 'Activate only confirmed facilities so visitors see accurate details.'],
    gallery: ['Photo Gallery Management', 'Upload, replace, caption, and organize hostel photographs.'],
    whatsapp: ['WhatsApp Settings', 'Manage WhatsApp number, floating icon, and message templates.'],
    security: ['Security & Database Backups', 'Change owner password and manage SQLite backups.']
  };

  function switchTab(tab) {
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${tab}`));
    const [title, sub] = TAB_META[tab] || ['Admin', ''];
    $('tabTitle').textContent = title;
    $('tabSubtitle').textContent = sub;
    setSidebarOpen(false);
  }

  function setSidebarOpen(open) {
    $('adminSidebar').classList.toggle('open', open);
    $('sidebarBackdrop').classList.toggle('hidden', !open);
  }

  $('sidebarToggle').addEventListener('click', () => setSidebarOpen(true));
  $('sidebarBackdrop').addEventListener('click', () => setSidebarOpen(false));

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll('[data-jump-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.jumpTab));
  });

  async function loadAllTabs() {
    await Promise.all([
      loadDashboard(),
      loadInquiries(),
      loadContent(),
      loadRooms(),
      loadFacilities(),
      loadGallery(),
      loadWhatsApp(),
      loadBackups()
    ]);
  }

  // --- Overview ---
  async function loadDashboard() {
    const { stats, recentInquiries } = await api('/api/admin/dashboard');
    const cards = [
      ['Total Inquiries', stats.totalInquiries],
      ['New Inquiries', stats.newInquiries],
      ['Contacted', stats.contactedInquiries],
      ['Confirmed Admissions', stats.confirmedInquiries],
      ['Boys Inquiries', stats.boysInquiries],
      ['Girls Inquiries', stats.girlsInquiries],
      ['Room Categories', stats.totalRooms],
      ['Active Facilities', stats.activeFacilities]
    ];
    $('kpiGrid').innerHTML = cards
      .map(
        ([label, val]) => `
        <div class="kpi-card">
          <span class="kpi-label">${escapeHtml(label)}</span>
          <span class="kpi-val">${escapeHtml(val)}</span>
        </div>`
      )
      .join('');

    $('recentInquiriesBody').innerHTML = recentInquiries.length
      ? recentInquiries
          .map(
            (i) => `
          <tr>
            <td><strong>${escapeHtml(i.full_name)}</strong></td>
            <td>${escapeHtml(i.mobile_number)}</td>
            <td>${escapeHtml(i.hostel_preference)}</td>
            <td>${escapeHtml(i.room_preference || '—')}</td>
            <td>${escapeHtml(i.status)}</td>
            <td>${escapeHtml(i.created_at)}</td>
          </tr>`
          )
          .join('')
      : '<tr><td colspan="6">No inquiries recorded yet.</td></tr>';
  }

  // --- Inquiries ---
  async function loadInquiries() {
    const params = new URLSearchParams({
      search: $('inqSearch').value.trim(),
      hostel: $('inqHostelFilter').value,
      status: $('inqStatusFilter').value
    });
    const { inquiries } = await api(`/api/admin/inquiries?${params.toString()}`);
    const list = $('inquiriesList');

    if (!inquiries.length) {
      list.innerHTML = '<p>No matching inquiries found.</p>';
      return;
    }

    list.innerHTML = inquiries
      .map((i) => {
        const digits = String(i.mobile_number || '').replace(/\D/g, '');
        const waNum = digits.length === 10 ? `91${digits}` : digits;
        return `
        <div class="inq-item" data-inq-id="${i.id}">
          <div class="inq-top">
            <div>
              <strong>${escapeHtml(i.full_name)}</strong> · <span>${escapeHtml(i.mobile_number)}</span>
            </div>
            <div>
              <a href="tel:${escapeHtml(i.mobile_number)}" class="btn btn-sm btn-outline"><i class="fa-solid fa-phone"></i> Call</a>
              <a href="https://wa.me/${waNum}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-whatsapp"><i class="fa-brands fa-whatsapp"></i> WhatsApp</a>
            </div>
          </div>
          <div class="inq-meta">
            <span><strong>Hostel:</strong> ${escapeHtml(i.hostel_preference)}</span>
            <span><strong>Room:</strong> ${escapeHtml(i.room_preference || 'Not specified')}</span>
            <span><strong>Joining:</strong> ${escapeHtml(i.joining_date || 'Not specified')}</span>
            <span><strong>Source:</strong> ${escapeHtml(i.source)}</span>
            <span><strong>Received:</strong> ${escapeHtml(i.created_at)}</span>
          </div>
          ${i.message ? `<p style="margin-bottom:12px;font-size:0.9rem;">"${escapeHtml(i.message)}"</p>` : ''}
          <div class="inq-controls">
            <select class="inq-status-select">
              ${['New', 'Contacted', 'Confirmed', 'Archived']
                .map((s) => `<option value="${s}" ${i.status === s ? 'selected' : ''}>${s}</option>`)
                .join('')}
            </select>
            <input type="text" class="inq-notes-input" placeholder="Private owner notes..." value="${escapeHtml(i.owner_notes)}" />
            <button type="button" class="btn btn-sm btn-purple inq-save-btn">Save</button>
            <button type="button" class="btn btn-sm btn-danger inq-del-btn">Delete</button>
          </div>
        </div>`;
      })
      .join('');
  }

  $('inqSearch').addEventListener('input', loadInquiries);
  $('inqHostelFilter').addEventListener('change', loadInquiries);
  $('inqStatusFilter').addEventListener('change', loadInquiries);

  $('inquiriesList').addEventListener('click', async (e) => {
    const card = e.target.closest('.inq-item');
    if (!card) return;
    const id = card.dataset.inqId;

    if (e.target.closest('.inq-save-btn')) {
      try {
        await api(`/api/admin/inquiries/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: card.querySelector('.inq-status-select').value,
            owner_notes: card.querySelector('.inq-notes-input').value
          })
        });
        toast('Inquiry updated.');
        loadDashboard();
      } catch (err) {
        toast(err.message, 'err');
      }
    }

    if (e.target.closest('.inq-del-btn')) {
      try {
        await api(`/api/admin/inquiries/${id}`, { method: 'DELETE' });
        toast('Inquiry deleted.');
        await Promise.all([loadInquiries(), loadDashboard()]);
      } catch (err) {
        toast(err.message, 'err');
      }
    }
  });

  // --- Website Content (Draft / Publish / Cancel) ---
  async function loadContent() {
    contentState = await api('/api/admin/content');
    const d = contentState.draft;
    $('cSiteName').value = d.site_name || '';
    $('cTagline').value = d.tagline || '';
    $('cLogoUrl').value = d.logo_url || '';
    $('cHeroImgUrl').value = d.hero_image_url || '';
    $('cHeroHeading').value = d.hero_heading || '';
    $('cHeroSubtitle').value = d.hero_subtitle || '';
    $('cAboutHeading').value = d.about_heading || '';
    $('cAboutText').value = d.about_text || '';
    $('cAboutImgUrl').value = d.about_image_url || '';
    $('cHostelRules').value = Array.isArray(d.hostel_rules) ? d.hostel_rules.join('\n') : '';
    $('cBoysTitle').value = d.boys_title || '';
    $('cBoysDesc').value = d.boys_description || '';
    $('cBoysAvail').value = d.boys_availability_note || '';
    $('cGirlsTitle').value = d.girls_title || '';
    $('cGirlsDesc').value = d.girls_description || '';
    $('cGirlsAvail').value = d.girls_availability_note || '';
    $('cPhone').value = d.phone || '';
    $('cPhoneDisplay').value = d.phone_display || '';
    $('cAddress').value = d.address || '';
    $('cHours').value = d.business_hours || '';
    $('cSeoTitle').value = d.seo_title || '';
    $('cSeoDesc').value = d.seo_description || '';
    $('cSeoKeywords').value = d.seo_keywords || '';

    const badge = $('contentDraftBadge');
    badge.textContent = contentState.hasUnpublishedChanges ? 'Draft has unpublished changes' : 'All changes published';
    badge.classList.toggle('dirty', contentState.hasUnpublishedChanges);
  }

  function gatherContentForm() {
    return {
      site_name: $('cSiteName').value,
      tagline: $('cTagline').value,
      logo_url: $('cLogoUrl').value,
      hero_image_url: $('cHeroImgUrl').value,
      hero_heading: $('cHeroHeading').value,
      hero_subtitle: $('cHeroSubtitle').value,
      about_heading: $('cAboutHeading').value,
      about_text: $('cAboutText').value,
      about_image_url: $('cAboutImgUrl').value,
      hostel_rules: $('cHostelRules').value,
      boys_title: $('cBoysTitle').value,
      boys_description: $('cBoysDesc').value,
      boys_availability_note: $('cBoysAvail').value,
      girls_title: $('cGirlsTitle').value,
      girls_description: $('cGirlsDesc').value,
      girls_availability_note: $('cGirlsAvail').value,
      phone: $('cPhone').value,
      phone_display: $('cPhoneDisplay').value,
      address: $('cAddress').value,
      business_hours: $('cHours').value,
      seo_title: $('cSeoTitle').value,
      seo_description: $('cSeoDesc').value,
      seo_keywords: $('cSeoKeywords').value
    };
  }

  async function uploadContentAsset(fileInput, targetInput) {
    const file = fileInput.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('image', file);
    try {
      const data = await api('/api/admin/content/upload-image', { method: 'POST', body: fd });
      targetInput.value = data.url;
      toast('Image uploaded. Click Save Changes / Publish Changes to apply.');
    } catch (err) {
      toast(err.message, 'err');
    }
  }

  $('cLogoFile').addEventListener('change', () => uploadContentAsset($('cLogoFile'), $('cLogoUrl')));
  $('cHeroImgFile').addEventListener('change', () => uploadContentAsset($('cHeroImgFile'), $('cHeroImgUrl')));
  $('cAboutImgFile').addEventListener('change', () => uploadContentAsset($('cAboutImgFile'), $('cAboutImgUrl')));

  $('contentSaveBtn').addEventListener('click', async () => {
    try {
      const res = await api('/api/admin/content/draft', {
        method: 'PUT',
        body: JSON.stringify(gatherContentForm())
      });
      toast(res.message);
      await loadContent();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('contentPublishBtn').addEventListener('click', async () => {
    try {
      await api('/api/admin/content/draft', { method: 'PUT', body: JSON.stringify(gatherContentForm()) });
      const res = await api('/api/admin/content/publish', { method: 'POST' });
      toast(res.message);
      await loadContent();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('contentCancelBtn').addEventListener('click', async () => {
    try {
      const res = await api('/api/admin/content/cancel', { method: 'POST' });
      toast(res.message);
      await loadContent();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // --- Rooms Management ---
  async function loadRooms() {
    const { rooms } = await api('/api/admin/rooms');
    roomsCache = rooms;
    const list = $('adminRoomsList');

    list.innerHTML = rooms
      .map(
        (r) => `
      <div class="admin-card" data-room-id="${r.id}">
        <img src="${escapeHtml(r.image_url || 'https://images.unsplash.com/photo-1555854877-bab0e564b8d5?auto=format&fit=crop&w=900&q=80')}" alt="${escapeHtml(r.name)}" />
        <div class="admin-card-body">
          <strong>${escapeHtml(r.name)}</strong>
          <div style="font-size:0.82rem;color:#64748b;">
            ${escapeHtml(r.hostel_wing)} · ${escapeHtml(r.availability_status)}
          </div>
          <div style="font-size:0.85rem;font-weight:700;color:#6d28d9;">
            ${r.monthly_rent ? escapeHtml(r.monthly_rent) : 'Contact us for the latest room pricing.'}
          </div>
          <div class="admin-card-actions">
            <button type="button" class="btn btn-sm btn-outline room-edit-btn">Edit</button>
            <button type="button" class="btn btn-sm btn-danger room-del-btn">Delete</button>
          </div>
        </div>
      </div>`
      )
      .join('');
  }

  function resetRoomForm() {
    $('roomId').value = '';
    $('roomForm').reset();
    $('roomFormHeading').textContent = 'Add New Room Category';
    $('roomResetBtn').classList.add('hidden');
  }

  $('roomResetBtn').addEventListener('click', resetRoomForm);

  $('roomForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('roomId').value;
    const fd = new FormData();
    fd.append('name', $('rName').value.trim());
    fd.append('category', $('rCategory').value.trim());
    fd.append('hostel_wing', $('rWing').value);
    fd.append('monthly_rent', $('rRent').value.trim());
    fd.append('availability_status', $('rAvailability').value);
    fd.append('sort_order', $('rSort').value || '0');
    fd.append('description', $('rDesc').value.trim());
    fd.append('image_url', $('rImageUrl').value.trim());
    if ($('rImageFile').files?.[0]) {
      fd.append('image', $('rImageFile').files[0]);
    }

    try {
      const res = await api(id ? `/api/admin/rooms/${id}` : '/api/admin/rooms', {
        method: id ? 'PUT' : 'POST',
        body: fd
      });
      toast(res.message);
      resetRoomForm();
      await Promise.all([loadRooms(), loadDashboard()]);
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('adminRoomsList').addEventListener('click', async (e) => {
    const card = e.target.closest('.admin-card');
    if (!card) return;
    const id = Number(card.dataset.roomId);
    const room = roomsCache.find((r) => r.id === id);
    if (!room) return;

    if (e.target.closest('.room-edit-btn')) {
      $('roomId').value = room.id;
      $('rName').value = room.name;
      $('rCategory').value = room.category;
      $('rWing').value = room.hostel_wing;
      $('rRent').value = room.monthly_rent || '';
      $('rAvailability').value = room.availability_status;
      $('rSort').value = room.sort_order;
      $('rDesc').value = room.description || '';
      $('rImageUrl').value = room.image_url || '';
      $('roomFormHeading').textContent = `Edit Room: ${room.name}`;
      $('roomResetBtn').classList.remove('hidden');
      $('roomForm').scrollIntoView({ behavior: 'smooth' });
    }

    if (e.target.closest('.room-del-btn')) {
      try {
        await api(`/api/admin/rooms/${id}`, { method: 'DELETE' });
        toast('Room deleted.');
        await Promise.all([loadRooms(), loadDashboard()]);
      } catch (err) {
        toast(err.message, 'err');
      }
    }
  });

  // --- Facilities ---
  async function loadFacilities() {
    const { facilities } = await api('/api/admin/facilities');
    facilitiesCache = facilities;
    $('facilitiesEditorList').innerHTML = facilities
      .map(
        (f) => `
      <div class="fac-edit-card" data-fac-id="${f.id}">
        <div class="fac-edit-head">
          <strong><i class="fa-solid ${escapeHtml(f.icon)}"></i> ${escapeHtml(f.name)}</strong>
          <label style="display:flex;align-items:center;gap:6px;font-size:0.84rem;font-weight:700;">
            <input type="checkbox" class="fac-active-chk" ${f.is_active ? 'checked' : ''} />
            Available
          </label>
        </div>
        <textarea rows="2" class="fac-desc-input">${escapeHtml(f.description)}</textarea>
      </div>`
      )
      .join('');
  }

  $('saveFacilitiesBtn').addEventListener('click', async () => {
    const payload = Array.from(document.querySelectorAll('.fac-edit-card')).map((el) => ({
      id: Number(el.dataset.facId),
      is_active: el.querySelector('.fac-active-chk').checked,
      description: el.querySelector('.fac-desc-input').value.trim()
    }));

    try {
      const res = await api('/api/admin/facilities', {
        method: 'PUT',
        body: JSON.stringify({ facilities: payload })
      });
      toast(res.message);
      await Promise.all([loadFacilities(), loadDashboard()]);
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // --- Gallery ---
  async function loadGallery() {
    const { items } = await api('/api/admin/gallery');
    galleryCache = items;
    $('adminGalleryList').innerHTML = items
      .map(
        (g) => `
      <div class="admin-card" data-gal-id="${g.id}">
        <img src="${escapeHtml(g.image_url)}" alt="${escapeHtml(g.caption || g.category)}" />
        <div class="admin-card-body">
          <select class="gal-cat-select">
            ${['Boys Hostel', 'Girls Hostel', 'Rooms', 'Common Areas', 'Food and Dining']
              .map((cat) => `<option value="${cat}" ${g.category === cat ? 'selected' : ''}>${cat}</option>`)
              .join('')}
          </select>
          <input type="text" class="gal-cap-input" value="${escapeHtml(g.caption)}" placeholder="Photo caption" />
          <label class="btn btn-sm btn-outline" style="cursor:pointer;">
            Replace Photo
            <input type="file" class="gal-replace-file hidden" accept="image/jpeg,image/png,image/webp" />
          </label>
          <div class="admin-card-actions">
            <button type="button" class="btn btn-sm btn-purple gal-save-btn">Save</button>
            <button type="button" class="btn btn-sm btn-danger gal-del-btn">Delete</button>
          </div>
        </div>
      </div>`
      )
      .join('');
  }

  $('galleryUploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = $('gImageFile').files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('category', $('gCategory').value);
    fd.append('caption', $('gCaption').value.trim());
    fd.append('image', file);

    try {
      const res = await api('/api/admin/gallery', { method: 'POST', body: fd });
      toast(res.message);
      $('galleryUploadForm').reset();
      await loadGallery();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('adminGalleryList').addEventListener('change', async (e) => {
    if (!e.target.classList.contains('gal-replace-file')) return;
    const card = e.target.closest('.admin-card');
    const id = card.dataset.galId;
    const file = e.target.files?.[0];
    if (!file) return;

    const fd = new FormData();
    fd.append('category', card.querySelector('.gal-cat-select').value);
    fd.append('caption', card.querySelector('.gal-cap-input').value.trim());
    fd.append('image', file);

    try {
      const res = await api(`/api/admin/gallery/${id}`, { method: 'PUT', body: fd });
      toast(res.message);
      await loadGallery();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('adminGalleryList').addEventListener('click', async (e) => {
    const card = e.target.closest('.admin-card');
    if (!card) return;
    const id = card.dataset.galId;

    if (e.target.closest('.gal-save-btn')) {
      const fd = new FormData();
      fd.append('category', card.querySelector('.gal-cat-select').value);
      fd.append('caption', card.querySelector('.gal-cap-input').value.trim());
      try {
        const res = await api(`/api/admin/gallery/${id}`, { method: 'PUT', body: fd });
        toast(res.message);
        await loadGallery();
      } catch (err) {
        toast(err.message, 'err');
      }
    }

    if (e.target.closest('.gal-del-btn')) {
      try {
        await api(`/api/admin/gallery/${id}`, { method: 'DELETE' });
        toast('Photo deleted.');
        await loadGallery();
      } catch (err) {
        toast(err.message, 'err');
      }
    }
  });

  // --- WhatsApp Settings ---
  async function loadWhatsApp() {
    whatsappState = await api('/api/admin/whatsapp');
    const d = whatsappState.draft;
    $('waNumber').value = d.number || '';
    $('waFloatingEnabled').checked = d.floating_enabled !== false;
    $('waDefaultMsg').value = d.default_message || '';
    $('waHomepageMsg').value = d.homepage_message || '';
    $('waBoysMsg').value = d.boys_message || '';
    $('waGirlsMsg').value = d.girls_message || '';
    $('waRoomMsg').value = d.room_message || '';
    $('waAdmissionMsg').value = d.admission_message || '';
    $('waContactMsg').value = d.contact_message || '';

    const badge = $('waDraftBadge');
    badge.textContent = whatsappState.hasUnpublishedChanges ? 'Draft has unpublished changes' : 'All changes published';
    badge.classList.toggle('dirty', whatsappState.hasUnpublishedChanges);

    updateWaPreview();
  }

  function gatherWaForm() {
    return {
      number: $('waNumber').value.trim(),
      floating_enabled: $('waFloatingEnabled').checked,
      default_message: $('waDefaultMsg').value,
      homepage_message: $('waHomepageMsg').value,
      boys_message: $('waBoysMsg').value,
      girls_message: $('waGirlsMsg').value,
      room_message: $('waRoomMsg').value,
      admission_message: $('waAdmissionMsg').value,
      contact_message: $('waContactMsg').value
    };
  }

  function updateWaPreview() {
    const data = gatherWaForm();
    const key = $('waPreviewSelect').value;
    let msg = data[key] || '';
    if (key === 'room_message') {
      msg = msg.replace(/\{room_name\}/g, 'Double Sharing Room');
    }
    const digits = String(data.number || '918709864804').replace(/\D/g, '');
    const waDigits = digits.length === 10 ? `91${digits}` : digits;

    $('waPreviewTarget').textContent = data.number || '+91 87098 64804';
    $('waPreviewText').textContent = msg;
    $('waTestLink').href = `https://wa.me/${waDigits}?text=${encodeURIComponent(msg)}`;
  }

  $('whatsappForm').addEventListener('input', updateWaPreview);
  $('waPreviewSelect').addEventListener('change', updateWaPreview);

  $('waSaveBtn').addEventListener('click', async () => {
    try {
      const res = await api('/api/admin/whatsapp/draft', {
        method: 'PUT',
        body: JSON.stringify(gatherWaForm())
      });
      toast(res.message);
      await loadWhatsApp();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('waPublishBtn').addEventListener('click', async () => {
    try {
      await api('/api/admin/whatsapp/draft', { method: 'PUT', body: JSON.stringify(gatherWaForm()) });
      const res = await api('/api/admin/whatsapp/publish', { method: 'POST' });
      toast(res.message);
      await loadWhatsApp();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('waCancelBtn').addEventListener('click', async () => {
    try {
      const res = await api('/api/admin/whatsapp/cancel', { method: 'POST' });
      toast(res.message);
      await loadWhatsApp();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  // --- Security & Backups ---
  $('passwordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const curr = $('currPass').value;
    const next = $('newPass').value;
    const conf = $('confirmPass').value;

    if (next !== conf) {
      toast('New password and confirmation do not match.', 'err');
      return;
    }

    try {
      const res = await api('/api/admin/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curr, newPassword: next })
      });
      csrfToken = res.csrfToken;
      $('passwordForm').reset();
      toast(res.message);
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  async function loadBackups() {
    const { backups } = await api('/api/admin/backups');
    const list = $('backupList');
    if (!backups.length) {
      list.innerHTML = '<p class="muted-note">No backups created yet. Click "Create Backup" above.</p>';
      return;
    }
    list.innerHTML = backups
      .map(
        (b) => `
      <div class="backup-row">
        <div>
          <strong>${escapeHtml(b.fileName)}</strong>
          <div class="muted-note">${(b.sizeBytes / 1024).toFixed(1)} KB · ${escapeHtml(b.createdAt)}</div>
        </div>
        <div style="display:flex;gap:8px;">
          <a href="/api/admin/backups/${encodeURIComponent(b.fileName)}/download" class="btn btn-sm btn-outline">Download</a>
          <button type="button" class="btn btn-sm btn-purple restore-backup-btn" data-file="${escapeHtml(b.fileName)}">Restore</button>
        </div>
      </div>`
      )
      .join('');
  }

  $('createBackupBtn').addEventListener('click', async () => {
    try {
      const res = await api('/api/admin/backups', { method: 'POST' });
      toast(res.message);
      await loadBackups();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('backupList').addEventListener('click', async (e) => {
    const btn = e.target.closest('.restore-backup-btn');
    if (!btn) return;
    const file = btn.dataset.file;
    try {
      const res = await api(`/api/admin/backups/${encodeURIComponent(file)}/restore`, { method: 'POST' });
      toast(res.message);
      await loadAllTabs();
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  checkSession();
})();
