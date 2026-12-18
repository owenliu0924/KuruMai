"""Builds public/skin/ and public/sfx/ from Owen's maimai-viewer-agent-kit.

usage: python3 tools/import-kit.py <kit dir> [<fallback skin dir>]

Sprites are cut from the kit's textures by their Unity sprite rect, centred on the
sprite pivot, and saved under the file names the renderer asks for. Names the kit
has no sprite for are copied from the fallback skin dir when given.
"""
import json, os, shutil, subprocess, sys
from PIL import Image

KIT = sys.argv[1]
FALLBACK = sys.argv[2] if len(sys.argv) > 2 else None
ROOT = os.path.join(os.path.dirname(__file__), '..', 'public')
SKIN = os.path.join(ROOT, 'skin')

# The note art comes in two looks: *_01 is maimai DX's, *_00 the glossy classic one (the Deluxe skin).
NOTES = {
    'TapSkins/tap': 'tap/Tap', 'TapSkins/tap_each': 'tap/Tap_Each', 'TapSkins/tap_break': 'break/Break',
    'TapSkins/tap_ex': 'tap/Tap_Ex',
    'StarSkins/star': 'star/Star', 'StarSkins/star_each': 'star/Star_Each', 'StarSkins/star_double': 'star/Star_Double',
    'StarSkins/star_each_double': 'star/Star_Each_Double', 'StarSkins/star_ex': 'star/Star_Ex',
    'StarSkins/star_ex_double': 'star/Star_Ex_Double', 'StarSkins/star_break': 'breakstar/BreakStar',
    'StarSkins/star_break_double': 'breakstar/BreakStar_Double',
    'HoldSkins/hold': 'hold/Hold', 'HoldSkins/hold_on': 'hold/Hold_On', 'HoldSkins/hold_off': 'hold/Miss',
    'HoldSkins/hold_each': 'hold/Hold_Each', 'HoldSkins/hold_each_on': 'hold/Hold_Each_On', 'HoldSkins/hold_ex': 'hold/Hold_Ex',
    'HoldSkins/hold_break': 'breakhold/BreakHold', 'HoldSkins/hold_break_on': 'breakhold/BreakHold_On',
    'SlideSkins/slide': 'slide/Slide', 'SlideSkins/slide_each': 'slide/Slide_Each', 'SlideSkins/slide_break': 'breakslide/BreakSlide',
}
LOOK = {'skin': '01', 'skin-deluxe': '00'}
MAP = {k: f'{v}_01' for k, v in NOTES.items()}
MAP.update({
    'NoteGuideSkins/Normal': 'guide/Normal', 'NoteGuideSkins/Each': 'guide/Each', 'NoteGuideSkins/Break': 'guide/Break',
    'NoteGuideSkins/Slide': 'guide/Slide', 'NoteGuideSkins/Hold_End': 'hold/Hold_End', 'NoteGuideSkins/Hold_Each_End': 'hold/Hold_Each_End',
    'NoteGuideSkins/Hold_Break_End': 'breakhold/BreakHold_End',
    'TouchSkins/touch': 'touchtap/UI_NOTES_Touch_01', 'TouchSkins/touch_each': 'touchtap/UI_NOTES_Touch_Each_01',
    'TouchSkins/touch_point': 'touchtap/UI_NOTES_Touch_Point', 'TouchSkins/touch_point_each': 'touchtap/UI_NOTES_Touch_Each_Point',
    'TouchSkins/touch_just': 'touchtap/UI_NOTES_Touch_Just', 'TouchSkins/touch_border_2': 'touchtap/UI_NOTES_Touch_two',
    'TouchSkins/touch_border_3': 'touchtap/UI_NOTES_Touch_three', 'TouchSkins/touch_border_2_each': 'touchtap/UI_NOTES_Touch_Each_two',
    'TouchSkins/touch_border_3_each': 'touchtap/UI_NOTES_Touch_Each_three',
    'TouchHoldSkins/touchhold_0': 'touchhold/UI_NOTES_Touch_Hold_01', 'TouchHoldSkins/touchhold_1': 'touchhold/UI_NOTES_Touch_Hold_02',
    'TouchHoldSkins/touchhold_2': 'touchhold/UI_NOTES_Touch_Hold_03', 'TouchHoldSkins/touchhold_3': 'touchhold/UI_NOTES_Touch_Hold_04',
    'TouchHoldSkins/touchhold_border': 'touchhold/UI_NOTES_Touch_Hold_hold', 'TouchHoldSkins/touchhold_off': 'touchhold/UI_NOTES_Touch_Hold_Miss',
    'JudgeTextSkins/judge_text_cPerfect': 'judge/UI_GAM_Critical', 'JudgeTextSkins/judge_text_cPerfect_break': 'judge/UI_GAM_Critical_Break',
    'JudgeTextSkins/judge_text_perfect': 'judge/UI_GAM_Perfect', 'JudgeTextSkins/judge_text_perfect_break': 'judge/UI_GAM_Perfect_Break',
    'JudgeTextSkins/judge_text_great': 'judge/UI_GAM_Great', 'JudgeTextSkins/judge_text_good': 'judge/UI_GAM_Good',
    'JudgeTextSkins/judge_text_miss': 'judge/UI_GAM_Miss', 'JudgeTextSkins/fast': 'judge/UI_GAM_Fast', 'JudgeTextSkins/late': 'judge/UI_GAM_Late',
    'outline': 'outline/Outline_00',
})
for i in range(11):
    MAP[f'WifiSkins/wifi_{i}'] = f'slidefan/SlideFun_{i:02d}'
    MAP[f'WifiSkins/wifi_each_{i}'] = f'slidefan/SlideFun_{i:02d}'  # tinted at draw time if no each art
    MAP[f'WifiSkins/wifi_break_{i}'] = f'breakslidefun/BreakSlideFun_{i:02d}'
