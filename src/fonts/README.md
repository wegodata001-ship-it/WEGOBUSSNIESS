# Fonts

Bundled with the app so the build never downloads anything (no `next/font/google`).
Loaded in `src/app/layout.tsx` with `next/font/local`.

| File | Font | Axes | Characters |
| --- | --- | --- | --- |
| `Heebo-Hebrew-Latin-wght.woff2` | Heebo (variable) | wght 100–900 | Google Fonts "hebrew" + "latin" subsets |
| `NotoSansArabic-Arabic-wght.woff2` | Noto Sans Arabic (variable) | wght 400–700, normal width | Google Fonts "arabic" subset |

Source: the original files in the google/fonts repository (`ofl/heebo/Heebo[wght].ttf`,
`ofl/notosansarabic/NotoSansArabic[wdth,wght].ttf`), cut down with fontTools (`pyftsubset`, all
OpenType layout features kept) to the same subsets and weights the app used from Google Fonts.

License: SIL Open Font License 1.1 — see `OFL-Heebo.txt` and `OFL-NotoSansArabic.txt`.
Neither font declares a Reserved Font Name, so the subset files keep their names.
