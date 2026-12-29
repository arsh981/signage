"""Draws scene.svg, the menu boards on the SignageGeeks pages.

The picture is loaded with <img>, which can't use the page's fonts, so the letters it
needs are embedded. Run after changing the drawing:  pip install fonttools brotli && python3 make-scene.py
"""
import base64, io, os, re
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

here = os.path.dirname(os.path.abspath(__file__))


def rows(x, y, w, items):
    out = []
    for i, (name, price) in enumerate(items):
        yy = y + i * 34
        out.append(f'<text x="{x}" y="{yy}">{name}</text><text x="{x + w}" y="{yy}" text-anchor="end" font-weight="600">{price}</text>'
                   f'<path d="M{x} {yy + 10}H{x + w}" stroke="#e5d3b4"/>')
    return "".join(out)


def tv(x, w, inner):
    return (f'<rect x="{x + 8}" y="40" width="{w}" height="272" rx="8" fill="#1b0b22" opacity=".35"/>'
            f'<rect x="{x}" y="28" width="{w}" height="272" rx="8" fill="#1b0b22"/>'
            f'<svg x="{x + 8}" y="36" width="{w - 16}" height="256" viewBox="0 0 {w - 16} 256">{inner}</svg>')


coffee = ('<rect width="224" height="256" fill="#fffaf0"/><text x="20" y="48" class="h">Coffee</text>'
          + rows(20, 88, 184, [("Espresso", "3.25"), ("Latte", "4.75"), ("Flat white", "4.50"), ("Matcha", "5.50"), ("Iced tea", "3.50")]))
bakery = ('<rect width="224" height="256" fill="#fffaf0"/><text x="20" y="48" class="h">Bakery</text>'
          + rows(20, 88, 184, [("Muffin", "3.95"), ("Croissant", "4.25"), ("Banana loaf", "4.50"), ("Cookie", "2.75"), ("Scone", "3.75")]))
combo = ('<rect width="264" height="256" fill="#e2b866"/><circle cx="132" cy="150" r="98" fill="#edca85"/>'
         '<ellipse cx="132" cy="206" rx="86" ry="13" fill="#c9974a"/><ellipse cx="132" cy="200" rx="78" ry="11" fill="#fffaf0"/>'
         '<path d="M82 122H168L158 184a14 14 0 0 1-14 12H106a14 14 0 0 1-14-12Z" fill="#8c2f5b"/><path d="M82 122H108L114 196H106a14 14 0 0 1-14-12Z" fill="#6b2150"/>'
         '<path d="M166 134h10a15 15 0 0 1 0 34h-14" fill="none" stroke="#8c2f5b" stroke-width="9"/><ellipse cx="125" cy="122" rx="43" ry="8" fill="#5b2434"/>'
         '<path d="M180 196q2-24 24-25 20 1 22 25Z" fill="#b65a45"/><path d="M188 182q14-8 30 0" stroke="#e39a5b" stroke-width="4" fill="none" stroke-linecap="round"/>'
         '<text x="132" y="50" class="h" text-anchor="middle">Morning combo</text><text x="132" y="78" text-anchor="middle" font-weight="600" style="font-size:16px">Coffee and a croissant</text>'
         '<circle cx="222" cy="112" r="31" fill="#2b1233"/><text x="222" y="119" text-anchor="middle" font-weight="700" style="font-size:20px;fill:#f0cc83">7.95</text>')

# Things on the counter; they stand on the bottom edge of the picture.
counter = ('<g transform="translate(40 338)">'
           # espresso machine: cups warming on top, two spouts, drip tray
           '<path d="M34-14h22l-3 14H37zM64-14h22l-3 14H67zM94-14h22l-3 14H97z" fill="#fffaf0"/>'
           '<path d="M6 0h158a6 6 0 0 1 6 6V38H0V6a6 6 0 0 1 6-6Z" fill="url(#metal)"/><circle cx="22" cy="19" r="7" fill="#fffaf0"/><path d="M22 19l3-4" stroke="#6b2150" stroke-width="2"/><circle cx="146" cy="19" r="4" fill="#8c2f5b"/><circle cx="132" cy="19" r="4" fill="#5b2434"/>'
           '<path d="M12 38H158V78H12z" fill="#3a1238"/><path d="M42 38h26v9H42zM102 38h26v9h-26z" fill="#f3dca6"/><path d="M52 47h6v6h-6zM112 47h6v6h-6z" fill="#c9974a"/><path d="M34 41H16v5h18zM136 41h18v5h-18z" fill="#5b2434"/>'
           '<path d="M44 58h22l-3 20H47zM104 58h22l-3 20h-16z" fill="#fffaf0"/>'
           '<path d="M0 78h170v10H0z" fill="url(#metal)"/><path d="M10 88h14v4H10zM146 88h14v4h-14z" fill="#1b0b22"/></g>'
           '<g transform="translate(300 334)"><path d="M10 82a62 62 0 0 1 124 0Z" fill="#fff4d2" opacity=".4"/><circle cx="72" cy="15" r="7" fill="#e2b866"/>'
           '<path d="M26 82a21 25 0 0 1 42 0ZM74 82a21 25 0 0 1 42 0Z" fill="#b65a45"/><path d="M0 82h144v7H0z" fill="#fffaf0"/><path d="M60 89h24v7H60z" fill="#e5d3b4"/></g>'
           '<g transform="translate(520 320)"><path d="M0 24h66v86H0z" fill="#d08a52"/><path d="M50 24h16v86H50z" fill="#b06b40"/><path d="M16 24V14a17 17 0 0 1 34 0V24" fill="none" stroke="#8a3f3b" stroke-width="4"/><path d="M12 52h32v24H12z" fill="#fffaf0"/></g>'
           '<g transform="translate(650 352)"><path d="M0 34h48l-7 44H7z" fill="#fffaf0"/><path d="M24 34C24 8 8 2-6 4 0 22 10 32 24 34Z" fill="#6b9450"/><path d="M24 34C24 4 40-8 56-6 54 16 42 30 24 34Z" fill="#4f7a3a"/><path d="M24 34C18 14 22-6 30-18 38 0 34 20 24 34Z" fill="#8fb56f"/></g>')

body = tv(0, 240, coffee) + tv(252, 280, combo) + tv(544, 240, bakery) + counter


def font(path, chars, weight=None):
    f = TTFont(path)
    o = Options(); o.flavor = "woff2"; o.layout_features = ["kern", "liga"]
    s = Subsetter(o); s.populate(text=chars); s.subset(f)
    b = io.BytesIO(); f.flavor = "woff2"; f.save(b)
    return "data:font/woff2;base64," + base64.b64encode(b.getvalue()).decode()


chars = "".join(set("".join(re.findall(r">([^<]+)<", body))))
fonts = os.path.join(here, "..", "fonts")
css = (f'@font-face{{font-family:M;src:url({font(fonts + "/marcellus.woff2", chars)})}}'
       f'@font-face{{font-family:F;font-weight:400 700;src:url({font(fonts + "/figtree.woff2", chars)})}}'
       'text{font-family:F,sans-serif;font-size:17px;fill:#2b1233}.h{font:32px M,Georgia,serif}')
svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 792 430"><defs><linearGradient id="metal" x1="0" y1="0" x2="0" y2="1">'
       '<stop offset="0" stop-color="#f3dca6"/><stop offset="1" stop-color="#c9974a"/></linearGradient></defs>'
       f'<style>{css}</style>{body}</svg>\n')
open(os.path.join(here, "scene.svg"), "w").write(svg)
print(len(svg), "bytes")
