/// Admin Panel HTML ringan built-in dengan layar Login Username + Password & HttpOnly Session Cookie.
/// Disajikan pada `GET /admin` & `GET /admin/` oleh license-server.
pub const ADMIN_PANEL_HTML: &str = r#"<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>GO PoS License Control Plane — Admin</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, sans-serif; background: #f3f6f5; color: #163029; margin: 0; padding: 16px; min-height: 100vh; }
    .wrap { max-width: 980px; margin: 0 auto; }
    .login-wrap { max-width: 400px; margin: 48px auto; }
    .card { background: #fff; border-radius: 16px; padding: 20px; box-shadow: 0 4px 16px rgba(0,0,0,.06); margin-bottom: 16px; }
    .topbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
    h1 { margin: 0 0 6px; font-size: 19px; color: #134e3e; }
    h2 { margin: 0 0 6px; font-size: 15px; color: #134e3e; }
    label { display: block; font-size: 12px; font-weight: 700; color: #365048; margin: 10px 0 4px; }
    .muted { color: #5c716a; font-size: 12px; margin: 0; }
    .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 10px; }
    input, textarea { padding: 10px 12px; border: 1px solid #cdd8d4; border-radius: 10px; font-size: 13px; width: 100%; }
    textarea { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12px; resize: vertical; }
    button { background: #134e3e; color: #fff; border: 0; border-radius: 10px; padding: 10px 14px; font-weight: 700; cursor: pointer; font-size: 12px; }
    button:hover { background: #0e3c30; }
    button.full { width: 100%; margin-top: 14px; padding: 12px; font-size: 13px; }
    button.secondary { background: #e6f4ef; color: #134e3e; border: 1px solid #b6dfd0; }
    button.danger { background: #fee2e2; color: #991b1b; border: 1px solid #fecaca; }
    button.approve { background: #0f766e; padding: 7px 12px; font-size: 12px; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 10px; min-width: 640px; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #e6ecea; }
    th { font-size: 11px; text-transform: uppercase; color: #5c716a; }
    .badge { display: inline-block; padding: 3px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .PENDING { background: #fef3c7; color: #92400e; }
    .PAID { background: #d1fae5; color: #065f46; }
    .EXPIRED { background: #fee2e2; color: #991b1b; }
    .ok-box { background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; border-radius: 12px; padding: 12px; font-size: 12px; margin-top: 10px; }
    .warn-box { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; border-radius: 12px; padding: 12px; font-size: 12px; margin-top: 10px; }
    .err { color: #b91c1c; font-size: 12px; font-weight: 700; margin-top: 8px; }
    .ok-msg { color: #047857; font-size: 12px; font-weight: 700; margin-top: 8px; }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <!-- Layar Login -->
  <div id="loginView" class="login-wrap hidden">
    <div class="card">
      <h1>Login Panel Admin GO PoS</h1>
      <p class="muted">Masuk menggunakan akun admin VPS untuk mengelola QRIS Statis &amp; aktivasi lisensi.</p>
      <form onsubmit="submitLogin(event)">
        <label for="loginUser">Username Admin</label>
        <input id="loginUser" type="text" autocomplete="username" required placeholder="admin" />
        <label for="loginPass">Password Admin</label>
        <input id="loginPass" type="password" autocomplete="current-password" required placeholder="Masukkan password..." />
        <button id="loginBtn" type="submit" class="full">Masuk ke Panel Admin</button>
      </form>
      <div id="loginErr" class="err"></div>
    </div>
  </div>

  <!-- Dashboard Admin (Tersembunyi sampai sesi HttpOnly terverifikasi) -->
  <div id="dashboardView" class="wrap hidden">
    <div class="card">
      <div class="topbar">
        <div>
          <h1>GO PoS SaaS — Panel Admin Lisensi &amp; Billing QRIS</h1>
          <p class="muted">Login sebagai <strong id="adminUserLabel">admin</strong> • Sesi aman (HttpOnly Cookie)</p>
        </div>
        <div class="row" style="margin-top:0">
          <button type="button" class="secondary" onclick="loadAll()">Segarkan Data</button>
          <button type="button" class="danger" onclick="logout()">Keluar (Logout)</button>
        </div>
      </div>
      <div id="err" class="err"></div>
    </div>

    <div class="card">
      <h2>1. Pengaturan QRIS Statis Penerima Langganan (GoPay Merchant / QRIS Anda)</h2>
      <p class="muted">QRIS Statis yang disimpan di sini langsung dipakai server untuk membuat QRIS Dinamis bernominal otomatis pada seluruh tagihan langganan GO PoS (tanpa restart server).</p>
      <div id="qrisStatusBox" class="warn-box">Memuat status QRIS Statis...</div>

      <div class="row" style="margin-top:12px;">
        <input id="qrisFile" type="file" accept="image/*" style="display:none" onchange="decodeQrisImage(event)" />
        <button type="button" class="secondary" onclick="document.getElementById('qrisFile').click()">Upload Foto QRIS Statis (Auto-Baca)</button>
        <span class="muted">Mendukung Chrome/Android modern via BarcodeDetector, atau tempel string di bawah.</span>
      </div>

      <div style="margin-top:10px;">
        <textarea id="qrisPayload" rows="3" placeholder="Tempel string QRIS Statis di sini (000201010211...)"></textarea>
      </div>
      <div class="row">
        <button type="button" onclick="saveStaticQris()">Validasi CRC-16 &amp; Simpan QRIS Statis</button>
      </div>
      <div id="qrisMsg"></div>
    </div>

    <div class="card">
      <h2>2. Antrean Verifikasi Transfer &amp; QRIS Diskon Unik</h2>
      <p class="muted">Cocokkan nominal masuk di GoPay Merchant dengan kolom <strong>Nominal Masuk</strong>, lalu klik <strong>Approve &amp; Aktifkan</strong>.</p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Invoice</th>
              <th>Toko / Paket</th>
              <th>Harga Dasar</th>
              <th>Diskon Unik</th>
              <th>Nominal Masuk</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody id="tbody">
            <tr><td colspan="7" class="muted">Memuat antrean invoice...</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>

  <script>
    const fmt = (n) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
    const loginView = document.getElementById('loginView');
    const dashboardView = document.getElementById('dashboardView');

    function showLogin(msg) {
      dashboardView.classList.add('hidden');
      loginView.classList.remove('hidden');
      document.getElementById('loginErr').textContent = msg || '';
    }

    function showDashboard(username) {
      loginView.classList.add('hidden');
      dashboardView.classList.remove('hidden');
      document.getElementById('adminUserLabel').textContent = username || 'admin';
    }

    async function checkSession() {
      try {
        const res = await fetch('/v1/admin/me', { credentials: 'same-origin' });
        if (!res.ok) {
          showLogin('');
          return;
        }
        const data = await res.json();
        showDashboard(data.username);
        await loadAll();
      } catch {
        showLogin('');
      }
    }

    async function submitLogin(ev) {
      ev.preventDefault();
      const btn = document.getElementById('loginBtn');
      const err = document.getElementById('loginErr');
      err.textContent = '';
      btn.disabled = true;
      btn.textContent = 'Memverifikasi...';
      try {
        const res = await fetch('/v1/admin/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: document.getElementById('loginUser').value.trim(),
            password: document.getElementById('loginPass').value,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || ('Login gagal (' + res.status + ')'));
        document.getElementById('loginPass').value = '';
        showDashboard(data.username);
        await loadAll();
      } catch (e) {
        err.textContent = e.message;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Masuk ke Panel Admin';
      }
    }

    async function logout() {
      await fetch('/v1/admin/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
      showLogin('Anda telah keluar dari Panel Admin.');
    }

    async function loadAll() {
      document.getElementById('err').textContent = '';
      await Promise.all([loadQrisSetting(), loadInvoices()]);
    }

    async function loadQrisSetting() {
      const box = document.getElementById('qrisStatusBox');
      try {
        const res = await fetch('/v1/admin/settings/qris', { credentials: 'same-origin' });
        if (res.status === 401) { showLogin('Sesi berakhir, silakan login ulang.'); return; }
        if (!res.ok) throw new Error('Gagal memuat QRIS (' + res.status + ')');
        const data = await res.json();
        if (data.configured && data.metadata) {
          box.className = 'ok-box';
          box.innerHTML = '<strong>QRIS Statis Aktif &amp; Terverifikasi (CRC-16 Valid)</strong><br/>' +
            'Merchant: <strong>' + (data.metadata.merchant_name || '-') + '</strong>' +
            (data.metadata.merchant_city ? ' • ' + data.metadata.merchant_city : '') +
            (data.metadata.nmid ? ' • NMID: <code>' + data.metadata.nmid + '</code>' : '') +
            (data.metadata.acquirer_domain ? ' • Acquirer: ' + data.metadata.acquirer_domain : '') +
            '<br/>Sumber: <code>' + data.source + '</code>';
          if (data.static_qris) document.getElementById('qrisPayload').value = data.static_qris;
        } else {
          box.className = 'warn-box';
          box.innerHTML = '<strong>Belum ada QRIS Statis tersimpan.</strong> Upload foto QRIS Statis GoPay Merchant atau tempel string <code>000201...</code> di bawah.';
        }
      } catch (e) {
        document.getElementById('err').textContent = e.message;
      }
    }

    async function decodeQrisImage(ev) {
      const file = ev.target.files && ev.target.files[0];
      const msg = document.getElementById('qrisMsg');
      msg.className = 'muted';
      msg.textContent = '';
      if (!file) return;
      try {
        if (!('BarcodeDetector' in window)) {
          throw new Error('Browser ini belum mendukung BarcodeDetector otomatis. Silakan scan QRIS dengan HP lalu tempel string 000201... di kotak teks.');
        }
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        const bitmap = await createImageBitmap(file);
        const codes = await detector.detect(bitmap);
        if (!codes || !codes.length || !codes[0].rawValue) {
          throw new Error('Kode QR tidak terbaca pada foto. Pastikan gambar QRIS jelas dan tidak terpotong.');
        }
        document.getElementById('qrisPayload').value = codes[0].rawValue.trim();
        msg.className = 'ok-msg';
        msg.textContent = 'Foto QRIS berhasil dibaca! Klik "Validasi CRC-16 & Simpan QRIS Statis" untuk menyimpan.';
      } catch (e) {
        msg.className = 'err';
        msg.textContent = e.message;
      } finally {
        ev.target.value = '';
      }
    }

    async function saveStaticQris() {
      const payload = document.getElementById('qrisPayload').value.trim();
      const msg = document.getElementById('qrisMsg');
      msg.textContent = '';
      try {
        const res = await fetch('/v1/admin/settings/qris', {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ static_qris: payload }),
        });
        if (res.status === 401) { showLogin('Sesi berakhir, silakan login ulang.'); return; }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || ('Gagal menyimpan (' + res.status + ')'));
        msg.className = 'ok-msg';
        msg.textContent = 'QRIS Statis terverifikasi (' + (data.metadata && data.metadata.merchant_name ? data.metadata.merchant_name : 'OK') + ') dan langsung aktif!';
        await loadQrisSetting();
      } catch (e) {
        msg.className = 'err';
        msg.textContent = e.message;
      }
    }

    async function loadInvoices() {
      const err = document.getElementById('err');
      try {
        const res = await fetch('/v1/admin/invoices', { credentials: 'same-origin' });
        if (res.status === 401) { showLogin('Sesi berakhir, silakan login ulang.'); return; }
        if (!res.ok) throw new Error('Gagal memuat antrean (' + res.status + ')');
        const list = await res.json();
        const tb = document.getElementById('tbody');
        if (!list.length) {
          tb.innerHTML = '<tr><td colspan="7" class="muted">Belum ada invoice.</td></tr>';
          return;
        }
        tb.innerHTML = list.map((inv) => `
          <tr>
            <td><code>${inv.invoice_id}</code></td>
            <td><strong>${inv.store_name}</strong><br/><span class="muted">${inv.tier}</span></td>
            <td>${fmt(inv.base_amount_idr)}</td>
            <td style="color:#047857;font-weight:700">-${fmt(inv.unique_discount_idr)}</td>
            <td><strong>${fmt(inv.payable_amount_idr)}</strong></td>
            <td><span class="badge ${inv.status}">${inv.status}</span></td>
            <td>${inv.status === 'PENDING' ? `<button class="approve" onclick="approve('${inv.invoice_id}')">Approve &amp; Aktifkan</button>` : (inv.approved_by || 'Lunas')}</td>
          </tr>
        `).join('');
      } catch (e) {
        err.textContent = e.message;
      }
    }

    async function approve(id) {
      if (!confirm('Konfirmasi uang sudah masuk dan aktifkan lisensi untuk invoice ' + id + '?')) return;
      const res = await fetch('/v1/admin/invoices/' + encodeURIComponent(id) + '/approve', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ admin_name: document.getElementById('adminUserLabel').textContent || 'admin' }),
      });
      if (res.status === 401) { showLogin('Sesi berakhir, silakan login ulang.'); return; }
      if (!res.ok) {
        alert('Gagal approve: ' + res.status);
        return;
      }
      await loadInvoices();
    }

    checkSession();
  </script>
</body>
</html>
"#;
