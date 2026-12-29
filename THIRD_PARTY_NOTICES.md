# Third-party notices

The software, fonts and data below came from other people. Neither the Apache License in `LICENSE` nor the CC BY 4.0 license in
`LICENSE-CC-BY-4.0.txt` covers them. If you reuse one, follow its own terms and credit the people who made it.
[docs/design.md](docs/design.md) says how each source is used. This list was checked on December 29, 2026.

## Software and fonts

| What | Where | Maker | License |
|---|---|---|---|
| three.js | `viewer/three/` | three.js authors | MIT, in `viewer/three/LICENSE` |
| Inter | `viewer/fonts/` | The Inter Project Authors | SIL Open Font License 1.1, in `viewer/fonts/LICENSE.txt` |

## Data

| What | Where | Maker | License |
|---|---|---|---|
| d3-celestial: constellation names and lines, and the outline of the Milky Way | `viewer/data/sky.json`, `viewer/data/milky-way.webp` | Olaf Frohn | BSD 3-Clause, in `viewer/data/d3-celestial-license.txt` |
| Star names | `viewer/data/sky.json`. Cut down to the stars that are drawn | IAU Working Group on Star Names | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Hipparcos star catalogue | `viewer/data/sky.json` | ESA | Credit ESA |
| MOLA terrain of Mars | `viewer/data/world.bin`, `viewer/data/truth.webp` | NASA | Public data, credit NASA |
| Names of places on Mars | `viewer/data/names.json` | USGS and the IAU | Public data, credit both |
| Horizons positions | `tests/horizons.json`, `viewer/data/moons.json` | NASA JPL | Public data, credit NASA JPL |
| Outlines of places on Earth | `viewer/data/shapes.json` | Natural Earth | Public domain |

## Made with AI

The captains' reports and the chart rooms' rulings in `runs/`, and the parts of them in `viewer/data/`, were written by
Claude models from prompts in this repository. AI coding agents helped write the code. Material made only by an AI tool may have no
copyright in the United States, so the licenses here still apply to it, but only as far as Brian Busch holds rights in it.