for side, folder, stem in (('str_l', 'slidejudge', 'Slide_L'), ('str_r', 'slidejudge', 'Slide_R'),
                           ('curv_l', 'slidecirclejudge', 'SlideCircle_L'), ('curv_r', 'slidecirclejudge', 'SlideCircle_R'),
                           ('wifi_u', 'slidefanjudge', 'SlideFan_U'), ('wifi_d', 'slidefanjudge', 'SlideFan_D')):
    MAP[f'SlideOKSkins/just_{side}'] = f'{folder}/UI_GAM_{stem}_Critical'
    MAP[f'SlideOKSkins/just_{side}_p'] = f'{folder}/UI_GAM_{stem}_Perfect'
    MAP[f'SlideOKSkins/just_{side}_fast_gr'] = f'{folder}/UI_GAM_{stem}_FastGreat_01'
    MAP[f'SlideOKSkins/just_{side}_late_gr'] = f'{folder}/UI_GAM_{stem}_LateGreat_01'
    MAP[f'SlideOKSkins/just_{side}_fast_gd'] = f'{folder}/UI_GAM_{stem}_FastGood_01'
    MAP[f'SlideOKSkins/just_{side}_late_gd'] = f'{folder}/UI_GAM_{stem}_LateGood_01'

index = json.load(open(os.path.join(KIT, 'data/sprites_index.json')))
by_png = {}
for s in index['sprites']:
    if s.get('png') and not s.get('png_from_texture'):
        by_png.setdefault(s['png'], s)

def cut(src_rel, pivot):
    png = f'assets/sprites/{src_rel}.png'
    info = by_png.get(png)
    img = Image.open(os.path.join(KIT, png)).convert('RGBA')
    if not info:
        return img
    r = info['rect']
    if not pivot:
        H = img.height
        return img.crop((int(round(r['x'])), int(round(H - r['y'] - r['height'])), int(round(r['x'] + r['width'])), int(round(H - r['y']))))
    r, pv = info['rect'], info['pivot']
    H = img.height
    px = r['x'] + pv['x'] * r['width']
    py = H - (r['y'] + pv['y'] * r['height'])  # pivot, top-left origin
    left, right = px - r['x'], r['x'] + r['width'] - px
    top = py - (H - r['y'] - r['height'])
    bottom = (H - r['y']) - py
    hx, hy = max(left, right), max(top, bottom)
    w, h = max(1, round(2 * hx)), max(1, round(2 * hy))
    out = Image.new('RGBA', (w, h))
    # source rect clipped to the sprite rect
    sx0, sy0 = r['x'], H - r['y'] - r['height']
    sx1, sy1 = r['x'] + r['width'], H - r['y']
    box = (int(round(sx0)), int(round(sy0)), int(round(sx1)), int(round(sy1)))
    piece = img.crop(box)
    out.paste(piece, (int(round(box[0] - (px - w / 2))), int(round(box[1] - (py - h / 2)))))
    return out

