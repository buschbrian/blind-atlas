"""Pack the stars, their names, the constellation figures and the Milky Way for the night sky page.

    uv run python -m sim.stars
"""
import csv
import io
import json
import time
import urllib.error
import urllib.parse
import urllib.request

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

from .pack import OUT as WORLD

ESA = "https://gea.esac.esa.int/tap-server/tap/sync"
QUERY = """SELECT m.hip, h.ra, h.dec, h.pm_ra, h.pm_de, h.plx, h.e_plx, m.vmag, m.b_v
FROM public.hipparcos AS m JOIN public.hipparcos_newreduction AS h ON h.hip = m.hip WHERE m.vmag <= 6.5"""
NAMES = "https://www.pas.rochester.edu/~emamajek/WGSN/IAU-CSN.txt"
FIGURES = "https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data/"
OUT, HAZE = WORLD.parent / "sky.json", WORLD.parent / "milky-way.webp"
PLAINER = {"UMa": "Great Bear", "UMi": "Little Bear", "Lib": "Scales", "Men": "Table Mountain", "Hyi": "Water Snake", "Vir": "Maiden", "Cap": "Sea Goat", "Pup": "Stern", "Cae": "Chisel"}
YEARS = 2027 - 1991.25  # the catalogue gives places for 1991.25


def get(url, **query):
    for wait in (5, 20, 60, None):  # ESA's archive is sometimes busy for a moment
        try:
            return urllib.request.urlopen(url + ("?" + urllib.parse.urlencode(query) if query else ""), timeout=180).read().decode("utf-8")
        except urllib.error.HTTPError as problem:
            if problem.code != 503 or wait is None:
                raise
            time.sleep(wait)


def stars():
    rows = list(csv.DictReader(io.StringIO(get(ESA, REQUEST="doQuery", LANG="ADQL", FORMAT="csv", QUERY=QUERY))))
    out = []
    for r in rows:
        ra, dec = float(r["ra"]), float(r["dec"])
        dec_now = dec + float(r["pm_de"]) * YEARS / 3.6e6
        ra_now = ra + float(r["pm_ra"]) * YEARS / 3.6e6 / np.cos(np.radians(dec))
        plx, doubt = float(r["plx"]), float(r["e_plx"])
        years = 3261.56 / plx if plx > 10 * doubt else None  # only where the distance is known to a tenth
        out.append({"hip": int(r["hip"]), "ra": ra_now % 360, "dec": dec_now, "mag": float(r["vmag"]), "color": float(r["b_v"] or 0.5), "years": years})
    return sorted(out, key=lambda s: s["mag"])


def names():
    """The official names, by Hipparcos number, with the constellation."""
    found = {}
    for line in get(NAMES).splitlines():
        if line[:1] in "#$ " or not line.strip():
            continue
        rest = line[49:].split()  # after the name, with and without accents, and the designation
        if len(rest) > 9 and rest[7].isdigit():
            found.setdefault(int(rest[7]), (line[18:36].strip(), rest[2]))
    return found


def milky_way(size=(1024, 512)):
    """The outlines drawn on top of each other, brighter toward the middle, and blurred."""
    wide, tall = size[0] * 2, size[1] * 2
    total = np.zeros((tall, wide), np.float32)
    for level in json.loads(get(FIGURES + "mw.json"))["features"]:
        shape = Image.new("1", (wide, tall))
        for part in level["geometry"]["coordinates"]:
            for ring in part:
                lon = np.unwrap([p[0] for p in ring], period=360)
                turns = round((lon[-1] - lon[0]) / 360)
                xy = [(x / 360 * wide, (90 - p[1]) / 180 * tall) for x, p in zip(lon, ring)]
                if turns:  # it goes all the way round the sky: close it over the north pole, so that two of them leave the band between
                    xy += [(xy[-1][0], 0), (xy[0][0], 0)]
                one = Image.new("1", (wide, tall))
                for shift in (-wide, 0, wide):
                    more = Image.new("1", (wide, tall))
                    ImageDraw.Draw(more).polygon([(x + shift, y) for x, y in xy], fill=1)
                    one = ImageChops.logical_or(one, more)
                shape = ImageChops.logical_xor(shape, one)
        total += np.asarray(shape, np.float32)
    round_sky = np.concatenate([total, total, total], 1) / max(total.max(), 1) * 255
    soft = Image.fromarray(round_sky.astype(np.uint8)).filter(ImageFilter.GaussianBlur(9)).crop((wide, 0, 2 * wide, tall))
    return soft.resize(size, Image.LANCZOS)


def main():
    seen, official = stars(), names()
    figures = {f["id"]: f for f in json.loads(get(FIGURES + "constellations.json"))["features"]}
    drawn = json.loads(get(FIGURES + "constellations.lines.json"))["features"]
    out = {
        "stars": [x for s in seen for x in (round(s["ra"] * 1000), round(s["dec"] * 1000), round(s["mag"] * 100), round(s["color"] * 100))],
        "named": [[k, official[s["hip"]][0], official[s["hip"]][1], s["years"] and float(f"{s['years']:.2g}")] for k, s in enumerate(seen) if s["hip"] in official],
        "figures": [[key, f["properties"]["name"], PLAINER.get(key, " ".join(f["properties"]["en"].split())), int(f["properties"]["rank"]), *(round(x % 360 if j == 0 else x, 1) for j, x in enumerate(f["geometry"]["coordinates"]))] for key, f in figures.items()],
        "lines": [[key, [[round(x, 2) for x, y in line for x in (x % 360, y)] for line in f["geometry"]["coordinates"]]] for f in drawn for key in [f["id"]]],
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    milky_way().save(HAZE, quality=70)
    print(OUT.name, len(seen), "stars,", len(out["named"]), "with names,", len(out["figures"]), "constellations,", OUT.stat().st_size, "bytes")
    print(HAZE.name, HAZE.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
