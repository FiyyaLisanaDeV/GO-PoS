use axum::Router;
use axum::extract::{Path as AxumPath, State as AxumState};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use pos_db::patch::{
    PatchStatusSnapshot, activate_staged_patch_now, confirm_patch_boot_healthy, load_patch_state,
    resolve_startup_patch, rollback_to_bundled, schedule_patch_on_next_launch,
    stage_patch_from_bytes,
};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, RwLock};

#[derive(Clone)]
pub struct PatchRuntimeState {
    pub patches_dir: PathBuf,
    pub native_version: String,
    pub active_dir: Arc<RwLock<Option<PathBuf>>>,
    pub server_port: u16,
}

fn bind_loopback_listener() -> std::net::TcpListener {
    // Prefer deterministic loopback ports so localStorage origin stays stable across restarts
    for port in 17421u16..=17430u16 {
        if let Ok(listener) = std::net::TcpListener::bind(("127.0.0.1", port)) {
            return listener;
        }
    }
    std::net::TcpListener::bind("127.0.0.1:0")
        .expect("Gagal mengikat loopback server patch lokal")
}

fn build_http_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(concat!("GO-PoS-Updater/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| format!("Gagal inisialisasi HTTP client: {e}"))
}

impl PatchRuntimeState {
    pub fn boot(app_data_dir: &Path, native_version: impl Into<String>) -> Self {
        let patches_dir = app_data_dir.join("patches");
        let native_ver = native_version.into();
        let initial_dir = resolve_startup_patch(&patches_dir, &native_ver).unwrap_or(None);
        let active_dir = Arc::new(RwLock::new(initial_dir));

        // Bind strictly to 127.0.0.1 (loopback-only, never exposed to LAN/Wi-Fi)
        let std_listener = bind_loopback_listener();
        std_listener
            .set_nonblocking(true)
            .expect("Gagal menyetel non-blocking pada loopback patch server");
        let port = std_listener
            .local_addr()
            .map(|a| a.port())
            .unwrap_or(0);

        let dir_for_server = active_dir.clone();
        tauri::async_runtime::spawn(async move {
            let Ok(listener) = tokio::net::TcpListener::from_std(std_listener) else {
                return;
            };
            let router = Router::new()
                .route("/", get(serve_index))
                .route("/{*path}", get(serve_asset))
                .with_state(dir_for_server);
            let _ = axum::serve(listener, router).await;
        });

        Self {
            patches_dir,
            native_version: native_ver,
            active_dir,
            server_port: port,
        }
    }

    pub fn active_patch_url(&self) -> Option<String> {
        let has_dir = self.active_dir.read().ok().and_then(|g| g.clone()).is_some();
        if has_dir && self.server_port > 0 {
            Some(format!("http://127.0.0.1:{}/", self.server_port))
        } else {
            None
        }
    }

    pub fn snapshot(&self) -> PatchStatusSnapshot {
        let st = load_patch_state(&self.patches_dir);
        PatchStatusSnapshot {
            native_version: self.native_version.clone(),
            active_version: st.active_version,
            staged_version: st.staged_version,
            staged_notes: st.staged_notes,
            staged_at: st.staged_at,
            apply_on_next_launch: st.apply_on_next_launch,
            last_known_good_version: st.last_known_good_version,
            last_rollback_reason: st.last_rollback_reason,
            patch_server_url: self.active_patch_url(),
        }
    }

    pub async fn fetch_manifest_json(&self, url: &str) -> Result<String, String> {
        let clean_url = url.trim();
        if !clean_url.starts_with("https://") {
            return Err("URL manifest pembaruan harus menggunakan HTTPS".to_string());
        }
        let client = build_http_client(15)?;
        let resp = client
            .get(clean_url)
            .header(reqwest::header::ACCEPT, "application/json")
            .header(reqwest::header::CACHE_CONTROL, "no-cache")
            .send()
            .await
            .map_err(|e| format!("Gagal menghubungi server pembaruan: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!(
                "Server pembaruan mengembalikan status HTTP {}",
                resp.status()
            ));
        }

        resp.text()
            .await
            .map_err(|e| format!("Gagal membaca isi manifest pembaruan: {e}"))
    }

    pub async fn download_and_stage(
        &self,
        url: &str,
        expected_sha256: &str,
        version: &str,
        min_native_version: &str,
        notes: &str,
    ) -> Result<PatchStatusSnapshot, String> {
        let client = build_http_client(60)?;

        let resp = client
            .get(url)
            .send()
            .await
            .map_err(|e| format!("Gagal mengunduh paket patch: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!(
                "Server mengembalikan status HTTP {} saat mengunduh patch",
                resp.status()
            ));
        }

        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Gagal membaca isi paket patch: {e}"))?;

        let patches_dir = self.patches_dir.clone();
        let native_ver = self.native_version.clone();
        let version_owned = version.to_string();
        let min_native_owned = min_native_version.to_string();
        let notes_owned = notes.to_string();
        let sha_owned = expected_sha256.to_string();

        tokio::task::spawn_blocking(move || {
            stage_patch_from_bytes(
                &patches_dir,
                &version_owned,
                &min_native_owned,
                &native_ver,
                &notes_owned,
                &bytes,
                &sha_owned,
            )
            .map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| format!("Worker staging patch gagal: {e}"))??;

        Ok(self.snapshot())
    }

    pub fn activate_staged_now(&self) -> Result<String, String> {
        let (_state, dir) = activate_staged_patch_now(&self.patches_dir, &self.native_version)
            .map_err(|e| e.to_string())?;
        if let Ok(mut guard) = self.active_dir.write() {
            *guard = Some(dir);
        }
        self.active_patch_url()
            .ok_or_else(|| "Server patch lokal tidak tersedia".to_string())
    }

    pub fn confirm_healthy(&self) -> Result<PatchStatusSnapshot, String> {
        confirm_patch_boot_healthy(&self.patches_dir).map_err(|e| e.to_string())?;
        Ok(self.snapshot())
    }

    pub fn schedule_next_launch(&self, enabled: bool) -> Result<PatchStatusSnapshot, String> {
        schedule_patch_on_next_launch(&self.patches_dir, enabled).map_err(|e| e.to_string())?;
        Ok(self.snapshot())
    }

    pub fn rollback(&self) -> Result<PatchStatusSnapshot, String> {
        rollback_to_bundled(&self.patches_dir).map_err(|e| e.to_string())?;
        if let Ok(mut guard) = self.active_dir.write() {
            *guard = None;
        }
        Ok(self.snapshot())
    }
}

