"""Replay a recorded run and write what the viewer needs.

    uv run python -m sim.export first-light
"""
import argparse
import json

import numpy as np
from PIL import Image
from scipy import ndimage

from .expedition import ROOMS, ROOT, SHIPS, Expedition, order_text
from .fetch import PATH
from .voyage import DAY_H
from .world import (
    KM_PER_DEG,
    MINUTES_LATE_PER_DEG,
    MOON_PATTERN_MIN,
    MOON_START_MIN,
    SEA_LEVEL,
    TOLD,
    km_between,
    wrap,
)

OUT = ROOT / "viewer" / "data"
PAUSE_H = 8 * DAY_H  # time on the shared clock for the chart rooms to rule
LANDERS = {"Viking 1": (22.27, 312.05), "Pathfinder": (19.10, 326.75), "Viking 2": (47.64, 134.29),
           "Phoenix": (68.22, 234.25), "Zhurong": (25.07, 109.93)}


def ramp(x, stops):
    at, colors = [s[0] for s in stops], np.array([s[1] for s in stops], float)
    return np.stack([np.interp(x, at, colors[:, k]) for k in range(3)], -1)


def relief(world):
    """The real planet with its sea, as one flat picture."""
    z = np.fromfile(PATH, dtype=">i2").reshape(2880, 5760).astype(np.float32)
    lat = np.radians(90 - (np.arange(2880) + 0.5) / 16)[:, None]
    smooth = ndimage.gaussian_filter(z, 0.7, mode=("nearest", "wrap"))
    cell = KM_PER_DEG / 16 * 1000
    dy = (np.roll(smooth, 1, 0) - np.roll(smooth, -1, 0)) / (2 * cell)
    dx = (np.roll(smooth, -1, 1) - np.roll(smooth, 1, 1)) / (2 * cell * np.maximum(np.cos(lat), 0.15))
    sea = np.kron(world.sea, np.ones((2, 2), bool))

    def shade(gain):
        nx, ny = -dx * gain, -dy * gain
        return np.clip((nx * -0.5 + ny * 0.5 + 0.707) / np.sqrt(nx**2 + ny**2 + 1), 0, 1.4)

    land = ramp(z, [(-5000, (92, 47, 34)), (-3000, (128, 66, 43)), (-500, (166, 92, 58)), (2500, (199, 127, 84)),
                    (7000, (224, 173, 134)), (16000, (246, 226, 208))]) * (0.42 + 0.82 * shade(9))[..., None]
    water = ramp(z, [(-5600, (13, 45, 71)), (-4700, (24, 76, 107)), (-4100, (52, 122, 146)), (SEA_LEVEL, (132, 184, 189))])
    water *= (0.80 + 0.28 * shade(14))[..., None]
    Image.fromarray(np.clip(np.where(sea[..., None], water, land), 0, 255).astype(np.uint8)).save(
        OUT / "truth.webp", quality=88, method=4)


def segments(world, seen):
    """Join neighboring coast points that one ship saw within a day of each other."""
    by_vertex = {}
    for k, (i, hour, *_) in enumerate(seen):
        by_vertex.setdefault(i, []).append((hour, k))
    pairs = []
    for i, records in by_vertex.items():
        if i + 1 in by_vertex and world.coast_line[i] == world.coast_line[i + 1]:
            for hour, k in records:
                near, m = min(by_vertex[i + 1], key=lambda r: abs(r[0] - hour))
                if abs(near - hour) <= DAY_H:
                    pairs.append((k, m))
    return pairs


def rivals_named(world, port, rivals):
    """Say which real harbour each guess is about. Before the first proclamations a room has to make up the names."""
    out = []
    for x in rivals:
        real = x["harbour"] if x["harbour"] in ROOMS else None
        if not real:
            off = {p: abs(float(wrap(world.ports[p][1] - world.ports[port][1] - x["east_of_ours"]))) for p in ROOMS if p != port}
            real = min(off, key=off.get)
            if off[real] > 30:
                continue
        if real != port:
            called = None if x["harbour"] == real else x["harbour"].split(" (")[0]
            out.append({"harbour": real, "called": called, "east_of_ours": x["east_of_ours"], "why": x["why"]})
    return out


def r(values, digits):
    return np.round(np.asarray(values, float), digits).tolist()


