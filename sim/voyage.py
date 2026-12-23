"""One ship. It carries out orders in the true world and reports only what a crew could know.

Everything in a report is measured: latitude by stars, east by reckoning, land by eye.
True positions go into `truth`, which is kept for scoring and never reaches an agent.
"""
from dataclasses import dataclass, field

import numpy as np

from .world import KM_PER_DEG, MOON_MAX_LAT, R_KM, TOLD, World, bearing, km_between, step, wrap

DAY_H = 24
SURVEY_KM = 45
OFFING_KM = 30
SAFE_KM = 20
MAX_DAYS = 6
RESIGHT_H = 5 * DAY_H
HOME = "our own harbour, no doubt of it"
ROSE = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]


def rose(deg):
    return ROSE[int((deg % 360) / 22.5 + 0.5) % 16]


@dataclass
class Voyage:
    world: World
    ship: str
    port: str
    number: int
    seed: tuple
    lat: float = 0.0
    lon: float = 0.0
    east: float = 0.0  # reckoned degrees east of the port, including the captain's shifts
    true_east: float = 0.0  # counted on past 180, as a crew counts its days
    shift: float = 0.0  # the sum of the captain's shifts so far
    hour: int = 0
    lat_error: float = 0.0
    moon: dict | None = None
    sightings: list = field(default_factory=list)
    truth: dict = field(default_factory=lambda: {"track": [], "seen": []})
    _seen_at: dict = field(default_factory=dict)
    _harbour_at: dict = field(default_factory=dict)

    def __post_init__(self):
        self.rng = np.random.default_rng(self.seed)
        self.lat, self.lon = self.world.ports[self.port]
        self.port_lat, self.port_lon = self.lat, self.lon
        self.log_bias = 1 + self.rng.normal(0, 0.04)
        self.compass_bias = self.rng.normal(0, 1.5)
        self._record()

    # what really happens

    def _advance(self, heading, hours=1):
        """Sail one hour. Returns False, without moving, if land is too close ahead."""
        speed = self.world.boat_speed(self.lat, heading)
        ce, cn = self.world.current(self.lat, self.lon)
        h = np.radians(heading + self.compass_bias)
        ve, vn = speed * np.sin(h) + ce, speed * np.cos(h) + cn
        lat, lon = step(self.lat, self.lon, np.degrees(np.arctan2(ve, vn)), float(np.hypot(ve, vn)))
        here, _ = self.world.nearest_coast(self.lat, self.lon)
        there, _ = self.world.nearest_coast(lat, lon)
        if not self.world.is_sea(lat, lon) or (there < SAFE_KM and there < here) or lat > 88:
            return False
        logged = speed * self.log_bias
        self.east += logged * np.sin(np.radians(heading)) / (KM_PER_DEG * np.cos(np.radians(self._star_lat())))
        self.true_east += float(wrap(lon - self.lon))
        self.lat, self.lon = float(lat), float(lon)
        self.hour += 1
        self._watch_moon()
        self.lat_error = 0.97 * self.lat_error + self.rng.normal(0, 0.05)
        self._record()
        return True

    def _star_lat(self):
        return self.lat + self.lat_error

    def _lon_error(self):
        return float(wrap(self.port_lon + self.east - self.lon))

    def _record(self):
        self.truth["track"].append((self.hour, self.lat, self.lon, self.lat_error, self._lon_error()))
        near = self.world.coast_within(self.lat, self.lon, SURVEY_KM)
        for i in near:
            if self.hour - self._seen_at.get(i, -(10**6)) >= RESIGHT_H:
                self.truth["seen"].append((int(i), self.hour, self.lat_error, self._lon_error()))
            self._seen_at[i] = self.hour

    # what the crew sees

    def _watch_moon(self):
        """Note the ship's clock when the swift moon crosses overhead, unless cloud or the horizon hides it."""
        at = self.world.moon_crossings(self.hour - 1, self.hour, self.true_east)
        if at is None:
            return
        self.moon = None
        if abs(self.lat) < MOON_MAX_LAT and self.rng.random() < 0.8:
            minutes = at * 60 + self.true_east / 360 * 1440 + self.rng.normal(0, 2)
            day, m = divmod(round(minutes), 1440)
            self.moon = {"clock": f"day {day} {m // 60:02d}h{m % 60:02d}", "minutes": round(minutes), "hour": self.hour,
                         "ship_east": round(self.east, 2), "shift": self.shift}

    def _harbour(self):
        """A harbour town in view that has not been logged in the last five days."""
        for name, (lat, lon) in self.world.ports.items():
            recent = self.hour - self._harbour_at.get(name, 0) < RESIGHT_H
            if not recent and km_between(self.lat, self.lon, lat, lon) < SURVEY_KM:
                self._harbour_at[name] = self.hour
                return HOME if name == self.port else "a harbour town under strange flags"
        return None

    def _sight(self, note=None):
        """Write the nearest land into the log, if any is in view."""
        km, i = self.world.nearest_coast(self.lat, self.lon)
        if km > SURVEY_KM + 15:
            return None
        w, noise = self.world, self.rng
        clat, clon = w.coast_lat[i], w.coast_lon[i]
        toward = float(bearing(self.lat, self.lon, clat, clon))
        tall, tall_at = self._high_ground()
        entry = {
            "id": f"{self.ship[0]}{self.number}-{len(self.sightings) + 1:02d}",
            "day": round(self.hour / DAY_H, 1),
            "hour": self.hour,
            "shift": self.shift,
            "ship_east": round(self.east, 1),
            "coast_lat": round(float(clat + self.lat_error), 1),
            "coast_east": round(float(wrap(clon - self.port_lon) + self._lon_error()), 1),
            "from_ship": f"{round(km * TOLD * noise.normal(1, 0.1))} km {rose(toward)}",
            "coast_runs": f"{rose(w.coast_trend[i])}-{rose(w.coast_trend[i] + 180)}",
            "high_ground": f"about {tall} m to the {rose(tall_at)}" if tall else "none, low shore",
            "depth_m": max(int(round(-float(w.height(self.lat, self.lon)) * TOLD * noise.normal(1, 0.04), -1)), 10),
            "moon_highest": self.moon["clock"] if self.moon and self.hour - self.moon["hour"] < 12 else None,
            "moon": self.moon if self.moon and self.hour - self.moon["hour"] < 12 else None,
        }
        if note:
            entry["note"] = note
        self.sightings.append(entry)
        self.truth.setdefault("sightings", {})[entry["id"]] = (int(i), self.hour, self.lat_error, self._lon_error())
        return entry

    def _high_ground(self):
        """Highest land above the horizon, as (rounded meters, bearing), or (0, 0)."""
        km = np.arange(20, 401, 12)
        best = (0, 0.0)
        for b in range(0, 360, 10):
            lat = self.lat + km * np.cos(np.radians(b)) / KM_PER_DEG
            ok = np.abs(lat) < 89
            lon = self.lon + km * np.sin(np.radians(b)) / (KM_PER_DEG * np.cos(np.radians(np.clip(lat, -89, 89))))
            h = np.where(ok, self.world.height(lat, lon), -1)
            visible = h - np.maximum(km - 12, 0) ** 2 / (2 * R_KM) * 1000
            if visible.max() > 60 and h[visible.argmax()] > best[0]:
                best = (float(h[visible.argmax()]), float(b))
        if best[0] < 250:
            return 0, 0.0
        rough = best[0] * TOLD * self.rng.normal(1, 0.06)
        return int(round(rough, -2)), best[1]

    def view(self):
        """Land in each of eight directions, by eye."""
        out = {}
        for b in range(0, 360, 45):
            lat, lon, found = self.lat, self.lon, None
            for k in range(1, 13):
                lat, lon = step(lat, lon, b, 6)
                if not self.world.is_sea(lat, lon):
                    found = round(k * 6 * TOLD)
                    break
            out[rose(b)] = f"land {found} km" if found else "open sea"
        return out

    def position(self):
        return {
            "day": round(self.hour / DAY_H, 1),
            "lat": round(self._star_lat(), 1),
            "reckoned_east": round(self.east, 1),
        }

    # orders

    def execute(self, order):
        self.east += order["correct_east_by"]
        self.shift += order["correct_east_by"]
        start, first = self.position(), len(self.sightings)
        until = self.hour + int(order["days"] * DAY_H)
        if order["action"] == "follow_coast":
            ended = self._follow(order["coast_side"], until)
        else:
            ended = self._steer(order["heading"], until, order["stop_at_new_land"])
        if not self.sightings[first:] or self.sightings[-1]["day"] != round(self.hour / DAY_H, 1):
            self._sight()
        return {
            "from": start,
            "to": self.position(),
            "ended": ended,
            "sightings": self.sightings[first:],
            "in_view_now": self.view(),
        }

    def _daily(self, last):
        note = self._harbour()
        if note:
            self._sight(note)
            return self.hour
        if self.hour - last >= DAY_H:
            self._sight()
            return self.hour
        return last

    def _steer(self, heading, until, stop_at_land):
        last, had_land = self.hour, self.world.nearest_coast(self.lat, self.lon)[0] < SURVEY_KM
        while self.hour < until:
            if not self._advance(heading):
                return "stopped: land or shoals close ahead"
            land = self.world.nearest_coast(self.lat, self.lon)[0] < SURVEY_KM
            if land and not had_land:
                self._sight()
                last = self.hour
                if stop_at_land:
                    return "stopped: new land in sight"
            had_land = land
            last = self._daily(last)
        return "time ran out as ordered"

    def _follow(self, side, until):
        last, hand = self.hour, 90 if side == "port" else -90
        if self.world.nearest_coast(self.lat, self.lon)[0] > SURVEY_KM + 30:
            return "no coast in sight to follow, order not carried out"
        stuck = 0
        while self.hour < until:
            km, i = self.world.nearest_coast(self.lat, self.lon)
            toward = float(bearing(self.lat, self.lon, self.world.coast_lat[i], self.world.coast_lon[i]))
            lean = np.clip((OFFING_KM - km) * 5, -80, 60)
            heading = toward + hand + np.sign(hand) * lean
            for turn in range(0, 181, 20):
                if self._advance(float(heading + np.sign(hand) * turn)):
                    stuck = 0
                    break
            else:
                stuck += 1
                self.hour += 1
                if stuck > 6:
                    return "stopped: hemmed in by land"
            last = self._daily(last)
        return "time ran out as ordered"
