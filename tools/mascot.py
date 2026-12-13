"""Draws Rookie, Lirep's mascot: the rook with glasses and a bow tie that
gives the tips (frontend/src/tips.ts) and celebrates a study fully known
(practice-session.ts): one SVG per mood, written to
frontend/public/mascot/<mood>.svg. Its head is also the app's icon, on a
phone's home screen (the site's and the mobile app's manifests): the PNGs
in frontend/public, made with rsvg-convert (still: it leaves the animation
out). Run it again after changing the drawing:

    python3 tools/mascot.py

The icons keep their names: the server has browsers fetch them afresh
(deploy/run-local.sh), and the mobile app's service worker asks the network
first (mobile/public/sw.js), so a new drawing needs no new address. (The
"?v=2" on them in the manifests and the pages is from before that rule:
phones held the earlier, black icons to be fresh for years.)
"""
import pathlib
import subprocess

O = "#2b1d52"  # the outline: a deep violet, warmer than black
BODY, SHADE = "#ffcd3c", "#f5a623"
FRAME = "#20c997"  # the glasses
BOW = "#ff4d6d"  # the bow tie, and the marks beside the head
VIOLET = "#7048e8"  # confetti

# The drawing moves a little, by the classes below: the eyes blink, the bow
# tie wiggles now and then, the marks beside the head twinkle or bob, the
# talking mouth talks, the party hat wobbles. Still for who asks for less
# motion, and where an SVG's styles don't run.
STYLE = """<style>
  .eye, .bow, .twinkle, .bob, .talk, .hat { transform-box: fill-box; transform-origin: center; }
  .eye { animation: blink 5s infinite; }
  .bow { animation: wiggle 6s infinite; }
  .twinkle { animation: twinkle 1.6s ease-in-out infinite alternate; }
  .bob { animation: bob 1.1s ease-in-out infinite alternate; }
  .talk { transform-origin: center top; animation: talk 4s infinite; }
  .hat { transform-origin: center bottom; animation: wobble 1.2s ease-in-out infinite alternate; }
  @keyframes blink { 0%, 93%, 100% { transform: none; } 96% { transform: scaleY(0.1); } }
  @keyframes wiggle { 0%, 86%, 100% { transform: none; } 89% { transform: rotate(-9deg); } 93% { transform: rotate(9deg); } 97% { transform: rotate(-4deg); } }
  @keyframes twinkle { from { transform: scale(0.6); opacity: 0.6; } to { transform: scale(1.1); opacity: 1; } }
  @keyframes bob { from { transform: none; } to { transform: translateY(-9px); } }
  @keyframes talk { 0%, 10%, 20%, 30%, 100% { transform: none; } 5%, 15%, 25% { transform: scaleY(0.45); } }
  @keyframes wobble { from { transform: rotate(-4deg); } to { transform: rotate(4deg); } }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
</style>"""

# The eyes, behind the glasses (centred on 162,190 and 238,190).
def pupils(dx=0, dy=0, r=1.0, only=None):
    return "".join(
        f'<g class="eye"><ellipse cx="{x + 4 + dx}" cy="{194 + dy}" rx="{9 * r:g}" ry="{12 * r:g}" fill="{O}" stroke="none"/>'
        f'<circle cx="{x + 7 + dx}" cy="{189 + dy}" r="{3.5 * r:g}" fill="#ffffff" stroke="none"/></g>'
        for x in ((only,) if only else (162, 238))
    )

def twinkle(x, y, shape):  # each a little out of step with the others
    return f'<g class="twinkle" style="animation-delay: -{(x * 7 + y * 3) % 16 / 10:g}s">{shape}</g>'

def arc(x):  # an eye closed in a smile
    return f'<path d="M{x - 15} 197 Q{x} 179 {x + 15} 197" fill="none" stroke-width="7"/>'

def star(x, y, r, fill):
    return twinkle(x, y, f'<path d="M{x} {y - r} Q{x} {y} {x + r} {y} Q{x} {y} {x} {y + r} Q{x} {y} {x - r} {y} Q{x} {y} {x} {y - r} Z" fill="{fill}" stroke="none"/>')

def confetti(x, y, turn, fill):
    return twinkle(x, y, f'<rect x="{x - 9}" y="{y - 5}" width="18" height="10" rx="3" transform="rotate({turn} {x} {y})" fill="{fill}" stroke="none"/>')

# A party hat on the battlements, striped, with a pompom; it needs room
# above the rook (HAT_ROOM more of the drawing).
HAT_ROOM = 100
HAT = f'''<g class="hat"><path d="M144 54 L214 -76 L256 54 Q200 68 144 54 Z" fill="{FRAME}"/>
  <path d="M186 -24 L236 -8 M168 10 L247 26" fill="none" stroke="#ffffff" stroke-width="12" stroke-linecap="butt"/>
  <path d="M144 54 L214 -76 L256 54 Q200 68 144 54 Z" fill="none"/>
  <circle cx="214" cy="-78" r="15" fill="{BOW}"/></g>'''

SMILE = '<path d="M180 258 Q200 276 220 258" fill="none" stroke-width="7"/>'
MARK = f'fill="none" stroke="{BOW}" stroke-width="11"'

