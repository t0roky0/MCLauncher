"""The launcher's own default skins, in place of Steve and Alex: plain
figures in its own style — blue on the wide model, pink on the slim one
(assets/images/skins/steve.png and alex.png, the names the code knows them by).

Every face of every part is a frame with a lighter panel inside; the tops are
the lightest, the bottoms the darkest, the sides a shade under the front — so
the figure reads as blocks in any light. Nothing on the second layer.

    python scripts/skins/default_skins.py [out_dir]     → steve.png, alex.png (+ preview_*.png)
"""
import os
import sys

from PIL import Image

W = H = 64


def hexc(s):
    s = s.lstrip('#')
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16), 255)


# each kind of face: (frame, panel)
PALETTES = {
    'blue': {
        'front': ('#4a9bd1', '#69b4de'), 'back': ('#4691c6', '#62abd6'), 'side': ('#428bbf', '#5ca4cf'),
        'top': ('#8fc8e6', '#e4f4fb'), 'bottom': ('#3a7cad', '#4a92c4'),
    },
    'pink': {
        'front': ('#df659f', '#f08dbe'), 'back': ('#d75f98', '#e986b7'), 'side': ('#cf5990', '#e27fb0'),
        'top': ('#f3b3d2', '#fde8f2'), 'bottom': ('#bd4d82', '#d5629a'),
    },
}


def box(ox, oy, w, h, d):
    """the six faces of a box on the sheet: name → (x, y, width, height)"""
    return {
        'top': (ox + d, oy, w, d), 'bottom': (ox + d + w, oy, w, d),
        'right': (ox, oy + d, d, h), 'front': (ox + d, oy + d, w, h),
        'left': (ox + d + w, oy + d, d, h), 'back': (ox + d + w + d, oy + d, w, h),
    }


def paint(img, faces, pal):
    for name, (fx, fy, fw, fh) in faces.items():
        kind = 'side' if name in ('left', 'right') else name
        frame, panel = (hexc(c) for c in pal[kind])
        for y in range(fh):
            for x in range(fw):
                edge = x == 0 or y == 0 or x == fw - 1 or y == fh - 1
                img.putpixel((fx + x, fy + y), frame if edge else panel)


def make(slim, colour):
    pal = PALETTES[colour]
    aw = 3 if slim else 4
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    paint(img, box(0, 0, 8, 8, 8), pal)        # head
    paint(img, box(16, 16, 8, 12, 4), pal)     # body
    paint(img, box(40, 16, aw, 12, 4), pal)    # right arm
    paint(img, box(32, 48, aw, 12, 4), pal)    # left arm
    paint(img, box(0, 16, 4, 12, 4), pal)      # right leg
    paint(img, box(16, 48, 4, 12, 4), pal)     # left leg
    return img


def preview(img, slim, scale=10):
    """front and back side by side, for a look without the launcher"""
    aw = 3 if slim else 4
    out = Image.new('RGBA', (2 * (8 + 2 * aw) * scale + 3 * scale, 32 * scale + 2 * scale), (30, 30, 34, 255))

    def blit(src, dx, dy):
        x, y, w, h = src
        part = img.crop((x, y, x + w, y + h)).resize((w * scale, h * scale), Image.NEAREST)
        out.alpha_composite(part, (dx * scale, dy * scale))

    for side, ox in (('front', 1), ('back', 1 + 8 + 2 * aw + 1)):
        hb, bb = box(0, 0, 8, 8, 8), box(16, 16, 8, 12, 4)
        ra, la = box(40, 16, aw, 12, 4), box(32, 48, aw, 12, 4)
        rl, ll = box(0, 16, 4, 12, 4), box(16, 48, 4, 12, 4)
        blit(hb[side], ox + aw, 1)
        blit(bb[side], ox + aw, 9)
        first, second = (ra, la) if side == 'front' else (la, ra)
        blit(first[side], ox, 9)
        blit(second[side], ox + aw + 8, 9)
        lfirst, lsecond = (rl, ll) if side == 'front' else (ll, rl)
        blit(lfirst[side], ox + aw, 21)
        blit(lsecond[side], ox + aw + 4, 21)
    return out


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', '..', 'assets', 'images', 'skins')
    for name, slim, colour in (('steve', False, 'blue'), ('alex', True, 'pink')):
        img = make(slim, colour)
        img.save(os.path.join(out, f'{name}.png'))
        if '--preview' in sys.argv:
            preview(img, slim).save(os.path.join(out, f'preview_{name}.png'))
        print(f'{name}.png ({colour}, {"slim" if slim else "wide"})')
