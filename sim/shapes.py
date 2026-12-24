"""Write the outlines of a few places on Earth, to lay on Mars at their true size. Natural Earth, public domain.

    uv run python -m sim.shapes
"""
import json
import urllib.request

from .pack import OUT as WORLD

URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_110m_admin_0_countries.geojson"
OUT = WORLD.parent / "shapes.json"
WANTED = {"United States": "The lower 48 states", "Australia": "Australia", "United Kingdom": "Great Britain", "Japan": "Honshu, Japan", "India": "India"}
UTAH = [[-114.05, 42], [-111.05, 42], [-111.05, 41], [-109.05, 41], [-109.05, 37], [-114.05, 37], [-114.05, 42]]


def main():
    found = {f["properties"]["NAME_LONG"]: f["geometry"] for f in json.load(urllib.request.urlopen(URL, timeout=120))["features"]}
    out = {"Utah": UTAH}
    for name, title in WANTED.items():
        parts = found[name]["coordinates"] if found[name]["type"] == "MultiPolygon" else [found[name]["coordinates"]]
        if title.startswith("The lower"):
            parts = [p for p in parts if max(y for _, y in p[0]) < 50 and min(y for _, y in p[0]) > 24 and min(x for x, _ in p[0]) > -130]
        out[title] = [[round(x, 2), round(y, 2)] for x, y in max((p[0] for p in parts), key=len)]
    OUT.write_text(json.dumps(out) + "\n", encoding="utf-8", newline="\n")
    print(OUT.name, {k: len(v) for k, v in out.items()})


if __name__ == "__main__":
    main()
