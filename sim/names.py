"""Write the real place names of Mars for the end of the game, from the public USGS list of names approved by the IAU."""
import io
import json
import struct
import urllib.request
import zipfile

from .pack import OUT as WORLD

URL = "https://asc-planetarynames-data.s3.us-west-2.amazonaws.com/MARS_nomenclature_center_pts.zip"
OUT = WORLD.parent / "names.json"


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


def main():
    archive = zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(URL, timeout=120).read()))
    dbf = archive.read(next(n for n in archive.namelist() if n.endswith(".dbf")))
    keep = [[r["name"], round(float(r["center_lat"]), 2), round(float(r["center_lon"]), 2), round(float(r["diameter"]))] for r in table(dbf)
            if r["approval"] == "Adopted by IAU" and r["type"] != "Albedo Feature" and float(r["center_lat"]) > 0 and float(r["diameter"]) >= 60]
    OUT.write_text("[" + ",\n".join(json.dumps(k, ensure_ascii=False) for k in sorted(keep)) + "]\n")
    print(len(keep), "names,", OUT.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
