use pos_core::hlc::now_iso;
use pos_core::{DomainError, DomainResult};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{Cursor, Read};
use std::path::{Component, Path, PathBuf};

const STATE_FILE_NAME: &str = "state.json";
const MAX_BOOT_ATTEMPTS_BEFORE_ROLLBACK: u32 = 2;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct PatchState {
    pub active_version: Option<String>,
    pub active_min_native_version: Option<String>,
    pub active_notes: Option<String>,
    pub staged_version: Option<String>,
    pub staged_min_native_version: Option<String>,
    pub staged_notes: Option<String>,
    pub staged_at: Option<String>,
    pub apply_on_next_launch: bool,
    pub boot_attempts: u32,
    pub last_known_good_version: Option<String>,
    pub last_rollback_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PatchStatusSnapshot {
    pub native_version: String,
    pub active_version: Option<String>,
    pub staged_version: Option<String>,
    pub staged_notes: Option<String>,
    pub staged_at: Option<String>,
    pub apply_on_next_launch: bool,
    pub last_known_good_version: Option<String>,
    pub last_rollback_reason: Option<String>,
    pub patch_server_url: Option<String>,
}

/// Compares two semver strings (e.g. "2.6.0" vs "2.6.1").
/// Returns 1 if a > b, -1 if a < b, 0 if equal.
pub fn compare_semver(a: &str, b: &str) -> i8 {
    let parse = |v: &str| -> Vec<u32> {
        v.trim()
            .trim_start_matches(['v', 'V'])
            .split('-')
            .next()
            .unwrap_or("")
            .split('.')
            .map(|part| part.parse::<u32>().unwrap_or(0))
            .collect()
    };
    let pa = parse(a);
    let pb = parse(b);
    let len = pa.len().max(pb.len()).max(3);
    for i in 0..len {
        let va = *pa.get(i).unwrap_or(&0);
        let vb = *pb.get(i).unwrap_or(&0);
        if va > vb {
            return 1;
        }
        if va < vb {
            return -1;
        }
    }
    0
}

pub fn sanitize_version_tag(version: &str) -> DomainResult<String> {
    let clean = version.trim().trim_start_matches(['v', 'V']);
    if clean.is_empty()
        || !clean
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_')
    {
        return Err(DomainError::Validation(format!(
            "Format versi patch tidak valid: {version}"
        )));
    }
    Ok(clean.to_string())
}

pub fn patch_version_dir(patches_dir: &Path, version: &str) -> DomainResult<PathBuf> {
    let clean = sanitize_version_tag(version)?;
    Ok(patches_dir.join(format!("v{clean}")))
}

pub fn load_patch_state(patches_dir: &Path) -> PatchState {
    let path = patches_dir.join(STATE_FILE_NAME);
    let Ok(raw) = fs::read_to_string(&path) else {
        return PatchState::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

pub fn save_patch_state(patches_dir: &Path, state: &PatchState) -> DomainResult<()> {
    fs::create_dir_all(patches_dir)
        .map_err(|e| DomainError::Internal(format!("Gagal membuat folder patch: {e}")))?;
    let target = patches_dir.join(STATE_FILE_NAME);
    let tmp = patches_dir.join(format!("{STATE_FILE_NAME}.tmp"));
    let json = serde_json::to_string_pretty(state)
        .map_err(|e| DomainError::Internal(format!("Gagal serialisasi state patch: {e}")))?;
    fs::write(&tmp, json)
        .map_err(|e| DomainError::Internal(format!("Gagal menulis state patch: {e}")))?;
    fs::rename(&tmp, &target)
        .map_err(|e| DomainError::Internal(format!("Gagal menyimpan state patch: {e}")))?;
    Ok(())
}

pub fn verify_sha256(bytes: &[u8], expected_hex: &str) -> DomainResult<String> {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let actual = hex::encode(hasher.finalize());
    let expected = expected_hex.trim().to_ascii_lowercase();
    if !expected.is_empty() && actual != expected {
        return Err(DomainError::Validation(format!(
            "Verifikasi SHA-256 patch gagal (harapan: {expected}, aktual: {actual})"
        )));
    }
    Ok(actual)
}

/// Safely extracts a frontend web-patch ZIP archive into `target_dir` while
/// blocking Zip-Slip path traversal (`..` / absolute paths) and verifying `index.html`.
pub fn extract_zip_safely(zip_bytes: &[u8], target_dir: &Path) -> DomainResult<()> {
    let reader = Cursor::new(zip_bytes);
    let mut archive = zip::ZipArchive::new(reader)
        .map_err(|e| DomainError::Validation(format!("File patch ZIP rusak atau tidak valid: {e}")))?;

    if target_dir.exists() {
        let _ = fs::remove_dir_all(target_dir);
    }
    fs::create_dir_all(target_dir)
        .map_err(|e| DomainError::Internal(format!("Gagal menyiapkan direktori ekstrak patch: {e}")))?;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| DomainError::Internal(format!("Gagal membaca entri ZIP #{i}: {e}")))?;
        let raw_name = entry.name().replace('\\', "/");
        let rel_path = Path::new(&raw_name);

        // Strict Zip-Slip guard: reject absolute paths, parent dirs (`..`), or drive prefixes
        for comp in rel_path.components() {
            match comp {
                Component::Normal(_) | Component::CurDir => {}
                Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                    let _ = fs::remove_dir_all(target_dir);
                    return Err(DomainError::Validation(format!(
                        "Entri ZIP mencurigakan ditolak (Zip-Slip): {raw_name}"
                    )));
                }
            }
        }

        let out_path = target_dir.join(rel_path);
        if entry.is_dir() || raw_name.ends_with('/') {
            fs::create_dir_all(&out_path)
                .map_err(|e| DomainError::Internal(format!("Gagal membuat folder patch: {e}")))?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| DomainError::Internal(format!("Gagal membuat folder induk patch: {e}")))?;
            }
            let mut buf = Vec::new();
            entry
                .read_to_end(&mut buf)
                .map_err(|e| DomainError::Internal(format!("Gagal mengekstrak file patch {raw_name}: {e}")))?;
            fs::write(&out_path, buf)
                .map_err(|e| DomainError::Internal(format!("Gagal menulis file patch {raw_name}: {e}")))?;
        }
    }

    if !target_dir.join("index.html").is_file() {
        let _ = fs::remove_dir_all(target_dir);
        return Err(DomainError::Validation(
            "Arsip patch tidak valid: file index.html tidak ditemukan di root paket".into(),
        ));
    }

    Ok(())
}

