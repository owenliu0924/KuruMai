# Credits

- **Note sprites and sound effects** (`public/skin/`, `public/skin-deluxe/`, `public/sfx/`) —
  cut from the owner's maimai viewer kit by `tools/import-kit.py` (sprites by their Unity
  rect and pivot; sounds matched by audio fingerprint), plus the files below where the kit
  has nothing that fits. The touch panel zones (`src/render/touchZones.ts`) come from the
  kit's `touch_zones.json`. They derive from the game and are not covered by this
  project's GPL licence: the kit's own note limits them to personal, local use, so do not
  publish or redistribute them.
- **Earlier renderer**: web-mai-chart-x (Susuy0725, GPL-3.0) drew the playfield until
  Dec 2026 and is no longer part of the code. https://github.com/susuy0725/web-mai-chart-x
- **MajdataPlay** (LingFeng-bbben et al., GPL-3.0) — the effect sprites, wifi slide bars,
  slide OK sprites and outline that the kit above lacks or frames differently (CircleMiss, Firework_new, Hex_Green/Pink, StarWhite,
  Star_Green/Pink, TouchEff*, ColorBall), `sfx/answer_mine.wav`, `sfx/tap_miss.wav`,
  and the note/slide/touch geometry and timing that KuruMai
  ports. https://github.com/LingFeng-bbben/MajdataPlay
- **MajdataView** (GPL-3.0) — reference for simai parsing and slide shapes.
- **Fonts** (`public/fonts/Inter.ttf`, `ShareTechMono-Regular.ttf`,
  `Audiowide-Regular.ttf`) — from the owner's MaiCanvas package; all three are
  under the SIL OFL 1.1. The renderer also asks for FOT-NewRodin, which is a
  commercial font and is not shipped; it falls back to the system font.
  `Jua-Regular.ttf` (Woowahan Brothers, SIL OFL 1.1) is kept but no longer used by default.
- **Neon Circuit** demo song — original, CC0 (see `public/demo/README.txt`).
- maimai is a trademark of SEGA. The note art derives from the game; KuruMai is
  an unofficial fan tool.
