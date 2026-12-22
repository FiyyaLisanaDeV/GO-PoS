use crate::models::{ShippingLabel, Store, Transaction};

pub fn format_rupiah(amount: i64) -> String {
    let neg = amount < 0;
    let abs = amount.unsigned_abs().to_string();
    let mut out = String::new();
    for (idx, ch) in abs.chars().rev().enumerate() {
        if idx > 0 && idx % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    let formatted: String = out.chars().rev().collect();
    if neg {
        format!("-Rp. {formatted}")
    } else {
        format!("Rp. {formatted}")
    }
}

fn pad_line(left: &str, right: &str, width: usize) -> String {
    let l_len = left.chars().count();
    let r_len = right.chars().count();
    if l_len + r_len + 1 > width {
        format!("{left} {right}")
    } else {
        format!("{left}{}{right}", " ".repeat(width - l_len - r_len))
    }
}

fn push_two_col(lines: &mut Vec<String>, left: &str, right: &str, width: usize) {
    let l_len = left.chars().count();
    let r_len = right.chars().count();
    if l_len + r_len + 1 <= width {
        lines.push(pad_line(left, right, width));
    } else {
        for wrapped in wrap_text(left, width) {
            lines.push(wrapped);
        }
        if r_len >= width {
            lines.push(right.to_string());
        } else {
            lines.push(format!("{}{right}", " ".repeat(width - r_len)));
        }
    }
}

fn wrap_text(text: &str, width: usize) -> Vec<String> {
    if width == 0 {
        return vec![text.to_string()];
    }
    let mut out = Vec::new();
    for raw_line in text.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut current = String::new();
        for word in trimmed.split_whitespace() {
            let word_len = word.chars().count();
            if current.is_empty() {
                if word_len <= width {
                    current.push_str(word);
                } else {
                    let chars: Vec<char> = word.chars().collect();
                    for chunk in chars.chunks(width) {
                        out.push(chunk.iter().collect());
                    }
                }
            } else if current.chars().count() + 1 + word_len <= width {
                current.push(' ');
                current.push_str(word);
            } else {
                out.push(std::mem::take(&mut current));
                if word_len <= width {
                    current = word.to_string();
                } else {
                    let chars: Vec<char> = word.chars().collect();
                    let mut iter = chars.chunks(width).peekable();
                    while let Some(chunk) = iter.next() {
                        if iter.peek().is_some() {
                            out.push(chunk.iter().collect());
                        } else {
                            current = chunk.iter().collect();
                        }
                    }
                }
            }
        }
        if !current.is_empty() {
            out.push(current);
        }
    }
    if out.is_empty() {
        out.push(String::new());
    }
    out
}

fn center_line(text: &str, width: usize) -> String {
    let len = text.chars().count();
    if len >= width {
        text.to_string()
    } else {
        let pad = (width - len) / 2;
        format!("{}{text}", " ".repeat(pad))
    }
}

fn push_centered_wrapped(lines: &mut Vec<String>, text: &str, width: usize) {
    for line in wrap_text(text, width) {
        if !line.is_empty() {
            lines.push(center_line(&line, width));
        }
    }
}

fn has_valid_phone(phone: &str) -> bool {
    let t = phone.trim();
    !t.is_empty() && t != "-" && t != "—"
}

