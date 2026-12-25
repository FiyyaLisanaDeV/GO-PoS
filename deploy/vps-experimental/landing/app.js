/* GO PoS Promotional Landing Page — Clean Interactive Behaviors */
(function () {
  'use strict';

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

  /* 2. Pricing Billing Cycle Switch (Bulanan Rp 30rb vs Tahunan Rp 300rb) */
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

  /* 3. FAQ Accordion */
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

  /* 4. Copy Promo Text / Share Helper */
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
        'PROMO LAUNCHING GO PoS — Aplikasi Kasir Pintar UMKM cuma Rp 30.000/bulan (Rp 1.000/hari)!\n' +
        '- Tetap lancar 100% saat offline\n' +
        '- QRIS Dinamis 0% biaya tambahan + verifikasi notifikasi otomatis\n' +
        '- Harga grosir bertingkat, stok anti-bocor, & cetak struk thermal Bluetooth\n' +
        'Info & Unduh Aplikasi: https://fiyya.cloud';
      try {
        await navigator.clipboard.writeText(promoCopy);
        showToast('Teks & link promosi berhasil disalin! Siap dibagikan ke WhatsApp/IG.');
      } catch (_err) {
        showToast('Salin link https://fiyya.cloud dari address bar untuk dibagikan.');
      }
    });
  }

  /* 5. Smooth Scroll Reveal */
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
      { threshold: 0.1 }
    );
    reveals.forEach((el) => observer.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('visible'));
  }

  /* 6. Lightweight APK Download Click Funnel Tracking */
  document.querySelectorAll('a[href$=".apk"]').forEach((link) => {
    link.addEventListener('click', () => {
      try {
        const source = 'fiyya.cloud/' + (link.id || 'download');
        const payload = JSON.stringify({ source, platform: 'android' });
        if (navigator.sendBeacon) {
          navigator.sendBeacon('/v1/telemetry/download-click', payload);
        } else {
          fetch('/v1/telemetry/download-click', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
            keepalive: true,
          }).catch(() => {});
        }
      } catch (_e) {
        // never block download
      }
    });
  });
})();
