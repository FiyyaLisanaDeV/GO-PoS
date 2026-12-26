#!/usr/bin/env python3
"""Generate distinct Android mipmap launcher icons and web logos per edition
directly from config/editions.json (Zero Hardcoded Data)."""

import json
import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
EDITIONS_JSON = ROOT / "config" / "editions.json"
WEB_PUBLIC = ROOT / "apps" / "web" / "public"
ANDROID_SRC = ROOT / "src-tauri" / "gen" / "android" / "app" / "src"

MIPMAP_SIZES = {
    "mipmap-mdpi": (48, 108),
    "mipmap-hdpi": (72, 162),
    "mipmap-xhdpi": (96, 216),
    "mipmap-xxhdpi": (144, 324),
    "mipmap-xxxhdpi": (192, 432),
}


def hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    h = hex_color.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def load_font(size: int):
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def render_edition_icon(size: int, primary_hex: str, dark_hex: str, badge_text: str, round_mask: bool = False) -> Image.Image:
    primary = hex_to_rgb(primary_hex)
    dark = hex_to_rgb(dark_hex)
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Vertical gradient background
    for y in range(size):
        t = y / max(size - 1, 1)
        r = int(primary[0] * (1 - t) + dark[0] * t)
        g = int(primary[1] * (1 - t) + dark[1] * t)
        b = int(primary[2] * (1 - t) + dark[2] * t)
        draw.line([(0, y), (size, y)], fill=(r, g, b, 255))

    # Subtle top-right glow circle
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    gdraw.ellipse(
        (int(size * 0.45), int(-size * 0.2), int(size * 1.15), int(size * 0.5)),
        fill=(255, 255, 255, 28),
    )
    img = Image.alpha_composite(img, glow)
    draw = ImageDraw.Draw(img)

    # "GO" bold white title
    go_font = load_font(max(12, int(size * 0.34)))
    go_bbox = draw.textbbox((0, 0), "GO", font=go_font)
    go_w = go_bbox[2] - go_bbox[0]
    go_h = go_bbox[3] - go_bbox[1]
    draw.text(
        ((size - go_w) / 2, size * 0.19 - go_bbox[1]),
        "GO",
        font=go_font,
        fill=(255, 255, 255, 255),
    )

    # Gold pill badge with edition shortBadge (F&B / WARUNG / RETAIL)
    pill_h = max(14, int(size * 0.23))
    pill_w = int(size * 0.78)
    pill_x0 = (size - pill_w) // 2
    pill_y0 = int(size * 0.60)
    draw.rounded_rectangle(
        (pill_x0, pill_y0, pill_x0 + pill_w, pill_y0 + pill_h),
        radius=pill_h // 2,
        fill=(245, 184, 46, 255),
    )

    badge_font_size = max(8, int(size * (0.145 if len(badge_text) <= 4 else 0.115)))
    badge_font = load_font(badge_font_size)
    b_bbox = draw.textbbox((0, 0), badge_text, font=badge_font)
    b_w = b_bbox[2] - b_bbox[0]
    b_h = b_bbox[3] - b_bbox[1]
    draw.text(
        ((size - b_w) / 2, pill_y0 + (pill_h - b_h) / 2 - b_bbox[1]),
        badge_text,
        font=badge_font,
        fill=(dark[0], dark[1], dark[2], 255),
    )

    if round_mask:
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
        img.putalpha(mask)
    else:
        # Rounded square mask (iOS/Android modern icon style)
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).rounded_rectangle(
            (0, 0, size - 1, size - 1), radius=int(size * 0.22), fill=255
        )
        img.putalpha(mask)

    return img


def main() -> None:
    cfg = json.loads(EDITIONS_JSON.read_text(encoding="utf-8"))
    editions = cfg["editions"]

    for ed_id, ed in editions.items():
        if ed_id == "all":
            continue
        primary = ed["theme"]["primary"]
        dark = ed["theme"]["dark"]
        badge = ed["shortBadge"]

        # 1. Web logo (512x512)
        web_logo_path = WEB_PUBLIC / ed["logoPath"].lstrip("/")
        web_logo_path.parent.mkdir(parents=True, exist_ok=True)
        render_edition_icon(512, primary, dark, badge, round_mask=False).save(web_logo_path, "PNG")
        print(f"Generated web logo: {web_logo_path.relative_to(ROOT)}")

        # 2. Android mipmap icons
        res_dir = ANDROID_SRC / ed_id / "res"
        for folder, (legacy_sz, fg_sz) in MIPMAP_SIZES.items():
            out_dir = res_dir / folder
            out_dir.mkdir(parents=True, exist_ok=True)
            render_edition_icon(legacy_sz, primary, dark, badge, round_mask=False).save(
                out_dir / "ic_launcher.png", "PNG"
            )
            render_edition_icon(legacy_sz, primary, dark, badge, round_mask=True).save(
                out_dir / "ic_launcher_round.png", "PNG"
            )
            # Adaptive foreground (with safe padding)
            fg = Image.new("RGBA", (fg_sz, fg_sz), (0, 0, 0, 0))
            inner_sz = int(fg_sz * 0.68)
            inner = render_edition_icon(inner_sz, primary, dark, badge, round_mask=False)
            offset = (fg_sz - inner_sz) // 2
            fg.paste(inner, (offset, offset), inner)
            fg.save(out_dir / "ic_launcher_foreground.png", "PNG")
        print(f"Generated Android mipmaps: {res_dir.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
