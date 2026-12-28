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
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; margin-top: 12px; }
    .kpi { background: #f4f7f6; border: 1px solid #e2ebe7; border-radius: 12px; padding: 12px 14px; }
    .kpi-val { font-size: 22px; font-weight: 800; color: #134e3e; line-height: 1.1; }
    .kpi-lbl { font-size: 11px; font-weight: 700; color: #5c716a; margin-top: 4px; text-transform: uppercase; letter-spacing: 0.03em; }
    .kpi.hot { background: #fffbeb; border-color: #fde68a; }
    .kpi.hot .kpi-val { color: #b45309; }
    .chip-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    .chip { background: #e6f4ef; color: #134e3e; font-size: 11px; font-weight: 700; padding: 4px 9px; border-radius: 999px; }
    .filter-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; margin-top: 14px; }
    .filter-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
    .tab-btn { background: #eef3f1; color: #365048; border: 1px solid #d7e2de; padding: 6px 11px; font-size: 11.5px; border-radius: 999px; }
    .tab-btn.active { background: #134e3e; color: #fff; border-color: #134e3e; }
    .search-box { max-width: 240px; padding: 7px 11px; font-size: 12px; }
    .HOT { background: #fef3c7; color: #b45309; }
    .ACTIVE { background: #d1fae5; color: #065f46; }
    .TRIAL { background: #e0f2fe; color: #075985; }
    .UNLINKED { background: #f1f5f9; color: #475569; }
    .wa-btn { display: inline-block; background: #16a34a; color: #fff; text-decoration: none; padding: 6px 10px; border-radius: 8px; font-size: 11.5px; font-weight: 700; white-space: nowrap; }
    .wa-btn:hover { background: #15803d; }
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
      <div class="topbar">
        <div>
          <h2>1. Pantauan Instalasi Aplikasi &amp; Leads Sales (Live)</h2>
          <p class="muted">Memantau jumlah perangkat terinstall, keaktifan toko (produk &amp; transaksi 30 hari), dan daftar <strong>Hot Leads</strong> siap follow-up.</p>
        </div>
        <div class="row" style="margin-top:0">
          <a href="/v1/admin/telemetry/export.csv" class="wa-btn" style="background:#134e3e">Ekspor CSV Leads</a>
        </div>
      </div>

      <div class="kpi-grid" id="telemetryKpis">
        <div class="kpi"><div class="kpi-val" id="kpiTotal">-</div><div class="kpi-lbl">Total Install Unik</div></div>
        <div class="kpi"><div class="kpi-val" id="kpiDau">-</div><div class="kpi-lbl">Aktif 24 Jam (DAU)</div></div>
        <div class="kpi"><div class="kpi-val" id="kpiWau">-</div><div class="kpi-lbl">Aktif 7 Hari (WAU)</div></div>
        <div class="kpi hot"><div class="kpi-val" id="kpiHot">-</div><div class="kpi-lbl">Hot Leads Sales</div></div>
        <div class="kpi"><div class="kpi-val" id="kpiNew7d">-</div><div class="kpi-lbl">Install Baru (7h)</div></div>
        <div class="kpi"><div class="kpi-val" id="kpiClicks">-</div><div class="kpi-lbl">Klik Unduh APK</div></div>
      </div>

      <div class="chip-row" id="telemetryBreakdown"></div>

      <div class="filter-bar">
        <div class="filter-tabs" id="leadFilterTabs">
          <button type="button" class="tab-btn active" onclick="setLeadFilter('all', this)">Semua</button>
          <button type="button" class="tab-btn" onclick="setLeadFilter('hot', this)">Hot Leads</button>
          <button type="button" class="tab-btn" onclick="setLeadFilter('trial', this)">Trial / Belum Pro</button>
          <button type="button" class="tab-btn" onclick="setLeadFilter('active', this)">Pro Aktif</button>
          <button type="button" class="tab-btn" onclick="setLeadFilter('inactive', this)">Pasif &gt;7 Hari</button>
        </div>
        <input id="leadSearch" class="search-box" type="search" placeholder="Cari nama toko, HP, kota..." oninput="renderInstallTable()" />
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Toko &amp; Lokasi</th>
              <th>Kontak / WA</th>
              <th>Aktivitas</th>
              <th>Status Lisensi</th>
              <th>Platform &amp; Versi</th>
              <th>Terakhir Aktif</th>
              <th>Follow-Up</th>
            </tr>
          </thead>
          <tbody id="installsTbody">
            <tr><td colspan="7" class="muted">Memuat data instalasi...</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h2>2. Pengaturan QRIS Statis Penerima Langganan (GoPay Merchant / QRIS Anda)</h2>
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
      <h2>3. Antrean Verifikasi Transfer &amp; QRIS Diskon Unik</h2>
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

    <div class="card">
      <h2>4. Log Keamanan &amp; Abuse Alerts (Live)</h2>
      <p class="muted">Memantau percobaan brute-force login, rate-limit API, penyalahgunaan tagihan QRIS, serta pencabutan lisensi.</p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Waktu</th>
              <th>Jenis Insiden</th>
              <th>Level</th>
              <th>IP / Perangkat</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody id="secTbody">
            <tr><td colspan="5" class="muted">Memuat log keamanan...</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="topbar">
        <div>
          <h2>5. Centralized Account Management (User, Lisensi, Kuota &amp; HP)</h2>
          <p class="muted">Kelola seluruh akun lintas edisi (GO UMKM, F&amp;B, Kelontong, Retail): buat user, ubah kuota outlet/HP, aktifkan lisensi Pro/Bisnis, cabut sesi HP, unbind HW-ID, reset password, dan blokir/hapus akun.</p>
        </div>
        <button type="button" onclick="openCreateUserModal()">+ Buat Akun User</button>
      </div>
      <div id="otpSandboxBox" style="margin:10px 0"></div>
      <div class="filter-bar">
        <div class="filter-tabs" id="accEditionTabs">
          <button type="button" class="tab-btn active" onclick="setAccEditionFilter('all_editions', this)">Semua Edisi</button>
          <button type="button" class="tab-btn" onclick="setAccEditionFilter('umkm', this)">GO UMKM</button>
          <button type="button" class="tab-btn" onclick="setAccEditionFilter('fnb', this)">F&amp;B</button>
          <button type="button" class="tab-btn" onclick="setAccEditionFilter('kelontong', this)">Kelontong</button>
          <button type="button" class="tab-btn" onclick="setAccEditionFilter('retail', this)">Retail</button>
        </div>
        <div class="row" style="margin-top:0">
          <select id="accStatusFilter" onchange="loadCloudAccounts()" style="padding:7px 10px;border:1px solid #cdd8d4;border-radius:10px;font-size:12px">
            <option value="all">Semua Status</option>
            <option value="active">Aktif</option>
            <option value="disabled">Diblokir</option>
          </select>
          <input id="accSearchInput" class="search-box" type="search" placeholder="Cari email / nama / toko..." oninput="loadCloudAccounts()" />
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>User &amp; Role</th>
              <th>Toko &amp; Edisi</th>
              <th>Lisensi</th>
              <th>HP / Outlet</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody id="cloudAccTbody">
            <tr><td colspan="6" class="muted">Memuat daftar akun cloud...</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Modal Buat Akun User Baru -->
    <div id="createUserModal" class="hidden" style="position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px;z-index:50">
      <div class="card" style="width:100%;max-width:480px;max-height:90vh;overflow:auto;margin:0">
        <div class="topbar">
          <h2>Buat Akun User Baru</h2>
          <button type="button" class="secondary" onclick="closeCreateUserModal()">Tutup</button>
        </div>
        <form onsubmit="submitCreateUser(event)">
          <label>Email</label>
          <input id="cuEmail" type="email" required placeholder="agen@contoh.id" />
          <label>Password Awal (min 8 karakter)</label>
          <input id="cuPass" type="text" required minlength="8" placeholder="Minimal 8 karakter" />
          <label>Nama Lengkap</label>
          <input id="cuName" type="text" required placeholder="Budi Santoso" />
          <label>Nama Toko / Merchant</label>
          <input id="cuStore" type="text" placeholder="Agen BRILink Berkah" />
          <div class="row">
            <div style="flex:1;min-width:140px">
              <label>Edisi</label>
              <select id="cuEdition" style="width:100%;padding:9px;border:1px solid #cdd8d4;border-radius:10px">
                <option value="umkm">GO UMKM (PPOB &amp; BRILink)</option>
                <option value="fnb">GO PoS F&amp;B</option>
                <option value="kelontong">GO PoS Kelontong</option>
                <option value="retail">GO PoS Retail</option>
                <option value="all">GO PoS All</option>
              </select>
            </div>
            <div style="flex:1;min-width:140px">
              <label>Langsung Grant Lisensi</label>
              <select id="cuTier" style="width:100%;padding:9px;border:1px solid #cdd8d4;border-radius:10px">
                <option value="">Trial Default</option>
                <option value="pro_monthly">Pro Bulanan (30 hari)</option>
                <option value="pro_annual">Pro Tahunan (365 hari)</option>
                <option value="bisnis_monthly">Bisnis Bulanan (30 hari)</option>
                <option value="bisnis_annual">Bisnis Tahunan (365 hari)</option>
              </select>
            </div>
          </div>
          <div class="row">
            <div style="flex:1">
              <label>Kuota Max Outlet</label>
              <input id="cuMaxOutlets" type="number" min="1" max="500" value="3" />
            </div>
            <div style="flex:1">
              <label>Kuota Max HP Aktif</label>
              <input id="cuMaxDevices" type="number" min="1" max="200" value="5" />
            </div>
          </div>
          <label>Catatan Admin (opsional)</label>
          <input id="cuNotes" type="text" placeholder="No. WA / catatan paket..." />
          <div id="cuErr" class="err"></div>
          <button type="submit" class="full">Simpan &amp; Buat Akun</button>
        </form>
      </div>
    </div>

    <!-- Modal Kelola Detail Akun -->
    <div id="manageUserModal" class="hidden" style="position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;padding:16px;z-index:50">
      <div class="card" style="width:100%;max-width:640px;max-height:92vh;overflow:auto;margin:0">
        <div class="topbar">
          <div>
            <h2 id="muTitle">Kelola Akun</h2>
            <p id="muSub" class="muted"></p>
          </div>
          <button type="button" class="secondary" onclick="closeManageUserModal()">Tutup</button>
        </div>
        <div id="muMsg"></div>

        <form onsubmit="submitUpdateUser(event)" style="margin-top:8px">
          <div class="row">
            <div style="flex:1;min-width:160px"><label>Nama Lengkap</label><input id="muName" required /></div>
            <div style="flex:1;min-width:160px"><label>Nama Toko</label><input id="muStore" required /></div>
          </div>
          <div class="row">
            <div style="flex:1;min-width:120px">
              <label>Edisi</label>
              <select id="muEdition" style="width:100%;padding:9px;border:1px solid #cdd8d4;border-radius:10px">
                <option value="umkm">umkm</option><option value="fnb">fnb</option><option value="kelontong">kelontong</option><option value="retail">retail</option><option value="all">all</option>
              </select>
            </div>
            <div style="flex:1;min-width:120px">
              <label>Role</label>
              <select id="muRole" style="width:100%;padding:9px;border:1px solid #cdd8d4;border-radius:10px">
                <option value="OWNER">OWNER</option><option value="SUPERVISOR">SUPERVISOR</option><option value="CASHIER">CASHIER</option>
              </select>
            </div>
            <div style="flex:1;min-width:90px"><label>Max Outlet</label><input id="muMaxOutlets" type="number" min="1" max="500" /></div>
            <div style="flex:1;min-width:90px"><label>Max HP</label><input id="muMaxDevices" type="number" min="1" max="200" /></div>
          </div>
          <label>Catatan Admin</label>
          <input id="muNotes" />
          <div class="row"><button type="submit">Simpan Profil &amp; Kuota</button></div>
        </form>

        <hr style="border:0;border-top:1px solid #e6ecea;margin:14px 0" />
        <h2>Grant / Perpanjang Lisensi Langsung</h2>
        <div class="row">
          <select id="muLicTier" style="padding:9px;border:1px solid #cdd8d4;border-radius:10px">
            <option value="pro_monthly">pro_monthly</option>
            <option value="pro_annual">pro_annual</option>
            <option value="bisnis_monthly">bisnis_monthly</option>
            <option value="bisnis_annual">bisnis_annual</option>
            <option value="trial">trial</option>
          </select>
          <input id="muLicDays" type="number" min="1" max="3650" value="30" style="max-width:110px" />
          <button type="button" class="approve" onclick="submitGrantLicense()">Terapkan Lisensi</button>
        </div>

        <hr style="border:0;border-top:1px solid #e6ecea;margin:14px 0" />
        <h2>Perangkat (HP) Aktif &amp; Lisensi HW-ID</h2>
        <div id="muSessionsBox" class="muted">Memuat...</div>
        <div id="muLicensesBox" class="muted" style="margin-top:8px"></div>

        <hr style="border:0;border-top:1px solid #e6ecea;margin:14px 0" />
        <h2>Merchant / Outlet UMKM</h2>
        <div id="muOutletsBox" class="muted">Memuat...</div>

        <hr style="border:0;border-top:1px solid #e6ecea;margin:14px 0" />
        <h2>Keamanan &amp; Reset Password</h2>
        <div class="row">
          <input id="muNewPass" type="text" placeholder="Password baru (min 8 karakter)" style="max-width:260px" />
          <button type="button" class="secondary" onclick="submitAdminResetPass()">Reset Password</button>
          <button type="button" class="danger" onclick="submitAdminDeleteAccount()">Hapus Permanen</button>
        </div>
      </div>
    </div>
  </div>

  <script>
    const fmt = (n) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
    const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const loginView = document.getElementById('loginView');
    const dashboardView = document.getElementById('dashboardView');
    let telemetryInstalls = [];
    let currentLeadFilter = 'all';

    function fmtTimeAgo(unixSec) {
      if (!unixSec) return '-';
      const diff = Math.max(0, Math.floor(Date.now() / 1000) - Number(unixSec));
      if (diff < 60) return 'Baru saja';
      if (diff < 3600) return Math.floor(diff / 60) + ' mnt lalu';
      if (diff < 86400) return Math.floor(diff / 3600) + ' jam lalu';
      return Math.floor(diff / 86400) + ' hari lalu';
    }

    function buildWaLink(phone, storeName) {
      let digits = String(phone || '').replace(/\D/g, '');
      if (!digits || digits.length < 8) return null;
      if (digits.startsWith('0')) digits = '62' + digits.slice(1);
      else if (!digits.startsWith('62')) digits = '62' + digits;
      const nama = storeName ? storeName : 'Bapak/Ibu';
      const msg = 'Halo Kak ' + nama + ', terima kasih sudah menggunakan GO PoS! Jika butuh bantuan setup Multi-Cabang, QRIS Dinamis, atau ingin mengaktifkan Promo Launching Rp 80.000/bulan, silakan balas pesan ini ya.';
      return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(msg);
    }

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
      await Promise.all([loadTelemetry(), loadQrisSetting(), loadInvoices(), loadSecurityEvents(), loadCloudAccounts()]);
    }

    let accEditionFilter = 'all_editions';
    let currentManageAccountId = null;

    function setAccEditionFilter(ed, btn) {
      accEditionFilter = ed;
      document.querySelectorAll('#accEditionTabs .tab-btn').forEach((b) => b.classList.remove('active'));
      if (btn) btn.classList.add('active');
      loadCloudAccounts();
    }

    async function loadCloudAccounts() {
      try {
        const q = (document.getElementById('accSearchInput')?.value || '').trim();
        const st = document.getElementById('accStatusFilter')?.value || 'all';
        const qs = new URLSearchParams();
        if (q) qs.set('q', q);
        if (accEditionFilter !== 'all_editions') qs.set('edition', accEditionFilter);
        if (st !== 'all') qs.set('status', st);
        const res = await fetch('/v1/admin/cloud-accounts?' + qs.toString(), { credentials: 'same-origin' });
        if (res.status === 401) { showLogin('Sesi berakhir, silakan login ulang.'); return; }
        if (!res.ok) return;
        const data = await res.json();
        const otpBox = document.getElementById('otpSandboxBox');
        if (data.active_debug_otps && data.active_debug_otps.length) {
          otpBox.innerHTML = '<div style="background:#fef3c7;border:1px solid #f59e0b;border-radius:10px;padding:10px 12px;font-size:12px"><strong>OTP Sandbox Aktif (Resend belum diset):</strong> ' +
            data.active_debug_otps.map((o) => '<code>' + esc(o.email) + ' → ' + esc(o.otp_debug_plain) + '</code>').join(' · ') + '</div>';
        } else {
          otpBox.innerHTML = '';
        }
        const tb = document.getElementById('cloudAccTbody');
        if (!data.accounts || !data.accounts.length) {
          tb.innerHTML = '<tr><td colspan="6" class="muted">Belum ada akun cloud sesuai filter.</td></tr>';
          return;
        }
        tb.innerHTML = data.accounts.map((a) => {
          const stCls = a.is_disabled ? 'EXPIRED' : 'PAID';
          const stLbl = a.is_disabled ? 'DISABLED' : 'AKTIF';
          const roleLbl = a.role || 'OWNER';
          const edLbl = (a.edition_id || 'all').toUpperCase();
          const licCls = a.license_state === 'ACTIVE' ? 'ACTIVE' : (a.license_state === 'TRIAL' ? 'TRIAL' : 'UNLINKED');
          const expTxt = a.subscription_ends_at_unix ? new Date(a.subscription_ends_at_unix * 1000).toLocaleDateString('id-ID') : '-';
          return '<tr>' +
            '<td><strong>' + esc(a.email) + '</strong> <span class="badge PENDING">' + esc(roleLbl) + '</span><br/><span class="muted">' + esc(a.full_name) + (a.admin_notes ? ' · ' + esc(a.admin_notes) : '') + '</span></td>' +
            '<td>' + esc(a.store_name || '-') + '<br/><span class="badge TRIAL">' + esc(edLbl) + '</span> <span class="muted">' + esc(a.business_mode) + '</span></td>' +
            '<td><span class="badge ' + licCls + '">' + esc(a.license_tier || 'trial') + ' (' + esc(a.license_state || 'UNLINKED') + ')</span><br/><span class="muted">Exp: ' + expTxt + '</span></td>' +
            '<td><strong>' + (a.active_sessions_count || 0) + '/' + (a.max_devices || 5) + '</strong> HP<br/><span class="muted">' + (a.outlet_count || 0) + '/' + (a.max_outlets || 3) + ' Outlet</span></td>' +
            '<td><span class="badge ' + stCls + '">' + stLbl + '</span><br/><span class="muted">' + fmtTimeAgo(a.last_login_at_unix) + '</span></td>' +
            '<td>' +
              '<button class="approve" style="margin-right:4px" onclick="openManageUserModal(\'' + esc(a.account_id) + '\')">Kelola</button>' +
              '<button class="approve" style="background:' + (a.is_disabled ? '#134E3E' : '#b91c1c') + '" onclick="toggleCloudAccount(\'' + esc(a.account_id) + '\')">' + (a.is_disabled ? 'Aktifkan' : 'Blokir') + '</button>' +
            '</td>' +
          '</tr>';
        }).join('');
      } catch (_e) {}
    }

    function openCreateUserModal() {
      document.getElementById('cuErr').textContent = '';
      document.getElementById('createUserModal').classList.remove('hidden');
    }
    function closeCreateUserModal() {
      document.getElementById('createUserModal').classList.add('hidden');
    }
    async function submitCreateUser(ev) {
      ev.preventDefault();
      const err = document.getElementById('cuErr');
      err.textContent = '';
      const ed = document.getElementById('cuEdition').value;
      const modeMap = { umkm: 'PPOB_BRILINK', fnb: 'CAFE_FNB', kelontong: 'KELONTONG', retail: 'RETAIL', all: 'RETAIL' };
      const tier = document.getElementById('cuTier').value;
      const days = tier.includes('annual') ? 365 : 30;
      const res = await fetch('/v1/admin/cloud-accounts', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: document.getElementById('cuEmail').value.trim(),
          password: document.getElementById('cuPass').value,
          full_name: document.getElementById('cuName').value.trim(),
          store_name: document.getElementById('cuStore').value.trim(),
          edition_id: ed,
          business_mode: modeMap[ed] || 'RETAIL',
          max_outlets: Number(document.getElementById('cuMaxOutlets').value) || 3,
          max_devices: Number(document.getElementById('cuMaxDevices').value) || 5,
          admin_notes: document.getElementById('cuNotes').value.trim(),
          grant_tier: tier || null,
          grant_days: tier ? days : null,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        err.textContent = d.error || ('Gagal membuat akun (' + res.status + ')');
        return;
      }
      closeCreateUserModal();
      await Promise.all([loadCloudAccounts(), loadSecurityEvents()]);
    }

    async function openManageUserModal(accountId) {
      currentManageAccountId = accountId;
      document.getElementById('muMsg').innerHTML = '';
      document.getElementById('muNewPass').value = '';
      document.getElementById('manageUserModal').classList.remove('hidden');
      const res = await fetch('/v1/admin/cloud-accounts/' + encodeURIComponent(accountId) + '/detail', { credentials: 'same-origin' });
      if (!res.ok) return;
      const d = await res.json();
      const a = d.account;
      document.getElementById('muTitle').textContent = a.email;
      document.getElementById('muSub').textContent = 'Account: ' + a.account_id + ' · Tenant: ' + a.tenant_id;
      document.getElementById('muName').value = a.full_name || '';
      document.getElementById('muStore').value = a.store_name || '';
      document.getElementById('muEdition').value = a.edition_id || 'all';
      document.getElementById('muRole').value = a.role || 'OWNER';
      document.getElementById('muMaxOutlets').value = a.max_outlets || 3;
      document.getElementById('muMaxDevices').value = a.max_devices || 5;
      document.getElementById('muNotes').value = a.admin_notes || '';

      const sBox = document.getElementById('muSessionsBox');
      if (!d.sessions || !d.sessions.length) {
        sBox.innerHTML = '<span class="muted">Tidak ada sesi HP aktif.</span>';
      } else {
        sBox.innerHTML = d.sessions.map((s) =>
          '<div class="row" style="justify-content:space-between;border-bottom:1px solid #eef2f0;padding:6px 0">' +
            '<span><strong>' + esc(s.device_name || s.device_id) + '</strong> (' + esc(s.platform) + ') · <code>' + esc(s.device_id) + '</code></span>' +
            '<button type="button" class="danger" onclick="revokeSingleSession(\'' + esc(a.account_id) + '\',\'' + esc(s.session_id) + '\')">Cabut Sesi</button>' +
          '</div>'
        ).join('');
      }

      const lBox = document.getElementById('muLicensesBox');
      if (!d.licenses || !d.licenses.length) {
        lBox.innerHTML = '<span class="muted">Belum ada record lisensi untuk tenant ini.</span>';
      } else {
        lBox.innerHTML = d.licenses.map((l) =>
          '<div class="row" style="justify-content:space-between;border-bottom:1px solid #eef2f0;padding:6px 0">' +
            '<span><code>' + esc(l.device_id) + '</code> · <strong>' + esc(l.tier) + '</strong> (' + esc(l.state) + ')</span>' +
            '<button type="button" class="secondary" onclick="unbindDeviceHw(\'' + esc(l.device_id) + '\')">Unbind HW-ID</button>' +
          '</div>'
        ).join('');
      }

      const oBox = document.getElementById('muOutletsBox');
      if (!d.outlets || !d.outlets.length) {
        oBox.innerHTML = '<span class="muted">Belum ada merchant UMKM tersinkron.</span>';
      } else {
        oBox.innerHTML = d.outlets.map((o) =>
          '<div style="padding:4px 0"><strong>' + esc(o.name) + '</strong> (<code>' + esc(o.outlet_id) + '</code>) · ' + o.entry_count + ' transaksi · sync ' + fmtTimeAgo(o.updated_at_unix) + '</div>'
        ).join('');
      }
    }

    function closeManageUserModal() {
      document.getElementById('manageUserModal').classList.add('hidden');
      currentManageAccountId = null;
    }

    async function submitUpdateUser(ev) {
      ev.preventDefault();
      if (!currentManageAccountId) return;
      const ed = document.getElementById('muEdition').value;
      const modeMap = { umkm: 'PPOB_BRILINK', fnb: 'CAFE_FNB', kelontong: 'KELONTONG', retail: 'RETAIL', all: 'RETAIL' };
      const res = await fetch('/v1/admin/cloud-accounts/' + encodeURIComponent(currentManageAccountId), {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: document.getElementById('muName').value.trim(),
          store_name: document.getElementById('muStore').value.trim(),
          edition_id: ed,
          business_mode: modeMap[ed] || 'RETAIL',
          role: document.getElementById('muRole').value,
          max_outlets: Number(document.getElementById('muMaxOutlets').value) || 3,
          max_devices: Number(document.getElementById('muMaxDevices').value) || 5,
          admin_notes: document.getElementById('muNotes').value.trim(),
        }),
      });
      document.getElementById('muMsg').innerHTML = res.ok
        ? '<div class="ok-msg">Profil &amp; kuota berhasil disimpan.</div>'
        : '<div class="err">Gagal menyimpan perubahan.</div>';
      await loadCloudAccounts();
    }

    async function submitGrantLicense() {
      if (!currentManageAccountId) return;
      const res = await fetch('/v1/admin/cloud-accounts/' + encodeURIComponent(currentManageAccountId) + '/license', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tier: document.getElementById('muLicTier').value,
          duration_days: Number(document.getElementById('muLicDays').value) || 30,
        }),
      });
      document.getElementById('muMsg').innerHTML = res.ok
        ? '<div class="ok-msg">Lisensi berhasil diterapkan!</div>'
        : '<div class="err">Gagal menerapkan lisensi.</div>';
      await openManageUserModal(currentManageAccountId);
      await loadCloudAccounts();
    }

    async function revokeSingleSession(accId, sessId) {
      if (!confirm('Cabut sesi HP ini?')) return;
      await fetch('/v1/admin/cloud-accounts/' + encodeURIComponent(accId) + '/sessions/' + encodeURIComponent(sessId) + '/revoke', { method: 'POST', credentials: 'same-origin' });
      await openManageUserModal(accId);
      await loadCloudAccounts();
    }

    async function unbindDeviceHw(deviceId) {
      if (!confirm('Lepas ikatan HW-ID untuk perangkat ' + deviceId + '?')) return;
      await fetch('/v1/admin/licenses/' + encodeURIComponent(deviceId) + '/unbind-device', { method: 'POST', credentials: 'same-origin' });
      if (currentManageAccountId) await openManageUserModal(currentManageAccountId);
    }

    async function submitAdminResetPass() {
      if (!currentManageAccountId) return;
      const pw = document.getElementById('muNewPass').value;
      if (pw.length < 8) { alert('Password baru minimal 8 karakter.'); return; }
      if (!confirm('Reset password akun ini & logout semua HP-nya?')) return;
      const res = await fetch('/v1/admin/cloud-accounts/' + encodeURIComponent(currentManageAccountId) + '/reset-password', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_password: pw }),
      });
      document.getElementById('muMsg').innerHTML = res.ok
        ? '<div class="ok-msg">Password berhasil direset &amp; seluruh sesi dicabut.</div>'
        : '<div class="err">Gagal mereset password.</div>';
      document.getElementById('muNewPass').value = '';
      await openManageUserModal(currentManageAccountId);
    }

    async function submitAdminDeleteAccount() {
      if (!currentManageAccountId) return;
      if (!confirm('PERINGATAN: Hapus permanen akun ini beserta semua sesinya?')) return;
      const res = await fetch('/v1/admin/cloud-accounts/' + encodeURIComponent(currentManageAccountId), {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (res.ok) {
        closeManageUserModal();
        await Promise.all([loadCloudAccounts(), loadSecurityEvents()]);
      }
    }

    async function toggleCloudAccount(id) {
      if (!confirm('Ubah status aktif/blokir akun ' + id + '?')) return;
      await fetch('/v1/admin/cloud-accounts/' + encodeURIComponent(id) + '/toggle-disable', { method: 'POST', credentials: 'same-origin' });
      await loadCloudAccounts();
    }

    async function revokeCloudSessions(id) {
      if (!confirm('Cabut semua sesi aktif akun ' + id + '?')) return;
      await fetch('/v1/admin/cloud-accounts/' + encodeURIComponent(id) + '/revoke-sessions', { method: 'POST', credentials: 'same-origin' });
      await loadCloudAccounts();
    }

    async function loadSecurityEvents() {
      try {
        const res = await fetch('/v1/admin/security/events', { credentials: 'same-origin' });
        if (res.status === 401) { showLogin('Sesi berakhir, silakan login ulang.'); return; }
        if (!res.ok) return;
        const list = await res.json();
        const tb = document.getElementById('secTbody');
        if (!list.length) {
          tb.innerHTML = '<tr><td colspan="5" class="muted">Aman — belum ada insiden abuse/tamper tercatat.</td></tr>';
          return;
        }
        tb.innerHTML = list.map((ev) => {
          const sevCls = ev.severity === 'HIGH' ? 'EXPIRED' : 'PENDING';
          return '<tr>' +
            '<td>' + fmtTimeAgo(ev.created_at_unix) + '</td>' +
            '<td><code>' + esc(ev.event_type) + '</code></td>' +
            '<td><span class="badge ' + sevCls + '">' + esc(ev.severity) + '</span></td>' +
            '<td>' + esc(ev.source_ip || '-') + (ev.install_id ? '<br/><span class="muted">' + esc(ev.install_id) + '</span>' : '') + '</td>' +
            '<td>' + esc(ev.detail) + '</td>' +
          '</tr>';
        }).join('');
      } catch (_e) {}
    }

    async function revokeDevice(deviceId) {
      if (!confirm('Cabut (REVOKE) lisensi perangkat ' + deviceId + '? Perangkat akan masuk mode blokir pada sinkronisasi berikutnya.')) return;
      const res = await fetch('/v1/admin/licenses/' + encodeURIComponent(deviceId) + '/revoke', {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (res.status === 401) { showLogin('Sesi berakhir, silakan login ulang.'); return; }
      if (!res.ok) { alert('Gagal revoke: ' + res.status); return; }
      await Promise.all([loadTelemetry(), loadSecurityEvents()]);
    }

    function setLeadFilter(filter, btn) {
      currentLeadFilter = filter;
      document.querySelectorAll('#leadFilterTabs .tab-btn').forEach((b) => b.classList.remove('active'));
      if (btn) btn.classList.add('active');
      renderInstallTable();
    }

    async function loadTelemetry() {
      try {
        const res = await fetch('/v1/admin/telemetry/summary', { credentials: 'same-origin' });
        if (res.status === 401) { showLogin('Sesi berakhir, silakan login ulang.'); return; }
        if (!res.ok) throw new Error('Gagal memuat telemetry (' + res.status + ')');
        const d = await res.json();
        document.getElementById('kpiTotal').textContent = Number(d.total_installs || 0).toLocaleString('id-ID');
        document.getElementById('kpiDau').textContent = Number(d.active_24h || 0).toLocaleString('id-ID');
        document.getElementById('kpiWau').textContent = Number(d.active_7d || 0).toLocaleString('id-ID');
        document.getElementById('kpiHot').textContent = Number(d.hot_leads_count || 0).toLocaleString('id-ID');
        document.getElementById('kpiNew7d').textContent = Number(d.new_installs_7d || 0).toLocaleString('id-ID');
        document.getElementById('kpiClicks').textContent = Number(d.download_clicks_total || 0).toLocaleString('id-ID');

        const chips = [];
        if (d.by_platform) {
          chips.push('Android: ' + (d.by_platform.android || 0));
          chips.push('Windows: ' + (d.by_platform.windows || 0));
          if (d.by_platform.web) chips.push('Web: ' + d.by_platform.web);
        }
        if (d.by_channel) {
          chips.push('Prod: ' + (d.by_channel.production || 0));
          chips.push('Exp: ' + (d.by_channel.experimental || 0));
        }
        if (Array.isArray(d.by_version)) {
          d.by_version.slice(0, 6).forEach((v) => chips.push('v' + v.version + ': ' + v.count));
        }
        document.getElementById('telemetryBreakdown').innerHTML = chips.map((c) => '<span class="chip">' + esc(c) + '</span>').join('');
        telemetryInstalls = Array.isArray(d.installs) ? d.installs : [];
        renderInstallTable();
      } catch (e) {
        document.getElementById('err').textContent = e.message;
      }
    }

    function renderInstallTable() {
      const tb = document.getElementById('installsTbody');
      const q = (document.getElementById('leadSearch').value || '').trim().toLowerCase();
      const nowSec = Math.floor(Date.now() / 1000);
      const filtered = telemetryInstalls.filter((r) => {
        if (currentLeadFilter === 'hot' && !r.is_hot_lead) return false;
        if (currentLeadFilter === 'trial' && r.license_state === 'ACTIVE') return false;
        if (currentLeadFilter === 'active' && r.license_state !== 'ACTIVE') return false;
        if (currentLeadFilter === 'inactive' && (nowSec - Number(r.last_seen_unix || 0)) < 7 * 86400) return false;
        if (q) {
          const hay = (r.store_name + ' ' + r.store_phone + ' ' + r.store_address + ' ' + r.install_id + ' ' + r.app_version).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      if (!filtered.length) {
        tb.innerHTML = '<tr><td colspan="7" class="muted">Belum ada data perangkat pada filter ini.</td></tr>';
        return;
      }
      tb.innerHTML = filtered.map((r) => {
        const wa = buildWaLink(r.store_phone, r.store_name);
        const stateCls = ['ACTIVE', 'TRIAL', 'UNLINKED'].includes(r.license_state) ? r.license_state : 'PENDING';
        return '<tr>' +
          '<td><strong>' + esc(r.store_name || '(Belum isi nama toko)') + '</strong>' +
            (r.is_hot_lead ? ' <span class="badge HOT">HOT LEAD</span>' : '') +
            '<br/><span class="muted">' + esc(r.store_address || r.install_id) + '</span></td>' +
          '<td>' + esc(r.store_phone || '-') + '</td>' +
          '<td><strong>' + Number(r.tx_count_30d || 0) + '</strong> tx/30h<br/><span class="muted">' + Number(r.product_count || 0) + ' produk</span></td>' +
          '<td><span class="badge ' + stateCls + '">' + esc(r.license_state) + '</span><br/><span class="muted">' + esc(r.license_tier) + '</span></td>' +
          '<td>' + esc(r.platform) + ' • <code>v' + esc(r.app_version) + '</code><br/><span class="muted">' + esc(r.channel) + '</span></td>' +
          '<td>' + fmtTimeAgo(r.last_seen_unix) + '<br/><span class="muted">' + Number(r.ping_count || 1) + 'x ping</span></td>' +
          '<td>' +
            (wa ? '<a class="wa-btn" target="_blank" rel="noopener" href="' + wa + '">Chat WA</a> ' : '') +
            (r.license_state !== 'REVOKED' ? '<button type="button" class="danger" style="padding:5px 8px;font-size:11px;margin-top:4px" onclick="revokeDevice(\'' + esc(r.install_id) + '\')">Revoke</button>' : '<span class="badge EXPIRED">REVOKED</span>') +
          '</td>' +
        '</tr>';
      }).join('');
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
