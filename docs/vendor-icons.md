# Vendor icon sources

The Console embeds monochrome SVG paths in a 24×24 coordinate space. The standalone SVGs here record their source and can be reused when updating the artwork. Logos belong to their respective projects; normalization does not change their ownership.

| Vendor key | Artwork | Source and adaptation |
| --- | --- | --- |
| `3DChameleon` | [SVG](3d-chameleon.svg) | [Official organization](https://github.com/3DChameleon), [avatar](https://avatars.githubusercontent.com/u/61114956?v=4). Traced to vector contours, colors merged, white eye details made transparent. Contour winding supports the Console's nonzero fill rule. |
| `PicoMMU` | [SVG](pico-mmu.svg) | [LH-Stinger stencil emblem](https://github.com/lhndo/LH-Stinger/blob/main/Images/Source/LH_Stinger_Logo_Stencil.svg). Uses the parent project's geometric emblem, omitting the small STINGER lettering. [PicoMMU project](https://github.com/lhndo/LH-Stinger/wiki/Pico-MMU). |
| `HTLF` | [SVG](htlf.svg) | [ArmoredTurtle HTLF artwork](https://github.com/ArmoredTurtle/Art-Themes/blob/main/Artwork/HTLF/HTLF.svg). Retains the black outline and facial details; omits colored fills. |
| `QIDI` | [SVG](qidi.svg) | Cube emblem extracted from page 1 of the [official QIDI BOX Q2 Series guide](https://3d.nice-cdn.com/upload/file/BOX_Start_Guide_Q2_Series_Multi-language_.pdf). |

## Remaining fallback icons

Search checked on 2026-12-18:

- `LowRider`: checked the [original project page](https://www.printables.com/model/1314513-low-rider-mmu-for-any-klipper-printer), creator links, and vendor listings. No verified standalone project logo found.
- `MMX6`: no verified project logo found. Do not reuse the MMX logo merely because the names are similar: the [MMX documentation](https://moggieuk.github.io/Happy-Hare-Doc/GettingStarted-MMX/) identifies MMX6 as a separate design.
- `Prusa`: no mapping; Happy Hare currently rejects this unsupported vendor.
- `Other`: intentionally uses Happy Hare's generic fallback.
