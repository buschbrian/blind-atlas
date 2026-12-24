"""Write the real place names of Mars, from the public USGS list of names approved by the IAU: the wide ones in the north for the
end of the game, and all of them, with where each name came from, for exploring."""
import io
import itertools
import json
import math
import struct
import urllib.request
import zipfile

from .pack import OUT as WORLD

URL = "https://asc-planetarynames-data.s3.us-west-2.amazonaws.com/MARS_nomenclature_center_pts.zip"
OUT = WORLD.parent / "names.json"
PLACES = WORLD.parent / "places.json"


def table(dbf):
    """The rows of a dBASE table, as dicts of text."""
    count, head, size = struct.unpack("<IHH", dbf[4:12])
    fields, at = [], 32
    while dbf[at] != 13:
        fields.append((dbf[at:at + 11].split(b"\0")[0].decode(), dbf[at + 16]))
        at += 32
    for k in range(count):
        at, row = head + k * size + 1, {}
        for name, width in fields:
            row[name] = dbf[at:at + width].decode("utf-8").strip()
            at += width
        yield row


def kind(r):
    """The type in the singular, but a range of mountains or a group of domes is not one round thing."""
    last = r["name"].split()[-1]
    return last if last in ("Montes", "Tholi", "Paterae") else r["type"].split(",")[0]


def story(r):
    """Where the name comes from. The table cuts long ones off at 254 bytes."""
    text = r["origin"]
    return text if len(text.encode()) < 250 else text.rstrip(" (.,;") + "…"


def box(r):
    """The south, north and west edges, and how many degrees wide."""
    south, north, west, east = (float(r[k]) for k in ("min_lat", "max_lat", "min_lon", "max_lon"))
    round_there = 360 * 59.16 * math.cos(math.radians((south + north) / 2))  # km along its parallel
    if east - west > 359 and max(abs(south), abs(north)) < 89 and float(r["diameter"]) < round_there / 10:
        half = float(r["diameter"]) / round_there * 180  # a small place across 0 degrees, listed as if it went all the way round
        west, east = float(r["center_lon"]) - half, float(r["center_lon"]) + half
    return round(south, 2), round(north, 2), round(west % 360, 2), round(min(east - west, 360), 2)


def main():
    archive = zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(URL, timeout=120).read()))
    dbf = archive.read(next(n for n in archive.namelist() if n.endswith(".dbf")))
    rows = [r for r in table(dbf) if r["approval"] == "Adopted by IAU" and r["type"] != "Albedo Feature"]
    everywhere = sorted([r["name"], round(float(r["center_lat"]), 2), round(float(r["center_lon"]), 2), round(float(r["diameter"])),
                         kind(r), story(r), *box(r)] for r in rows)
    everywhere = [k for k, _ in itertools.groupby(everywhere)]  # one is listed twice
    keep = sorted([r["name"], round(float(r["center_lat"]), 2), round(float(r["center_lon"]), 2), round(float(r["diameter"]))] for r in rows
                  if float(r["center_lat"]) > 0 and float(r["diameter"]) >= 60)
    for path, names in ((OUT, keep), (PLACES, everywhere)):
        path.write_text("[" + ",\n".join(json.dumps(k, ensure_ascii=False) for k in names) + "]\n", encoding="utf-8", newline="\n")
        print(path.name, len(names), "names,", path.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
