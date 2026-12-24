"""Fit the orbits of Phobos and Deimos to NASA's Horizons service, and save its positions for the tests.

    uv run python -m sim.moons
"""
import json
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares

from .pack import OUT as WORLD

API = "https://ssd.jpl.nasa.gov/api/horizons.api"
OUT = WORLD.parent / "moons.json"
CHECKS = Path(__file__).parent.parent / "tests" / "horizons.json"
SITES = {"Gale": (-4.62, 137.44), "north": (47.9, 310.0), "south": (-40.0, 250.0), "polar": (80.0, 20.0)}  # latitude, longitude east
BODIES = {"sun": 10, "mercury": 199, "venus": 299, "earth": 399, "moon": 301, "jupiter": 599, "saturn": 699, "uranus": 799, "neptune": 899,
          "phobos": 401, "deimos": 402}
J2000 = 2451545.0


def ask(**options):
    options = {"MAKE_EPHEM": "YES", "OBJ_DATA": "NO", "CSV_FORMAT": "YES"} | options
    query = urllib.parse.urlencode({"format": "text"} | {k: f"'{v}'" for k, v in options.items()})
    text = urllib.request.urlopen(f"{API}?{query}", timeout=180).read().decode()
    if "$$SOE" not in text:
        raise SystemExit(text[-1500:])
    return [[c.strip() for c in line.split(",")] for line in text.split("$$SOE")[1].split("$$EOE")[0].strip().splitlines()]


def vectors(body):
    """Days since J2000 and km from the center of Mars, along the axes that star positions use."""
    rows = ask(COMMAND=body, EPHEM_TYPE="VECTORS", CENTER="500@499", REF_PLANE="FRAME", OUT_UNITS="KM-S", VEC_TABLE="1",
               START_TIME="2010-01-01", STOP_TIME="2050-01-01", STEP_SIZE="4853m")
    return np.array([float(r[0]) - J2000 for r in rows]), np.array([[float(x) for x in r[2:5]] for r in rows])


def place(p, days):
    """p: size, eccentricity, tilt, node and its rate, low point and its rate, mean longitude, its rate and speeding up, then the
    pole of the plane that the orbit turns about. Degrees, km and days."""
    a, e, tilt, node, node_rate, low, low_rate, lon, rate, quicker, ra, dec = p
    rad = np.pi / 180
    n, w = (node + node_rate * days) * rad, (low + low_rate * days) * rad
    m = (lon + rate * days + quicker * (days / 36525) ** 2) * rad - w
    big = m + e * np.sin(m)
    for _ in range(5):
        big = big - (big - e * np.sin(big) - m) / (1 - e * np.cos(big))
    x, y = a * (np.cos(big) - e), a * np.sqrt(1 - e * e) * np.sin(big)
    u, v = x * np.cos(w - n) - y * np.sin(w - n), x * np.sin(w - n) + y * np.cos(w - n)
    i = tilt * rad
    f = np.array([u * np.cos(n) - v * np.cos(i) * np.sin(n), u * np.sin(n) + v * np.cos(i) * np.cos(n), v * np.sin(i)])
    ra, dec = ra * rad, dec * rad
    axes = np.array([[-np.sin(ra), np.cos(ra), 0], [-np.sin(dec) * np.cos(ra), -np.sin(dec) * np.sin(ra), np.cos(dec)],
                     [np.cos(dec) * np.cos(ra), np.cos(dec) * np.sin(ra), np.sin(dec)]])
    return (axes.T @ f).T


def fit(days, xyz, a, e, tilt, rate, turn):
    """Start from the known shape of the orbit, find the angles from ever longer stretches, then settle everything together."""
    pole = np.cross(xyz[:-1], xyz[1:])
    pole = (pole * np.sign(pole @ [0.44, -0.4, 0.8])[:, None]).mean(0)
    ra, dec = np.degrees(np.arctan2(pole[1], pole[0])), np.degrees(np.arcsin(pole[2] / np.linalg.norm(pole)))
    scale = np.array([1, 1e-3, .1, 1, 1e-4, 1, 1e-4, 1, 1e-6, .1, .1, .1])
    best = None
    for node in range(0, 360, 90):
        for low in range(0, 360, 90):
            for lon in range(0, 360, 60):
                p = np.array([a, e, tilt, node, -turn, low, turn, lon - rate * days[0], rate, 0, ra, dec], float)
                p[3] += turn * days[0]
                p[5] -= turn * days[0]
                near = days < days[0] + 60
                free = [3, 5, 7]
                def off(q, near=near, free=free, p=p):
                    t = p.copy()
                    t[free] = q
                    return ((place(t, days[near]) - xyz[near]) / a).ravel()
                r = least_squares(off, p[free], x_scale=1.0, max_nfev=40)
                if best is None or r.cost < best[0]:
                    p[free] = r.x
                    best = (r.cost, p)
    p, start = best[1], days[0]
    for span in (60, 200, 600, 2000, 6000, 20000):
        near = days < start + span
        r = least_squares(lambda q, near=near: ((place(q, days[near]) - xyz[near]) / a).ravel(), p, x_scale=scale, max_nfev=200)
        p = r.x
    off = np.linalg.norm(place(p, days) - xyz, axis=1)
    print(f"worst {off.max():.0f} km, typical {np.sqrt((off ** 2).mean()):.0f} km", [float(f"{x:.10g}") for x in p])
    return [float(f"{x:.12g}") for x in p]


def main():
    found = {}
    for name, body, start in (("phobos", 401, (9376, .0151, 1.08, 1128.8447, .4352)), ("deimos", 402, (23458, .0002, 1.79, 285.1619, .0180))):
        found[name] = fit(*vectors(body), *start)
    OUT.write_text(json.dumps(found) + "\n", encoding="utf-8", newline="\n")
    rows = []
    for site, (lat, lon) in SITES.items():
        for name, body in BODIES.items():
            for r in ask(COMMAND=body, EPHEM_TYPE="OBSERVER", CENTER="coord@499", COORD_TYPE="GEODETIC", SITE_COORD=f"{-lon},{lat},0", ANG_FORMAT="DEG", CAL_FORMAT="JD",
                         START_TIME="2012-08-07 03:00", STOP_TIME="2049-06-01", STEP_SIZE="1234567m", QUANTITIES="1,4,9,13,20"):
                number = [float(x) if x not in ("n.a.", "") else None for x in r[3:]]
                rows.append([site, name, round((float(r[0]) - 2440587.5) * 864e5), *number[:5], number[6], number[7]])
    CHECKS.write_text(json.dumps({"sites": SITES, "columns": ["site", "body", "ms", "ra", "dec", "azimuth", "up", "magnitude", "arcsec", "au"], "rows": rows}, indent=None).replace("], [", "],\n[") + "\n", encoding="utf-8", newline="\n")
    print(CHECKS.name, len(rows))


if __name__ == "__main__":
    main()
