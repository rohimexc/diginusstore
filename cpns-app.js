// =========================================================================
// cpns-app.js — Portal Akses & Pratinjau Terproteksi CPNS Diginus Store
// =========================================================================

(function () {
  'use strict';

  const API_ENDPOINT = '/api/cpns-access';
  const STORAGE_THEME = 'diginus_cpns_theme';
  const STORAGE_USER_EMAIL = 'diginus_cpns_user_email';
  const STORAGE_ADMIN_KEY = 'diginus_cpns_admin_key';

  const state = {
    catalog: null,          // { nama_folder, id_folder, isi: [...] }
    flatFiles: [],          // [{ id, nama, folderId, folderName, globalIndex, locked, isSample }]
    user: null,             // { email, nama, status }
    isAdminSession: false,
    isDemoPreview: false,
    adminKey: '',
    adminList: [],
    adminStats: {},
    activeFolderId: null,   // Mobile drill-down folder ID (null = folder grid)
    expandedFolders: {},    // Desktop sidebar expanded folder IDs
    activeFileId: null,
    searchQuery: '',
    filterMode: 'all',      // all | unread | read | fav
    readMap: {},
    favMap: {},
    recentIds: [],
    sidebarCollapsed: false
  };

  // =======================================================================
  // ANIMATION ENGINE: GSAP + SCROLLTRIGGER + LENIS
  // =======================================================================
  const anim = {
    windowLenis: null,
    explorerLenis: null,
    reducedMotion: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    batchTriggers: []
  };

  function hasGsap() {
    return typeof window.gsap !== 'undefined' && !anim.reducedMotion;
  }

  function isDesktopLayout() {
    return window.innerWidth >= 1024;
  }

  function initMotionFoundation() {
    if (typeof window.gsap !== 'undefined' && typeof window.ScrollTrigger !== 'undefined') {
      window.gsap.registerPlugin(window.ScrollTrigger);
    }

    if (typeof window.Lenis === 'undefined' || anim.reducedMotion) return;

    anim.windowLenis = new window.Lenis({
      duration: 1.05,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      touchMultiplier: 1.5
    });

    if (typeof window.ScrollTrigger !== 'undefined') {
      anim.windowLenis.on('scroll', window.ScrollTrigger.update);
    }

    if (typeof window.gsap !== 'undefined') {
      window.gsap.ticker.add((time) => {
        if (anim.windowLenis) anim.windowLenis.raf(time * 1000);
        if (anim.explorerLenis) anim.explorerLenis.raf(time * 1000);
      });
      window.gsap.ticker.lagSmoothing(0);
    } else {
      function rafLoop(time) {
        if (anim.windowLenis) anim.windowLenis.raf(time);
        if (anim.explorerLenis) anim.explorerLenis.raf(time);
        requestAnimationFrame(rafLoop);
      }
      requestAnimationFrame(rafLoop);
    }

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        syncExplorerLenis();
        if (typeof window.ScrollTrigger !== 'undefined') {
          window.ScrollTrigger.refresh();
        }
      }, 180);
    });
  }

  function syncExplorerLenis() {
    if (typeof window.Lenis === 'undefined' || anim.reducedMotion) return;
    const portalVisible = $('portalView') && !$('portalView').classList.contains('hidden');
    const wrapper = $('explorerContainer');
    const content = $('explorerScrollContent');

    if (portalVisible && isDesktopLayout() && wrapper && content) {
      if (!anim.explorerLenis) {
        anim.explorerLenis = new window.Lenis({
          wrapper,
          content,
          duration: 1.0,
          easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
          smoothWheel: true
        });
        if (typeof window.ScrollTrigger !== 'undefined') {
          anim.explorerLenis.on('scroll', window.ScrollTrigger.update);
        }
      } else {
        anim.explorerLenis.resize();
      }
    } else if (anim.explorerLenis) {
      anim.explorerLenis.destroy();
      anim.explorerLenis = null;
    }
  }

  function scrollToTopSmooth() {
    if (isDesktopLayout() && anim.explorerLenis) {
      anim.explorerLenis.scrollTo(0, { immediate: false });
    } else if (anim.windowLenis) {
      anim.windowLenis.scrollTo(0, { immediate: false });
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }

  function animateLoginEntrance() {
    if (!hasGsap()) return;
    const card = $('loginCard');
    if (!card) return;
    window.gsap.fromTo(
      card,
      { y: 24, opacity: 0, scale: 0.98 },
      { y: 0, opacity: 1, scale: 1, duration: 0.65, ease: 'power3.out', clearProps: 'transform' }
    );
  }

  function shakeElement(el) {
    if (!hasGsap() || !el) return;
    window.gsap.fromTo(
      el,
      { x: -7 },
      { x: 0, duration: 0.45, ease: 'elastic.out(1, 0.3)', clearProps: 'transform' }
    );
  }

  function animateAdminEntrance() {
    if (!hasGsap()) return;
    const stats = document.querySelectorAll('#adminView .admin-stat');
    if (stats.length) {
      window.gsap.fromTo(
        stats,
        { y: 16, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.45, stagger: 0.06, ease: 'power2.out', clearProps: 'transform' }
      );
    }
  }

  function clearPortalBatchTriggers() {
    anim.batchTriggers.forEach((t) => {
      if (t && typeof t.kill === 'function') t.kill();
    });
    anim.batchTriggers = [];
  }

  function animateExplorerCards() {
    clearPortalBatchTriggers();
    const cards = document.querySelectorAll('#explorerDynamicContent .anim-card');
    if (!cards.length) return;

    if (!hasGsap() || typeof window.ScrollTrigger === 'undefined') {
      return;
    }

    const scroller = isDesktopLayout() ? $('explorerContainer') : window;
    window.gsap.set(cards, { opacity: 0, y: 18 });

    const created = window.ScrollTrigger.batch(cards, {
      scroller,
      start: 'top 94%',
      once: true,
      onEnter: (batch) => {
        window.gsap.to(batch, {
          opacity: 1,
          y: 0,
          duration: 0.45,
          stagger: 0.045,
          ease: 'power2.out',
          overwrite: true,
          clearProps: 'transform'
        });
      }
    });

    if (Array.isArray(created)) {
      anim.batchTriggers.push(...created);
    }
    window.ScrollTrigger.refresh();
  }

  // =======================================================================
  // UTILITIES & API
  // =======================================================================
  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let toastTimer = null;
  function showToast(msg) {
    const toast = $('toast');
    const inner = $('toastInner');
    if (!toast || !inner) return;
    inner.textContent = msg;
    toast.classList.remove('opacity-0', 'translate-y-3');
    toast.classList.add('opacity-100', 'translate-y-0');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.add('opacity-0', 'translate-y-3');
      toast.classList.remove('opacity-100', 'translate-y-0');
    }, 3200);
  }

  async function callApi(action, payload) {
    const res = await fetch(API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, payload })
    });
    const data = await res.json();
    return data;
  }

  function showView(viewId) {
    ['loginView', 'adminView', 'portalView'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      if (id === viewId) el.classList.remove('hidden');
      else el.classList.add('hidden');
    });
  }

  // =======================================================================
  // THEME (LIGHT / DARK)
  // =======================================================================
  function applyTheme(mode) {
    const isDark = mode === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem(STORAGE_THEME, isDark ? 'dark' : 'light');
    document.querySelectorAll('.theme-label').forEach((el) => {
      el.textContent = isDark ? 'Mode Terang' : 'Mode Gelap';
    });
  }

  window.toggleTheme = function () {
    const isDark = document.documentElement.classList.contains('dark');
    applyTheme(isDark ? 'light' : 'dark');
  };

  // =======================================================================
  // ANTI-DOWNLOAD / ANTI-SHARE CLIENT PROTECTIONS
  // =======================================================================
  function installProtections() {
    document.addEventListener('contextmenu', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      e.preventDefault();
      showToast('Klik kanan dinonaktifkan untuk melindungi materi.');
    });

    document.addEventListener('keydown', (e) => {
      const key = (e.key || '').toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;

      // Search shortcut (Ctrl+K or /)
      if ((ctrl && key === 'k') || (key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName))) {
        if (!$('portalView').classList.contains('hidden')) {
          e.preventDefault();
          const input = window.innerWidth >= 768 ? $('desktopSearchInput') : $('mobileSearchInput');
          if (input) input.focus();
          return;
        }
      }

      // Block Save, Print, View Source, DevTools shortcuts
      if (
        (ctrl && (key === 's' || key === 'p' || key === 'u')) ||
        (ctrl && e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) ||
        e.key === 'F12'
      ) {
        e.preventDefault();
        showToast('Materi ini hanya tersedia dalam mode pratinjau terproteksi.');
      }
    });
  }

  function renderWatermark(emailText) {
    const overlay = $('watermarkOverlay');
    if (!overlay) return;
    const label = escapeHtml(emailText || 'DIGINUS STORE');
    let items = '';
    for (let i = 0; i < 12; i++) {
      items += `
        <div class="select-none -rotate-[24deg] text-center opacity-25 dark:opacity-20">
          <div class="text-[11px] font-extrabold tracking-widest text-slate-700 dark:text-slate-300 uppercase">Diginus Store • Preview Only</div>
          <div class="text-[10px] font-semibold text-slate-600 dark:text-slate-400">${label}</div>
        </div>`;
    }
    overlay.innerHTML = items;
  }

  // =======================================================================
  // PROGRESS STORAGE (PER EMAIL)
  // =======================================================================
  function getProgressKey() {
    const em = (state.user && state.user.email) ? state.user.email : 'guest';
    return 'diginus_cpns_progress_' + em;
  }

  function loadUserProgress() {
    try {
      const raw = localStorage.getItem(getProgressKey());
      if (!raw) {
        state.readMap = {};
        state.favMap = {};
        state.recentIds = [];
        return;
      }
      const parsed = JSON.parse(raw);
      state.readMap = parsed.readMap || {};
      state.favMap = parsed.favMap || {};
      state.recentIds = Array.isArray(parsed.recentIds) ? parsed.recentIds : [];
    } catch (_) {
      state.readMap = {};
      state.favMap = {};
      state.recentIds = [];
    }
  }

  function saveUserProgress() {
    try {
      localStorage.setItem(getProgressKey(), JSON.stringify({
        readMap: state.readMap,
        favMap: state.favMap,
        recentIds: state.recentIds
      }));
    } catch (_) {}
  }

  // =======================================================================
  // CATALOG INDEXING & HELPERS
  // =======================================================================
  function indexCatalog(catalog) {
    state.catalog = catalog;
    state.flatFiles = [];
    state.expandedFolders = {};

    const folders = (catalog && Array.isArray(catalog.isi)) ? catalog.isi : [];
    folders.forEach((folder, fIdx) => {
      if (fIdx === 0) state.expandedFolders[folder.id] = true;
      (folder.isi || []).forEach((file) => {
        state.flatFiles.push({
          id: file.id,
          nama: file.nama,
          folderId: folder.id,
          folderName: folder.nama,
          globalIndex: state.flatFiles.length,
          locked: Boolean(file.locked),
          isSample: Boolean(file.isSample)
        });
      });
    });
  }

  function cleanTitle(fileName) {
    return String(fileName || '').replace(/\.pdf$/i, '').trim();
  }

  function matchesFilterAndSearch(file) {
    if (state.filterMode === 'sample' && !file.isSample) return false;
    if (state.filterMode === 'read' && !state.readMap[file.id]) return false;
    if (state.filterMode === 'unread' && state.readMap[file.id]) return false;
    if (state.filterMode === 'fav' && !state.favMap[file.id]) return false;

    const q = state.searchQuery.trim().toLowerCase();
    if (!q) return true;
    return file.nama.toLowerCase().includes(q) || file.folderName.toLowerCase().includes(q);
  }

  function getFilteredFiles() {
    return state.flatFiles.filter(matchesFilterAndSearch);
  }

  // =======================================================================
  // AUTH: USER EMAIL LOGIN & SESSION RESTORE
  // =======================================================================
  window.handleUserLogin = async function (e) {
    e.preventDefault();
    const input = $('userEmailInput');
    const btn = $('btnUserLogin');
    const msg = $('userLoginMsg');
    const email = (input.value || '').trim().toLowerCase();

    msg.classList.add('hidden');
    btn.disabled = true;
    btn.innerHTML = '<span class="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span><span>Memverifikasi Akses...</span>';

    try {
      const res = await callApi('verifyEmail', { email });
      if (res.status === 'SUCCESS' && res.catalog) {
        localStorage.setItem(STORAGE_USER_EMAIL, email);
        enterPortal(res.user || { email }, res.catalog, false, false);
      } else {
        msg.textContent = res.message || 'Email belum terdaftar.';
        msg.className = 'text-xs font-semibold rounded-xl p-3 text-center bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900';
        shakeElement($('loginCard'));
      }
    } catch (err) {
      msg.textContent = 'Gagal terhubung ke server. Periksa koneksi internet Anda.';
      msg.className = 'text-xs font-semibold rounded-xl p-3 text-center bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400';
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<span>Buka Koleksi Materi</span><svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7l5 5m0 0l-5 5m5-5H6"></path></svg>';
    }
  };

  window.enterDemoPreview = async function () {
    const btn = $('btnDemoPreview');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span class="w-4 h-4 border-2 border-[#1454E9] border-t-transparent rounded-full animate-spin"></span><span>Membuka Mode Preview...</span>';
    }
    try {
      const res = await callApi('previewCatalog', {});
      if (res.status === 'SUCCESS' && res.catalog) {
        enterPortal(res.user || { email: 'MODE PREVIEW GRATIS' }, res.catalog, false, true);
      } else {
        showToast(res.message || 'Gagal memuat preview.');
      }
    } catch (_) {
      showToast('Gagal memuat preview. Periksa koneksi internet Anda.');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  };

  window.openUpgradeModal = function (fileId) {
    const file = state.flatFiles.find((f) => f.id === fileId);
    if ($('upgradeModalFolder')) {
      $('upgradeModalFolder').textContent = file ? file.folderName : 'Koleksi E-Book CPNS';
    }
    if ($('upgradeModalFile')) {
      $('upgradeModalFile').textContent = file ? cleanTitle(file.nama) : 'Akses Penuh 116 E-Book CPNS';
    }
    const modal = $('previewUpgradeModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    if (anim.windowLenis) anim.windowLenis.stop();
    if (hasGsap() && modal.firstElementChild) {
      window.gsap.fromTo(
        modal.firstElementChild,
        { scale: 0.93, opacity: 0, y: 12 },
        { scale: 1, opacity: 1, y: 0, duration: 0.28, ease: 'back.out(1.4)', clearProps: 'transform' }
      );
    }
  };

  window.closeUpgradeModal = function () {
    const modal = $('previewUpgradeModal');
    if (modal) modal.classList.add('hidden');
    if (anim.windowLenis && $('readerContainer').classList.contains('hidden')) {
      anim.windowLenis.start();
    }
  };

  function enterPortal(user, catalog, isAdmin, isDemo) {
    state.user = user;
    state.isAdminSession = Boolean(isAdmin);
    state.isDemoPreview = Boolean(isDemo);
    state.filterMode = 'all';
    state.activeFolderId = null;
    state.activeFileId = null;
    indexCatalog(catalog);
    loadUserProgress();

    $('portalUserBadge').textContent = isAdmin
      ? ('Admin Preview • ' + (user.email || 'ADMIN'))
      : (state.isDemoPreview ? 'Mode Preview Gratis (6 Sampel)' : user.email);

    if (isAdmin) $('btnBackAdmin').classList.remove('hidden');
    else $('btnBackAdmin').classList.add('hidden');

    if ($('demoTopStrip')) $('demoTopStrip').classList.toggle('hidden', !state.isDemoPreview);
    if ($('btnDemoBuyHeader')) $('btnDemoBuyHeader').classList.toggle('hidden', !state.isDemoPreview);
    if ($('readerDemoBar')) $('readerDemoBar').classList.toggle('hidden', !state.isDemoPreview);
    if ($('mobileReaderBottomWrap')) $('mobileReaderBottomWrap').classList.toggle('hidden', state.isDemoPreview);
    if ($('btnLogoutAll')) $('btnLogoutAll').textContent = state.isDemoPreview ? 'Login Email' : 'Keluar';

    document.querySelectorAll('.demo-only-chip').forEach((el) => {
      el.classList.toggle('hidden', !state.isDemoPreview);
    });

    renderWatermark(state.isDemoPreview ? 'PREVIEW GRATIS • DIGINUS STORE' : (user.email || 'ADMIN DIGINUS'));
    showView('portalView');
    syncExplorerLenis();
    updateFilterChips();
    renderAllPortal();
    if (hasGsap()) {
      window.gsap.fromTo(
        '#progressBanner',
        { y: 18, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.5, ease: 'power3.out', clearProps: 'transform' }
      );
    }
  }

  window.logoutAll = function () {
    const wasDemo = state.isDemoPreview;
    localStorage.removeItem(STORAGE_USER_EMAIL);
    sessionStorage.removeItem(STORAGE_ADMIN_KEY);
    state.catalog = null;
    state.flatFiles = [];
    state.user = null;
    state.isAdminSession = false;
    state.isDemoPreview = false;
    state.adminKey = '';
    state.activeFileId = null;
    state.activeFolderId = null;
    const frame = $('pdfFrame');
    if (frame) frame.src = 'about:blank';
    $('readerContainer').classList.add('hidden');
    $('explorerContainer').classList.remove('hidden');
    clearPortalBatchTriggers();
    if (anim.windowLenis) anim.windowLenis.start();
    showView('loginView');
    syncExplorerLenis();
    animateLoginEntrance();
    if (wasDemo && $('userEmailInput')) {
      setTimeout(() => $('userEmailInput').focus(), 120);
    }
  };

  // =======================================================================
  // ADMIN AUTH & MANAGEMENT CONSOLE
  // =======================================================================
  window.openAdminGate = function () {
    $('adminLoginMsg').classList.add('hidden');
    const modal = $('adminKeyModal');
    modal.classList.remove('hidden');
    if (anim.windowLenis) anim.windowLenis.stop();
    if (hasGsap() && modal.firstElementChild) {
      window.gsap.fromTo(
        modal.firstElementChild,
        { scale: 0.92, opacity: 0, y: 10 },
        { scale: 1, opacity: 1, y: 0, duration: 0.28, ease: 'back.out(1.4)', clearProps: 'transform' }
      );
    }
    setTimeout(() => $('adminKeyInput').focus(), 60);
  };

  window.closeAdminGate = function () {
    $('adminKeyModal').classList.add('hidden');
    if (anim.windowLenis) anim.windowLenis.start();
  };

  window.handleAdminLogin = async function (e) {
    e.preventDefault();
    const key = ($('adminKeyInput').value || '').trim();
    const btn = $('btnAdminLogin');
    const msg = $('adminLoginMsg');
    msg.classList.add('hidden');
    btn.disabled = true;
    btn.textContent = 'Memeriksa Kunci...';

    try {
      const res = await callApi('adminLogin', { kunciAdmin: key });
      if (res.status === 'SUCCESS') {
        state.adminKey = key;
        state.adminList = res.list || [];
        state.adminStats = res.stats || {};
        if (res.catalog) indexCatalog(res.catalog);
        sessionStorage.setItem(STORAGE_ADMIN_KEY, key);
        closeAdminGate();
        $('adminKeyInput').value = '';
        switchToAdminView();
      } else {
        msg.textContent = res.message || 'Kunci Admin salah.';
        msg.classList.remove('hidden');
        shakeElement($('adminKeyModal').firstElementChild);
      }
    } catch (_) {
      msg.textContent = 'Gagal menghubungi server API.';
      msg.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Masuk Panel Admin';
    }
  };

  window.switchToAdminView = function () {
    if (anim.windowLenis) anim.windowLenis.start();
    showView('adminView');
    syncExplorerLenis();
    renderAdminStats();
    renderAdminEmailList();
    animateAdminEntrance();
  };

  window.enterPortalAsAdmin = function () {
    if (!state.catalog) {
      showToast('Katalog belum dimuat.');
      return;
    }
    enterPortal({ email: 'ADMIN@DIGINUS.STORE', nama: 'Admin' }, state.catalog, true);
  };

  window.refreshAdminList = async function () {
    if (!state.adminKey) return;
    try {
      const res = await callApi('adminLogin', { kunciAdmin: state.adminKey });
      if (res.status === 'SUCCESS') {
        state.adminList = res.list || [];
        state.adminStats = res.stats || {};
        if (res.catalog) indexCatalog(res.catalog);
        renderAdminStats();
        renderAdminEmailList();
        showToast('Daftar email diperbarui.');
      }
    } catch (_) {
      showToast('Gagal memuat ulang data.');
    }
  };

  window.handleAdminAddEmails = async function (e) {
    e.preventDefault();
    const raw = $('adminNewEmails').value;
    const nama = $('adminNewNama').value;
    const wa = $('adminNewWa') ? $('adminNewWa').value : '';
    const catatan = $('adminNewCatatan').value;
    const portalUrl = window.location.origin + window.location.pathname;
    const btn = $('btnAdminAdd');
    const msg = $('adminAddMsg');

    msg.classList.add('hidden');
    btn.disabled = true;
    btn.textContent = 'Menyimpan & Mengirim Akses...';

    try {
      const res = await callApi('adminAddEmails', {
        kunciAdmin: state.adminKey,
        emails: raw,
        nama,
        wa,
        catatan,
        portalUrl
      });

      if (res.status === 'SUCCESS') {
        msg.textContent = res.message || 'Email berhasil didaftarkan.';
        msg.className = 'text-xs font-semibold rounded-xl p-2.5 text-center bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900';
        $('adminNewEmails').value = '';
        $('adminNewNama').value = '';
        if ($('adminNewWa')) $('adminNewWa').value = '';
        $('adminNewCatatan').value = '';
        await refreshAdminList();
      } else {
        msg.textContent = res.message || 'Gagal menambah email.';
        msg.className = 'text-xs font-semibold rounded-xl p-2.5 text-center bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400';
      }
    } catch (_) {
      msg.textContent = 'Koneksi ke server gagal.';
      msg.className = 'text-xs font-semibold rounded-xl p-2.5 text-center bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400';
    } finally {
      btn.disabled = false;
      btn.textContent = '+ Daftarkan & Kirim Akses';
    }
  };

  window.updateEmailStatus = async function (email, nextStatus) {
    if (nextStatus === 'HAPUS' && !confirm(`Hapus akses permanen untuk ${email}?`)) return;
    try {
      const res = await callApi('adminUpdateEmail', {
        kunciAdmin: state.adminKey,
        email,
        status: nextStatus
      });
      if (res.status === 'SUCCESS') {
        showToast(res.message);
        await refreshAdminList();
      } else {
        showToast(res.message || 'Gagal memperbarui status.');
      }
    } catch (_) {
      showToast('Gagal menghubungi server.');
    }
  };

  window.copyBuyerInvite = function (email) {
    const portalUrl = window.location.origin + window.location.pathname;
    const text =
      `Halo Kak! Akses E-Book CPNS Diginus Store sudah aktif.\n\n` +
      `Link Portal: ${portalUrl}\n` +
      `Email Terdaftar: ${email}\n\n` +
      `Silakan buka link di atas lalu masukkan email tersebut untuk membaca seluruh modul & soal dalam mode pratinjau. Terima kasih!`;

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        showToast(`Pesan akses untuk ${email} disalin!`);
      });
    } else {
      showToast('Browser tidak mendukung salin otomatis.');
    }
  };

  function renderAdminStats() {
    const s = state.adminStats || {};
    $('statTotal').textContent = s.total ?? state.adminList.length;
    $('statAktif').textContent = s.aktif ?? 0;
    $('statNonaktif').textContent = s.nonaktif ?? 0;
    $('statAkses').textContent = s.totalAkses ?? 0;
  }

  window.renderAdminEmailList = function () {
    const container = $('adminEmailContainer');
    const q = ($('adminSearchEmail').value || '').trim().toLowerCase();
    const filtered = state.adminList.filter((item) => {
      if (!q) return true;
      return (
        item.email.toLowerCase().includes(q) ||
        (item.nama || '').toLowerCase().includes(q) ||
        (item.wa || '').toLowerCase().includes(q) ||
        (item.catatan || '').toLowerCase().includes(q)
      );
    });

    if (filtered.length === 0) {
      container.innerHTML = `<div class="p-8 text-center text-sm text-slate-400">${q ? 'Tidak ada email yang cocok.' : 'Belum ada email terdaftar.'}</div>`;
      return;
    }

    container.innerHTML = filtered.map((item) => {
      const isAktif = String(item.status || '').toLowerCase() === 'aktif';
      const badgeClass = isAktif
        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-900';

      return `
        <div class="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
          <div class="min-w-0 space-y-1">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="text-sm font-bold text-slate-900 dark:text-white break-all">${escapeHtml(item.email)}</span>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeClass}">${escapeHtml(item.status || 'Aktif')}</span>
            </div>
            <div class="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
              ${item.nama ? `<span>Nama: <b>${escapeHtml(item.nama)}</b></span>` : ''}
              ${item.wa ? `<span>WA: <b>${escapeHtml(item.wa)}</b></span>` : ''}
              ${item.catatan ? `<span>Catatan: ${escapeHtml(item.catatan)}</span>` : ''}
              <span>Login: <b>${item.jumlahAkses || 0}x</b></span>
              ${item.terakhirAkses && item.terakhirAkses !== '-' ? `<span>Terakhir: ${escapeHtml(item.terakhirAkses)}</span>` : ''}
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0 flex-wrap">
            <button type="button" onclick="copyBuyerInvite('${escapeHtml(item.email)}')" class="px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-xs font-bold hover:bg-blue-100">
              Salin Pesan WA
            </button>
            <button type="button" onclick="updateEmailStatus('${escapeHtml(item.email)}', '${isAktif ? 'Nonaktif' : 'Aktif'}')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-200 dark:hover:bg-slate-700">
              ${isAktif ? 'Nonaktifkan' : 'Aktifkan'}
            </button>
            <button type="button" onclick="updateEmailStatus('${escapeHtml(item.email)}', 'HAPUS')" class="px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 text-xs font-bold hover:bg-red-100">
              Hapus
            </button>
          </div>
        </div>
      `;
    }).join('');
  };

  // =======================================================================
  // PORTAL RENDERING (SIDEBAR, OVERVIEW, MOBILE DRILL-DOWN)
  // =======================================================================
  function renderAllPortal() {
    renderProgress();
    renderDemoSamples();
    renderRecent();
    renderSidebarTree();
    renderExplorerDynamic();
  }

  function renderDemoSamples() {
    const sec = $('demoSampleSection');
    const list = $('demoSampleList');
    if (!sec || !list) return;

    const samples = state.flatFiles.filter((f) => f.isSample);
    if (!state.isDemoPreview || samples.length === 0 || state.searchQuery.trim() || state.activeFolderId || state.filterMode !== 'all') {
      sec.classList.add('hidden');
      return;
    }

    sec.classList.remove('hidden');
    list.innerHTML = samples.map((f) => `
      <button type="button" onclick="openFile('${f.id}')" class="text-left bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-[#0A829E]/45 dark:border-blue-800 hover:border-[#1454E9] dark:hover:border-blue-500 transition-all shadow-xs flex items-center gap-3 group">
        <div class="w-10 h-10 rounded-lg bg-[#0A829E] text-white flex flex-col items-center justify-center shrink-0">
          <span class="text-[8px] font-extrabold uppercase tracking-wider leading-none">FREE</span>
          <span class="text-[10px] font-extrabold leading-tight">PDF</span>
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 mb-0.5">
            <span class="text-[10px] font-extrabold uppercase tracking-wider text-[#0A829E] dark:text-blue-400 truncate">${escapeHtml(f.folderName)}</span>
          </div>
          <div class="text-xs font-bold text-[#142B50] dark:text-white line-clamp-2 group-hover:text-[#1454E9] dark:group-hover:text-blue-400">${escapeHtml(cleanTitle(f.nama))}</div>
        </div>
      </button>
    `).join('');
  }

  function renderProgress() {
    if (state.isDemoPreview) {
      const sampleCount = state.flatFiles.filter((f) => f.isSample).length;
      const total = state.flatFiles.length || 116;
      const pct = Math.round((sampleCount / total) * 100);
      $('progressText').textContent = `${sampleCount} Sampel / ${total}`;
      if (hasGsap()) {
        window.gsap.to($('progressBar'), { width: Math.max(8, pct) + '%', duration: 0.6, ease: 'power2.out' });
      } else {
        $('progressBar').style.width = Math.max(8, pct) + '%';
      }
      return;
    }

    const total = state.flatFiles.length || 1;
    const readCount = state.flatFiles.filter((f) => state.readMap[f.id]).length;
    const pct = Math.round((readCount / total) * 100);
    $('progressText').textContent = `${readCount} / ${state.flatFiles.length}`;
    if (hasGsap()) {
      window.gsap.to($('progressBar'), { width: pct + '%', duration: 0.6, ease: 'power2.out' });
    } else {
      $('progressBar').style.width = pct + '%';
    }
  }

  function renderRecent() {
    const sec = $('recentSection');
    const list = $('recentList');
    const validRecent = state.recentIds
      .map((id) => state.flatFiles.find((f) => f.id === id))
      .filter(Boolean)
      .slice(0, 3);

    if (validRecent.length === 0 || state.searchQuery.trim() || state.activeFolderId) {
      sec.classList.add('hidden');
      return;
    }

    sec.classList.remove('hidden');
    list.innerHTML = validRecent.map((f) => `
      <button type="button" onclick="openFile('${f.id}')" class="text-left bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-[#CFE3F3] dark:border-slate-800 hover:border-[#1454E9] dark:hover:border-blue-500 transition-all shadow-xs flex items-center gap-3 group">
        <div class="w-9 h-9 rounded-lg bg-[#F0F7FC] dark:bg-blue-950/60 text-[#0A829E] dark:text-blue-400 border border-[#CFE3F3] dark:border-blue-900 flex items-center justify-center shrink-0 font-extrabold text-[10px]">PDF</div>
        <div class="min-w-0 flex-1">
          <div class="text-xs font-bold text-[#142B50] dark:text-white truncate group-hover:text-[#1454E9] dark:group-hover:text-blue-400">${escapeHtml(cleanTitle(f.nama))}</div>
          <div class="text-[11px] text-[#0A829E] dark:text-slate-400 truncate">${escapeHtml(f.folderName)}</div>
        </div>
      </button>
    `).join('');
  }

  function updateFilterChips() {
    document.querySelectorAll('.filter-chip').forEach((btn) => {
      const active = btn.dataset.filter === state.filterMode;
      btn.className = active
        ? 'filter-chip px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap bg-[#142B50] text-white dark:bg-blue-600 transition-colors'
        : 'filter-chip px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap bg-white dark:bg-slate-800 text-[#142B50] dark:text-slate-300 border border-[#CFE3F3] dark:border-slate-700 hover:border-[#1454E9] transition-colors';
    });
  }

  window.setFilterMode = function (mode) {
    state.filterMode = mode;
    updateFilterChips();
    renderDemoSamples();
    renderSidebarTree();
    renderExplorerDynamic();
  };

  window.onSearchInput = function (val) {
    state.searchQuery = val || '';
    if ($('desktopSearchInput') && $('desktopSearchInput').value !== state.searchQuery) {
      $('desktopSearchInput').value = state.searchQuery;
    }
    if ($('mobileSearchInput') && $('mobileSearchInput').value !== state.searchQuery) {
      $('mobileSearchInput').value = state.searchQuery;
    }
    renderSidebarTree();
    renderDemoSamples();
    renderRecent();
    renderExplorerDynamic();
  };

  window.toggleFolderAccordion = function (folderId) {
    state.expandedFolders[folderId] = !state.expandedFolders[folderId];
    renderSidebarTree();
  };

  function renderSidebarTree() {
    const container = $('sidebarTree');
    if (!container || !state.catalog) return;

    const folders = state.catalog.isi || [];
    const hasSearchOrFilter = Boolean(state.searchQuery.trim() || state.filterMode !== 'all');

    let html = '';
    folders.forEach((folder) => {
      const folderFiles = state.flatFiles.filter((f) => f.folderId === folder.id);
      const visibleFiles = folderFiles.filter(matchesFilterAndSearch);

      if (hasSearchOrFilter && visibleFiles.length === 0) return;

      const isExpanded = hasSearchOrFilter ? true : Boolean(state.expandedFolders[folder.id]);
      const readInFolder = folderFiles.filter((f) => state.readMap[f.id]).length;

      html += `
        <div class="rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden bg-slate-50/60 dark:bg-slate-900">
          <button type="button" onclick="toggleFolderAccordion('${folder.id}')" class="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <svg class="w-4 h-4" fill="currentColor" viewBox="0 0 20 20"><path d="M2 6a2 2 0 012-2h5l2 2h5a2 2 0 012 2v6a2 2 0 01-2 2H4a2 2 0 01-2-2V6z"></path></svg>
              </span>
              <div class="min-w-0">
                <div class="text-xs font-extrabold text-slate-900 dark:text-white truncate">${escapeHtml(folder.nama)}</div>
                <div class="text-[10px] font-semibold text-slate-500 dark:text-slate-400">${readInFolder}/${folderFiles.length} selesai</div>
              </div>
            </div>
            <svg class="w-4 h-4 text-slate-400 transition-transform ${isExpanded ? 'rotate-180' : ''}" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"></path>
            </svg>
          </button>
          ${isExpanded ? `
            <div class="border-t border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900/60 divide-y divide-slate-100 dark:divide-slate-800/70">
              ${visibleFiles.map((f) => renderFileRow(f, true)).join('')}
            </div>
          ` : ''}
        </div>
      `;
    });

    if (!html) {
      html = `<div class="p-6 text-center text-xs text-slate-400">Tidak ada modul yang cocok dengan filter/pencarian.</div>`;
    }
    container.innerHTML = html;
  }

  function renderFileRow(file, compact) {
    const isActive = state.activeFileId === file.id;
    const isRead = Boolean(state.readMap[file.id]);
    const isFav = Boolean(state.favMap[file.id]);
    const isLocked = Boolean(file.locked);
    const isSample = Boolean(state.isDemoPreview && file.isSample);

    const activeCls = isActive
      ? 'bg-[#CFE3F3]/60 dark:bg-blue-950/60 text-[#142B50] dark:text-blue-300 border-l-4 border-l-[#1454E9]'
      : (isLocked
        ? 'hover:bg-amber-50/60 dark:hover:bg-slate-800/70 text-[#142B50]/75 dark:text-slate-300'
        : 'hover:bg-[#F0F7FC] dark:hover:bg-slate-800/70 text-[#142B50] dark:text-slate-200');

    const iconBoxCls = isLocked
      ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700'
      : (isSample
        ? 'bg-[#0A829E] text-white border border-[#0A829E]'
        : (isRead
          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-900'
          : 'bg-[#F0F7FC] dark:bg-slate-800 text-[#0A829E] dark:text-slate-300 border border-[#CFE3F3] dark:border-slate-700'));

    const iconLabel = isLocked ? '🔒' : (isSample ? 'FREE' : (isRead ? '✓' : 'PDF'));

    return `
      <button type="button" onclick="openFile('${file.id}')" class="${compact ? '' : 'anim-card '}w-full text-left ${compact ? 'px-3 py-2.5' : 'px-4 py-3.5 rounded-xl bg-white dark:bg-slate-900 border ' + (isSample ? 'border-[#0A829E]/60 ring-1 ring-[#0A829E]/15' : 'border-[#CFE3F3] dark:border-slate-800') + ' hover:border-[#1454E9] dark:hover:border-slate-600'} flex items-center gap-3 transition-colors ${activeCls}">
        <span class="w-7 h-7 rounded-md ${iconBoxCls} flex items-center justify-center shrink-0 font-sans text-[9px] font-bold">
          ${iconLabel}
        </span>
        <div class="min-w-0 flex-1">
          <div class="text-xs font-semibold leading-snug line-clamp-2">${escapeHtml(cleanTitle(file.nama))}</div>
          ${!compact ? `<div class="font-sans text-[10px] text-[#0A829E] dark:text-slate-400 mt-0.5">${escapeHtml(file.folderName)}</div>` : ''}
        </div>
        ${isSample ? `<span class="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[9px] font-extrabold uppercase shrink-0">Gratis</span>` : ''}
        ${isLocked && !compact ? `<span class="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[9px] font-bold uppercase shrink-0">Pembeli</span>` : ''}
        ${isFav && !isLocked ? `<span class="text-[#FFBA49] text-sm shrink-0">★</span>` : ''}
      </button>
    `;
  }

  function renderExplorerDynamic() {
    const container = $('explorerDynamicContent');
    if (!container || !state.catalog) return;

    const q = state.searchQuery.trim();
    const hasFilter = state.filterMode !== 'all';

    // Mode 1: Search or Filter active -> show unified matching file list
    if (q || hasFilter) {
      const results = getFilteredFiles();
      container.innerHTML = `
        <div class="flex items-center justify-between">
          <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Hasil (${results.length} Dokumen)
          </h3>
          ${q ? `<button type="button" onclick="onSearchInput('')" class="text-xs font-bold text-blue-600 dark:text-blue-400">Reset Cari</button>` : ''}
        </div>
        ${results.length === 0
          ? `<div class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-400">Tidak ditemukan dokumen yang sesuai.</div>`
          : `<div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">${results.map((f) => renderFileRow(f, false)).join('')}</div>`
        }
      `;
      animateExplorerCards();
      return;
    }

    // Mode 2: Inside specific folder (Mobile drill-down or folder click)
    if (state.activeFolderId) {
      const folder = (state.catalog.isi || []).find((fld) => fld.id === state.activeFolderId);
      if (folder) {
        const files = state.flatFiles.filter((f) => f.folderId === folder.id).slice().sort((a, b) => Number(b.isSample) - Number(a.isSample));
        const sampleInside = files.filter((f) => f.isSample).length;
        container.innerHTML = `
          <div class="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 sticky top-2 z-10 shadow-sm">
            <button type="button" onclick="selectFolder(null)" class="inline-flex items-center gap-1.5 text-xs font-extrabold text-blue-600 dark:text-blue-400">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7"></path></svg>
              Semua Folder
            </button>
            <div class="text-right min-w-0">
              <div class="text-xs font-extrabold text-slate-900 dark:text-white truncate">${escapeHtml(folder.nama)}</div>
              <div class="text-[10px] text-slate-500">${files.length} E-Book PDF${state.isDemoPreview ? ` · ${sampleInside} Sampel Gratis` : ''}</div>
            </div>
          </div>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            ${files.map((f) => renderFileRow(f, false)).join('')}
          </div>
        `;
        animateExplorerCards();
        return;
      }
    }

    // Mode 3: Default Folder Grid (6 Main CPNS Folders)
    const folders = state.catalog.isi || [];
    container.innerHTML = `
      <div class="flex items-center justify-between">
        <h3 class="font-sans text-[11px] font-bold uppercase tracking-[0.14em] text-[#0A829E] dark:text-slate-400">Koleksi Folder Modul (06)</h3>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        ${folders.map((folder, idx) => {
          const files = state.flatFiles.filter((f) => f.folderId === folder.id);
          const done = files.filter((f) => state.readMap[f.id]).length;
          const samplesCount = files.filter((f) => f.isSample).length;
          const pct = files.length ? Math.round((done / files.length) * 100) : 0;
          const num = String(idx + 1).padStart(2, '0');

          return `
            <button type="button" onclick="selectFolder('${folder.id}')" class="anim-card text-left bg-white dark:bg-slate-900 p-5 rounded-xl border border-[#CFE3F3] dark:border-slate-800 hover:border-[#1454E9] dark:hover:border-blue-500 transition-colors group shadow-xs">
              <div class="flex items-center justify-between gap-2 pb-3 border-b border-[#F0F7FC] dark:border-slate-800 mb-3.5">
                <span class="font-sans text-[11px] font-bold text-[#0A829E] dark:text-slate-400">${num} · MODUL</span>
                <div class="flex items-center gap-1.5">
                  ${state.isDemoPreview && samplesCount > 0 ? `<span class="font-sans text-[10px] font-extrabold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">${samplesCount} Gratis</span>` : ''}
                  <span class="font-sans text-[11px] font-extrabold px-2 py-0.5 rounded bg-[#FFBA49]/30 text-[#142B50] dark:bg-slate-800 dark:text-slate-300">
                    ${files.length} PDF
                  </span>
                </div>
              </div>
              <h4 class="text-base font-extrabold text-[#142B50] dark:text-white group-hover:text-[#1454E9] dark:group-hover:text-blue-400 transition-colors">
                ${escapeHtml(folder.nama)}
              </h4>
              ${state.isDemoPreview
                ? `<div class="mt-4 text-[11px] font-semibold text-[#0A829E] dark:text-blue-400">Klik untuk lihat daftar isi &amp; baca sampel →</div>`
                : `
                  <div class="mt-4 flex items-center justify-between font-sans text-[11px] font-semibold text-[#142B50]/70 dark:text-slate-400 mb-1.5">
                    <span>${done}/${files.length} selesai</span>
                    <span>${pct}%</span>
                  </div>
                  <div class="w-full h-1.5 rounded-full bg-[#F0F7FC] dark:bg-slate-800 overflow-hidden">
                    <div class="h-full bg-[#0A829E] dark:bg-blue-500 rounded-full transition-all duration-300" style="width: ${pct}%"></div>
                  </div>
                `
              }
            </button>
          `;
        }).join('')}
      </div>
    `;
    animateExplorerCards();
  }

  window.selectFolder = function (folderId) {
    state.activeFolderId = folderId;
    if (folderId) {
      state.expandedFolders[folderId] = true;
      renderSidebarTree();
    }
    renderDemoSamples();
    renderRecent();
    renderExplorerDynamic();
    scrollToTopSmooth();
  };

  // =======================================================================
  // PROTECTED PREVIEW READER
  // =======================================================================
  window.openFile = function (fileId) {
    const file = state.flatFiles.find((f) => f.id === fileId);
    if (!file) return;

    if (file.locked || (state.isDemoPreview && !file.isSample)) {
      openUpgradeModal(file.id);
      return;
    }

    state.activeFileId = file.id;
    state.expandedFolders[file.folderId] = true;

    // Update recent list
    state.recentIds = [file.id, ...state.recentIds.filter((id) => id !== file.id)].slice(0, 6);
    saveUserProgress();

    // Update Reader Header
    $('readerFolderLabel').textContent = file.folderName;
    $('readerTitle').textContent = cleanTitle(file.nama);

    // Show Reader, hide Explorer on desktop
    $('explorerContainer').classList.add('hidden');
    const readerEl = $('readerContainer');
    readerEl.classList.remove('hidden');
    if (!isDesktopLayout() && anim.windowLenis) {
      anim.windowLenis.stop();
    }
    if (hasGsap()) {
      window.gsap.fromTo(
        readerEl,
        { opacity: 0, y: 12 },
        { opacity: 1, y: 0, duration: 0.28, ease: 'power2.out', clearProps: 'transform' }
      );
    }

    // Load Drive preview URL
    const loader = $('iframeLoader');
    const frame = $('pdfFrame');
    loader.classList.remove('hidden');
    let settled = false;
    const safetyTimer = setTimeout(() => {
      if (!settled) loader.classList.add('hidden');
    }, 6000);
    frame.onload = () => {
      settled = true;
      clearTimeout(safetyTimer);
      loader.classList.add('hidden');
    };
    frame.src = `https://drive.google.com/file/d/${encodeURIComponent(file.id)}/preview`;

    updateReaderButtons();
    renderSidebarTree();
  };

  window.closeReader = function () {
    state.activeFileId = null;
    $('pdfFrame').src = 'about:blank';
    $('readerContainer').classList.add('hidden');
    $('explorerContainer').classList.remove('hidden');
    if (anim.windowLenis) anim.windowLenis.start();
    syncExplorerLenis();
    renderAllPortal();
  };

  window.reloadPreview = function () {
    if (!state.activeFileId) return;
    const loader = $('iframeLoader');
    const frame = $('pdfFrame');
    loader.classList.remove('hidden');
    frame.src = `https://drive.google.com/file/d/${encodeURIComponent(state.activeFileId)}/preview`;
  };

  window.toggleDesktopSidebar = function () {
    const sb = $('desktopSidebar');
    if (!sb) return;
    state.sidebarCollapsed = !state.sidebarCollapsed;
    sb.classList.add('hidden');
    sb.classList.toggle('lg:flex', !state.sidebarCollapsed);
  };

  function updateReaderButtons() {
    const file = state.flatFiles.find((f) => f.id === state.activeFileId);
    if (!file) return;

    if (state.isDemoPreview) {
      const samples = state.flatFiles.filter((f) => f.isSample);
      const sIdx = samples.findIndex((f) => f.id === file.id);
      $('btnPrevFile').disabled = sIdx <= 0;
      $('btnNextFile').disabled = sIdx === -1 || sIdx >= samples.length - 1;
    } else {
      const idx = file.globalIndex;
      $('btnPrevFile').disabled = idx <= 0;
      $('btnNextFile').disabled = idx >= state.flatFiles.length - 1;
    }

    const isRead = Boolean(state.readMap[file.id]);
    $('readBtnText').textContent = isRead ? 'Sudah Dibaca ✓' : 'Tandai Selesai';
    $('btnToggleRead').className = isRead
      ? 'px-2.5 py-2 rounded-xl text-xs font-bold border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hidden sm:inline-flex items-center gap-1'
      : 'px-2.5 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 hidden sm:inline-flex items-center gap-1';

    $('mobileReadBtn').textContent = isRead ? 'Sudah Dibaca ✓' : 'Tandai Selesai';

    const isFav = Boolean(state.favMap[file.id]);
    const favIcon = $('favIcon');
    if (isFav) {
      favIcon.setAttribute('fill', 'currentColor');
      favIcon.classList.remove('text-slate-400');
      favIcon.classList.add('text-amber-400');
    } else {
      favIcon.setAttribute('fill', 'none');
      favIcon.classList.add('text-slate-400');
      favIcon.classList.remove('text-amber-400');
    }
  }

  window.navigateFile = function (delta) {
    const cur = state.flatFiles.find((f) => f.id === state.activeFileId);
    if (!cur) return;
    if (state.isDemoPreview) {
      const samples = state.flatFiles.filter((f) => f.isSample);
      const sIdx = samples.findIndex((f) => f.id === cur.id);
      const nextSample = samples[sIdx + delta];
      if (nextSample) openFile(nextSample.id);
      return;
    }
    const next = state.flatFiles[cur.globalIndex + delta];
    if (next) openFile(next.id);
  };

  window.toggleCurrentRead = function () {
    if (!state.activeFileId) return;
    if (state.readMap[state.activeFileId]) delete state.readMap[state.activeFileId];
    else state.readMap[state.activeFileId] = true;
    saveUserProgress();
    updateReaderButtons();
    renderProgress();
    renderSidebarTree();
  };

  window.toggleCurrentFav = function () {
    if (!state.activeFileId) return;
    if (state.favMap[state.activeFileId]) delete state.favMap[state.activeFileId];
    else state.favMap[state.activeFileId] = true;
    saveUserProgress();
    updateReaderButtons();
    renderSidebarTree();
  };

  // =======================================================================
  // BOOTSTRAP ON PAGE LOAD
  // =======================================================================
  document.addEventListener('DOMContentLoaded', async () => {
    applyTheme(localStorage.getItem(STORAGE_THEME) || 'light');
    installProtections();
    initMotionFoundation();
    animateLoginEntrance();

    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'admin') {
      const savedAdminKey = sessionStorage.getItem(STORAGE_ADMIN_KEY);
      if (savedAdminKey) {
        const res = await callApi('adminLogin', { kunciAdmin: savedAdminKey }).catch(() => null);
        if (res && res.status === 'SUCCESS') {
          state.adminKey = savedAdminKey;
          state.adminList = res.list || [];
          state.adminStats = res.stats || {};
          if (res.catalog) indexCatalog(res.catalog);
          switchToAdminView();
          return;
        }
      }
      openAdminGate();
      return;
    }

    if (params.get('preview') === '1' || params.get('mode') === 'preview' || params.get('mode') === 'demo') {
      await window.enterDemoPreview();
      return;
    }

    // Auto-restore buyer session & silently re-verify against server
    const savedEmail = localStorage.getItem(STORAGE_USER_EMAIL);
    if (savedEmail) {
      $('userEmailInput').value = savedEmail;
      try {
        const res = await callApi('verifyEmail', { email: savedEmail });
        if (res.status === 'SUCCESS' && res.catalog) {
          enterPortal(res.user || { email: savedEmail }, res.catalog, false);
          return;
        }
        localStorage.removeItem(STORAGE_USER_EMAIL);
      } catch (_) {}
    }
  });
})();