/// Verifies SHA-256, extracts the ZIP atomically into `<patches_dir>/v<version>`,
/// and records it as staged (with `apply_on_next_launch = true` by default so active
/// cashier operations are never interrupted).
pub fn stage_patch_from_bytes(
    patches_dir: &Path,
    version: &str,
    min_native_version: &str,
    current_native_version: &str,
    notes: &str,
    zip_bytes: &[u8],
    expected_sha256: &str,
) -> DomainResult<PatchState> {
    let clean_ver = sanitize_version_tag(version)?;
    let clean_min = sanitize_version_tag(min_native_version)?;
    if compare_semver(current_native_version, &clean_min) < 0 {
        return Err(DomainError::Validation(format!(
            "Patch v{clean_ver} membutuhkan versi aplikasi native minimal v{clean_min} (terpasang: v{current_native_version})"
        )));
    }

    verify_sha256(zip_bytes, expected_sha256)?;

    fs::create_dir_all(patches_dir)
        .map_err(|e| DomainError::Internal(format!("Gagal membuat direktori patches: {e}")))?;

    let tmp_dir = patches_dir.join(format!(".staging-v{clean_ver}"));
    let final_dir = patch_version_dir(patches_dir, &clean_ver)?;

    extract_zip_safely(zip_bytes, &tmp_dir)?;

    if final_dir.exists() {
        let _ = fs::remove_dir_all(&final_dir);
    }
    fs::rename(&tmp_dir, &final_dir)
        .map_err(|e| DomainError::Internal(format!("Gagal memindahkan hasil ekstrak patch: {e}")))?;

    let mut state = load_patch_state(patches_dir);
    state.staged_version = Some(clean_ver);
    state.staged_min_native_version = Some(clean_min);
    state.staged_notes = Some(notes.to_string());
    state.staged_at = Some(now_iso());
    state.apply_on_next_launch = true;
    save_patch_state(patches_dir, &state)?;
    Ok(state)
}

