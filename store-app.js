// =========================================================================
// store-app.js — Etalase Belanja Card Modern Diginus Store
// =========================================================================

(function () {
  'use strict';

  const GAS_URL = 'https://script.google.com/macros/s/AKfycbwquRuvUVaQx6BEGkmKRo-gDmB55pWV7HWc4xVl83by5kn_h9JeYj1jvan0aQssjDmR/exec';

  let statePesanan = [];
  let daftarProduk = [];   // [{ nama, harga }]
  let keranjang = [];      // [{ produk, harga, qty }]
  let searchQuery = '';
  let sortMode = 'default'; // default | cheapest | selected
  let lockedRefCode = '';
  let lenis = null;
  let productTriggers = [];

  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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

  function formatRupiah(angka) {
    return 'Rp ' + Number(angka || 0).toLocaleString('id-ID');
  }

  // =======================================================================
  // GAS API HELPER (tetap pakai text/plain agar bebas CORS preflight)
  // =======================================================================
  function callGAS(action, payload) {
    return fetch(GAS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, payload: payload })
    }).then((res) => res.json());
  }

  // =======================================================================
  // GSAP + SCROLLTRIGGER + LENIS
  // =======================================================================
  function hasGsap() {
    return typeof window.gsap !== 'undefined' && !reducedMotion;
  }

  function initMotion() {
    if (typeof window.gsap !== 'undefined' && typeof window.ScrollTrigger !== 'undefined') {
      window.gsap.registerPlugin(window.ScrollTrigger);
    }

    if (typeof window.Lenis !== 'undefined' && !reducedMotion) {
      lenis = new window.Lenis({
        duration: 1.05,
        easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        smoothWheel: true,
        touchMultiplier: 1.4
      });

      if (typeof window.ScrollTrigger !== 'undefined') {
        lenis.on('scroll', window.ScrollTrigger.update);
      }

      if (typeof window.gsap !== 'undefined') {
        window.gsap.ticker.add((time) => lenis.raf(time * 1000));
        window.gsap.ticker.lagSmoothing(0);
      } else {
        const loop = (t) => {
          lenis.raf(t);
          requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      }
    }

    if (hasGsap() && $('heroBanner')) {
      window.gsap.fromTo(
        '#heroBanner',
        { y: 20, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.65, ease: 'power3.out', clearProps: 'transform' }
      );
    }
  }

  function animateProductCards() {
    productTriggers.forEach((t) => t && t.kill && t.kill());
    productTriggers = [];

    const cards = document.querySelectorAll('#productGrid .product-card');
    if (!cards.length || !hasGsap() || typeof window.ScrollTrigger === 'undefined') return;

    window.gsap.set(cards, { opacity: 0, y: 18 });
    const created = window.ScrollTrigger.batch(cards, {
      start: 'top 93%',
      once: true,
      onEnter: (batch) => {
        window.gsap.to(batch, {
          opacity: 1,
          y: 0,
          duration: 0.42,
          stagger: 0.04,
          ease: 'power2.out',
          overwrite: true,
          clearProps: 'transform'
        });
      }
    });
    if (Array.isArray(created)) productTriggers.push(...created);
    window.ScrollTrigger.refresh();
  }

  window.scrollToCheckout = function () {
    const target = $('checkoutSection');
    if (!target) return;
    if (lenis) {
      lenis.scrollTo(target, { offset: -76 });
    } else {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // =======================================================================
  // TABS & MODALS
  // =======================================================================
  window.switchTab = function (tabName) {
    $('tab-pesanan').classList.remove('tab-active');
    $('tab-klaim').classList.remove('tab-active');

    const btnPesanan = $('tab-pesanan-btn');
    const btnKlaim = $('tab-klaim-btn');
    const baseInactive = 'px-3.5 sm:px-4 py-1.5 text-xs font-semibold rounded-md text-[#CFE3F3] hover:text-white transition-all';
    const baseActive = 'px-3.5 sm:px-4 py-1.5 text-xs font-bold rounded-md bg-white text-[#142B50] shadow-xs transition-all';

    btnPesanan.className = tabName === 'pesanan' ? baseActive : baseInactive;
    btnKlaim.className = tabName === 'klaim' ? baseActive : baseInactive;

    $('tab-' + tabName).classList.add('tab-active');
    updateMobileBarVisibility();

    if (tabName === 'pesanan' && typeof window.ScrollTrigger !== 'undefined') {
      setTimeout(() => window.ScrollTrigger.refresh(), 60);
    }
  };

  window.showModal = function (status, message) {
    const modalOverlay = $('modalOverlay');
    const modalTitle = $('modalTitle');
    const modalMessage = $('modalMessage');
    const modalIcon = $('modalIcon');

    if (status === 'SUCCESS') {
      modalIcon.className = 'mx-auto flex items-center justify-center h-20 w-20 rounded-full mb-5 bg-emerald-100 text-emerald-600';
      modalIcon.innerHTML = '<svg class="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7"></path></svg>';
      modalTitle.innerText = 'Pesanan Berhasil!';
    } else {
      modalIcon.className = 'mx-auto flex items-center justify-center h-20 w-20 rounded-full mb-5 bg-red-100 text-red-500';
      modalIcon.innerHTML = '<svg class="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M6 18L18 6M6 6l12 12"></path></svg>';
      modalTitle.innerText = 'Oops, Periksa Kembali';
    }
    modalMessage.innerText = message;
    modalOverlay.classList.add('modal-enter');
    if (lenis) lenis.stop();
  };

  window.closeModal = function () {
    $('modalOverlay').classList.remove('modal-enter');
    if (lenis) lenis.start();
  };

  window.openQrisZoom = function () {
    $('qrisZoomModal').classList.remove('hidden');
    if (lenis) lenis.stop();
  };

  window.closeQrisZoom = function () {
    $('qrisZoomModal').classList.add('hidden');
    if (lenis) lenis.start();
  };

  // =======================================================================
  // PRODUCT CATALOG CARDS
  // =======================================================================
  function getProductMeta(nama) {
    const low = String(nama || '').toLowerCase();
    if (low.includes('cpns') || low.includes('asn') || low.includes('ebook') || low.includes('modul')) {
      return { tag: 'E-Book & Belajar', color: 'bg-blue-50 text-blue-700 border-blue-200/70' };
    }
    if (low.includes('canva') || low.includes('capcut') || low.includes('adobe') || low.includes('figma')) {
      return { tag: 'Desain & Kreatif', color: 'bg-indigo-50 text-indigo-700 border-indigo-200/70' };
    }
    if (low.includes('gpt') || low.includes('ai') || low.includes('gemini') || low.includes('claude')) {
      return { tag: 'AI Productivity', color: 'bg-emerald-50 text-emerald-700 border-emerald-200/70' };
    }
    if (low.includes('netflix') || low.includes('spotify') || low.includes('youtube') || low.includes('viu') || low.includes('disney')) {
      return { tag: 'Hiburan Premium', color: 'bg-rose-50 text-rose-700 border-rose-200/70' };
    }
    return { tag: 'Layanan Digital', color: 'bg-slate-100 text-slate-700 border-slate-200/70' };
  }

  function getQtyInCart(namaProduk) {
    const found = keranjang.find((item) => item.produk === namaProduk);
    return found ? found.qty : 0;
  }

  window.filterProduk = function (val) {
    searchQuery = (val || '').trim().toLowerCase();
    renderProductCards(true);
  };

  window.setSortMode = function (mode) {
    sortMode = mode;
    document.querySelectorAll('.sort-chip').forEach((btn) => {
      const active = btn.dataset.sort === mode;
      btn.className = active
        ? 'sort-chip px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#142B50] text-white whitespace-nowrap'
        : 'sort-chip px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#CFE3F3] text-[#142B50] hover:border-[#1454E9] whitespace-nowrap';
    });
    renderProductCards(true);
  };

  function renderProductCards(withScrollAnim) {
    const grid = $('productGrid');
    if (!grid) return;

    let list = daftarProduk.slice();

    if (searchQuery) {
      list = list.filter((p) => String(p.nama || '').toLowerCase().includes(searchQuery));
    }

    if (sortMode === 'bestseller') {
      list.sort((a, b) => Number(b.terjual || 0) - Number(a.terjual || 0));
    } else if (sortMode === 'cheapest') {
      list.sort((a, b) => Number(a.harga || 0) - Number(b.harga || 0));
    } else if (sortMode === 'selected') {
      list = list.filter((p) => getQtyInCart(p.nama) > 0);
    }

    if (list.length === 0) {
      grid.innerHTML = `
        <div class="sm:col-span-2 bg-white rounded-xl border border-[#CFE3F3] p-8 text-center space-y-2">
          <div class="text-sm font-bold text-[#142B50]">Layanan tidak ditemukan</div>
          <p class="text-xs text-[#0A829E]">Coba kata kunci lain atau tampilkan semua paket.</p>
          <button type="button" onclick="resetCatalogFilter()" class="mt-2 px-4 py-2 rounded-lg bg-[#0A829E] hover:bg-[#1454E9] text-white text-xs font-bold">Tampilkan Semua</button>
        </div>
      `;
      return;
    }

    grid.innerHTML = list.map((p, idx) => {
      const qty = getQtyInCart(p.nama);
      const isSelected = qty > 0;
      const meta = getProductMeta(p.nama);
      const encodedName = encodeURIComponent(p.nama);
      const catalogNo = String(idx + 1).padStart(2, '0');
      const terjual = 500 + Number(p.terjual || 0);
      const isCpnsProduct = String(p.nama || '').toLowerCase().includes('cpns');

      return `
        <article class="product-card bg-white rounded-xl border ${isSelected ? 'border-[#1454E9] ring-2 ring-[#1454E9]/20 shadow-sm' : 'border-[#CFE3F3] hover:border-[#1454E9]'} p-5 flex flex-col justify-between gap-5 transition-all">
          <div class="space-y-3">
            <div class="flex items-center justify-between gap-2 border-b border-[#F0F7FC] pb-2.5">
              <span class="font-sans text-[10px] font-bold uppercase tracking-[0.12em] text-[#0A829E]">
                ${catalogNo} · ${escapeHtml(meta.tag)}
              </span>
              ${isSelected
                ? `<span class="font-sans text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#1454E9] text-white">Dipilih (${qty})</span>`
                : `<span class="font-sans text-[11px] font-semibold text-[#142B50]/70 tabular-nums">${terjual.toLocaleString('id-ID')} terjual</span>`
              }
            </div>

            <h3 class="text-[15px] font-extrabold text-[#142B50] leading-snug tracking-tight">
              ${escapeHtml(p.nama)}
            </h3>
          </div>

          <div class="space-y-3 pt-1">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="font-sans text-[10px] font-bold uppercase tracking-wider text-[#0A829E]">Harga</span>
                ${isSelected ? `<span class="text-[11px] text-[#142B50]/70 tabular-nums">· ${terjual.toLocaleString('id-ID')} terjual</span>` : ''}
              </div>
              <span class="font-sans tabular-nums text-sm font-extrabold px-2.5 py-1 rounded-md bg-[#FFBA49]/25 text-[#142B50] border border-[#FFBA49]/60">${formatRupiah(p.harga)}</span>
            </div>

            ${isSelected ? `
              <div class="flex items-center justify-between gap-2 bg-[#F0F7FC] border border-[#1454E9] rounded-lg p-1">
                <button type="button" onclick="ubahQtyProduk(decodeURIComponent('${encodedName}'), -1)" class="w-8 h-8 rounded bg-white hover:bg-[#CFE3F3] text-[#142B50] font-bold text-sm border border-[#CFE3F3] transition-colors flex items-center justify-center">−</button>
                <span class="font-sans tabular-nums text-xs font-extrabold text-[#142B50]">${qty}x</span>
                <button type="button" onclick="ubahQtyProduk(decodeURIComponent('${encodedName}'), 1)" class="w-8 h-8 rounded bg-[#0A829E] hover:bg-[#1454E9] text-white font-bold text-sm transition-colors flex items-center justify-center">+</button>
              </div>
            ` : `
              <button type="button" onclick="ubahQtyProduk(decodeURIComponent('${encodedName}'), 1)" class="w-full py-2.5 px-4 rounded-lg bg-[#0A829E] hover:bg-[#1454E9] text-white font-bold text-xs transition-colors flex items-center justify-center gap-1.5">
                <span>Pilih Paket</span>
              </button>
            `}
            ${isCpnsProduct ? `
              <a href="cpns.html?preview=1" target="_blank" rel="noopener" class="w-full py-2 px-3 rounded-lg bg-[#F0F7FC] hover:bg-[#CFE3F3] border border-[#CFE3F3] text-[#1454E9] font-bold text-[11px] transition-colors flex items-center justify-center gap-1.5">
                <span>Coba Preview 6 Sampel Gratis</span>
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path></svg>
              </a>
            ` : ''}
          </div>
        </article>
      `;
    }).join('');

    if (withScrollAnim) animateProductCards();
  }

  window.resetCatalogFilter = function () {
    searchQuery = '';
    if ($('searchProduk')) $('searchProduk').value = '';
    window.setSortMode('default');
  };

  // =======================================================================
  // CART LOGIC
  // =======================================================================
  window.ubahQtyProduk = function (namaProduk, delta) {
    const produkInfo = daftarProduk.find((p) => p.nama === namaProduk);
    if (!produkInfo) return;

    const idx = keranjang.findIndex((item) => item.produk === namaProduk);
    if (idx === -1 && delta > 0) {
      keranjang.push({ produk: namaProduk, harga: produkInfo.harga, qty: delta });
    } else if (idx !== -1) {
      keranjang[idx].qty += delta;
      if (keranjang[idx].qty <= 0) {
        keranjang.splice(idx, 1);
      }
    }

    renderKeranjang();
    renderProductCards(false);

    if (hasGsap() && $('headerCartBtn')) {
      window.gsap.fromTo(
        '#headerCartBtn',
        { scale: 0.92 },
        { scale: 1, duration: 0.3, ease: 'back.out(2)', clearProps: 'transform' }
      );
    }
  };

  window.hapusDariKeranjang = function (index) {
    keranjang.splice(index, 1);
    renderKeranjang();
    renderProductCards(false);
  };

  function updateMobileBarVisibility() {
    const bar = $('mobileCheckoutBar');
    if (!bar) return;
    const isPesananTab = $('tab-pesanan').classList.contains('tab-active');
    if (isPesananTab && keranjang.length > 0) {
      bar.classList.remove('hidden');
    } else {
      bar.classList.add('hidden');
    }
  }

  function renderKeranjang() {
    const listEl = $('listKeranjang');
    const msgEl = $('msgKeranjang');
    const totalEl = $('teksTotalBayar');
    const headerCount = $('headerCartCount');
    const badgeEl = $('cartItemBadge');
    const qrisHint = $('qrisTotalHint');
    const qrisZoomTotal = $('qrisZoomTotal');
    const mobileCount = $('mobileBarCount');
    const mobileTotal = $('mobileBarTotal');

    const totalItems = keranjang.reduce((sum, item) => sum + item.qty, 0);
    const totalHarga = keranjang.reduce((sum, item) => sum + (item.harga * item.qty), 0);
    const totalStr = formatRupiah(totalHarga);

    if (headerCount) headerCount.textContent = `${totalItems}`;
    if (badgeEl) badgeEl.textContent = `${totalItems} item`;
    if (totalEl) totalEl.textContent = totalStr;
    if (qrisHint) qrisHint.textContent = totalStr;
    if (qrisZoomTotal) qrisZoomTotal.textContent = totalStr;
    if (mobileCount) mobileCount.textContent = `${totalItems} paket`;
    if (mobileTotal) mobileTotal.textContent = totalStr;

    updateMobileBarVisibility();

    if (keranjang.length === 0) {
      listEl.innerHTML = '';
      msgEl.classList.remove('hidden');
      return;
    }

    msgEl.classList.add('hidden');
    listEl.innerHTML = keranjang.map((item, index) => {
      const subtotal = item.harga * item.qty;
      const encodedName = encodeURIComponent(item.produk);
      return `
        <div class="flex items-center justify-between gap-2.5 bg-[#F0F7FC] border border-[#CFE3F3] rounded-lg px-3 py-2.5">
          <div class="min-w-0 flex-1">
            <div class="text-xs font-bold text-[#142B50] truncate">${escapeHtml(item.produk)}</div>
            <div class="font-sans text-[11px] text-[#0A829E] font-medium tabular-nums">${item.qty} × ${formatRupiah(item.harga)}</div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <div class="flex items-center gap-1 bg-white border border-[#CFE3F3] rounded px-1 py-0.5">
              <button type="button" onclick="ubahQtyProduk(decodeURIComponent('${encodedName}'), -1)" class="w-5 h-5 text-xs font-bold text-[#142B50] hover:text-[#1454E9]">−</button>
              <span class="font-sans text-xs font-bold px-1 tabular-nums text-[#142B50]">${item.qty}</span>
              <button type="button" onclick="ubahQtyProduk(decodeURIComponent('${encodedName}'), 1)" class="w-5 h-5 text-xs font-bold text-[#0A829E] hover:text-[#1454E9]">+</button>
            </div>
            <span class="font-sans tabular-nums text-xs font-extrabold text-[#142B50] min-w-[70px] text-right">${formatRupiah(subtotal)}</span>
            <button type="button" onclick="hapusDariKeranjang(${index})" class="text-slate-400 hover:text-red-600 p-1" title="Hapus">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  // =======================================================================
  // FILE UPLOAD PREVIEW
  // =======================================================================
  window.previewSelectedFile = function (input) {
    const file = input && input.files && input.files[0];
    const label = $('uploadLabelText');
    const sub = $('uploadSubText');
    const thumb = $('filePreviewThumb');

    if (!file) {
      label.textContent = 'Pilih Gambar / PDF Bukti Transfer';
      sub.textContent = 'Format: JPG, PNG, atau PDF';
      thumb.classList.add('hidden');
      thumb.src = '';
      return;
    }

    label.textContent = file.name;
    sub.textContent = (file.size / 1024).toFixed(0) + ' KB • Siap dikirim';

    if (file.type && file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        thumb.src = ev.target.result;
        thumb.classList.remove('hidden');
      };
      reader.readAsDataURL(file);
    } else {
      thumb.classList.add('hidden');
      thumb.src = '';
    }
  };

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (ev) => resolve({
        base64: ev.target.result.split(',')[1],
        type: file.type || 'application/octet-stream',
        name: file.name || 'bukti'
      });
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function prepareProofFile(file) {
    const isCompressibleImage = file && /^image\/(jpeg|jpg|png|webp)$/i.test(file.type);
    if (!isCompressibleImage || file.size <= 250 * 1024) {
      return readFileAsBase64(file);
    }

    return new Promise((resolve) => {
      const img = new Image();
      const objUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        try {
          const maxDim = 1280;
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          const compressedBase64 = dataUrl.split(',')[1];
          const outName = (file.name || 'bukti').replace(/\.[^.]+$/, '') + '.jpg';
          resolve({ base64: compressedBase64, type: 'image/jpeg', name: outName });
        } catch (_) {
          readFileAsBase64(file).then(resolve);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        readFileAsBase64(file).then(resolve);
      };
      img.src = objUrl;
    });
  }

  function triggerBackgroundOrderNotif(idPesanan) {
    if (!idPesanan) return;
    try {
      fetch(GAS_URL, {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'prosesNotifOrder',
          payload: { idPesanan: idPesanan }
        })
      }).catch(() => {});
    } catch (_) {}
  }

  // =======================================================================
  // SUBMIT PESANAN BARU
  // =======================================================================
  window.submitPesanan = async function (e) {
    e.preventDefault();

    if (keranjang.length === 0) {
      showModal('ERROR', 'Keranjang masih kosong. Silakan pilih minimal 1 paket layanan terlebih dahulu.');
      const grid = $('productGrid');
      if (grid && lenis) lenis.scrollTo(grid, { offset: -90 });
      return;
    }

    const fileInput = $('file');
    const file = fileInput.files[0];
    if (!file) {
      showModal('ERROR', 'Harap upload bukti transfer terlebih dahulu.');
      return;
    }

    const btn = $('btnPesanan');
    const originalHtml = btn.innerHTML;
    btn.innerHTML = '<span class="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span><span>Mengirim Pesanan...</span>';
    btn.disabled = true;
    btn.classList.add('opacity-75', 'cursor-not-allowed');

    try {
      const prepared = await prepareProofFile(file);
      const res = await callGAS('simpanPesanan', {
        namaCustomer: $('nama').value,
        emailCustomer: $('email').value,
        waCustomer: $('wa').value,
        items: keranjang.map((item) => ({ produk: item.produk, qty: item.qty })),
        kodeReseller: $('reseller').value,
        fileData: prepared.base64,
        fileType: prepared.type,
        fileName: prepared.name
      });

      showModal(res.status, res.message);
      if (res.status === 'SUCCESS') {
        if (res.idPesanan) {
          triggerBackgroundOrderNotif(res.idPesanan);
        }
        $('formPesan').reset();
        if (lockedRefCode) $('reseller').value = lockedRefCode;
        keranjang = [];
        renderKeranjang();
        renderProductCards(false);
        previewSelectedFile(null);
      }
    } catch (err) {
      showModal('ERROR', 'Gagal menghubungi server. Cek koneksi internet Anda.');
      console.error(err);
    } finally {
      btn.innerHTML = originalHtml;
      btn.disabled = false;
      btn.classList.remove('opacity-75', 'cursor-not-allowed');
    }
  };

  // =======================================================================
  // KLAIM GARANSI
  // =======================================================================
  window.cariPesananSistem = function () {
    const kunci = $('kunciCari').value;
    if (!kunci) return;

    const btn = $('btnCari');
    const msg = $('msgCari');
    btn.innerText = 'Mencari...';
    btn.disabled = true;
    msg.innerText = 'Mencari data pesanan...';
    msg.className = 'text-xs font-bold text-center text-blue-600';

    callGAS('cariPesananSelesai', kunci).then((res) => {
      if (res.status === 'SUCCESS') {
        statePesanan = res.data;
        const sel = $('pilihPesanan');
        sel.innerHTML = '<option value="">-- Pilih Transaksi yang Bermasalah --</option>';
        statePesanan.forEach((p, index) => {
          sel.innerHTML += '<option value="' + index + '">' + escapeHtml(p.idPesanan) + ' - ' + escapeHtml(p.produk) + '</option>';
        });
        $('formKlaim').classList.remove('hidden');
        msg.innerText = '';
      } else {
        $('formKlaim').classList.add('hidden');
        msg.innerText = res.message;
        msg.className = 'text-xs font-bold text-center text-red-500';
      }
    }).catch((err) => {
      msg.innerText = 'Gagal menghubungi server.';
      msg.className = 'text-xs font-bold text-center text-red-500';
      console.error(err);
    }).finally(() => {
      btn.innerText = 'Cari';
      btn.disabled = false;
    });
  };

  window.submitKlaim = function (e) {
    e.preventDefault();
    const idx = $('pilihPesanan').value;
    if (idx === '') return;

    const dataTerpilih = statePesanan[idx];
    const btn = $('btnKlaim');
    btn.innerText = 'Mengirim Laporan...';
    btn.disabled = true;

    callGAS('ajukanKlaimGaransi', {
      idPesanan: dataTerpilih.idPesanan,
      namaCustomer: dataTerpilih.namaCustomer,
      kodeReseller: dataTerpilih.kodeReseller,
      keluhan: $('keluhan').value
    }).then((res) => {
      showModal(res.status, res.message);
      if (res.status === 'SUCCESS') {
        $('formKlaim').reset();
        $('formKlaim').classList.add('hidden');
        $('kunciCari').value = '';
      }
    }).catch((err) => {
      showModal('ERROR', 'Gagal menghubungi server. Cek koneksi internet Anda.');
      console.error(err);
    }).finally(() => {
      btn.innerText = 'Kirim Laporan Kendala';
      btn.disabled = false;
    });
  };

  // =======================================================================
  // BOOTSTRAP & LOAD PRODUK
  // =======================================================================
  function loadCatalogFromGAS() {
    const grid = $('productGrid');
    callGAS('getDaftarProduk', {}).then((produkList) => {
      daftarProduk = Array.isArray(produkList) ? produkList : [];
      renderProductCards(true);
    }).catch((err) => {
      console.error(err);
      if (grid) {
        grid.innerHTML = `
          <div class="sm:col-span-2 bg-white rounded-2xl border border-red-200 p-6 text-center space-y-3">
            <div class="text-sm font-bold text-red-600">Gagal memuat daftar layanan</div>
            <p class="text-xs text-slate-500">Periksa koneksi internet Anda lalu coba muat ulang.</p>
            <button type="button" onclick="window.location.reload()" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">Muat Ulang Halaman</button>
          </div>
        `;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initMotion();

    const urlParams = new URLSearchParams(window.location.search);
    const resellerCode = urlParams.get('ref') || '';
    const cariParam = urlParams.get('cari') || '';
    const resellerInput = $('reseller');

    if (cariParam) {
      searchQuery = cariParam.trim().toLowerCase();
      if ($('searchProduk')) $('searchProduk').value = cariParam.trim();
    }

    if (resellerCode && resellerInput) {
      lockedRefCode = resellerCode;
      resellerInput.value = resellerCode;
      resellerInput.readOnly = true;
      resellerInput.classList.add('bg-slate-100', 'cursor-not-allowed', 'text-slate-500');

      const refBadge = $('heroRefBadge');
      if (refBadge) {
        refBadge.textContent = 'Partner Resmi: ' + resellerCode;
        refBadge.classList.remove('hidden');
      }
    }

    loadCatalogFromGAS();
  });
})();
