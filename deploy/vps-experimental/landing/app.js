/* GO PoS Promotional Landing Page — Interactive Behaviors */
(function () {
  'use strict';

  const formatRupiah = (amount) => {
    const safe = Math.max(0, Math.round(Number(amount) || 0));
    return 'Rp ' + safe.toLocaleString('id-ID');
  };

  /* 1. Mobile Navigation Drawer */
  const header = document.getElementById('site-header');
  const menuBtn = document.getElementById('mobile-menu-btn');
  if (header && menuBtn) {
    menuBtn.addEventListener('click', () => {
      const open = header.classList.toggle('menu-open');
      menuBtn.setAttribute('aria-expanded', String(open));
    });
    header.querySelectorAll('.nav-links a').forEach((link) => {
      link.addEventListener('click', () => {
        header.classList.remove('menu-open');
        menuBtn.setAttribute('aria-expanded', 'false');
      });
    });
  }

  /* 2. Interactive QRIS Dinamis (0% Surcharge) Simulator */
  const simInput = document.getElementById('qris-sim-input');
  const simBaseEl = document.getElementById('qris-sim-base');
  const simDiscountEl = document.getElementById('qris-sim-discount');
  const simFinalEl = document.getElementById('qris-sim-final');
  const simStatusEl = document.getElementById('qris-sim-status');
  const presetBtns = document.querySelectorAll('.preset-btn');

  const computeUniqueDiscount = (base) => {
    if (base < 1000) return 0;
    // Deterministic unique 2-digit discount (Rp 11 – Rp 97) simulating GO PoS anti-collision pool
    const hash = ((base * 37) % 87) + 11;
    return Math.min(hash, Math.floor(base * 0.05));
  };

  const updateSimulator = (rawValue) => {
    const digits = String(rawValue || '').replace(/[^\d]/g, '');
    const base = Math.min(Math.max(parseInt(digits, 10) || 0, 0), 10000000);
    const discount = computeUniqueDiscount(base);
    const finalAmount = Math.max(0, base - discount);

    if (simBaseEl) simBaseEl.textContent = formatRupiah(base);
    if (simDiscountEl) simDiscountEl.textContent = discount > 0 ? '-' + formatRupiah(discount) : 'Rp 0';
    if (simFinalEl) simFinalEl.textContent = formatRupiah(finalAmount);
    if (simStatusEl) {
      if (base < 1000) {
        simStatusEl.textContent = 'Masukkan minimal Rp 1.000 untuk melihat simulasi QRIS Dinamis otomatis.';
      } else {
        simStatusEl.textContent =
          'QRIS Dinamis terkunci di ' +
          formatRupiah(finalAmount) +
          ' (0% biaya tambahan). Saat notifikasi dana masuk ' +
          formatRupiah(finalAmount) +
          ' diterima, kasir otomatis menandai LUNAS.';
      }
    }
  };

  if (simInput) {
    simInput.addEventListener('input', (e) => updateSimulator(e.target.value));
    presetBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-amount') || '52000';
        simInput.value = val;
        updateSimulator(val);
      });
    });
    updateSimulator(simInput.value);
  }

  /* 3. Pricing Billing Cycle Switch (Bulanan Rp 30rb vs Tahunan Rp 300rb) */
  const billingBtns = document.querySelectorAll('[data-billing]');
  const proStrikeEl = document.getElementById('pro-price-strike');
  const proMainEl = document.getElementById('pro-price-main');
  const proPeriodEl = document.getElementById('pro-price-period');
  const proNoteEl = document.getElementById('pro-price-note');

  billingBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      billingBtns.forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');

      const cycle = btn.getAttribute('data-billing');
      if (cycle === 'yearly') {
        if (proStrikeEl) proStrikeEl.textContent = 'Harga normal Rp 900.000/tahun';
        if (proMainEl) proMainEl.textContent = 'Rp 300.000';
        if (proPeriodEl) proPeriodEl.textContent = '/tahun';
        if (proNoteEl) proNoteEl.textContent = 'Hemat Rp 60.000 — setara Rp 25.000/bulan (Gratis 2 bulan)';
      } else {
        if (proStrikeEl) proStrikeEl.textContent = 'Harga normal Rp 75.000/bulan';
        if (proMainEl) proMainEl.textContent = 'Rp 30.000';
        if (proPeriodEl) proPeriodEl.textContent = '/bulan';
        if (proNoteEl) proNoteEl.textContent = 'Promo Launching Hemat 60% — cuma Rp 1.000/hari!';
      }
    });
  });

  /* 4. FAQ Accordion */
  document.querySelectorAll('.faq-trigger').forEach((trigger) => {
    trigger.addEventListener('click', () => {
      const item = trigger.closest('.faq-item');
      if (!item) return;
      const isOpen = item.classList.contains('open');
      document.querySelectorAll('.faq-item.open').forEach((openItem) => {
        openItem.classList.remove('open');
        const btn = openItem.querySelector('.faq-trigger');
        if (btn) btn.setAttribute('aria-expanded', 'false');
      });
      if (!isOpen) {
        item.classList.add('open');
        trigger.setAttribute('aria-expanded', 'true');
      }
    });
  });

  /* 5. Copy Promo Text / Share Helper */
  const toastEl = document.getElementById('toast-notify');
  let toastTimer = null;
  const showToast = (msg) => {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2800);
  };

  const copyPromoBtn = document.getElementById('copy-promo-btn');
  if (copyPromoBtn) {
    copyPromoBtn.addEventListener('click', async () => {
      const promoCopy =
        '🔥 PROMO LAUNCHING GO PoS — Aplikasi Kasir Pintar UMKM cuma Rp 30.000/bulan (Rp 1.000/hari)!\n' +
        '✅ Tetap lancar saat offline\n' +
        '✅ QRIS Dinamis 0% biaya tambahan + verifikasi otomatis\n' +
        '✅ Harga grosir bertingkat, stok anti-bocor, & cetak struk thermal Bluetooth\n' +
        '📲 Info & Unduh Aplikasi: ' +
        window.location.href;
      try {
        await navigator.clipboard.writeText(promoCopy);
        showToast('Teks & link promosi berhasil disalin! Siap ditempel ke WhatsApp/IG.');
      } catch (_err) {
        showToast('Salin link halaman ini dari address bar untuk dibagikan.');
      }
    });
  }

  /* 6. Subtle Scroll Reveal */
  const reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && reveals.length > 0) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );
    reveals.forEach((el) => observer.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('visible'));
  }
})();
