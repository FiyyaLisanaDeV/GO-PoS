/// Admin Panel HTML profesional built-in dengan Analitik Real-Time (100% data live DB, nol dummy),
/// Centralized Account Management, Billing QRIS, Telemetry Leads, & Audit Keamanan.
/// Disajikan pada `GET /admin` & `GET /admin/` oleh license-server.
pub const ADMIN_PANEL_HTML: &str = r##"<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>GO PoS &amp; GO UMKM — SaaS Control Plane</title>
  <style>
    :root {
      --bg: #f1f5f9;
      --surface: #ffffff;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #64748b;
      --brand: #0f4c3a;
      --brand-dark: #093528;
      --brand-soft: #ecfdf5;
      --accent: #0b4f8a;
      --warn: #d97706;
      --warn-soft: #fffbeb;
      --danger: #dc2626;
      --danger-soft: #fef2f2;
      --radius: 16px;
    }
    * { box-sizing: border-box; }
    body {
      font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      margin: 0;
      padding: 0;
      min-height: 100vh;
      font-variant-numeric: tabular-nums;
    }
    .login-wrap { max-width: 400px; margin: 56px auto; padding: 0 16px; }
    .shell-header {
      background: linear-gradient(135deg, var(--brand-dark) 0%, var(--brand) 60%, #145c47 100%);
      color: #fff;
      padding: 16px 16px 14px;
      position: sticky;
      top: 0;
      z-index: 30;
      box-shadow: 0 4px 18px rgba(9, 53, 40, .18);
    }
    .shell-header-inner {
      max-width: 1120px;
      margin: 0 auto;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .brand-title { margin: 0; font-size: 17px; font-weight: 800; letter-spacing: -0.01em; display: flex; align-items: center; gap: 8px; }
    .live-pill {
      display: inline-flex; align-items: center; gap: 5px;
      font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;
      background: rgba(255,255,255,.14); color: #a7f3d0; padding: 3px 8px; border-radius: 999px;
    }
    .live-dot { width: 7px; height: 7px; border-radius: 50%; background: #34d399; display: inline-block; }
    .header-meta { font-size: 11.5px; color: rgba(255,255,255,.78); margin-top: 3px; }
    .header-actions { display: flex; gap: 8px; align-items: center; }
    .btn-ghost { background: rgba(255,255,255,.14); color: #fff; border: 1px solid rgba(255,255,255,.22); padding: 8px 12px; border-radius: 10px; font-size: 12px; font-weight: 700; cursor: pointer; }
    .btn-ghost:hover { background: rgba(255,255,255,.24); }
    .btn-ghost-danger { background: rgba(220,38,38,.22); color: #fecaca; border: 1px solid rgba(254,202,202,.32); }

    .nav-bar {
      background: #fff;
      border-bottom: 1px solid var(--border);
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }
    .nav-bar-inner {
      max-width: 1120px;
      margin: 0 auto;
      display: flex;
      gap: 4px;
      padding: 8px 12px;
    }
    .nav-tab {
      background: transparent;
      color: var(--muted);
      border: 0;
      border-radius: 10px;
      padding: 9px 14px;
      font-size: 12.5px;
      font-weight: 700;
      white-space: nowrap;
      cursor: pointer;
    }
    .nav-tab:hover { background: #f8fafc; color: var(--text); }
    .nav-tab.active { background: var(--brand-soft); color: var(--brand); }

    .wrap { max-width: 1120px; margin: 0 auto; padding: 16px 14px 48px; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 18px;
      box-shadow: 0 1px 3px rgba(15, 23, 42, .04);
      margin-bottom: 14px;
    }
    .topbar { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    h1 { margin: 0 0 6px; font-size: 19px; color: var(--brand); }
    h2 { margin: 0 0 4px; font-size: 15px; font-weight: 800; color: var(--text); }
    h3 { margin: 0 0 8px; font-size: 13px; font-weight: 800; color: var(--text); text-transform: uppercase; letter-spacing: 0.03em; }
    label { display: block; font-size: 12px; font-weight: 700; color: #334155; margin: 10px 0 4px; }
    .muted { color: var(--muted); font-size: 12px; margin: 0; }
    .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 10px; }
    input, textarea, select {
      padding: 9px 12px;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      font-size: 13px;
      width: 100%;
      background: #fff;
      color: var(--text);
    }
    textarea { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12px; resize: vertical; }
    button {
      background: var(--brand);
      color: #fff;
      border: 0;
      border-radius: 10px;
      padding: 9px 14px;
      font-weight: 700;
      cursor: pointer;
      font-size: 12px;
    }
    button:hover { background: var(--brand-dark); }
    button.full { width: 100%; margin-top: 14px; padding: 12px; font-size: 13px; }
    button.secondary { background: #f1f5f9; color: #1e293b; border: 1px solid #cbd5e1; }
    button.secondary:hover { background: #e2e8f0; }
    button.danger { background: var(--danger-soft); color: var(--danger); border: 1px solid #fecaca; }
    button.danger:hover { background: #fee2e2; }
    button.approve { background: var(--brand); padding: 7px 11px; font-size: 11.5px; }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
      gap: 10px;
      margin-bottom: 14px;
    }
    .kpi {
      background: #fff;
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 14px;
      position: relative;
      overflow: hidden;
    }
    .kpi::before {
      content: "";
      position: absolute;
      top: 0; left: 0; right: 0; height: 3px;
      background: var(--brand);
    }
    .kpi.blue::before { background: var(--accent); }
    .kpi.amber::before { background: var(--warn); }
    .kpi.slate::before { background: #475569; }
    .kpi-lbl { font-size: 10.5px; font-weight: 800; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi-val { font-size: 22px; font-weight: 800; color: var(--text); line-height: 1.15; margin-top: 6px; word-break: break-word; }
    .kpi-sub { font-size: 11px; color: var(--muted); margin-top: 5px; }

    .grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: 14px;
      margin-bottom: 14px;
    }
    .alert-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 14px;
    }
    .alert-pill {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 8px 12px; border-radius: 12px; font-size: 12px; font-weight: 700; cursor: pointer;
    }
    .alert-warn { background: var(--warn-soft); color: #92400e; border: 1px solid #fde68a; }
    .alert-danger { background: var(--danger-soft); color: #991b1b; border: 1px solid #fecaca; }

    .bar-row { margin-bottom: 10px; }
    .bar-head { display: flex; justify-content: space-between; font-size: 12px; font-weight: 700; margin-bottom: 4px; }
    .bar-track { height: 9px; border-radius: 999px; background: #e2e8f0; overflow: hidden; }
    .bar-fill { height: 100%; border-radius: 999px; background: var(--brand); transition: width .35s ease; }
    .bar-fill.blue { background: var(--accent); }
    .bar-fill.amber { background: var(--warn); }

    .chart-box { width: 100%; overflow-x: auto; padding-top: 6px; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-top: 10px; min-width: 620px; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
    th { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); background: #f8fafc; }
    .badge { display: inline-block; padding: 3px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 700; }
    .PENDING { background: #fef3c7; color: #92400e; }
    .PAID, .ACTIVE { background: #d1fae5; color: #065f46; }
    .EXPIRED { background: #fee2e2; color: #991b1b; }
    .HOT { background: #fef3c7; color: #b45309; }
    .TRIAL { background: #e0f2fe; color: #075985; }
    .UNLINKED { background: #f1f5f9; color: #475569; }
    .chip-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    .chip { background: #f1f5f9; color: #334155; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 999px; border: 1px solid #e2e8f0; }
    .filter-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; margin-top: 12px; }
    .filter-tabs { display: flex; flex-wrap: wrap; gap: 6px; }
    .tab-btn { background: #f1f5f9; color: #334155; border: 1px solid #e2e8f0; padding: 6px 11px; font-size: 11.5px; border-radius: 999px; }
    .tab-btn.active { background: var(--brand); color: #fff; border-color: var(--brand); }
    .search-box { max-width: 240px; padding: 7px 11px; font-size: 12px; }
    .ok-box { background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; border-radius: 12px; padding: 12px; font-size: 12px; margin-top: 10px; }
    .warn-box { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; border-radius: 12px; padding: 12px; font-size: 12px; margin-top: 10px; }
    .err { color: var(--danger); font-size: 12px; font-weight: 700; margin-top: 8px; }
    .ok-msg { color: #047857; font-size: 12px; font-weight: 700; margin-top: 8px; }
    .wa-btn { display: inline-block; background: #16a34a; color: #fff; text-decoration: none; padding: 6px 10px; border-radius: 8px; font-size: 11.5px; font-weight: 700; white-space: nowrap; }
    .hidden { display: none !important; }
    .modal-backdrop { position: fixed; inset: 0; background: rgba(15,23,42,.55); display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 60; }
    .modal-card { width: 100%; max-width: 640px; max-height: 92vh; overflow: auto; margin: 0; }
  </style>
</head>
<body>
  <!-- Layar Login -->
  <div id="loginView" class="login-wrap hidden">
    <div class="card">
      <h1>GO PoS SaaS Control Plane</h1>
      <p class="muted">Masuk dengan akun admin VPS untuk mengakses Analitik, Centralized Account Management, &amp; Billing.</p>
      <form onsubmit="submitLogin(event)">
        <label for="loginUser">Username Admin</label>
        <input id="loginUser" type="text" autocomplete="username" required placeholder="admin" />
        <label for="loginPass">Password Admin</label>
        <input id="loginPass" type="password" autocomplete="current-password" required placeholder="Masukkan password..." />
        <button id="loginBtn" type="submit" class="full">Masuk ke Control Plane</button>
      </form>
      <div id="loginErr" class="err"></div>
    </div>
  </div>

  <!-- Dashboard Control Plane -->
  <div id="adminView" class="hidden">
    <header class="shell-header">
      <div class="shell-header-inner">
        <div>
          <div class="brand-title">
            GO PoS &amp; GO UMKM Control Plane
            <span class="live-pill"><span class="live-dot"></span> LIVE DB</span>
          </div>
          <div class="header-meta">
            Admin: <strong id="adminUserLabel">admin</strong> · Pembaruan terakhir: <span id="lastUpdatedLabel">-</span>
          </div>
        </div>
        <div class="header-actions">
          <button type="button" class="btn-ghost" onclick="loadAll()">Segarkan</button>
          <button type="button" class="btn-ghost btn-ghost-danger" onclick="logout()">Keluar</button>
        </div>
      </div>
    </header>

    <nav class="nav-bar">
      <div class="nav-bar-inner" id="mainNavTabs">
        <button type="button" class="nav-tab active" onclick="switchMainTab('overview', this)">Overview Analitik</button>
        <button type="button" class="nav-tab" onclick="switchMainTab('accounts', this)">Akun &amp; User</button>
        <button type="button" class="nav-tab" onclick="switchMainTab('billing', this)">Billing &amp; QRIS</button>
        <button type="button" class="nav-tab" onclick="switchMainTab('leads', this)">Leads &amp; Install</button>
        <button type="button" class="nav-tab" onclick="switchMainTab('security', this)">Keamanan</button>
      </div>
    </nav>

    <div class="wrap">
      <div id="err" class="err" style="margin-bottom:10px"></div>

      <!-- TAB 1: OVERVIEW ANALITIK (100% REAL DATA) -->
      <section id="tab-overview">
        <div id="opsAlertsStrip" class="alert-strip"></div>

        <div class="kpi-grid">
          <div class="kpi">
            <div class="kpi-lbl">Pendapatan Paid (Total)</div>
            <div class="kpi-val" id="anRevTotal">Rp 0</div>
            <div class="kpi-sub" id="anRev30d">30 hari: Rp 0</div>
          </div>
          <div class="kpi blue">
            <div class="kpi-lbl">Akun Cloud Terdaftar</div>
            <div class="kpi-val" id="anAccTotal">0</div>
            <div class="kpi-sub" id="anAccBreakdown">0 aktif · 0 diblokir</div>
          </div>
          <div class="kpi">
            <div class="kpi-lbl">Lisensi Berbayar Aktif</div>
            <div class="kpi-val" id="anLicPaid">0</div>
            <div class="kpi-sub" id="anLicConv">Konversi: 0% · Pro 0 / Bisnis 0</div>
          </div>
          <div class="kpi slate">
            <div class="kpi-lbl">Sesi HP Aktif Sekarang</div>
            <div class="kpi-val" id="anSessActive">0</div>
            <div class="kpi-sub" id="anLicExp7">Exp &le;7 hari: 0 · Trial: 0</div>
          </div>
          <div class="kpi blue">
            <div class="kpi-lbl">Ekosistem GO UMKM</div>
            <div class="kpi-val" id="anUmkmOutlets">0 Outlet</div>
            <div class="kpi-sub" id="anUmkmTx">0 tx (7h: 0) · Vol Rp 0</div>
          </div>
          <div class="kpi amber">
            <div class="kpi-lbl">DAU / WAU &amp; Hot Leads</div>
            <div class="kpi-val" id="anDauWau">0 / 0</div>
            <div class="kpi-sub" id="anHotLeadsSub">0 Hot Leads · 0 Install unik</div>
          </div>
        </div>

        <div class="card">
          <div class="topbar">
            <div>
              <h2>Tren 14 Hari Terakhir (Real-Time Database)</h2>
              <p class="muted">Dihitung langsung dari timestamp aktual pada database tanpa data simulasi.</p>
            </div>
            <div class="filter-tabs" id="chartMetricTabs">
              <button type="button" class="tab-btn active" onclick="setChartMetric('new_installs', this)">Install Baru</button>
              <button type="button" class="tab-btn" onclick="setChartMetric('new_accounts', this)">Akun Baru</button>
              <button type="button" class="tab-btn" onclick="setChartMetric('umkm_tx_count', this)">Transaksi UMKM</button>
              <button type="button" class="tab-btn" onclick="setChartMetric('paid_revenue_idr', this)">Pendapatan Paid</button>
            </div>
          </div>
          <div id="trendChartBox" class="chart-box">
            <p class="muted" style="padding:18px 0">Memuat grafik tren...</p>
          </div>
        </div>

        <div class="grid-2">
          <div class="card" style="margin-bottom:0">
            <h3>Distribusi Akun per Edisi</h3>
            <p class="muted" style="margin-bottom:12px">Sebaran aktual akun berdasarkan <code>edition_id</code>.</p>
            <div id="editionBarsBox"><span class="muted">Memuat...</span></div>
            <div class="chip-row" id="roleChipsBox"></div>
          </div>

          <div class="card" style="margin-bottom:0">
            <h3>Funnel Konversi SaaS &amp; Platform</h3>
            <p class="muted" style="margin-bottom:12px">Perjalanan dari instalasi hingga lisensi berbayar aktif.</p>
            <div id="funnelBarsBox"><span class="muted">Memuat...</span></div>
            <div class="chip-row" id="overviewPlatformChips"></div>
          </div>
        </div>
      </section>

      <!-- TAB 2: CENTRALIZED ACCOUNT MANAGEMENT -->
      <section id="tab-accounts" class="hidden">
        <div class="card">
          <div class="topbar">
            <div>
              <h2>Centralized Account Management (User, Lisensi, Kuota &amp; HP)</h2>
              <p class="muted">Kelola seluruh akun lintas edisi: buat user, ubah kuota outlet/HP, grant lisensi Pro/Bisnis, cabut sesi HP, unbind HW-ID, reset password, &amp; blokir/hapus akun.</p>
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
              <select id="accStatusFilter" onchange="loadCloudAccounts()" style="width:auto;padding:7px 10px;font-size:12px">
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
      </section>

      <!-- TAB 3: BILLING & QRIS -->
      <section id="tab-billing" class="hidden">
        <div class="card">
          <h2>Pengaturan QRIS Statis Penerima Pembayaran SaaS</h2>
          <p class="muted">Payload EMVCo QRIS Statis dipakai untuk membentuk QRIS Dinamis Diskon Unik pada tagihan langganan.</p>
          <div id="qrisStatusBox" class="warn-box">Memuat status QRIS...</div>
          <div class="row">
            <input id="qrisFile" type="file" accept="image/*" style="display:none" onchange="decodeQrisImage(event)" />
            <button type="button" class="secondary" onclick="document.getElementById('qrisFile').click()">Upload Foto QRIS Statis</button>
          </div>
          <div style="margin-top:10px">
            <textarea id="qrisPayload" rows="3" placeholder="Tempel string QRIS Statis di sini (000201010211...)"></textarea>
          </div>
          <div class="row">
            <button type="button" onclick="saveStaticQris()">Validasi CRC-16 &amp; Simpan QRIS Statis</button>
          </div>
          <div id="qrisMsg"></div>
        </div>

        <div class="card">
          <h2>Antrean Verifikasi Transfer &amp; QRIS Diskon Unik</h2>
          <p class="muted">Cocokkan nominal masuk dengan kolom <strong>Nominal Masuk</strong>, lalu klik <strong>Approve &amp; Aktifkan</strong>.</p>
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
      </section>

      <!-- TAB 4: LEADS & INSTALL TELEMETRY -->
      <section id="tab-leads" class="hidden">
        <div class="card">
          <div class="topbar">
            <div>
              <h2>Pantauan Instalasi Aplikasi &amp; Leads Sales</h2>
              <p class="muted">Data instalasi perangkat aktual, keaktifan 30 hari, &amp; Hot Leads siap follow-up.</p>
            </div>
            <button type="button" onclick="exportLeadsCsv()">Ekspor CSV Leads</button>
          </div>
          <div class="kpi-grid" style="margin-top:12px">
            <div class="kpi"><div class="kpi-lbl">Total Install Unik</div><div class="kpi-val" id="kpiTotal">-</div></div>
            <div class="kpi blue"><div class="kpi-lbl">Aktif 24 Jam (DAU)</div><div class="kpi-val" id="kpiDau">-</div></div>
            <div class="kpi"><div class="kpi-lbl">Aktif 7 Hari (WAU)</div><div class="kpi-val" id="kpiWau">-</div></div>
            <div class="kpi amber"><div class="kpi-lbl">Hot Leads Sales</div><div class="kpi-val" id="kpiHot">-</div></div>
            <div class="kpi slate"><div class="kpi-lbl">Install Baru (7H)</div><div class="kpi-val" id="kpiNew7">-</div></div>
            <div class="kpi slate"><div class="kpi-lbl">Klik Unduh APK</div><div class="kpi-val" id="kpiClicks">-</div></div>
          </div>
          <div class="chip-row" id="breakdownChips"></div>
          <div class="filter-bar">
            <div class="filter-tabs" id="leadFilterTabs">
              <button type="button" class="tab-btn active" onclick="setLeadFilter('all', this)">Semua</button>
              <button type="button" class="tab-btn" onclick="setLeadFilter('hot', this)">Hot Leads</button>
              <button type="button" class="tab-btn" onclick="setLeadFilter('trial', this)">Trial / Belum Pro</button>
              <button type="button" class="tab-btn" onclick="setLeadFilter('active', this)">Pro Aktif</button>
              <button type="button" class="tab-btn" onclick="setLeadFilter('churn', this)">Pasif &gt;7 Hari</button>
            </div>
            <input id="leadSearch" class="search-box" type="search" placeholder="Cari toko / WA / versi..." oninput="renderInstallTable()" />
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Toko &amp; Kontak</th>
                  <th>Platform / Versi</th>
                  <th>Aktivitas (30H)</th>
                  <th>Status</th>
                  <th>Terakhir Online</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody id="installTbody">
                <tr><td colspan="6" class="muted">Memuat daftar perangkat...</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- TAB 5: KEAMANAN & AUDIT TRAIL -->
      <section id="tab-security" class="hidden">
        <div class="card">
          <h2>Log Keamanan, Audit Admin &amp; Abuse Alerts (Live)</h2>
          <p class="muted">Mencatat aksi sensitif admin, percobaan brute-force, rate-limit API, &amp; pencabutan lisensi.</p>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Jenis Insiden</th>
                  <th>Level</th>
                  <th>IP / Target</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody id="secTbody">
                <tr><td colspan="5" class="muted">Memuat log keamanan...</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>

    <!-- Modal Buat Akun User Baru -->
    <div id="createUserModal" class="modal-backdrop hidden">
      <div class="card modal-card" style="max-width:480px">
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
              <select id="cuEdition">
                <option value="umkm">GO UMKM (PPOB &amp; BRILink)</option>
                <option value="fnb">GO PoS F&amp;B</option>
                <option value="kelontong">GO PoS Kelontong</option>
                <option value="retail">GO PoS Retail</option>
                <option value="all">GO PoS All</option>
              </select>
            </div>
            <div style="flex:1;min-width:140px">
              <label>Langsung Grant Lisensi</label>
              <select id="cuTier">
                <option value="">Trial Default</option>
                <option value="pro_monthly">Pro Bulanan (30 hari)</option>
                <option value="pro_annual">Pro Tahunan (365 hari)</option>
                <option value="bisnis_monthly">Bisnis Bulanan (30 hari)</option>
                <option value="bisnis_annual">Bisnis Tahunan (365 hari)</option>
              </select>
            </div>
          </div>
          <div class="row">
            <div style="flex:1"><label>Kuota Max Outlet</label><input id="cuMaxOutlets" type="number" min="1" max="500" value="3" /></div>
            <div style="flex:1"><label>Kuota Max HP Aktif</label><input id="cuMaxDevices" type="number" min="1" max="200" value="5" /></div>
          </div>
          <label>Catatan Admin (opsional)</label>
          <input id="cuNotes" type="text" placeholder="No. WA / catatan paket..." />
          <div id="cuErr" class="err"></div>
          <button type="submit" class="full">Simpan &amp; Buat Akun</button>
        </form>
      </div>
    </div>

    <!-- Modal Kelola Detail Akun -->
    <div id="manageUserModal" class="modal-backdrop hidden">
      <div class="card modal-card">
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
            <div style="flex:1;min-width:110px">
              <label>Edisi</label>
              <select id="muEdition">
                <option value="umkm">umkm</option><option value="fnb">fnb</option><option value="kelontong">kelontong</option><option value="retail">retail</option><option value="all">all</option>
              </select>
            </div>
            <div style="flex:1;min-width:110px">
              <label>Role</label>
              <select id="muRole">
                <option value="OWNER">OWNER</option><option value="SUPERVISOR">SUPERVISOR</option><option value="CASHIER">CASHIER</option>
              </select>
            </div>
            <div style="flex:1;min-width:85px"><label>Max Outlet</label><input id="muMaxOutlets" type="number" min="1" max="500" /></div>
            <div style="flex:1;min-width:85px"><label>Max HP</label><input id="muMaxDevices" type="number" min="1" max="200" /></div>
          </div>
          <label>Catatan Admin</label>
          <input id="muNotes" />
          <div class="row"><button type="submit">Simpan Profil &amp; Kuota</button></div>
        </form>

        <hr style="border:0;border-top:1px solid var(--border);margin:14px 0" />
        <h3>Grant / Perpanjang Lisensi Langsung</h3>
        <div class="row">
          <select id="muLicTier" style="width:auto">
            <option value="pro_monthly">pro_monthly</option>
            <option value="pro_annual">pro_annual</option>
            <option value="bisnis_monthly">bisnis_monthly</option>
            <option value="bisnis_annual">bisnis_annual</option>
            <option value="trial">trial</option>
          </select>
          <input id="muLicDays" type="number" min="1" max="3650" value="30" style="max-width:100px" />
          <button type="button" class="approve" onclick="submitGrantLicense()">Terapkan Lisensi</button>
        </div>

        <hr style="border:0;border-top:1px solid var(--border);margin:14px 0" />
        <h3>Perangkat (HP) Aktif &amp; Lisensi HW-ID</h3>
        <div id="muSessionsBox" class="muted">Memuat...</div>
        <div id="muLicensesBox" class="muted" style="margin-top:8px"></div>

        <hr style="border:0;border-top:1px solid var(--border);margin:14px 0" />
        <h3>Merchant / Outlet UMKM</h3>
        <div id="muOutletsBox" class="muted">Memuat...</div>

        <hr style="border:0;border-top:1px solid var(--border);margin:14px 0" />
        <h3>Keamanan &amp; Reset Password</h3>
        <div class="row">
          <input id="muNewPass" type="text" placeholder="Password baru (min 8 karakter)" style="max-width:250px" />
          <button type="button" class="secondary" onclick="submitAdminResetPass()">Reset Password</button>
          <button type="button" class="danger" onclick="submitAdminDeleteAccount()">Hapus Permanen</button>
        </div>
      </div>
    </div>
  </div>

  <script>
    const fmtRp = (n) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
    const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    let cachedTelemetry = null;
    let cachedAnalytics = null;
    let currentLeadFilter = 'all';
    let accEditionFilter = 'all_editions';
    let currentManageAccountId = null;
    let currentChartMetric = 'new_installs';

    function switchMainTab(tabId, btn) {
      ['overview', 'accounts', 'billing', 'leads', 'security'].forEach((id) => {
        const el = document.getElementById('tab-' + id);
        if (el) el.classList.toggle('hidden', id !== tabId);
      });
      document.querySelectorAll('#mainNavTabs .nav-tab').forEach((b) => b.classList.remove('active'));
      if (btn) {
        btn.classList.add('active');
      } else {
        const idx = ['overview', 'accounts', 'billing', 'leads', 'security'].indexOf(tabId);
        const tabs = document.querySelectorAll('#mainNavTabs .nav-tab');
        if (tabs[idx]) tabs[idx].classList.add('active');
      }
    }

    function fmtTimeAgo(unixSec) {
      if (!unixSec) return '-';
      const diff = Math.max(0, Math.floor(Date.now() / 1000) - Number(unixSec));
      if (diff < 60) return 'Baru saja';
      if (diff < 3600) return Math.floor(diff / 60) + ' mnt lalu';
      if (diff < 86400) return Math.floor(diff / 3600) + ' jam lalu';
      return Math.floor(diff / 86400) + ' hari lalu';
    }

    function showLogin(msg) {
      document.getElementById('adminView').classList.add('hidden');
      document.getElementById('loginView').classList.remove('hidden');
      document.getElementById('loginErr').textContent = msg || '';
    }

    function showAdmin(username) {
      document.getElementById('loginView').classList.add('hidden');
      document.getElementById('adminView').classList.remove('hidden');
      document.getElementById('adminUserLabel').textContent = username || 'admin';
    }

    async function checkSession() {
      try {
        const res = await fetch('/v1/admin/me', { credentials: 'same-origin' });
        if (res.ok) {
          const data = await res.json();
          showAdmin(data.username);
          await loadAll();
        } else {
          showLogin('');
        }
      } catch (_e) {
        showLogin('Gagal menghubungi server.');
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
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          err.textContent = data.error || 'Username atau password salah.';
          return;
        }
        const data = await res.json();
        document.getElementById('loginPass').value = '';
        showAdmin(data.username);
        await loadAll();
      } catch (e) {
        err.textContent = 'Koneksi gagal: ' + e.message;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Masuk ke Control Plane';
      }
    }

    async function logout() {
      await fetch('/v1/admin/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
      showLogin('Anda telah keluar dari Control Plane.');
    }

    async function loadAll() {
      document.getElementById('err').textContent = '';
      await Promise.all([
        loadAnalyticsOverview(),
        loadTelemetry(),
        loadQrisSetting(),
        loadInvoices(),
        loadSecurityEvents(),
        loadCloudAccounts(),
      ]);
      renderOverviewCrossMetrics();
      document.getElementById('lastUpdatedLabel').textContent = new Date().toLocaleTimeString('id-ID');
    }

    async function loadAnalyticsOverview() {
      try {
        const res = await fetch('/v1/admin/analytics/overview', { credentials: 'same-origin' });
        if (res.status === 401) { showLogin('Sesi berakhir, silakan login ulang.'); return; }
        if (!res.ok) return;
        cachedAnalytics = await res.json();
        renderAnalyticsOverview();
      } catch (_e) {}
    }

    function renderAnalyticsOverview() {
      const a = cachedAnalytics;
      if (!a) return;
      document.getElementById('anRevTotal').textContent = fmtRp(a.revenue.total_paid_idr);
      document.getElementById('anRev30d').textContent = '30 hari: ' + fmtRp(a.revenue.revenue_30d_idr) + ' (' + a.revenue.paid_invoices_count + ' paid)';
      document.getElementById('anAccTotal').textContent = a.accounts.total;
      document.getElementById('anAccBreakdown').textContent = a.accounts.active + ' aktif · ' + a.accounts.disabled + ' diblokir';
      document.getElementById('anLicPaid').textContent = a.licenses.active_paid_total;
      document.getElementById('anLicConv').textContent = 'Konversi: ' + a.licenses.conversion_rate_pct + '% · Pro ' + a.licenses.active_pro + ' / Bisnis ' + a.licenses.active_bisnis;
      document.getElementById('anSessActive').textContent = a.accounts.active_sessions_now;
      document.getElementById('anLicExp7').textContent = 'Exp ≤7h: ' + a.licenses.expiring_7d + ' · Trial: ' + a.licenses.trial_active;
      document.getElementById('anUmkmOutlets').textContent = a.umkm.total_outlets + ' Outlet';
      document.getElementById('anUmkmTx').textContent = a.umkm.total_entries + ' tx (7h: ' + a.umkm.entries_7d + ') · Vol ' + fmtRp(a.umkm.total_volume_idr);

      // Actionable real-time alerts (only rendered if > 0)
      const alerts = [];
      if (a.revenue.pending_invoices_count > 0) {
        alerts.push('<div class="alert-pill alert-warn" onclick="switchMainTab(\'billing\')">' +
          a.revenue.pending_invoices_count + ' Invoice Pending (' + fmtRp(a.revenue.pending_invoices_idr) + ') — Klik Verifikasi</div>');
      }
      if (a.licenses.expiring_7d > 0) {
        alerts.push('<div class="alert-pill alert-warn" onclick="switchMainTab(\'accounts\')">' +
          a.licenses.expiring_7d + ' Lisensi Berbayar Berakhir &le;7 Hari</div>');
      }
      if (a.security.high_7d > 0) {
        alerts.push('<div class="alert-pill alert-danger" onclick="switchMainTab(\'security\')">' +
          a.security.high_7d + ' Insiden Keamanan HIGH (7 Hari Terakhir)</div>');
      }
      document.getElementById('opsAlertsStrip').innerHTML = alerts.join('');

      // Edition breakdown bars
      const edMap = a.accounts.by_edition || {};
      const edEntries = Object.entries(edMap).sort((x, y) => y[1] - x[1]);
      const totalAcc = Math.max(1, a.accounts.total);
      const edBox = document.getElementById('editionBarsBox');
      if (!edEntries.length) {
        edBox.innerHTML = '<p class="muted">Belum ada akun cloud terdaftar.</p>';
      } else {
        edBox.innerHTML = edEntries.map(([ed, cnt]) => {
          const pct = Math.round((cnt / totalAcc) * 100);
          const cls = ed === 'umkm' ? 'blue' : (ed === 'fnb' ? 'amber' : '');
          return '<div class="bar-row">' +
            '<div class="bar-head"><span>' + esc(ed.toUpperCase()) + '</span><span>' + cnt + ' akun (' + pct + '%)</span></div>' +
            '<div class="bar-track"><div class="bar-fill ' + cls + '" style="width:' + pct + '%"></div></div>' +
          '</div>';
        }).join('');
      }
      const roles = Object.entries(a.accounts.by_role || {});
      document.getElementById('roleChipsBox').innerHTML = roles.map(([r, c]) => '<span class="chip">' + esc(r) + ': ' + c + '</span>').join('');

      renderTrendChart();
    }

    function renderOverviewCrossMetrics() {
      const t = cachedTelemetry;
      const a = cachedAnalytics;
      if (t) {
        document.getElementById('anDauWau').textContent = (t.active_24h || 0) + ' / ' + (t.active_7d || 0);
        document.getElementById('anHotLeadsSub').textContent = (t.hot_leads_count || 0) + ' Hot Leads · ' + (t.total_unique_installs || 0) + ' Install unik';
        const platChips = [
          'Android: ' + (t.by_platform?.android || 0),
          'Windows: ' + (t.by_platform?.windows || 0),
          'Web: ' + (t.by_platform?.web || 0),
          'Prod: ' + (t.by_channel?.production || 0),
          'Exp: ' + (t.by_channel?.experimental || 0),
        ];
        document.getElementById('overviewPlatformChips').innerHTML = platChips.map((c) => '<span class="chip">' + esc(c) + '</span>').join('');
      }
      if (a && t) {
        const steps = [
          { lbl: '1. Total Install Unik', val: t.total_unique_installs || 0, cls: '' },
          { lbl: '2. Akun Cloud Terdaftar', val: a.accounts.total || 0, cls: 'blue' },
          { lbl: '3. Hot Leads Aktif', val: t.hot_leads_count || 0, cls: 'amber' },
          { lbl: '4. Lisensi Berbayar Aktif', val: a.licenses.active_paid_total || 0, cls: '' },
        ];
        const maxVal = Math.max(1, ...steps.map((s) => s.val));
        document.getElementById('funnelBarsBox').innerHTML = steps.map((s) => {
          const pct = Math.round((s.val / maxVal) * 100);
          return '<div class="bar-row">' +
            '<div class="bar-head"><span>' + s.lbl + '</span><span>' + s.val + '</span></div>' +
            '<div class="bar-track"><div class="bar-fill ' + s.cls + '" style="width:' + pct + '%"></div></div>' +
          '</div>';
        }).join('');
      }
    }

    function setChartMetric(metric, btn) {
      currentChartMetric = metric;
      document.querySelectorAll('#chartMetricTabs .tab-btn').forEach((b) => b.classList.remove('active'));
      if (btn) btn.classList.add('active');
      renderTrendChart();
    }

    function renderTrendChart() {
      const box = document.getElementById('trendChartBox');
      if (!cachedAnalytics || !cachedAnalytics.daily_series) return;
      const series = cachedAnalytics.daily_series;
      const vals = series.map((d) => Number(d[currentChartMetric] || 0));
      const maxV = Math.max(1, ...vals);
      const isMoney = currentChartMetric === 'paid_revenue_idr';
      const w = 680, h = 175, padL = 12, padR = 12, padT = 22, padB = 30;
      const innerW = w - padL - padR;
      const innerH = h - padT - padB;
      const step = innerW / series.length;
      const barW = Math.max(18, step - 12);
      const fill = currentChartMetric === 'umkm_tx_count' ? '#0b4f8a' : (isMoney ? '#0f4c3a' : '#145c47');

      let svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;min-width:520px;height:auto;display:block">';
      svg += '<line x1="' + padL + '" y1="' + (padT + innerH) + '" x2="' + (w - padR) + '" y2="' + (padT + innerH) + '" stroke="#cbd5e1" stroke-width="1"/>';
      series.forEach((d, i) => {
        const v = vals[i];
        const bh = v > 0 ? Math.max(4, Math.round((v / maxV) * innerH)) : 2;
        const x = Math.round(padL + i * step + (step - barW) / 2);
        const y = padT + innerH - bh;
        const dt = new Date(d.day_unix * 1000);
        const lbl = dt.getDate() + '/' + (dt.getMonth() + 1);
        const valLbl = v > 0 ? (isMoney ? Math.round(v / 1000) + 'k' : String(v)) : '';
        svg += '<rect x="' + x + '" y="' + y + '" width="' + barW + '" height="' + bh + '" rx="5" fill="' + (v > 0 ? fill : '#e2e8f0') + '"><title>' + lbl + ': ' + (isMoney ? fmtRp(v) : v) + '</title></rect>';
        if (valLbl) {
          svg += '<text x="' + (x + barW / 2) + '" y="' + (y - 5) + '" text-anchor="middle" font-size="10" font-weight="700" fill="#0f172a">' + valLbl + '</text>';
        }
        svg += '<text x="' + (x + barW / 2) + '" y="' + (h - 10) + '" text-anchor="middle" font-size="10" fill="#64748b">' + lbl + '</text>';
      });
      svg += '</svg>';
      box.innerHTML = svg;
    }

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
          otpBox.innerHTML = '<div class="warn-box"><strong>OTP Sandbox Aktif:</strong> ' +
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
              '<button class="approve" style="background:' + (a.is_disabled ? '#0f4c3a' : '#dc2626') + '" onclick="toggleCloudAccount(\'' + esc(a.account_id) + '\')">' + (a.is_disabled ? 'Aktifkan' : 'Blokir') + '</button>' +
            '</td>' +
          '</tr>';
        }).join('');
      } catch (_e) {}
    }

    function openCreateUserModal() { document.getElementById('cuErr').textContent = ''; document.getElementById('createUserModal').classList.remove('hidden'); }
    function closeCreateUserModal() { document.getElementById('createUserModal').classList.add('hidden'); }
    async function submitCreateUser(ev) {
      ev.preventDefault();
      const err = document.getElementById('cuErr');
      err.textContent = '';
      const ed = document.getElementById('cuEdition').value;
      const modeMap = { umkm: 'PPOB_BRILINK', fnb: 'CAFE_FNB', kelontong: 'KELONTONG', retail: 'RETAIL', all: 'RETAIL' };
      const tier = document.getElementById('cuTier').value;
      const days = tier.includes('annual') ? 365 : 30;
      const res = await fetch('/v1/admin/cloud-accounts', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: document.getElementById('cuEmail').value.trim(),
          password: document.getElementById('cuPass').value,
          full_name: document.getElementById('cuName').value.trim(),
          store_name: document.getElementById('cuStore').value.trim(),
          edition_id: ed, business_mode: modeMap[ed] || 'RETAIL',
          max_outlets: Number(document.getElementById('cuMaxOutlets').value) || 3,
          max_devices: Number(document.getElementById('cuMaxDevices').value) || 5,
          admin_notes: document.getElementById('cuNotes').value.trim(),
          grant_tier: tier || null, grant_days: tier ? days : null,
        }),
      });
      if (!res.ok) { const d = await res.json().catch(() => ({})); err.textContent = d.error || ('Gagal (' + res.status + ')'); return; }
      closeCreateUserModal();
      await loadAll();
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

      document.getElementById('muSessionsBox').innerHTML = (!d.sessions || !d.sessions.length)
        ? '<span class="muted">Tidak ada sesi HP aktif.</span>'
        : d.sessions.map((s) =>
            '<div class="row" style="justify-content:space-between;border-bottom:1px solid #f1f5f9;padding:6px 0">' +
              '<span><strong>' + esc(s.device_name || s.device_id) + '</strong> (' + esc(s.platform) + ') · <code>' + esc(s.device_id) + '</code></span>' +
              '<button type="button" class="danger" onclick="revokeSingleSession(\'' + esc(a.account_id) + '\',\'' + esc(s.session_id) + '\')">Cabut Sesi</button>' +
            '</div>'
          ).join('');

      document.getElementById('muLicensesBox').innerHTML = (!d.licenses || !d.licenses.length)
        ? '<span class="muted">Belum ada record lisensi untuk tenant ini.</span>'
        : d.licenses.map((l) =>
            '<div class="row" style="justify-content:space-between;border-bottom:1px solid #f1f5f9;padding:6px 0">' +
              '<span><code>' + esc(l.device_id) + '</code> · <strong>' + esc(l.tier) + '</strong> (' + esc(l.state) + ')</span>' +
              '<button type="button" class="secondary" onclick="unbindDeviceHw(\'' + esc(l.device_id) + '\')">Unbind HW-ID</button>' +
            '</div>'
          ).join('');

      document.getElementById('muOutletsBox').innerHTML = (!d.outlets || !d.outlets.length)
        ? '<span class="muted">Belum ada merchant UMKM tersinkron.</span>'
        : d.outlets.map((o) =>
            '<div style="padding:4px 0"><strong>' + esc(o.name) + '</strong> (<code>' + esc(o.outlet_id) + '</code>) · ' + o.entry_count + ' tx · sync ' + fmtTimeAgo(o.updated_at_unix) + '</div>'
          ).join('');
    }
    function closeManageUserModal() { document.getElementById('manageUserModal').classList.add('hidden'); currentManageAccountId = null; }

    async function submitUpdateUser(ev) {
      ev.preventDefault();
      if (!currentManageAccountId) return;
      const ed = document.getElementById('muEdition').value;
      const modeMap = { umkm: 'PPOB_BRILINK', fnb: 'CAFE_FNB', kelontong: 'KELONTONG', retail: 'RETAIL', all: 'RETAIL' };
      const res = await fetch('/v1/admin/cloud-accounts/' + encodeURIComponent(currentManageAccountId), {
        method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: document.getElementById('muName').value.trim(),
          store_name: document.getElementById('muStore').value.trim(),
          edition_id: ed, business_mode: modeMap[ed] || 'RETAIL',
          role: document.getElementById('muRole').value,
          max_outlets: Number(document.getElementById('muMaxOutlets').value) || 3,
          max_devices: Number(document.getElementById('muMaxDevices').value) || 5,
          admin_notes: document.getElementById('muNotes').value.trim(),
        }),
      });
      document.getElementById('muMsg').innerHTML = res.ok ? '<div class="ok-msg">Profil &amp; kuota disimpan.</div>' : '<div class="err">Gagal menyimpan.</div>';
      await loadAll();
    }

    async function submitGrantLicense() {
      if (!currentManageAccountId) return;
      const res = await fetch('/v1/admin/cloud-accounts/' + encodeURIComponent(currentManageAccountId) + '/license', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier: document.getElementById('muLicTier').value, duration_days: Number(document.getElementById('muLicDays').value) || 30 }),
      });
      document.getElementById('muMsg').innerHTML = res.ok ? '<div class="ok-msg">Lisensi diterapkan!</div>' : '<div class="err">Gagal menerapkan lisensi.</div>';
      await openManageUserModal(currentManageAccountId);
      await loadAll();
    }

    async function revokeSingleSession(accId, sessId) {
      if (!confirm('Cabut sesi HP ini?')) return;
      await fetch('/v1/admin/cloud-accounts/' + encodeURIComponent(accId) + '/sessions/' + encodeURIComponent(sessId) + '/revoke', { method: 'POST', credentials: 'same-origin' });
      await openManageUserModal(accId);
      await loadAll();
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
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_password: pw }),
      });
      document.getElementById('muMsg').innerHTML = res.ok ? '<div class="ok-msg">Password direset &amp; sesi dicabut.</div>' : '<div class="err">Gagal reset password.</div>';
      document.getElementById('muNewPass').value = '';
      await openManageUserModal(currentManageAccountId);
    }

    async function submitAdminDeleteAccount() {
      if (!currentManageAccountId) return;
      if (!confirm('PERINGATAN: Hapus permanen akun ini?')) return;
      const res = await fetch('/v1/admin/cloud-accounts/' + encodeURIComponent(currentManageAccountId), { method: 'DELETE', credentials: 'same-origin' });
      if (res.ok) { closeManageUserModal(); await loadAll(); }
    }

    async function toggleCloudAccount(id) {
      if (!confirm('Ubah status aktif/blokir akun ' + id + '?')) return;
      await fetch('/v1/admin/cloud-accounts/' + encodeURIComponent(id) + '/toggle-disable', { method: 'POST', credentials: 'same-origin' });
      await loadAll();
    }

    async function loadSecurityEvents() {
      try {
        const res = await fetch('/v1/admin/security/events', { credentials: 'same-origin' });
        if (!res.ok) return;
        const list = await res.json();
        const tb = document.getElementById('secTbody');
        if (!list.length) { tb.innerHTML = '<tr><td colspan="5" class="muted">Aman — belum ada insiden tercatat.</td></tr>'; return; }
        tb.innerHTML = list.map((ev) => {
          const sevCls = ev.severity === 'HIGH' ? 'EXPIRED' : 'PENDING';
          return '<tr><td>' + fmtTimeAgo(ev.created_at_unix) + '</td><td><code>' + esc(ev.event_type) + '</code></td><td><span class="badge ' + sevCls + '">' + esc(ev.severity) + '</span></td><td>' + esc(ev.source_ip || '-') + (ev.install_id ? '<br/><span class="muted">' + esc(ev.install_id) + '</span>' : '') + '</td><td>' + esc(ev.detail) + '</td></tr>';
        }).join('');
      } catch (_e) {}
    }

    async function revokeDevice(deviceId) {
      if (!confirm('Cabut (REVOKE) lisensi perangkat ' + deviceId + '?')) return;
      const res = await fetch('/v1/admin/licenses/' + encodeURIComponent(deviceId) + '/revoke', { method: 'POST', credentials: 'same-origin' });
      if (res.ok) await loadAll();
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
        if (!res.ok) return;
        const data = await res.json();
        cachedTelemetry = data;
        document.getElementById('kpiTotal').textContent = data.total_unique_installs ?? 0;
        document.getElementById('kpiDau').textContent = data.active_24h ?? 0;
        document.getElementById('kpiWau').textContent = data.active_7d ?? 0;
        document.getElementById('kpiHot').textContent = data.hot_leads_count ?? 0;
        document.getElementById('kpiNew7').textContent = data.new_installs_7d ?? 0;
        document.getElementById('kpiClicks').textContent = data.download_clicks_total ?? 0;

        const chips = [
          'Android: ' + (data.by_platform?.android || 0),
          'Windows: ' + (data.by_platform?.windows || 0),
          'Web: ' + (data.by_platform?.web || 0),
          'Prod: ' + (data.by_channel?.production || 0),
          'Exp: ' + (data.by_channel?.experimental || 0),
        ];
        Object.entries(data.by_version || {}).forEach(([v, c]) => chips.push('v' + v + ': ' + c));
        document.getElementById('breakdownChips').innerHTML = chips.map((c) => '<span class="chip">' + esc(c) + '</span>').join('');
        renderInstallTable();
      } catch (_e) {}
    }

    function renderInstallTable() {
      const tb = document.getElementById('installTbody');
      if (!cachedTelemetry || !Array.isArray(cachedTelemetry.installs)) return;
      const q = (document.getElementById('leadSearch')?.value || '').trim().toLowerCase();
      const nowSec = Math.floor(Date.now() / 1000);
      const list = cachedTelemetry.installs.filter((item) => {
        if (currentLeadFilter === 'hot' && !item.is_hot_lead) return false;
        if (currentLeadFilter === 'trial' && item.license_state === 'ACTIVE') return false;
        if (currentLeadFilter === 'active' && item.license_state !== 'ACTIVE') return false;
        if (currentLeadFilter === 'churn' && (nowSec - item.last_seen_unix) < 7 * 86400) return false;
        if (q) {
          const hay = [item.store_name, item.store_phone, item.platform, item.app_version, item.install_id].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      if (!list.length) { tb.innerHTML = '<tr><td colspan="6" class="muted">Belum ada perangkat sesuai filter.</td></tr>'; return; }
      tb.innerHTML = list.map((it) => {
        const phoneDigits = String(it.store_phone || '').replace(/[^0-9]/g, '');
        const waNum = phoneDigits.startsWith('0') ? ('62' + phoneDigits.slice(1)) : phoneDigits;
        const waBtn = waNum.length >= 9 ? '<a class="wa-btn" target="_blank" rel="noopener" href="https://wa.me/' + waNum + '">Chat WA</a>' : '<span class="muted">-</span>';
        const stCls = ['ACTIVE','TRIAL'].includes(it.license_state) ? it.license_state : 'UNLINKED';
        return '<tr>' +
          '<td><strong>' + esc(it.store_name || '(Belum isi toko)') + '</strong><br/><span class="muted">' + esc(it.store_phone || 'Tanpa WA') + '</span></td>' +
          '<td><strong>' + esc(it.platform) + '</strong> · v' + esc(it.app_version) + '<br/><span class="muted">' + esc(it.channel) + '</span></td>' +
          '<td><strong>' + (it.tx_count_30d || 0) + '</strong> nota · ' + (it.product_count || 0) + ' produk</td>' +
          '<td><span class="badge ' + stCls + '">' + esc(it.license_state || 'UNLINKED') + '</span>' + (it.is_hot_lead ? ' <span class="badge HOT">HOT</span>' : '') + '</td>' +
          '<td>' + fmtTimeAgo(it.last_seen_unix) + '</td>' +
          '<td>' + waBtn + ' <button type="button" class="danger" style="padding:5px 8px;font-size:11px;margin-left:4px" onclick="revokeDevice(\'' + esc(it.install_id) + '\')">Revoke</button></td>' +
        '</tr>';
      }).join('');
    }

    function exportLeadsCsv() { window.location.href = '/v1/admin/telemetry/export.csv'; }

    async function loadQrisSetting() {
      const box = document.getElementById('qrisStatusBox');
      try {
        const res = await fetch('/v1/admin/settings/qris', { credentials: 'same-origin' });
        if (!res.ok) return;
        const data = await res.json();
        if (data.configured) {
          box.className = 'ok-box';
          box.innerHTML = '<strong>QRIS Statis Aktif</strong> (' + esc(data.source) + ') — Merchant: <strong>' + esc(data.merchant_name || '-') + '</strong>';
          if (data.qris_payload) document.getElementById('qrisPayload').value = data.qris_payload;
        } else {
          box.className = 'warn-box';
          box.textContent = 'QRIS Statis belum dikonfigurasi.';
        }
      } catch (_e) {}
    }

    async function decodeQrisImage(ev) {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const msg = document.getElementById('qrisMsg');
      if (!('BarcodeDetector' in window)) { msg.innerHTML = '<div class="err">Browser tidak mendukung BarcodeDetector; tempel string manual.</div>'; return; }
      try {
        const bmp = await createImageBitmap(file);
        const det = new BarcodeDetector({ formats: ['qr_code'] });
        const codes = await det.detect(bmp);
        if (!codes.length) { msg.innerHTML = '<div class="err">QR tidak terdeteksi.</div>'; return; }
        document.getElementById('qrisPayload').value = codes[0].rawValue.trim();
        msg.innerHTML = '<div class="ok-msg">QR terbaca! Klik Simpan.</div>';
      } catch (e) { msg.innerHTML = '<div class="err">Gagal baca QR: ' + esc(e.message) + '</div>'; }
    }

    async function saveStaticQris() {
      const msg = document.getElementById('qrisMsg');
      const payload = document.getElementById('qrisPayload').value.trim();
      const res = await fetch('/v1/admin/settings/qris', {
        method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qris_payload: payload }),
      });
      const data = await res.json().catch(() => ({}));
      msg.innerHTML = res.ok ? '<div class="ok-msg">QRIS Statis tersimpan!</div>' : '<div class="err">' + esc(data.error || 'Gagal simpan') + '</div>';
      if (res.ok) await loadQrisSetting();
    }

    async function loadInvoices() {
      const tb = document.getElementById('tbody');
      try {
        const res = await fetch('/v1/admin/invoices', { credentials: 'same-origin' });
        if (!res.ok) return;
        const rows = await res.json();
        if (!rows.length) { tb.innerHTML = '<tr><td colspan="7" class="muted">Belum ada tagihan.</td></tr>'; return; }
        tb.innerHTML = rows.map((r) => '<tr>' +
          '<td><code>' + esc(r.invoice_id) + '</code></td>' +
          '<td><strong>' + esc(r.store_name) + '</strong><br/><span class="muted">' + esc(r.tier) + '</span></td>' +
          '<td>' + fmtRp(r.base_amount_idr) + '</td>' +
          '<td>-' + fmtRp(r.unique_discount_idr) + '</td>' +
          '<td><strong>' + fmtRp(r.payable_amount_idr) + '</strong></td>' +
          '<td><span class="badge ' + esc(r.status) + '">' + esc(r.status) + '</span></td>' +
          '<td>' + (r.status === 'PENDING' ? '<button class="approve" onclick="approve(\'' + esc(r.invoice_id) + '\')">Approve</button>' : '<span class="muted">' + esc(r.approved_by || '-') + '</span>') + '</td>' +
        '</tr>').join('');
      } catch (_e) {}
    }

    async function approve(id) {
      if (!confirm('Konfirmasi dana masuk untuk ' + id + '?')) return;
      const res = await fetch('/v1/admin/invoices/' + encodeURIComponent(id) + '/approve', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ admin_name: document.getElementById('adminUserLabel').textContent || 'admin' }),
      });
      if (res.ok) await loadAll();
    }

    checkSession();
  </script>
</body>
</html>
"##;
