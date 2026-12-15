#!/usr/bin/env python3
"""Rasterise one keifu-tui frame into the README screenshot PNG.

Called by tools/screenshot.mjs with a JSON payload on stdin:
  {lines, highlight: {row, col, cols}, accent: {row, col}, title, caption, out}

Dev-only tool (python3 + Pillow); not shipped in the npm package.
Deterministic: fixed layout constants, no timestamps in the PNG, and the
font is picked from a fixed candidate list (KEIFU_SCREENSHOT_FONT wins).
The canonical font is DejaVu Sans Mono; on a machine without it the first
available fallback is used and the pixels will differ, so regenerate the
committed image where DejaVu Sans Mono exists.
"""
import glob
import json
import os
import sys
import unicodedata

try:
    from PIL import Image, ImageDraw, ImageFilter, ImageFont
except ImportError:
    sys.exit("screenshot-render: Pillow is required (pip install Pillow)")

# Catppuccin Mocha, matching the terminal the shot imitates.
CRUST_TOP = (0x11, 0x11, 0x1B)
CRUST_BOTTOM = (0x0D, 0x0D, 0x15)
BASE = (0x1E, 0x1E, 0x2E)      # window body
MANTLE = (0x18, 0x18, 0x25)    # title bar
TEXT = (0xCD, 0xD6, 0xF4)
SUBTEXT = (0xA6, 0xAD, 0xC8)
HIGHLIGHT = (0x1D, 0x4E, 0x5E)  # selection row (ANSI 48;5;24 on Mocha)
ACCENT = (0xF9, 0xE2, 0xAF)     # yellow accent node
LIGHTS = [(0xF3, 0x8B, 0xA8), (0xF9, 0xE2, 0xAF), (0xA6, 0xE3, 0xA1)]

FONT_SIZE = 29
CELL_H = 44
MARGIN = 60        # canvas edge to window / caption
PAD_X = 52         # window edge to frame
TITLE_H = 72
PAD_TOP = 34       # title bar to frame
PAD_BOT = 38       # frame to window bottom
CAPTION_SIZE = 25
CAPTION_LINE_H = 38
CAPTION_GAP = 42   # window bottom to caption
BOTTOM = 54        # caption to canvas edge
RADIUS = 18


def find_font():
    env = os.environ.get("KEIFU_SCREENSHOT_FONT")
    if env:
        if os.path.exists(env):
            return env
        sys.exit(f"screenshot-render: KEIFU_SCREENSHOT_FONT={env} does not exist")
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
        "/usr/share/fonts/TTF/DejaVuSansMono.ttf",
    ]
    home = os.path.expanduser("~")
    for pattern in (
        f"{home}/Library/Fonts/JetBrainsMono*Nerd*Mono*Regular*.ttf",
        f"{home}/Library/Fonts/JetBrainsMono-Regular*.ttf",
        "/Library/Fonts/JetBrainsMono-Regular*.ttf",
    ):
        candidates += sorted(glob.glob(pattern))
    candidates += [
        "/System/Library/Fonts/Menlo.ttc",
        "/usr/share/fonts/truetype/noto/NotoSansMono-Regular.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return path
    sys.exit("screenshot-render: no monospace font found; set KEIFU_SCREENSHOT_FONT")


def char_cols(ch):
    """Display columns, mirroring charWidth() in src/keifu-core.ts."""
    if unicodedata.combining(ch):
        return 0
    return 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1


def main():
    payload = json.load(sys.stdin)
    lines = payload["lines"]
    font_path = find_font()
    font = ImageFont.truetype(font_path, FONT_SIZE)
    caption_font = ImageFont.truetype(font_path, CAPTION_SIZE)
    cell_w = font.getlength("M")
    cols = max(sum(char_cols(c) for c in line) for line in lines)
    frame_w = cell_w * cols
    frame_h = CELL_H * len(lines)

    window_w = int(round(frame_w)) + 2 * PAD_X
    window_h = TITLE_H + PAD_TOP + frame_h + PAD_BOT
    canvas_w = window_w + 2 * MARGIN

    # Wrap the caption to the canvas text width.
    caption_lines, cur = [], ""
    for word in payload["caption"].split(" "):
        trial = f"{cur} {word}".strip()
        if caption_font.getlength(trial) <= canvas_w - 2 * MARGIN or not cur:
            cur = trial
        else:
            caption_lines.append(cur)
            cur = word
    if cur:
        caption_lines.append(cur)
    canvas_h = MARGIN + window_h + CAPTION_GAP + CAPTION_LINE_H * len(caption_lines) + BOTTOM

    # Outer background: vertical crust gradient.
    img = Image.new("RGB", (canvas_w, canvas_h), CRUST_TOP)
    draw = ImageDraw.Draw(img)
    for y in range(canvas_h):
        t = y / max(1, canvas_h - 1)
        draw.line([(0, y), (canvas_w, y)],
                  fill=tuple(round(a + (b - a) * t) for a, b in zip(CRUST_TOP, CRUST_BOTTOM)))

    wx, wy = MARGIN, MARGIN
    # Soft shadow under the window.
    shadow = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [wx, wy + 14, wx + window_w, wy + window_h + 14], RADIUS, fill=(0, 0, 0, 140))
    img.paste(Image.alpha_composite(img.convert("RGBA"),
                                    shadow.filter(ImageFilter.GaussianBlur(24))).convert("RGB"), (0, 0))
    draw = ImageDraw.Draw(img)

    # Window body + title bar (rounded top corners only).
    draw.rounded_rectangle([wx, wy, wx + window_w, wy + window_h], RADIUS, fill=BASE)
    draw.rounded_rectangle([wx, wy, wx + window_w, wy + TITLE_H], RADIUS, fill=MANTLE)
    draw.rectangle([wx, wy + TITLE_H - RADIUS, wx + window_w, wy + TITLE_H], fill=MANTLE)

    # Traffic lights + title.
    cy = wy + TITLE_H // 2
    for i, colour in enumerate(LIGHTS):
        cx = wx + 36 + i * 40
        draw.ellipse([cx - 11, cy - 11, cx + 11, cy + 11], fill=colour)
    title_font = ImageFont.truetype(font_path, 26)
    draw.text((wx + 36 + 3 * 40 + 18, cy), payload["title"],
              font=title_font, fill=SUBTEXT, anchor="lm")

    fx, fy = wx + PAD_X, wy + TITLE_H + PAD_TOP
    hl = payload["highlight"]
    draw.rectangle([fx + hl["col"] * cell_w, fy + hl["row"] * CELL_H,
                    fx + (hl["col"] + hl["cols"]) * cell_w - 1,
                    fy + (hl["row"] + 1) * CELL_H - 1], fill=HIGHLIGHT)

    accent = payload["accent"]
    for row, line in enumerate(lines):
        col = 0
        for ch in line:
            w = char_cols(ch)
            if ch != " " and w:
                colour = ACCENT if (row == accent["row"] and col == accent["col"]) else TEXT
                draw.text((fx + col * cell_w, fy + row * CELL_H + CELL_H / 2),
                          ch, font=font, fill=colour, anchor="lm")
            col += w

    cap_y = wy + window_h + CAPTION_GAP
    for i, line in enumerate(caption_lines):
        draw.text((MARGIN, cap_y + i * CAPTION_LINE_H), line,
                  font=caption_font, fill=SUBTEXT, anchor="la")

    img.save(payload["out"], "PNG")
    print(f"screenshot: wrote {payload['out']} ({canvas_w}x{canvas_h}, font {font_path})")


if __name__ == "__main__":
    main()
