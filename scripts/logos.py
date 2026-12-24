"""Builds Ariadne v5 vector logo SVG variants in public/logos/.

Production raster icon PNGs (classic=Midnight, rings=Aegean Marble, glass=Liquid Glass,
mono=Monochrome, bloom=Gold Ribbon, plus PWA 192/512/maskable/apple-touch-icon) are
exported from the approved Ariadne labyrinth-and-gold-A brand renders using Pillow.
Run: python3 scripts/logos.py
"""
import pathlib

MAZE = (
    '<path d="M56 56 H456 V456 H56 Z"/>'
    '<path d="M104 104 H408 V408 H104 V240"/>'
    '<path d="M152 104 V152 H360 V360 H260"/>'
    '<path d="M152 360 H104 M200 408 V360 M408 260 H360 M56 176 H104 M312 56 V104"/>'
)
A_PATH = (
    'M126 364 C166 370 198 258 250 138 C268 128 292 252 342 364 '
    'C394 374 402 248 338 258 C274 282 198 238 134 284'
)

def build_svg(bg_stops, maze_color, maze_op, gold_stops, shine_op=0.6):
    g0, g1, g2, g3 = gold_stops
    b0, b1 = bg_stops
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="{b0}"/><stop offset="1" stop-color="{b1}"/>
    </linearGradient>
    <linearGradient id="gold" x1="0.1" y1="0.1" x2="0.9" y2="0.9">
      <stop offset="0" stop-color="{g0}"/><stop offset="0.3" stop-color="{g1}"/>
      <stop offset="0.65" stop-color="{g2}"/><stop offset="1" stop-color="{g3}"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)"/>
  <g fill="none" stroke="{maze_color}" stroke-opacity="{maze_op}" stroke-width="4" stroke-linecap="square">{MAZE}</g>
  <path d="{A_PATH}" fill="none" stroke="url(#gold)" stroke-width="44" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="{A_PATH}" fill="none" stroke="#fffcea" stroke-opacity="{shine_op}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
'''

VARIANTS = {
    'classic': build_svg(('#0d1930', '#08101f'), '#7e9ed6', 0.16, ('#fff3c4', '#f2c85b', '#d99e28', '#a86c10'), 0.6),
    'rings': build_svg(('#fffdf9', '#efe8da'), '#846c48', 0.18, ('#f7dc84', '#e0aa32', '#c68618', '#9c620b'), 0.45),
    'glass': build_svg(('#203352', '#101d33'), '#d8e4f8', 0.22, ('#f4f8ff', '#d6e2f5', '#a9bedf', '#7d96be'), 0.55),
    'mono': build_svg(('#141414', '#080808'), '#ffffff', 0.14, ('#ffffff', '#e8e8e8', '#cfcfcf', '#b5b5b5'), 0.35),
    'bloom': build_svg(('#101e38', '#08101f'), '#ecc058', 0.08, ('#fff3c4', '#f6d57e', '#ecc058', '#b87914'), 0.65),
}

if __name__ == '__main__':
    out = pathlib.Path(__file__).resolve().parent.parent / 'public' / 'logos'
    out.mkdir(parents=True, exist_ok=True)
    for k, content in VARIANTS.items():
        (out / f'{k}.svg').write_text(content)
    print('svg ok')