CHEER = f'<path d="M176 250 Q200 294 224 250 Z" fill="{O}" stroke-width="7"/>'

# mood: (eyes, mouth, marks beside the head[, what it wears on top])
MOODS = {
    "happy": (pupils(), SMILE, ""),
    "talking": (pupils(), f'<path class="talk" d="M180 254 Q200 288 220 254 Z" fill="{O}" stroke-width="7"/>',
                twinkle(335, 260, f'<path d="M318 238 L346 228 M322 260 L352 260 M318 282 L346 292" {MARK}/>')),
    "thinking": (pupils(-8, -9), '<path d="M186 264 Q202 256 216 262" fill="none" stroke-width="7"/>',
                 f'<g class="bob"><path d="M334 74 Q334 50 354 50 Q374 50 374 70 Q374 86 354 92 L354 104" {MARK}/><circle cx="354" cy="124" r="7" fill="{BOW}" stroke="none"/></g>'),
    "wink": (pupils(only=162) + arc(238), SMILE, ""),
    "surprised": (pupils(-4, -4, 0.7), f'<ellipse cx="200" cy="264" rx="10" ry="13" fill="{O}" stroke="none"/>',
                  f'<g class="bob"><path d="M354 46 L354 96" {MARK}/><circle cx="354" cy="120" r="7" fill="{BOW}" stroke="none"/></g>'),
    "cheer": (arc(162) + arc(238), CHEER, star(356, 70, 26, FRAME) + star(44, 120, 20, BOW) + star(366, 150, 13, BOW)),
    "party": (arc(162) + arc(238), CHEER,
              star(348, 10, 24, BOW) + star(50, 30, 20, FRAME) + confetti(64, -40, 30, VIOLET) + confetti(330, -50, -25, FRAME)
              + confetti(372, 96, 50, VIOLET) + confetti(28, 110, -40, BOW) + confetti(120, -62, 70, BOW) + confetti(378, 190, 15, FRAME)
              + confetti(26, 210, 60, VIOLET), HAT),
}

def mascot(eyes, mouth, marks, hat=""):
    top = HAT_ROOM if hat else 0
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 {-top} 400 {450 + top}">
{STYLE}
<g stroke="{O}" stroke-width="8" stroke-linejoin="round" stroke-linecap="round">
  <rect x="92" y="40" width="56" height="64" rx="10" fill="{BODY}"/>
  <rect x="172" y="40" width="56" height="64" rx="10" fill="{BODY}"/>
  <rect x="252" y="40" width="56" height="64" rx="10" fill="{BODY}"/>
  {hat}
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
  <g class="bow"><path d="M200 322 L172 306 L172 338 Z M200 322 L228 306 L228 338 Z" fill="{BOW}"/>
  <circle cx="200" cy="322" r="8" fill="{BOW}"/></g>
  {marks}
</g>
</svg>
'''

# The app's icons: the happy rook from its battlements to its bow tie, on
# a sky: a pale blue at the top, deeper towards the foot. Light enough for
# the yellow and the dark outline to stand out, deep enough at the foot for
# the icon to keep its shape on a light home screen. (Not the manifests'
# background_color, the colour while the app starts.)
ICON_SKY = ("#e6f7fd", "#a9dcf2")  # top, foot
# file: (pixels, the square of the drawing shown: left, top, side). A
# maskable icon may be cut to a circle 80% across: the head stays inside.
ICONS = {
    "icon-512.png": (512, (30, 6, 340)),
    "icon-192.png": (192, (30, 6, 340)),
    "apple-touch-icon.png": (180, (30, 6, 340)),
    "icon-maskable-512.png": (512, (-40, -54, 480)),
}
# The logo inside the mobile app (its top bar, its welcome screen): the same
# head with nothing behind it, on the app's own colours. (Named as an icon:
# the app's dev server, its service worker and the site's nginx know icons.)
LOGO = "icon-rookie-192.png"

def icon(left, top, side, sky=True):
    rook = mascot(*MOODS["happy"]).replace("<svg ", '<svg width="400" height="450" ', 1)
    gradient = (f'<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">'
                f'<stop offset="0" stop-color="{ICON_SKY[0]}"/><stop offset="1" stop-color="{ICON_SKY[1]}"/></linearGradient>')
    behind = f'<defs>{gradient}</defs><rect x="{left}" y="{top}" width="{side}" height="{side}" fill="url(#sky)"/>' if sky else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{left} {top} {side} {side}">{behind}{rook}</svg>'

public = pathlib.Path(__file__).resolve().parent.parent / "frontend/public"
out = public / "mascot"
out.mkdir(exist_ok=True)
for mood, parts in MOODS.items():
    (out / f"{mood}.svg").write_text(mascot(*parts))
for name, (pixels, window) in ICONS.items():
    subprocess.run(["rsvg-convert", "-w", str(pixels), "-h", str(pixels), "-o", str(public / name)], input=icon(*window).encode(), check=True)
subprocess.run(["rsvg-convert", "-w", "192", "-h", "192", "-o", str(public / LOGO)], input=icon(*ICONS["icon-192.png"][1], sky=False).encode(), check=True)
print(f"{len(MOODS)} moods written to {out}, {len(ICONS)} icons and the logo to {public}")