/// Called once on application startup before WebView navigation.
/// 1. Promotes `staged_version` if `apply_on_next_launch` is enabled.
/// 2. Invalidates stale patches if the native binary was upgraded beyond the patch.
/// 3. Runs the 2-boot crash watchdog: if the active patch failed to report healthy
///    twice in a row, automatically rolls back to `last_known_good_version` or bundled dist.
pub fn resolve_startup_patch(
    patches_dir: &Path,
    current_native_version: &str,
) -> DomainResult<Option<PathBuf>> {
    let mut state = load_patch_state(patches_dir);
    let mut changed = false;

    // 1. Promote staged patch if scheduled for next launch
    if state.apply_on_next_launch {
        if let Some(staged_ver) = state.staged_version.clone() {
            let min_ok = state
                .staged_min_native_version
                .as_deref()
                .map(|m| compare_semver(current_native_version, m) >= 0)
                .unwrap_or(true);
            let dir_ok = patch_version_dir(patches_dir, &staged_ver)
                .map(|d| d.join("index.html").is_file())
                .unwrap_or(false);

            if min_ok && dir_ok {
                state.active_version = Some(staged_ver);
                state.active_min_native_version = state.staged_min_native_version.take();
                state.active_notes = state.staged_notes.take();
                state.staged_version = None;
                state.staged_at = None;
                state.apply_on_next_launch = false;
                state.boot_attempts = 0;
                state.last_rollback_reason = None;
                changed = true;
            }
        }
    }

    // 2. Validate currently active patch
    if let Some(active_ver) = state.active_version.clone() {
        // If native binary itself is newer than the active patch, revert to bundled dist
        if compare_semver(current_native_version, &active_ver) > 0 {
            state.active_version = None;
            state.active_min_native_version = None;
            state.active_notes = None;
            state.boot_attempts = 0;
            save_patch_state(patches_dir, &state)?;
            return Ok(None);
        }

        // Check minimum native requirement
        let min_ok = state
            .active_min_native_version
            .as_deref()
            .map(|m| compare_semver(current_native_version, m) >= 0)
            .unwrap_or(true);

        let dir = patch_version_dir(patches_dir, &active_ver)?;
        if !min_ok || !dir.join("index.html").is_file() {
            state.active_version = None;
            state.boot_attempts = 0;
            state.last_rollback_reason = Some(format!(
                "Patch v{active_ver} tidak kompatibel atau file hilang; kembali ke versi bawaan."
            ));
            save_patch_state(patches_dir, &state)?;
            return Ok(None);
        }

        // 3. Crash-safe 2-boot Watchdog
        if state.boot_attempts >= MAX_BOOT_ATTEMPTS_BEFORE_ROLLBACK {
            let reason = format!(
                "Auto-rollback: Patch v{active_ver} gagal memuat antarmuka {MAX_BOOT_ATTEMPTS_BEFORE_ROLLBACK}x berturut-turut."
            );
            state.last_rollback_reason = Some(reason);
            state.boot_attempts = 0;

            // Try rolling back to last_known_good_version if distinct & valid
            if let Some(good_ver) = state.last_known_good_version.clone() {
                if good_ver != active_ver {
                    if let Ok(good_dir) = patch_version_dir(patches_dir, &good_ver) {
                        if good_dir.join("index.html").is_file() {
                            state.active_version = Some(good_ver);
                            save_patch_state(patches_dir, &state)?;
                            return Ok(Some(good_dir));
                        }
                    }
                }
            }

            state.active_version = None;
            save_patch_state(patches_dir, &state)?;
            return Ok(None);
        }

        // Arm watchdog for this boot
        state.boot_attempts += 1;
        save_patch_state(patches_dir, &state)?;
        return Ok(Some(dir));
    }

    if changed {
        save_patch_state(patches_dir, &state)?;
    }
    Ok(None)
}

