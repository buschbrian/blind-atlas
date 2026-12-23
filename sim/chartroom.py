"""The clerk: finds look-alike sightings, then bends the tracks to fit what the chart room decided."""
import numpy as np

from .voyage import DAY_H, HOME, ROSE
from .world import KM_PER_DEG, MOON_PATTERN_MIN, TABLE_START_MIN, wrap

DRIFT_KM_PER_DAY = 14.0
SAME_PLACE_KM = 20.0
MOON_DEG = 0.6


def _trend(text):
    return ROSE.index(text.split("-")[0]) * 22.5 % 180


def _high(text):
    return float(text.split()[1]) if text.startswith("about") else 0.0


def minutes_late(clock_minutes):
    """Ship's clock at a moon crossing, less the nearest entry in the harbour's moon table."""
    half = MOON_PATTERN_MIN / 2
    return (clock_minutes - TABLE_START_MIN + half) % MOON_PATTERN_MIN - half


def true_date(moon):
    """Clock minutes at a moon crossing, with the log's date checked against the days since sailing.

    A log can be a day out once a ship is more than half way round the world from home.
    """
    expected = moon["hour"] * 60 + moon["ship_east"] * 4
    return moon["minutes"] + 1440 * round((expected - moon["minutes"]) / 1440)


def look_alikes(voyages, charted, limit=30):
    """Pairs of sightings that could be one place, best first. Only measured values are compared."""
    rows = [(v, s) for v in voyages for s in v["sightings"]]
    found = {}
    for i, (va, a) in enumerate(rows):
        for vb, b in rows[i + 1:]:
            same = va["key"] == vb["key"]
            if same and abs(a["day"] - b["day"]) < 8:
                continue
            dlat = abs(a["coast_lat"] - b["coast_lat"])
            turn = abs(wrap(2 * (_trend(a["coast_runs"]) - _trend(b["coast_runs"])))) / 2
            ha, hb = _high(a["high_ground"]), _high(b["high_ground"])
            rise = abs(ha - hb) / max(ha, hb, 400)
            depth = abs(np.log(max(a["depth_m"], 5) / max(b["depth_m"], 5)))
            gap = float(wrap(charted[b["id"]] - charted[a["id"]]))
            km = abs(gap) * KM_PER_DEG * np.cos(np.radians(a["coast_lat"]))
            if dlat > 0.7 or turn > 34 or rise > 0.3 or depth > 0.9 or km > 1100:
                continue
            score = dlat / 0.35 + turn / 25 + rise / 0.12 + depth / 0.4 + km / 700
            block = (va["key"], int(a["day"] // 4), vb["key"], int(b["day"] // 4))
            if block not in found or score < found[block][0]:
                found[block] = (score, a["id"], b["id"], round(gap, 1))
    return [{"a": a, "b": b, "gap_east_deg": g} for _, a, b, g in sorted(found.values())[:limit]]


def adjust(voyages, matches, moon_per_deg=None):
    """Correction to the reckoned east of each voyage, in degrees, one value a day.

    matches: (sighting id, sighting id, confidence). Returns {voyage key: array}.
    """
    first, total = {}, 0
    for v in voyages:
        first[v["key"]] = total
        total += v["days"] + 2
    where = {s["id"]: (v, s) for v in voyages for s in v["sightings"]}

    def weights(v, s):
        """The two daily corrections that bracket something logged at s["hour"]."""
        t = min(s["hour"] / DAY_H, v["days"] + 0.999)
        k = int(t)
        return [(first[v["key"]] + k, 1 - (t - k)), (first[v["key"]] + k + 1, t - k)]

    base = []
    for v in voyages:
        o = first[v["key"]]
        base.append(([(o, 1.0)], 0.0, 0.01))
        for d in range(v["days"] + 1):
            sigma = DRIFT_KM_PER_DAY / (KM_PER_DEG * np.cos(np.radians(v["daily_lat"][min(d, len(v["daily_lat"]) - 1)])))
            base.append(([(o + d, -1.0), (o + d + 1, 1.0)], 0.0, sigma))
        for s in v["sightings"]:
            if s.get("note") == HOME:
                base.append((weights(v, s), -s["ship_east"], 0.4))
    joined = []
    for a, b, confidence in matches:
        (va, sa), (vb, sb) = where[a], where[b]
        sigma = SAME_PLACE_KM / max(confidence, 0.1) / (KM_PER_DEG * np.cos(np.radians(sa["coast_lat"])))
        row = weights(va, sa) + [(k, -w) for k, w in weights(vb, sb)]
        joined.append((row, sb["coast_east"] - sa["coast_east"], sigma))

    x = np.zeros(total)
    for _ in range(4 if moon_per_deg or joined else 1):
        rows = list(base)
        for row, target, sigma in joined:
            now = sum(w * x[k] for k, w in row)
            rows.append((row, now + float(wrap(target - now)), sigma))
        if moon_per_deg:
            for v in voyages:
                for s in v["sightings"]:
                    moon = s["moon"]
                    if moon is None:
                        continue
                    row = weights(v, moon)
                    now = moon["ship_east"] + sum(w * x[k] for k, w in row)
                    turn = abs(MOON_PATTERN_MIN / moon_per_deg)
                    fix = minutes_late(true_date(moon)) / moon_per_deg
                    fix += turn * round((now - fix) / turn)
                    rows.append((row, fix - moon["ship_east"], MOON_DEG))
        a = np.zeros((len(rows), total))
        b = np.zeros(len(rows))
        for i, (row, target, sigma) in enumerate(rows):
            for k, w in row:
                a[i, k] += w / sigma
            b[i] = target / sigma
        x = np.linalg.lstsq(a, b, rcond=None)[0]
    return {v["key"]: x[first[v["key"]]: first[v["key"]] + v["days"] + 2] for v in voyages}


def correction_at(corr, hour):
    return np.interp(np.asarray(hour) / DAY_H, np.arange(len(corr)), corr)


def charted_east(voyages, corrections):
    return {s["id"]: round(float(s["coast_east"] + correction_at(corrections[v["key"]], s["hour"])), 1)
            for v in voyages for s in v["sightings"]}
