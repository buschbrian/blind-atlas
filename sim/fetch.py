"""Download the public MOLA elevation grid of Mars (16 cells per degree, 33 MB)."""
import urllib.request
from pathlib import Path

URL = "https://pds-geosciences.wustl.edu/mgs/mgs-m-mola-5-megdr-l3-v1/mgsl_300x/meg016/megt90n000eb.img"
PATH = Path(__file__).parent.parent / "data" / "megt90n000eb.img"
SIZE = 2880 * 5760 * 2


def main():
    if PATH.exists() and PATH.stat().st_size == SIZE:
        print("terrain already here")
        return
    data = urllib.request.urlopen(URL, timeout=120).read()
    if len(data) != SIZE:
        raise SystemExit(f"expected {SIZE} bytes, got {len(data)}")
    PATH.write_bytes(data)
    print("saved", PATH)


if __name__ == "__main__":
    main()