def main():
    p = argparse.ArgumentParser()
    p.add_argument("name")
    p.add_argument("--title", help="how the viewer lists this run")
    a = p.parse_args()
    e = Expedition(a.name, offline=True).run()
    w = e.world
    OUT.mkdir(parents=True, exist_ok=True)
    longest = [max(v["days"] for v in e.voyages.values() if v["number"] == n) * DAY_H for n in range(1, e.n_voyages + 1)]
    starts = [sum(longest[:n]) + PAUSE_H * n for n in range(e.n_voyages)]
    rulings_at = [s + d + PAUSE_H // 2 for s, d in zip(starts, longest)]

    voyages = []
    for v in e.voyages.values():
        n = v["number"]
        seen, track = v["truth"]["seen"], np.array(v["truth"]["track"])[::3]
        idx = np.array([s[0] for s in seen])
        corrections = [r(rule["corrections"][v["key"]], 2) if k >= n else None
                       for k, rule in enumerate(e.rulings[v["port"]], 1)]
        voyages.append({
            "key": v["key"], "ship": v["ship"], "number": n, "start": starts[n - 1], "task": v["task"], "shifts": v["shifts"],
            "coast": {"lat": r(w.coast_lat[idx], 3), "lon": r(w.coast_lon[idx], 3), "hour": [s[1] for s in seen],
                      "lat_err": r([s[2] for s in seen], 2), "lon_err": r([s[3] for s in seen], 2),
                      "segments": [k for pair in segments(w, seen) for k in pair]},
            "track": {"hour": track[:, 0].astype(int).tolist(), "lat": r(track[:, 1], 2), "lon": r(track[:, 2], 2),
                      "lat_err": r(track[:, 3], 2), "lon_err": r(track[:, 4], 2)},
            "corrections": corrections, "moon_hours": sorted({s["moon"]["hour"] for s in v["sightings"] if s["moon"]}),
            "orders": [{"hour": g["start_h"], "text": order_text(g["order"]).split(" Note: ")[0],
                        "note": g["order"]["note"], "ended": g["ended"], "shift": g["order"]["correct_east_by"]} for g in v["legs"]],
        })

    truth_of = {k: t for v in e.voyages.values() for k, t in v["truth"].get("sightings", {}).items()}
    hour_of = {k: t[1] for k, t in truth_of.items()}
    voyage_of = {s["id"]: v["key"] for v in e.voyages.values() for s in v["sightings"]}
    rooms = {}
    for port in ROOMS:
        out = []
        for n, rule in enumerate(e.rulings[port], 1):
            matches = []
            for x, y, confidence, why in rule["matches"]:
                i, j = truth_of[x][0], truth_of[y][0]
                km = float(km_between(w.coast_lat[i], w.coast_lon[i], w.coast_lat[j], w.coast_lon[j]))
                matches.append({"a": x, "b": y, "a_voyage": voyage_of[x], "b_voyage": voyage_of[y], "a_hour": hour_of[x],
                                "b_hour": hour_of[y], "confidence": confidence, "why": why, "apart_km": round(km)})
            ans = rule["answer"]
            out.append({"at": rulings_at[n - 1], "score": e.score(port, n), "matches": matches, "places": rule["places"],
                        "moon": rule["moon"], "proposed": ans["position_rule"],
                        "proclamation": ans["proclamation"], "doubts": ans["doubts"], "borrow": ans["borrow"],
                        "rivals": rivals_named(w, port, ans["rivals"])})
        lat, lon = w.ports[port]
        rooms[port] = {"lat": lat, "lon": lon, "character": ROOMS[port], "rulings": out}
    data = {
        "run": a.name, "shifts_undone": True, "told": TOLD, "sea_share": round(w.sea_share, 3),
        "true_moon": {"per_deg": round(MINUTES_LATE_PER_DEG, 4), "start": MOON_START_MIN, "period": round(MOON_PATTERN_MIN, 3)},
        "end": rulings_at[-1] + PAUSE_H // 2,
        "ships": {s: {"captain": c, "port": port, "character": ch} for s, (c, port, ch) in SHIPS.items()},
        "rooms": rooms, "voyages": voyages, "exits": e.exits,
        "answers": len(e.ledger.entries), "list_price_usd": round(sum(x["list_price_usd"] for x in e.ledger.entries.values()), 2),
        "landers": [{"name": k, "lat": la, "lon": lo, "depth_m": round(-float(w.height(la, lo))), "sea": bool(w.is_sea(la, lo))}
                    for k, (la, lo) in LANDERS.items()],
    }
    (OUT / f"{a.name}.json").write_text(json.dumps(data, separators=(",", ":")))
    index = OUT / "runs.json"
    runs = [x for x in json.loads(index.read_text()) if x["name"] != a.name] if index.exists() else []
    runs.insert(0, {"name": a.name, "title": a.title or f"{len(SHIPS)} captains, {len(ROOMS)} harbours"})
    index.write_text(json.dumps(runs, indent=1) + "\n")
    if not (OUT / "truth.webp").exists():
        relief(w)
    for f in sorted(OUT.iterdir()):
        print(f.name, f"{f.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
