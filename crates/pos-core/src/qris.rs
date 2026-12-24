use crate::error::{DomainError, DomainResult};
use serde::{Deserialize, Serialize};

/// Batas nominal transaksi QRIS per transaksi sesuai regulasi Bank Indonesia (Rp 10.000.000).
pub const QRIS_MIN_AMOUNT_IDR: i64 = 1;
pub const QRIS_MAX_AMOUNT_IDR: i64 = 10_000_000;

/// Batas maksimum Diskon Validasi Unik (0% surcharge, 100% patuh BI).
pub const POS_UNIQUE_DISCOUNT_MAX: i64 = 99;
pub const SAAS_UNIQUE_DISCOUNT_MAX: i64 = 499;

/// Minimal nominal transaksi agar Diskon Validasi Unik boleh diterapkan (mencegah nominal bayar terlalu kecil).
pub const UNIQUE_DISCOUNT_MIN_BASE_AMOUNT: i64 = 1_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TlvField {
    pub tag: String,
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParsedQris {
    pub payload_format: String,
    pub point_of_initiation: String,
    pub is_dynamic: bool,
    pub acquirer_domain: Option<String>,
    pub nmid: Option<String>,
    pub merchant_category_code: Option<String>,
    pub currency_code: Option<String>,
    pub existing_amount: Option<String>,
    pub country_code: Option<String>,
    pub merchant_name: Option<String>,
    pub merchant_city: Option<String>,
    pub postal_code: Option<String>,
    pub crc: String,
    pub fields: Vec<TlvField>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UniqueDiscountMode {
    /// Tidak memakai diskon unik (nominal bayar persis sama dengan tagihan).
    Disabled,
    /// Mode Kasir POS (opt-in): diskon unik -Rp 1 s/d -Rp 99.
    PosCashier,
    /// Mode Billing SaaS: diskon unik -Rp 1 s/d -Rp 499.
    SaasBilling,
}

impl UniqueDiscountMode {
    pub fn max_discount(self) -> i64 {
        match self {
            UniqueDiscountMode::Disabled => 0,
            UniqueDiscountMode::PosCashier => POS_UNIQUE_DISCOUNT_MAX,
            UniqueDiscountMode::SaasBilling => SAAS_UNIQUE_DISCOUNT_MAX,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UniqueDiscountAllocation {
    pub base_amount: i64,
    pub unique_discount: i64,
    pub payable_amount: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DynamicQrisRequest {
    pub base_amount: i64,
    #[serde(default = "default_discount_mode")]
    pub discount_mode: UniqueDiscountMode,
    /// Opsional: jika diisi, memakai diskon unik spesifik ini (harus 0..=max dan < base_amount).
    #[serde(default)]
    pub unique_discount_override: Option<i64>,
    /// Daftar nominal bayar yang sedang aktif dalam jendela 15 menit untuk mencegah tabrakan kode unik.
    #[serde(default)]
    pub active_payable_amounts: Vec<i64>,
    /// Nilai entropy (misal timestamp nanos / angka acak) untuk memilih slot diskon unik.
    #[serde(default)]
    pub entropy: u64,
    /// Opsional: Reference Label (Tag 62.05), maks 25 karakter ASCII alfanumerik/`-`/`_`.
    /// Jika `None`, Tag 62 asli dari QRIS statis dipertahankan utuh.
    #[serde(default)]
    pub reference_label: Option<String>,
}

fn default_discount_mode() -> UniqueDiscountMode {
    UniqueDiscountMode::Disabled
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DynamicQrisResult {
    pub payload: String,
    pub base_amount: i64,
    pub unique_discount: i64,
    pub payable_amount: i64,
    pub merchant_name: String,
    pub merchant_city: String,
    pub nmid: Option<String>,
    pub acquirer_domain: Option<String>,
    pub crc: String,
}

/// Menghitung CRC-16/CCITT-FALSE sesuai spesifikasi EMVCo QR Code Merchant-Presented Mode:
/// - Polynomial: 0x1021
/// - Initial value: 0xFFFF
/// - Final XOR: 0x0000
/// - No reflection (MSB-first)
///
/// Vektor uji standar: `crc16_ccitt_false(b"123456789") == 0x29B1`.
pub fn crc16_ccitt_false(data: &[u8]) -> u16 {
    let mut crc: u16 = 0xFFFF;
    for &byte in data {
        crc ^= (byte as u16) << 8;
        for _ in 0..8 {
            if (crc & 0x8000) != 0 {
                crc = (crc << 1) ^ 0x1021;
            } else {
                crc <<= 1;
            }
        }
    }
    crc
}

pub fn format_crc16_hex(crc: u16) -> String {
    format!("{:04X}", crc)
}

/// Mem-parse string TLV EMVCo datar (`[Tag: 2 digit][Length: 2 digit][Value: Length karakter]`).
pub fn parse_tlv(input: &str) -> DomainResult<Vec<TlvField>> {
    let chars: Vec<char> = input.chars().collect();
    let total = chars.len();
    let mut idx = 0usize;
    let mut fields = Vec::new();

    while idx < total {
        if idx + 4 > total {
            return Err(DomainError::Validation(
                "Format TLV QRIS terpotong sebelum header Tag/Length lengkap".into(),
            ));
        }
        let tag: String = chars[idx..idx + 2].iter().collect();
        let len_str: String = chars[idx + 2..idx + 4].iter().collect();

        if !tag.chars().all(|c| c.is_ascii_digit()) {
            return Err(DomainError::Validation(format!(
                "Tag EMVCo tidak valid: '{tag}' (harus 2 digit angka)"
            )));
        }
        let len: usize = len_str.parse().map_err(|_| {
            DomainError::Validation(format!(
                "Panjang TLV tidak valid pada tag {tag}: '{len_str}'"
            ))
        })?;

        idx += 4;
        if idx + len > total {
            return Err(DomainError::Validation(format!(
                "Panjang nilai tag {tag} ({len}) melebihi sisa payload QRIS"
            )));
        }

        let value: String = chars[idx..idx + len].iter().collect();
        fields.push(TlvField { tag, value });
        idx += len;
    }

    if fields.is_empty() {
        return Err(DomainError::Validation("Payload QRIS kosong".into()));
    }

    Ok(fields)
}

/// Men-serialize daftar TLV menjadi string EMVCo, memastikan panjang setiap nilai <= 99 karakter.
pub fn serialize_tlv(fields: &[TlvField]) -> DomainResult<String> {
    let mut out = String::new();
    for field in fields {
        let char_len = field.value.chars().count();
        if char_len > 99 {
            return Err(DomainError::Validation(format!(
                "Nilai tag {} terlalu panjang ({} karakter, maks 99)",
                field.tag, char_len
            )));
        }
        out.push_str(&field.tag);
        out.push_str(&format!("{:02}", char_len));
        out.push_str(&field.value);
    }
    Ok(out)
}

/// Memvalidasi struktur & checksum CRC-16/CCITT-FALSE payload QRIS serta mengekstrak metadata merchant.
pub fn parse_and_validate_qris(raw: &str) -> DomainResult<ParsedQris> {
    let trimmed = raw.trim();
    if trimmed.len() < 16 {
        return Err(DomainError::Validation(
            "Payload QRIS terlalu pendek atau kosong".into(),
        ));
    }

    let fields = parse_tlv(trimmed)?;

    let first = fields
        .first()
        .ok_or_else(|| DomainError::Validation("Payload QRIS kosong".into()))?;
    if first.tag != "00" || first.value != "01" {
        return Err(DomainError::Validation(
            "Tag 00 (Payload Format Indicator) harus bernilai '01'".into(),
        ));
    }

    let last = fields
        .last()
        .ok_or_else(|| DomainError::Validation("Payload QRIS tidak memiliki CRC".into()))?;
    if last.tag != "63" || last.value.len() != 4 {
        return Err(DomainError::Validation(
            "Tag terakhir QRIS harus Tag 63 (CRC-16) sepanjang 4 karakter hex".into(),
        ));
    }

    // Validasi CRC-16/CCITT-FALSE atas seluruh payload termasuk literal "6304"
    let payload_without_crc = &trimmed[..trimmed.len() - 4];
    let expected_crc = format_crc16_hex(crc16_ccitt_false(payload_without_crc.as_bytes()));
    if last.value.to_ascii_uppercase() != expected_crc {
        return Err(DomainError::Validation(format!(
            "Checksum CRC-16 QRIS tidak cocok (tertulis {}, seharusnya {})",
            last.value, expected_crc
        )));
    }

    let mut point_of_initiation = String::from("11");
    let mut acquirer_domain: Option<String> = None;
    let mut nmid: Option<String> = None;
    let mut merchant_category_code: Option<String> = None;
    let mut currency_code: Option<String> = None;
    let mut existing_amount: Option<String> = None;
    let mut country_code: Option<String> = None;
    let mut merchant_name: Option<String> = None;
    let mut merchant_city: Option<String> = None;
    let mut postal_code: Option<String> = None;
    let mut has_merchant_account = false;

    for f in &fields {
        let tag_num: u8 = f.tag.parse().unwrap_or(255);
        match f.tag.as_str() {
            "01" => point_of_initiation = f.value.clone(),
            "52" => merchant_category_code = Some(f.value.clone()),
            "53" => currency_code = Some(f.value.clone()),
            "54" => existing_amount = Some(f.value.clone()),
            "58" => country_code = Some(f.value.clone()),
            "59" => merchant_name = Some(f.value.clone()),
            "60" => merchant_city = Some(f.value.clone()),
            "61" => postal_code = Some(f.value.clone()),
            _ if (26..=51).contains(&tag_num) => {
                has_merchant_account = true;
                if let Ok(sub_fields) = parse_tlv(&f.value) {
                    if tag_num == 51 {
                        for sf in sub_fields {
                            if sf.tag == "02" && !sf.value.is_empty() {
                                nmid = Some(sf.value);
                            }
                        }
                    } else if acquirer_domain.is_none() {
                        for sf in sub_fields {
                            if sf.tag == "00" && !sf.value.is_empty() {
                                acquirer_domain = Some(sf.value);
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }

    if !has_merchant_account {
        return Err(DomainError::Validation(
            "Payload QRIS tidak memiliki Merchant Account Information (Tag 26-51)".into(),
        ));
    }

    if country_code.as_deref() != Some("ID") {
        return Err(DomainError::Validation(
            "QRIS tidak valid untuk Indonesia (Tag 58 harus 'ID')".into(),
        ));
    }

    if currency_code.as_deref() != Some("360") {
        return Err(DomainError::Validation(
            "Mata uang QRIS harus Rupiah / IDR (Tag 53 harus '360')".into(),
        ));
    }

    Ok(ParsedQris {
        payload_format: first.value.clone(),
        is_dynamic: point_of_initiation == "12",
        point_of_initiation,
        acquirer_domain,
        nmid,
        merchant_category_code,
        currency_code,
        existing_amount,
        country_code,
        merchant_name,
        merchant_city,
        postal_code,
        crc: expected_crc,
        fields,
    })
}

/// Mengalokasikan Diskon Validasi Unik (0% surcharge) tanpa tabrakan dengan nominal aktif.
pub fn allocate_unique_discount(
    base_amount: i64,
    mode: UniqueDiscountMode,
    active_payable_amounts: &[i64],
    entropy: u64,
) -> DomainResult<UniqueDiscountAllocation> {
    if !(QRIS_MIN_AMOUNT_IDR..=QRIS_MAX_AMOUNT_IDR).contains(&base_amount) {
        return Err(DomainError::Validation(format!(
            "Nominal QRIS harus antara Rp {} hingga Rp {}",
            QRIS_MIN_AMOUNT_IDR, QRIS_MAX_AMOUNT_IDR
        )));
    }

    let max_discount = mode.max_discount();
    if max_discount == 0 || base_amount < UNIQUE_DISCOUNT_MIN_BASE_AMOUNT {
        return Ok(UniqueDiscountAllocation {
            base_amount,
            unique_discount: 0,
            payable_amount: base_amount,
        });
    }

    let range = max_discount as u64;
    let start_offset = (entropy % range) as i64;

    for step in 0..max_discount {
        let candidate_discount = ((start_offset + step) % max_discount) + 1;
        let payable = base_amount - candidate_discount;
        if payable >= QRIS_MIN_AMOUNT_IDR && !active_payable_amounts.contains(&payable) {
            return Ok(UniqueDiscountAllocation {
                base_amount,
                unique_discount: candidate_discount,
                payable_amount: payable,
            });
        }
    }

    Err(DomainError::Conflict(
        "Semua slot kode diskon unik untuk nominal ini sedang dipakai. Coba lagi sebentar atau matikan diskon unik."
            .into(),
    ))
}

fn sanitize_reference_label(raw: &str) -> DomainResult<String> {
    let cleaned: String = raw
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(25)
        .collect();
    if cleaned.is_empty() {
        return Err(DomainError::Validation(
            "Reference label QRIS kosong setelah sanitasi (hanya huruf/angka/-/_)".into(),
        ));
    }
    Ok(cleaned)
}

/// Mengonversi QRIS Statis menjadi QRIS Dinamis EMVCo yang valid (Tag 01=12, Tag 54=nominal bayar,
/// urutan tag menaik, preservasi Tag 62 acquirer, dan CRC-16/CCITT-FALSE baru).
pub fn convert_static_to_dynamic(
    static_qris: &str,
    req: &DynamicQrisRequest,
) -> DomainResult<DynamicQrisResult> {
    let parsed = parse_and_validate_qris(static_qris)?;

    if !(QRIS_MIN_AMOUNT_IDR..=QRIS_MAX_AMOUNT_IDR).contains(&req.base_amount) {
        return Err(DomainError::Validation(format!(
            "Nominal QRIS harus antara Rp {} hingga Rp {}",
            QRIS_MIN_AMOUNT_IDR, QRIS_MAX_AMOUNT_IDR
        )));
    }

    let allocation = if let Some(override_disc) = req.unique_discount_override {
        if override_disc < 0 {
            return Err(DomainError::Validation(
                "Diskon unik tidak boleh negatif (surcharge dilarang sesuai regulasi BI)".into(),
            ));
        }
        if override_disc >= req.base_amount {
            return Err(DomainError::Validation(
                "Diskon unik tidak boleh melebihi atau sama dengan nominal tagihan".into(),
            ));
        }
        UniqueDiscountAllocation {
            base_amount: req.base_amount,
            unique_discount: override_disc,
            payable_amount: req.base_amount - override_disc,
        }
    } else {
        allocate_unique_discount(
            req.base_amount,
            req.discount_mode,
            &req.active_payable_amounts,
            req.entropy,
        )?
    };

    if !(QRIS_MIN_AMOUNT_IDR..=QRIS_MAX_AMOUNT_IDR).contains(&allocation.payable_amount) {
        return Err(DomainError::Validation(format!(
            "Nominal bayar akhir Rp {} berada di luar rentang QRIS (Rp {} - Rp {})",
            allocation.payable_amount, QRIS_MIN_AMOUNT_IDR, QRIS_MAX_AMOUNT_IDR
        )));
    }

    // Bangun ulang daftar TLV tanpa Tag 63 lama, perbarui Tag 01 -> 12 dan Tag 54 -> payable_amount.
    let mut updated: Vec<TlvField> = parsed
        .fields
        .into_iter()
        .filter(|f| f.tag != "63" && f.tag != "54" && f.tag != "01")
        .collect();

    updated.push(TlvField {
        tag: "01".into(),
        value: "12".into(),
    });
    updated.push(TlvField {
        tag: "54".into(),
        value: allocation.payable_amount.to_string(),
    });

    // Opsional: sisipkan Reference Label (Tag 62.05) sambil mempertahankan seluruh sub-tag 62 bawaan acquirer
    if let Some(ref_label_raw) = req.reference_label.as_deref() {
        let clean_ref = sanitize_reference_label(ref_label_raw)?;
        if let Some(existing_62) = updated.iter_mut().find(|f| f.tag == "62") {
            let mut sub_fields = parse_tlv(&existing_62.value).unwrap_or_default();
            sub_fields.retain(|sf| sf.tag != "05");
            sub_fields.push(TlvField {
                tag: "05".into(),
                value: clean_ref,
            });
            sub_fields.sort_by_key(|sf| sf.tag.parse::<u8>().unwrap_or(255));
            existing_62.value = serialize_tlv(&sub_fields)?;
        } else {
            let sub_tlv = serialize_tlv(&[TlvField {
                tag: "05".into(),
                value: clean_ref,
            }])?;
            updated.push(TlvField {
                tag: "62".into(),
                value: sub_tlv,
            });
        }
    }

    // Urutkan top-level TLV berdasarkan nomor tag menaik (syarat ketat EMVCo MPM)
    updated.sort_by_key(|f| f.tag.parse::<u8>().unwrap_or(255));

    let body = serialize_tlv(&updated)?;
    let with_crc_header = format!("{body}6304");
    let crc_hex = format_crc16_hex(crc16_ccitt_false(with_crc_header.as_bytes()));
    let final_payload = format!("{with_crc_header}{crc_hex}");

    // Self-check payload akhir agar mustahil mengeluarkan QRIS rusak
    let verified = parse_and_validate_qris(&final_payload)?;

    Ok(DynamicQrisResult {
        payload: final_payload,
        base_amount: allocation.base_amount,
        unique_discount: allocation.unique_discount,
        payable_amount: allocation.payable_amount,
        merchant_name: verified.merchant_name.unwrap_or_else(|| "MERCHANT QRIS".into()),
        merchant_city: verified.merchant_city.unwrap_or_default(),
        nmid: verified.nmid,
        acquirer_domain: verified.acquirer_domain,
        crc: verified.crc,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Contoh QRIS statis standar EMVCo (CRC valid).
    const SAMPLE_STATIC_QRIS: &str = "00020101021126440014ID.CO.QRIS.WWW0115ID10200240000000303UMI5204549953033605802ID5912TOKO DEMO QR6010JAKARTA UT61059999963045380";

    #[test]
    fn crc16_matches_emvco_standard_vector() {
        assert_eq!(crc16_ccitt_false(b"123456789"), 0x29B1);
        assert_eq!(format_crc16_hex(crc16_ccitt_false(b"123456789")), "29B1");
    }

    #[test]
    fn validates_static_qris_and_extracts_metadata() {
        let parsed = parse_and_validate_qris(SAMPLE_STATIC_QRIS).expect("valid static QRIS");
        assert_eq!(parsed.payload_format, "01");
        assert_eq!(parsed.point_of_initiation, "11");
        assert!(!parsed.is_dynamic);
        assert_eq!(parsed.currency_code.as_deref(), Some("360"));
        assert_eq!(parsed.country_code.as_deref(), Some("ID"));
        assert_eq!(parsed.merchant_name.as_deref(), Some("TOKO DEMO QR"));
        assert_eq!(parsed.merchant_city.as_deref(), Some("JAKARTA UT"));
        assert_eq!(parsed.acquirer_domain.as_deref(), Some("ID.CO.QRIS.WWW"));
        assert_eq!(parsed.crc, "5380");
    }

    #[test]
    fn rejects_corrupted_crc() {
        let tampered = format!("{}0000", &SAMPLE_STATIC_QRIS[..SAMPLE_STATIC_QRIS.len() - 4]);
        let err = parse_and_validate_qris(&tampered).unwrap_err();
        assert!(err.to_string().contains("CRC-16"));
    }

    #[test]
    fn converts_static_to_dynamic_with_exact_amount_and_ascending_tags() {
        let res = convert_static_to_dynamic(
            SAMPLE_STATIC_QRIS,
            &DynamicQrisRequest {
                base_amount: 50_000,
                discount_mode: UniqueDiscountMode::Disabled,
                unique_discount_override: None,
                active_payable_amounts: vec![],
                entropy: 0,
                reference_label: None,
            },
        )
        .expect("dynamic QRIS generation");

        assert_eq!(res.base_amount, 50_000);
        assert_eq!(res.unique_discount, 0);
        assert_eq!(res.payable_amount, 50_000);
        assert!(res.payload.contains("010212"));
        assert!(res.payload.contains("53033605405500005802ID"));

        let reparsed = parse_and_validate_qris(&res.payload).expect("reparsed dynamic QRIS");
        assert!(reparsed.is_dynamic);
        assert_eq!(reparsed.existing_amount.as_deref(), Some("50000"));
    }

    #[test]
    fn applies_unique_discount_without_surcharge_or_collision() {
        // Simulasikan slot 49.957 sudah dipakai -> harus pilih slot lain, selalu <= 50.000
        let alloc1 = allocate_unique_discount(
            50_000,
            UniqueDiscountMode::PosCashier,
            &[49_957],
            42, // start_offset = 42 -> candidate_discount = 43 -> payable 49.957 (bentrok!)
        )
        .expect("non-colliding slot");

        assert_ne!(alloc1.payable_amount, 49_957);
        assert!(alloc1.unique_discount >= 1 && alloc1.unique_discount <= 99);
        assert_eq!(alloc1.payable_amount, 50_000 - alloc1.unique_discount);
        assert!(alloc1.payable_amount < 50_000);

        let res = convert_static_to_dynamic(
            SAMPLE_STATIC_QRIS,
            &DynamicQrisRequest {
                base_amount: 99_000,
                discount_mode: UniqueDiscountMode::SaasBilling,
                unique_discount_override: None,
                active_payable_amounts: vec![],
                entropy: 123,
                reference_label: Some("INV-2026-001".into()),
            },
        )
        .expect("billing dynamic QRIS");

        assert!(res.unique_discount >= 1 && res.unique_discount <= 499);
        assert_eq!(res.payable_amount, 99_000 - res.unique_discount);

        let reparsed = parse_and_validate_qris(&res.payload).expect("valid payload");
        let tag62 = reparsed
            .fields
            .iter()
            .find(|f| f.tag == "62")
            .expect("tag 62 exists");
        let sub62 = parse_tlv(&tag62.value).expect("valid tag 62 sub-tlv");
        assert!(sub62.iter().any(|sf| sf.tag == "05" && sf.value == "INV-2026-001"));
    }

    #[test]
    fn preserves_existing_tag62_subfields_when_adding_reference() {
        // Bangun QRIS statis yang sudah punya Tag 62.07 (Terminal Label dari acquirer)
        let mut fields = parse_tlv(SAMPLE_STATIC_QRIS).unwrap();
        fields.retain(|f| f.tag != "63");
        fields.push(TlvField {
            tag: "62".into(),
            value: "0703A01".into(),
        });
        let body = serialize_tlv(&fields).unwrap();
        let with_hdr = format!("{body}6304");
        let crc = format_crc16_hex(crc16_ccitt_false(with_hdr.as_bytes()));
        let static_with_62 = format!("{with_hdr}{crc}");

        let res = convert_static_to_dynamic(
            &static_with_62,
            &DynamicQrisRequest {
                base_amount: 25_000,
                discount_mode: UniqueDiscountMode::Disabled,
                unique_discount_override: None,
                active_payable_amounts: vec![],
                entropy: 0,
                reference_label: Some("TRX-009".into()),
            },
        )
        .expect("dynamic QRIS preserving 62.07");

        let reparsed = parse_and_validate_qris(&res.payload).unwrap();
        let tag62 = reparsed.fields.iter().find(|f| f.tag == "62").unwrap();
        let sub62 = parse_tlv(&tag62.value).unwrap();
        assert!(sub62.iter().any(|sf| sf.tag == "07" && sf.value == "A01"));
        assert!(sub62.iter().any(|sf| sf.tag == "05" && sf.value == "TRX-009"));
    }

    #[test]
    fn rejects_amount_above_bi_limit_or_negative_discount() {
        let too_high = convert_static_to_dynamic(
            SAMPLE_STATIC_QRIS,
            &DynamicQrisRequest {
                base_amount: 10_000_001,
                discount_mode: UniqueDiscountMode::Disabled,
                unique_discount_override: None,
                active_payable_amounts: vec![],
                entropy: 0,
                reference_label: None,
            },
        );
        assert!(too_high.is_err());

        let surcharge_attempt = convert_static_to_dynamic(
            SAMPLE_STATIC_QRIS,
            &DynamicQrisRequest {
                base_amount: 50_000,
                discount_mode: UniqueDiscountMode::Disabled,
                unique_discount_override: Some(-500),
                active_payable_amounts: vec![],
                entropy: 0,
                reference_label: None,
            },
        );
        assert!(surcharge_attempt.is_err());
    }
}