made, copied, missing, kept = 0, 0, [], []
skin_files = []
os.makedirs(SKIN, exist_ok=True)
for dst, src in sorted(MAP.items()):
    path = os.path.join(SKIN, dst + '.png')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    try:
        im = cut(src, dst.startswith('StarSkins/'))
    except FileNotFoundError:
        missing.append(dst)
        continue
    old = os.path.join(FALLBACK, dst + '.png') if FALLBACK else None
    if old and os.path.exists(old) and not dst.startswith('StarSkins/'):
        ow, oh = Image.open(old).size
        # the renderer's offsets were measured on sprites of this size; a different frame means different art
        if abs(ow - im.width) > 4 or abs(oh - im.height) > 4:
            kept.append(dst)
            continue
    im.save(path, optimize=True)
    made += 1
    skin_files.append(dst + '.png')

DELUXE = os.path.join(ROOT, 'skin-deluxe')
shutil.rmtree(DELUXE, ignore_errors=True)
for dst, src in sorted(NOTES.items()):
    try:
        im = cut(f'{src}_00', dst.startswith('StarSkins/'))
    except FileNotFoundError:
        missing.append('deluxe/' + dst)
        continue
    path = os.path.join(DELUXE, dst + '.png')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path, optimize=True)

if FALLBACK:
    for dirpath, _, files in os.walk(FALLBACK):
        for f in files:
            rel = os.path.relpath(os.path.join(dirpath, f), FALLBACK)
            if rel in skin_files or not f.endswith('.png'):
                continue
            os.makedirs(os.path.join(SKIN, os.path.dirname(rel)), exist_ok=True)
            shutil.copy(os.path.join(dirpath, f), os.path.join(SKIN, rel))
            copied += 1
            skin_files.append(rel)

# --- sound effects, matched by fingerprint against the old set (see working notes)
SFX = {
    'answer': '091_SE_GAME_ANSWER', 'answer_clock': '198_SE_GAME_CLICK__SE_GAME_NORMAL',
    'break': '196_JINGLE_CHARA_GET', 'break_slide': '197_SE_GAME_CHEER_BREAKSLIDE',
    'break_tap': '093_SE_GAME_BREAK_01_000001', 'slide': '237_SE_GAME_SLIDE_000001',
    'slide_break_slide': '195_SE_GAME_CHEER_BREAKSLIDE', 'slide_break_start': '092_SE_GAME_BREAKSLIDE',
    'tap_ex': '200_SE_GAME_EXTAP_000001', 'tap_perfect': '228_SE_GAME_CRITICAL_PERFECT',
    'tap_great': '228_SE_GAME_CRITICAL_PERFECT', 'tap_good': '228_SE_GAME_CRITICAL_PERFECT',
    'touch': '233_SE_GAME_SCR_TOUCH', 'touch_Hold_riser': '289_SE_GAME_TOUCH_HOLD',
    'touch_hanabi': '231_SE_GAME_SCR_TOUCH_CENTER',
}
sfx_dir = os.path.join(KIT, 'assets/audio/sfx')
names = sorted(os.listdir(sfx_dir))
for ours, prefix in SFX.items():
    hit = next((n for n in names if n.startswith(prefix)), None)
    if not hit:
        missing.append('sfx/' + ours)
        continue
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', os.path.join(sfx_dir, hit), '-c:a', 'pcm_s16le',
                    os.path.join(ROOT, 'sfx', ours + '.wav')], check=True)

ts = os.path.join(os.path.dirname(__file__), '..', 'src', 'render', 'skinFiles.ts')
with open(ts, 'w') as f:
    f.write('/** Skin files (relative to the skin folder), generated by tools/import-kit.py. */\n')
    f.write('export const SKIN_FILES: readonly string[] = [\n')
    for s in sorted(skin_files):
        f.write(f"  '{s}',\n")
    f.write('];\n')
print(f'kept the old art for {kept}')
print(f'cut {made} sprites from the kit, copied {copied} from the fallback, missing: {missing}')
