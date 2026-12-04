#!/usr/bin/env python3
# Tura Belge — mobil uygulamanın simgesini ve açılış ekranını Tura logosundan üretir
# (Android: mipmap-* uyarlanabilir simge + eski simgeler + açılış ekranı; iOS: AppIcon ve Splash).
# Kullanım: python3 scripts/uygulama-simgeleri.py   (Pillow gerekir: pip install pillow)
# SPDX-License-Identifier: AGPL-3.0-or-later
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
MARK = ROOT / 'public' / 'brand' / 'mark.png'  # Tura işareti (saydam arka plan)
CREAM = (244, 214, 164, 255)  # uygulamanın krem rengi (PWA simgesiyle aynı)
RES = ROOT / 'android' / 'app' / 'src' / 'main' / 'res'
IOS = ROOT / 'ios' / 'App' / 'App' / 'Assets.xcassets'

mark = Image.open(MARK).convert('RGBA')
bbox = mark.getbbox()
if bbox:
    mark = mark.crop(bbox)


def place(size: tuple[int, int], mark_w: float, bg=CREAM, radius: float = 0, circle=False) -> Image.Image:
    """Arka plan üzerinde ortalanmış işaret; mark_w = işaretin genişliğinin tuvalin kısa kenarına oranı"""
    w, h = size
    img = Image.new('RGBA', size, (0, 0, 0, 0))
    if bg:
        shape = Image.new('L', size, 0)
        d = ImageDraw.Draw(shape)
        if circle:
            d.ellipse((0, 0, w - 1, h - 1), fill=255)
        elif radius:
            d.rounded_rectangle((0, 0, w - 1, h - 1), radius=radius * min(w, h), fill=255)
        else:
            d.rectangle((0, 0, w, h), fill=255)
        img.paste(Image.new('RGBA', size, bg), (0, 0), shape)
    mw = round(min(w, h) * mark_w)
    mh = round(mw * mark.height / mark.width)
    m = mark.resize((mw, mh), Image.LANCZOS)
    # İşaret görsel olarak biraz aşağıda dursun (üçgen biçimi yukarıda hafif görünür)
    img.alpha_composite(m, ((w - mw) // 2, (h - mh) // 2 + round(mh * 0.04)))
    return img


DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for name, k in DENSITIES.items():
    d = RES / f'mipmap-{name}'
    d.mkdir(parents=True, exist_ok=True)
    legacy = round(48 * k)
    place((legacy, legacy), 0.66, radius=0.18).save(d / 'ic_launcher.png')
    place((legacy, legacy), 0.62, circle=True).save(d / 'ic_launcher_round.png')
    # Uyarlanabilir simgenin ön katmanı (108 dp; işaret 66 dp'lik güvenli dairenin içinde)
    fg = round(108 * k)
    place((fg, fg), 0.52, bg=None).save(d / 'ic_launcher_foreground.png')
    # Android 13+ temalı simge (tek renk siluet)
    mono = place((fg, fg), 0.52, bg=None)
    alpha = mono.getchannel('A')
    sil = Image.new('RGBA', mono.size, (0, 0, 0, 255))
    sil.putalpha(alpha)
    sil.save(d / 'ic_launcher_monochrome.png')

(RES / 'values' / 'ic_launcher_background.xml').write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#F4D6A4</color>\n</resources>\n',
    encoding='utf-8',
)
adaptive = (
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
    '    <background android:drawable="@color/ic_launcher_background"/>\n'
    '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'
    '    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>\n'
    '</adaptive-icon>\n'
)
for f in ('ic_launcher.xml', 'ic_launcher_round.xml'):
    (RES / 'mipmap-anydpi-v26' / f).write_text(adaptive, encoding='utf-8')

# Açılış ekranı (Capacitor): krem arka plan, ortada işaret
for f in RES.glob('drawable*/splash.png'):
    size = Image.open(f).size
    place(size, 0.28).convert('RGB').convert('P', palette=Image.ADAPTIVE, colors=128).save(f, optimize=True)

# iOS
icon = place((1024, 1024), 0.6).convert('RGB')  # App Store simgesi saydam olamaz
icon.save(IOS / 'AppIcon.appiconset' / 'AppIcon-512@2x.png')
for f in (IOS / 'Splash.imageset').glob('*.png'):
    place(Image.open(f).size, 0.22).convert('RGB').convert('P', palette=Image.ADAPTIVE, colors=128).save(f, optimize=True)

print('Simgeler ve açılış ekranları güncellendi.')