/// Immediately promotes `staged_version` to `active_version` (when cashier is idle or after shift close).
pub fn activate_staged_patch_now(
    patches_dir: &Path,
    current_native_version: &str,
) -> DomainResult<(PatchState, PathBuf)> {
    let mut state = load_patch_state(patches_dir);
    let staged_ver = state
        .staged_version
        .clone()
        .ok_or_else(|| DomainError::Validation("Tidak ada patch yang siap diterapkan.".into()))?;

    if let Some(min_native) = state.staged_min_native_version.as_deref() {
        if compare_semver(current_native_version, min_native) < 0 {
            return Err(DomainError::Validation(format!(
                "Patch v{staged_ver} memerlukan versi native minimal v{min_native}."
            )));
        }
    }

    let dir = patch_version_dir(patches_dir, &staged_ver)?;
    if !dir.join("index.html").is_file() {
        return Err(DomainError::Validation(
            "Direktori patch siap pasang tidak ditemukan atau rusak.".into(),
        ));
    }

    state.active_version = Some(staged_ver);
    state.active_min_native_version = state.staged_min_native_version.take();
    state.active_notes = state.staged_notes.take();
    state.staged_version = None;
    state.staged_at = None;
    state.apply_on_next_launch = false;
    state.boot_attempts = 1; // Arm watchdog for immediate reload
    state.last_rollback_reason = None;
    save_patch_state(patches_dir, &state)?;
    Ok((state, dir))
}

/// Marks the currently active patch as healthy (disarms the 2-boot rollback watchdog).
pub fn confirm_patch_boot_healthy(patches_dir: &Path) -> DomainResult<PatchState> {
    let mut state = load_patch_state(patches_dir);
    state.boot_attempts = 0;
    if let Some(active) = state.active_version.clone() {
        state.last_known_good_version = Some(active);
    }
    save_patch_state(patches_dir, &state)?;
    Ok(state)
}

pub fn schedule_patch_on_next_launch(patches_dir: &Path, enabled: bool) -> DomainResult<PatchState> {
    let mut state = load_patch_state(patches_dir);
    state.apply_on_next_launch = enabled;
    save_patch_state(patches_dir, &state)?;
    Ok(state)
}