async fn serve_index(AxumState(active_dir): AxumState<Arc<RwLock<Option<PathBuf>>>>) -> Response {
    serve_relative_file(active_dir, "index.html")
}

async fn serve_asset(
    AxumState(active_dir): AxumState<Arc<RwLock<Option<PathBuf>>>>,
    AxumPath(req_path): AxumPath<String>,
) -> Response {
    serve_relative_file(active_dir, &req_path)
}

fn serve_relative_file(active_dir: Arc<RwLock<Option<PathBuf>>>, req_path: &str) -> Response {
    let Some(root) = active_dir.read().ok().and_then(|g| g.clone()) else {
        return (StatusCode::NOT_FOUND, "No active web patch").into_response();
    };

    let clean_rel = req_path.trim_start_matches('/');
    let rel_path = Path::new(clean_rel);

    // Reject path traversal
    for comp in rel_path.components() {
        if matches!(comp, Component::ParentDir | Component::RootDir | Component::Prefix(_)) {
            return (StatusCode::BAD_REQUEST, "Invalid path").into_response();
        }
    }

    let candidate = if clean_rel.is_empty() {
        root.join("index.html")
    } else {
        root.join(rel_path)
    };

    // SPA fallback to index.html for client-side routes (e.g. /cashier, /settings)
    let file_path = if candidate.is_file() {
        candidate
    } else if !clean_rel.contains('.') {
        root.join("index.html")
    } else {
        return (StatusCode::NOT_FOUND, "Asset not found").into_response();
    };

    let Ok(bytes) = std::fs::read(&file_path) else {
        return (StatusCode::INTERNAL_SERVER_ERROR, "Failed to read asset").into_response();
    };

    let mime = guess_mime(&file_path);
    let mut resp = Response::new(axum::body::Body::from(bytes));
    resp.headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static(mime));
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store, no-cache, must-revalidate"),
    );
    resp
}

fn guess_mime(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("html") => "text/html; charset=utf-8",
        Some("js") | Some("mjs") => "application/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("ico") => "image/x-icon",
        Some("wasm") => "application/wasm",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        _ => "application/octet-stream",
    }
}
