/// Admin Panel HTML ringan built-in (disajikan pada `GET /admin` & `GET /admin/` oleh license-server).
/// Mendukung:
/// 1) Pengaturan QRIS Statis Penerima Langganan (Upload Foto QRIS atau Tempel String + Validasi EMVCo CRC-16)
/// 2) Antrean Verifikasi Transfer Manual / QRIS Diskon Unik dengan 1-klik Approve & Aktifkan
pub const ADMIN_PANEL_HTML: &str = r#"<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>GO PoS License Control Plane — Admin</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, sans-serif; background: #f3f6f5; color: #163029; margin: 0; padding: 16px; }
    .wrap { max-width: 980px; margin: 0 auto; }
    .card { background: #fff; border-radius: 16px; padding: 18px; box-shadow: 0 2px 10px rgba(0,0,0,.05); margin-bottom: 16px; }
    h1 { margin: 0 0 6px; font-size: 19px; color: #134e3e; }
    h2 { margin: 0 0 6px; font-size: 15px; color: #134e3e; }
    .muted { color: #5c716a; font-size: 12px; margin: 0; }
    .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 10px; }
    input, textarea { padding: 10px 12px; border: 1px solid #cdd8d4; border-radius: 10px; font-size: 13px; width: 100%; }
    input.grow { flex: 1; min-width: 200px; width: auto; }
    textarea { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12px; resize: vertical; }
    button { background: #134e3e; color: #fff; border: 0; border-radius: 10px; padding: 10px 14px; font-weight: 700; cursor: pointer; font-size: 12px; }
    button:hover { background: #0e3c30; }
    button.secondary { background: #e6f4ef; color: #134e3e; border: 1px solid #b6dfd0; }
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
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>GO PoS SaaS — Panel Admin Lisensi &amp; Billing QRIS</h1>
      <p class="muted">Atur QRIS Statis penerima langganan &amp; verifikasi antrean pembayaran (0% surcharge + Diskon Validasi Unik).</p>
      <div class="row">
        <input id="token" class="grow" type="password" placeholder="Masukkan LICENSE_ADMIN_TOKEN..." />
        <button onclick="loadAll()">Masuk &amp; Muat Data</button>
      </div>
      <div id="err" class="err"></div>
    </div>

    <div class="card">
      <h2>1. Pengaturan QRIS Statis Penerima Langganan (GoPay Merchant / QRIS Anda)</h2>
      <p class="muted">QRIS Statis yang disimpan di sini langsung dipakai server untuk membuat QRIS Dinamis bernominal otomatis pada seluruh tagihan langganan GO PoS (tanpa restart server).</p>
      <div id="qrisStatusBox" class="warn-box">Masukkan Admin Token lalu klik <strong>Masuk &amp; Muat Data</strong> untuk melihat status QRIS Statis.</div>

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
            <tr><td colspan="7" class="muted">Masukkan Admin Token dan klik Masuk &amp; Muat Data.</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
  <script>
    const fmt = (n) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
    const tokInput = document.getElementById('token');
    const savedTok = sessionStorage.getItem('gopos_admin_tok');
    if (savedTok) tokInput.value = savedTok;

    function getTok() {
      const t = tokInput.value.trim();
      if (t) sessionStorage.setItem('gopos_admin_tok', t);
      return t;
    }

    async function loadAll() {
      document.getElementById('err').textContent = '';
      await Promise.all([loadQrisSetting(), loadInvoices()]);
    }

    async function loadQrisSetting() {
      const tok = getTok();
      const box = document.getElementById('qrisStatusBox');
      try {
        const res = await fetch('/v1/admin/settings/qris', { headers: { 'X-Admin-Token': tok } });
        if (!res.ok) throw new Error('Gagal memuat QRIS (' + res.status + '): periksa Admin Token');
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
      const tok = getTok();
      const payload = document.getElementById('qrisPayload').value.trim();
      const msg = document.getElementById('qrisMsg');
      msg.textContent = '';
      try {
        const res = await fetch('/v1/admin/settings/qris', {
          method: 'PUT',
          headers: { 'X-Admin-Token': tok, 'Content-Type': 'application/json' },
          body: JSON.stringify({ static_qris: payload }),
        });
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
      const tok = getTok();
      const err = document.getElementById('err');
      try {
        const res = await fetch('/v1/admin/invoices', { headers: { 'X-Admin-Token': tok } });
        if (!res.ok) throw new Error('Gagal memuat antrean (' + res.status + '): cek Admin Token');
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
      const tok = getTok();
      const res = await fetch('/v1/admin/invoices/' + encodeURIComponent(id) + '/approve', {
        method: 'POST',
        headers: { 'X-Admin-Token': tok, 'Content-Type': 'application/json' },
        body: JSON.stringify({ admin_name: 'owner_panel' }),
      });
      if (!res.ok) {
        alert('Gagal approve: ' + res.status);
        return;
      }
      await loadInvoices();
    }

    if (savedTok) loadAll();
  </script>
</body>
</html>
"#;