pub fn rollback_to_bundled(patches_dir: &Path) -> DomainResult<PatchState> {
    let mut state = load_patch_state(patches_dir);
    state.active_version = None;
    state.active_min_native_version = None;
    state.active_notes = None;
    state.boot_attempts = 0;
    state.last_known_good_version = None;
    state.last_rollback_reason = Some("Pengguna mengembalikan aplikasi ke versi bawaan.".into());
    save_patch_state(patches_dir, &state)?;
    Ok(state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::tempdir;
    use zip::write::SimpleFileOptions;

    fn make_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut cursor = Cursor::new(Vec::new());
        {
            let mut zip = zip::ZipWriter::new(&mut cursor);
            let opts = SimpleFileOptions::default();
            for (name, content) in entries {
                zip.start_file(*name, opts).unwrap();
                zip.write_all(content).unwrap();
            }
            zip.finish().unwrap();
        }
        cursor.into_inner()
    }

    fn sha256_hex(bytes: &[u8]) -> String {
        let mut h = Sha256::new();
        h.update(bytes);
        hex::encode(h.finalize())
    }

    #[test]
    fn stages_valid_patch_and_promotes_on_next_launch() {
        let tmp = tempdir().unwrap();
        let patches_dir = tmp.path().join("patches");
        let zip_bytes = make_zip(&[
            ("index.html", b"<!doctype html><html><body>v2.6.1</body></html>"),
            ("assets/app.js", b"console.log('v2.6.1');"),
        ]);
        let hash = sha256_hex(&zip_bytes);

        let staged = stage_patch_from_bytes(
            &patches_dir,
            "2.6.1",
            "2.6.0",
            "2.6.0",
            "- Perbaikan cepat UI",
            &zip_bytes,
            &hash,
        )
        .unwrap();
        assert_eq!(staged.staged_version.as_deref(), Some("2.6.1"));
        assert!(staged.apply_on_next_launch);
        assert!(staged.active_version.is_none());

        // Next launch promotes staged -> active
        let active_dir = resolve_startup_patch(&patches_dir, "2.6.0").unwrap().unwrap();
        assert!(active_dir.join("index.html").is_file());
        let after = load_patch_state(&patches_dir);
        assert_eq!(after.active_version.as_deref(), Some("2.6.1"));
        assert_eq!(after.boot_attempts, 1);

        // Confirm healthy disarms watchdog
        let healthy = confirm_patch_boot_healthy(&patches_dir).unwrap();
        assert_eq!(healthy.boot_attempts, 0);
        assert_eq!(healthy.last_known_good_version.as_deref(), Some("2.6.1"));
    }

    #[test]
    fn rejects_tampered_sha256_and_zip_slip() {
        let tmp = tempdir().unwrap();
        let patches_dir = tmp.path().join("patches");
        let zip_bytes = make_zip(&[("index.html", b"ok")]);

        // Bad SHA-256
        let err = stage_patch_from_bytes(
            &patches_dir,
            "2.6.1",
            "2.6.0",
            "2.6.0",
            "notes",
            &zip_bytes,
            "0000000000000000000000000000000000000000000000000000000000000000",
        )
        .unwrap_err();
        assert!(err.to_string().contains("SHA-256"));

        // Zip-Slip attack
        let evil_zip = make_zip(&[
            ("index.html", b"ok"),
            ("../outside.txt", b"pwned"),
        ]);
        let evil_hash = sha256_hex(&evil_zip);
        let slip_err = stage_patch_from_bytes(
            &patches_dir,
            "2.6.2",
            "2.6.0",
            "2.6.0",
            "notes",
            &evil_zip,
            &evil_hash,
        )
        .unwrap_err();
        assert!(slip_err.to_string().contains("Zip-Slip"));
    }

    #[test]
    fn watchdog_auto_rolls_back_after_two_unhealthy_boots() {
        let tmp = tempdir().unwrap();
        let patches_dir = tmp.path().join("patches");
        let zip_bytes = make_zip(&[("index.html", b"broken-js")]);
        let hash = sha256_hex(&zip_bytes);

        stage_patch_from_bytes(&patches_dir, "2.6.1", "2.6.0", "2.6.0", "n", &zip_bytes, &hash)
            .unwrap();

        // Boot 1 (no confirm_patch_boot_healthy)
        assert!(resolve_startup_patch(&patches_dir, "2.6.0").unwrap().is_some());
        assert_eq!(load_patch_state(&patches_dir).boot_attempts, 1);

        // Boot 2 (still no confirm)
        assert!(resolve_startup_patch(&patches_dir, "2.6.0").unwrap().is_some());
        assert_eq!(load_patch_state(&patches_dir).boot_attempts, 2);

        // Boot 3 -> Watchdog triggers automatic rollback to bundled!
        assert!(resolve_startup_patch(&patches_dir, "2.6.0").unwrap().is_none());
        let state = load_patch_state(&patches_dir);
        assert!(state.active_version.is_none());
        assert!(state
            .last_rollback_reason
            .unwrap_or_default()
            .contains("Auto-rollback"));
    }
}