/// Formats a crisp plain-text receipt (32 cols for 58mm, 48 cols for 80mm) for ESC/POS thermal printers.
pub fn format_receipt_text(store: &Store, tx: &Transaction, cols: usize) -> String {
    let sep = "-".repeat(cols);
    let dbl = "=".repeat(cols);
    let mut lines = Vec::new();

    lines.push(dbl.clone());
    push_centered_wrapped(&mut lines, &store.name.to_uppercase(), cols);
    if !store.address.trim().is_empty() {
        push_centered_wrapped(&mut lines, store.address.trim(), cols);
    }
    if has_valid_phone(&store.phone) {
        push_centered_wrapped(&mut lines, &format!("Telp/WA: {}", store.phone.trim()), cols);
    }
    if !store.receipt_header.trim().is_empty() {
        push_centered_wrapped(&mut lines, store.receipt_header.trim(), cols);
    }
    lines.push(dbl.clone());

    let clean_time = tx
        .transacted_at
        .chars()
        .take(16)
        .collect::<String>()
        .replace('T', " ");
    let status_lbl = match tx.status.as_str() {
        "COMPLETED" => "LUNAS",
        "PARTIAL" => "CICILAN / DP",
        "UNPAID" => "BELUM BAYAR",
        "CANCELLED" => "DIBATALKAN",
        other => other,
    };

    push_two_col(&mut lines, &format!("ANTRIAN #{}", tx.queue_number), status_lbl, cols);
    push_two_col(&mut lines, "Nota :", &tx.receipt_no, cols);
    push_two_col(&mut lines, "Tgl  :", &clean_time, cols);
    push_two_col(&mut lines, "Kasir:", &tx.cashier_name, cols);
    if let Some(cust) = &tx.customer_name {
        if !cust.trim().is_empty() {
            push_two_col(&mut lines, "Pembeli:", cust.trim(), cols);
        }
    }
    lines.push(sep.clone());

    for item in &tx.items {
        for wrapped_name in wrap_text(&item.product_name, cols) {
            lines.push(wrapped_name);
        }
        let qty_str = if (item.qty - item.qty.round()).abs() < 1e-6 {
            format!("{} {}", item.qty as i64, item.unit)
        } else {
            format!("{:.2} {}", item.qty, item.unit)
        };
        let left = format!("  {qty_str} x {}", format_rupiah(item.unit_price));
        let right = format_rupiah(item.subtotal);
        push_two_col(&mut lines, &left, &right, cols);
        if item.discount_amount > 0 {
            push_two_col(
                &mut lines,
                "  Diskon item",
                &format!("-{}", format_rupiah(item.discount_amount)),
                cols,
            );
        }
    }

    lines.push(dbl.clone());
    push_two_col(
        &mut lines,
        &format!("Subtotal ({} item)", tx.total_items),
        &format_rupiah(tx.subtotal),
        cols,
    );
    if tx.discount_amount > 0 {
        push_two_col(&mut lines, "Diskon", &format!("-{}", format_rupiah(tx.discount_amount)), cols);
    }
    if tx.tax_amount > 0 {
        push_two_col(&mut lines, "Pajak / PPN", &format_rupiah(tx.tax_amount), cols);
    }
    push_two_col(&mut lines, "TOTAL", &format_rupiah(tx.total_amount), cols);
    lines.push(sep.clone());
    if !tx.payments.is_empty() {
        for p in &tx.payments {
            push_two_col(
                &mut lines,
                &format!("Bayar ({})", p.payment_method_name),
                &format_rupiah(p.amount),
                cols,
            );
        }
        if tx.payments.len() > 1 {
            push_two_col(&mut lines, "Total Diterima", &format_rupiah(tx.paid_amount), cols);
        }
    } else {
        push_two_col(
            &mut lines,
            &format!("Bayar ({})", tx.primary_payment),
            &format_rupiah(tx.paid_amount),
            cols,
        );
    }
    let remaining = (tx.total_amount - tx.paid_amount).max(0);
    if remaining > 0 && tx.status.as_str() != "CANCELLED" {
        push_two_col(&mut lines, "Sisa Tagihan", &format_rupiah(remaining), cols);
    } else {
        push_two_col(&mut lines, "Kembalian", &format_rupiah(tx.change_amount), cols);
    }
    lines.push(sep);
    let footer = if store.receipt_footer.trim().is_empty() {
        "Terima kasih telah berbelanja di Toko Plastik Arisca"
    } else {
        store.receipt_footer.trim()
    };
    push_centered_wrapped(&mut lines, footer, cols);
    push_centered_wrapped(&mut lines, "Mohon periksa kembali barang Anda", cols);

    lines.join("\n")
}

/// Converts text receipt into raw ESC/POS bytes (Init + Text + Feed + Partial Cut).
pub fn build_receipt_escpos(store: &Store, tx: &Transaction, cols: usize) -> Vec<u8> {
    let mut bytes = Vec::new();
    // ESC @ (Initialize printer)
    bytes.extend_from_slice(&[0x1B, 0x40]);
    bytes.extend_from_slice(format_receipt_text(store, tx, cols).as_bytes());
    bytes.extend_from_slice(b"\n\n\n");
    // GS V 1 (Partial cut)
    bytes.extend_from_slice(&[0x1D, 0x56, 0x01]);
    bytes
}

/// Builds ESC/POS queue ticket (`ANTRIAN` button in Detail Transaksi).
pub fn build_queue_ticket_escpos(store: &Store, tx: &Transaction) -> Vec<u8> {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(&[0x1B, 0x40]);
    // Center align
    bytes.extend_from_slice(&[0x1B, 0x61, 0x01]);
    bytes.extend_from_slice(format!("{}\n", store.name).as_bytes());
    bytes.extend_from_slice(b"NOMOR ANTRIAN\n");
    // Double width + double height
    bytes.extend_from_slice(&[0x1D, 0x21, 0x11]);
    bytes.extend_from_slice(format!("#{}\n", tx.queue_number).as_bytes());
    // Normal size
    bytes.extend_from_slice(&[0x1D, 0x21, 0x00]);
    bytes.extend_from_slice(format!("Nota: {} | Item: {}\n\n\n", tx.receipt_no, tx.total_items).as_bytes());
    bytes.extend_from_slice(&[0x1D, 0x56, 0x01]);
    bytes
}

/// Builds ESC/POS shipping label (`Cetak Resi`).
pub fn build_shipping_label_escpos(store: &Store, label: &ShippingLabel) -> Vec<u8> {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(&[0x1B, 0x40]);
    bytes.extend_from_slice(b"================================\n");
    bytes.extend_from_slice(format!("PENGIRIM : {}\n", store.name).as_bytes());
    bytes.extend_from_slice(format!("EKSPEDISI: {}\n", label.courier_name).as_bytes());
    bytes.extend_from_slice(format!("NO RESI  : {}\n", label.awb_number).as_bytes());
    bytes.extend_from_slice(b"--------------------------------\n");
    bytes.extend_from_slice(format!("PENERIMA : {}\n", label.recipient_name).as_bytes());
    if !label.notes.is_empty() {
        bytes.extend_from_slice(format!("CATATAN  : {}\n", label.notes).as_bytes());
    }
    bytes.extend_from_slice(b"================================\n\n\n");
    bytes.extend_from_slice(&[0x1D, 0x56, 0x01]);
    bytes
}
