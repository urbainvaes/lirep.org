"""Draws Lirep's mascot, the rook with glasses and a bow tie that gives the
tips (frontend/src/tips.ts): one SVG per facial expression, written to
frontend/public/mascot/<mood>.svg. Run it again after changing the drawing:

    python3 tools/mascot.py
"""
import pathlib

O = "#2b1d52"  # the outline: a deep violet, warmer than black
BODY, SHADE = "#ffcd3c", "#f5a623"
FRAME = "#20c997"  # the glasses
BOW = "#ff4d6d"  # the bow tie, and the marks beside the head

# The eyes, behind the glasses (centred on 162,190 and 238,190).
def pupils(dx=0, dy=0, r=1.0, only=None):
    return "".join(
        f'<ellipse cx="{x + 4 + dx}" cy="{194 + dy}" rx="{9 * r:g}" ry="{12 * r:g}" fill="{O}" stroke="none"/>'
        f'<circle cx="{x + 7 + dx}" cy="{189 + dy}" r="{3.5 * r:g}" fill="#ffffff" stroke="none"/>'
        for x in ((only,) if only else (162, 238))
    )

def arc(x):  # an eye closed in a smile
    return f'<path d="M{x - 15} 197 Q{x} 179 {x + 15} 197" fill="none" stroke-width="7"/>'

def star(x, y, r, fill):
    return f'<path d="M{x} {y - r} Q{x} {y} {x + r} {y} Q{x} {y} {x} {y + r} Q{x} {y} {x - r} {y} Q{x} {y} {x} {y - r} Z" fill="{fill}" stroke="none"/>'

SMILE = '<path d="M180 258 Q200 276 220 258" fill="none" stroke-width="7"/>'
MARK = f'fill="none" stroke="{BOW}" stroke-width="11"'

# mood: (eyes, mouth, marks beside the head)
MOODS = {
    "happy": (pupils(), SMILE, ""),
    "talking": (pupils(), f'<path d="M180 254 Q200 288 220 254 Z" fill="{O}" stroke-width="7"/>',
                f'<path d="M318 238 L346 228 M322 260 L352 260 M318 282 L346 292" {MARK}/>'),
    "thinking": (pupils(-8, -9), '<path d="M186 264 Q202 256 216 262" fill="none" stroke-width="7"/>',
                 f'<path d="M334 74 Q334 50 354 50 Q374 50 374 70 Q374 86 354 92 L354 104" {MARK}/><circle cx="354" cy="124" r="7" fill="{BOW}" stroke="none"/>'),
    "wink": (pupils(only=162) + arc(238), SMILE, ""),
    "surprised": (pupils(-4, -4, 0.7), f'<ellipse cx="200" cy="264" rx="10" ry="13" fill="{O}" stroke="none"/>',
                  f'<path d="M354 46 L354 96" {MARK}/><circle cx="354" cy="120" r="7" fill="{BOW}" stroke="none"/>'),
    "cheer": (arc(162) + arc(238), f'<path d="M176 250 Q200 294 224 250 Z" fill="{O}" stroke-width="7"/>',
              star(356, 70, 26, FRAME) + star(44, 120, 20, BOW) + star(366, 150, 13, BOW)),
}

def mascot(eyes, mouth, marks):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 450">
<g stroke="{O}" stroke-width="8" stroke-linejoin="round" stroke-linecap="round">
  <rect x="92" y="40" width="56" height="64" rx="10" fill="{BODY}"/>
  <rect x="172" y="40" width="56" height="64" rx="10" fill="{BODY}"/>
  <rect x="252" y="40" width="56" height="64" rx="10" fill="{BODY}"/>
  <path d="M116 130 C116 220 108 300 96 364 L304 364 C292 300 284 220 284 130 Z" fill="{BODY}"/>
  <path d="M258 140 C258 220 264 300 274 356 L298 356 C288 300 280 220 280 140 Z" fill="{SHADE}" stroke="none"/>
  <rect x="80" y="88" width="240" height="48" rx="14" fill="{BODY}"/>
  <rect x="70" y="352" width="260" height="36" rx="14" fill="{BODY}"/>
  <rect x="50" y="380" width="300" height="44" rx="16" fill="{BODY}"/>
  <path d="M128 186 L112 182 M272 186 L288 182" fill="none" stroke-width="7"/>
  <circle cx="162" cy="190" r="34" fill="#ffffff" stroke-width="16"/>
  <circle cx="238" cy="190" r="34" fill="#ffffff" stroke-width="16"/>
  <path d="M194 186 Q200 178 206 186" fill="none" stroke-width="14"/>
  <circle cx="162" cy="190" r="34" fill="none" stroke="{FRAME}" stroke-width="8"/>
  <circle cx="238" cy="190" r="34" fill="none" stroke="{FRAME}" stroke-width="8"/>
  <path d="M194 186 Q200 178 206 186" fill="none" stroke="{FRAME}" stroke-width="6"/>
  {eyes}
  {mouth}
  <path d="M200 322 L172 306 L172 338 Z M200 322 L228 306 L228 338 Z" fill="{BOW}"/>
  <circle cx="200" cy="322" r="8" fill="{BOW}"/>
  {marks}
</g>
</svg>
'''

out = pathlib.Path(__file__).resolve().parent.parent / "frontend/public/mascot"
out.mkdir(exist_ok=True)
for mood, parts in MOODS.items():
    (out / f"{mood}.svg").write_text(mascot(*parts))
print(f"{len(MOODS)} moods written to {out}")
