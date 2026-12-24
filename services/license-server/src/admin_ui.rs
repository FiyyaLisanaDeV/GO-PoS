/// Admin Panel HTML ringan built-in (disajikan pada `GET /admin` oleh license-server).
/// Dilindungi header `X-Admin-Token` di setiap panggilan API `/v1/admin/*`.
pub const ADMIN_PANEL_HTML: &str = r#"<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>GO PoS License Control Plane — Admin</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f3f6f5; color: #163029; margin: 0; padding: 20px; }
    .wrap { max-width: 960px; margin: 0 auto; }
    .card { background: #fff; border-radius: 16px; padding: 20px; box-shadow: 0 2px 10px rgba(0,0,0,.05); margin-bottom: 16px; }
    h1 { margin: 0 0 6px; font-size: 20px; color: #134e3e; }
    .muted { color: #5c716a; font-size: 13px; margin: 0; }
    .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 12px; }
    input { padding: 10px 12px; border: 1px solid #cdd8d4; border-radius: 10px; font-size: 14px; flex: 1; min-width: 220px; }
    button { background: #134e3e; color: #fff; border: 0; border-radius: 10px; padding: 10px 16px; font-weight: 700; cursor: pointer; font-size: 13px; }
    button:hover { background: #0e3c30; }
    button.approve { background: #0f766e; padding: 7px 12px; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 12px; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #e6ecea; }
    th { font-size: 11px; text-transform: uppercase; color: #5c716a; }
    .badge { display: inline-block; padding: 3px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .PENDING { background: #fef3c7; color: #92400e; }
    .PAID { background: #d1fae5; color: #065f46; }
    .EXPIRED { background: #fee2e2; color: #991b1b; }
    .err { color: #b91c1c; font-size: 13px; font-weight: 600; margin-top: 8px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>GO PoS SaaS — Antrean Verifikasi Transfer &amp; QRIS Diskon Unik</h1>
      <p class="muted">Verifikasi pembayaran masuk (0% surcharge) lalu klik <strong>Approve</strong> untuk mengaktifkan Ed25519 Lease perangkat secara instan.</p>
      <div class="row">
        <input id="token" type="password" placeholder="Masukkan LICENSE_ADMIN_TOKEN..." />
        <button onclick="loadInvoices()">Muat Antrean</button>
      </div>
      <div id="err" class="err"></div>
    </div>
    <div class="card">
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
          <tr><td colspan="7" class="muted">Masukkan Admin Token dan klik Muat Antrean.</td></tr>
        </tbody>
      </table>
    </div>
  </div>
  <script>
    const fmt = (n) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
    async function loadInvoices() {
      const tok = document.getElementById('token').value.trim();
      const err = document.getElementById('err');
      err.textContent = '';
      try {
        const res = await fetch('/v1/admin/invoices', { headers: { 'X-Admin-Token': tok } });
        if (!res.ok) throw new Error('Gagal memuat (' + res.status + '): cek Admin Token');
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
      const tok = document.getElementById('token').value.trim();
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
  </script>
</body>
</html>
"#;
