"""The truth: a flooded Mars, its currents and its fast moon. Agents never see anything in this file."""
from functools import cached_property
from pathlib import Path

import contourpy
import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

R_KM = 3389.5
KM_PER_DEG = np.radians(1) * R_KM
TOLD = 1.25  # every length told to an agent is stretched by this, so the size of the world does not give Mars away
SEA_LEVEL = -3792.0  # mean height of the proposed Deuteronilus shoreline, Carr and Head (2003)
PER_DEG = 8
ROWS, COLS = 180 * PER_DEG, 360 * PER_DEG

# Phobos, from its orbital period and the Martian day, in hours.
MOON_SIDEREAL_H, MARS_SIDEREAL_H, SOLAR_DAY_H = 7.6539, 24.6229, 24.6597
MOON_GROUND_RATE = 360 / MOON_SIDEREAL_H - 360 / MARS_SIDEREAL_H  # degrees of longitude per hour, eastward
MINUTES_LATE_PER_DEG = (1 / MOON_GROUND_RATE + SOLAR_DAY_H / 360) * 24 / SOLAR_DAY_H * 60
MOON_PATTERN_MIN = 360 / MOON_GROUND_RATE * 24 / SOLAR_DAY_H * 60
MOON_MAX_LAT = 70.4
MOON_START_MIN = 372.0  # 06h12 on the day of sailing

PORT_NEAR = {"Corrow": (31.0, 93.0), "Tamsin": (37.0, 171.0), "Ostrel": (67.5, 255.0), "Hask": (46.0, 14.0)}  # moved to the nearest open anchorage by World


def unit(lat, lon):
    la, lo = np.radians(lat), np.radians(lon)
    return np.stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)], -1)


def wrap(deg):
    return (np.asarray(deg) + 180) % 360 - 180


def km_between(lat1, lon1, lat2, lon2):
    chord = np.linalg.norm(unit(lat1, lon1) - unit(lat2, lon2), axis=-1)
    return 2 * R_KM * np.arcsin(np.clip(chord / 2, 0, 1))


def bearing(lat1, lon1, lat2, lon2):
    a, b, d = np.radians(lat1), np.radians(lat2), np.radians(np.asarray(lon2) - lon1)
    y = np.sin(d) * np.cos(b)
    x = np.cos(a) * np.sin(b) - np.sin(a) * np.cos(b) * np.cos(d)
    return np.degrees(np.arctan2(y, x)) % 360


def step(lat, lon, heading, km):
    h = np.radians(heading)
    nlat = lat + km * np.cos(h) / KM_PER_DEG
    return nlat, (lon + km * np.sin(h) / (KM_PER_DEG * np.cos(np.radians(lat)))) % 360


class World:
    def __init__(self, image: Path, seed: int = 1):
        raw = np.fromfile(image, dtype=">i2").reshape(2880, 5760).astype(np.float32)
        z = raw.reshape(ROWS, 2, COLS, 2).mean((1, 3))
        self.z = ndimage.gaussian_filter(z, 0.8, mode=("nearest", "wrap"))
        self.sea = self._ocean(self.z < SEA_LEVEL)
        rng = np.random.default_rng(seed)
        self._phase = rng.uniform(0, 360, 6)
        self._build_coast()
        self.ports = {name: self._anchorage(*spot) for name, spot in PORT_NEAR.items()}

    def _anchorage(self, lat, lon):
        """The closest point to (lat, lon) that lies 24 to 32 km off the coast."""
        d = np.arange(-6, 6.01, 0.1)
        la, lo = (g.ravel() for g in np.meshgrid(lat + d, lon + d, indexing="ij"))
        order = np.argsort(km_between(la, lo, lat, lon))
        for i in order:
            if self.is_sea(la[i], lo[i]) and 24 < self.nearest_coast(la[i], lo[i])[0] < 32:
                return float(la[i]), float(lo[i])
        raise ValueError("no anchorage near the requested port")

    @staticmethod
    def _largest(mask, fill_below=0):
        labels, n = ndimage.label(mask)
        for r in np.flatnonzero((labels[:, 0] > 0) & (labels[:, -1] > 0)):
            a, b = labels[r, 0], labels[r, -1]
            if a != b:
                labels[labels == b] = a
        area = np.cos(np.radians(90 - (np.arange(ROWS) + 0.5) / PER_DEG))
        size = np.bincount(labels.ravel(), np.repeat(area, COLS), minlength=n + 1)
        size[0] = 0
        return labels == size.argmax() if not fill_below else (size[labels] >= fill_below) & mask

    def _ocean(self, low):
        sea = self._largest(low)
        return ~self._largest(~sea, fill_below=10)  # islets under about 550 square km count as shoals

    def _build_coast(self):
        f = np.where(self.sea, np.minimum(self.z, SEA_LEVEL - 1), np.maximum(self.z, SEA_LEVEL + 1))
        f = np.concatenate([f, f[:, :1]], axis=1)
        lon = (np.arange(COLS + 1) + 0.5) / PER_DEG
        lat = 90 - (np.arange(ROWS) + 0.5) / PER_DEG
        self.coast_lines, vert, line_id = [], [], []
        for i, line in enumerate(contourpy.contour_generator(lon, lat, f).lines(SEA_LEVEL)):
            self.coast_lines.append(line)
            vert.append(line)
            line_id.append(np.full(len(line), i))
        v = np.concatenate(vert)
        self.coast_lon, self.coast_lat = v[:, 0] % 360, v[:, 1]
        self.coast_line = np.concatenate(line_id)
        a, b = np.maximum(np.arange(len(v)) - 2, 0), np.minimum(np.arange(len(v)) + 2, len(v) - 1)
        self.coast_trend = bearing(v[a, 1], v[a, 0], v[b, 1], v[b, 0]) % 180
        self.tree = cKDTree(unit(self.coast_lat, self.coast_lon))

    def cell(self, lat, lon):
        r = np.clip(((90 - np.asarray(lat)) * PER_DEG).astype(int), 0, ROWS - 1)
        return r, (np.asarray(lon) % 360 * PER_DEG).astype(int) % COLS

    def is_sea(self, lat, lon):
        return self.sea[self.cell(lat, lon)]

    def height(self, lat, lon):
        """Meters above the sea."""
        return self.z[self.cell(lat, lon)] - SEA_LEVEL

    def nearest_coast(self, lat, lon):
        chord, i = self.tree.query(unit(lat, lon))
        return 2 * R_KM * np.arcsin(min(chord / 2, 1)), int(i)

    def coast_within(self, lat, lon, km):
        return np.array(self.tree.query_ball_point(unit(lat, lon), 2 * np.sin(km / R_KM / 2)), dtype=int)

    def current(self, lat, lon):
        """Invented drift, km per hour, as (east, north)."""
        p, la, lo = np.radians(self._phase), np.radians(lat), np.radians(lon)
        east = 0.55 * np.sin(5 * la + p[0]) + 0.3 * np.sin(2 * lo + p[1]) + 0.2 * np.cos(3 * lo + 4 * la + p[2])
        north = 0.2 * np.sin(3 * lo + p[3]) + 0.12 * np.cos(4 * la - lo + p[4])
        return east, north

    @staticmethod
    def wind_from(lat):
        """Invented wind belts: the compass bearing the wind blows from."""
        a = abs(lat)
        return 80 if a < 28 else 260 if a < 58 else 70

    def boat_speed(self, lat, heading):
        off_wind = abs(wrap(heading - self.wind_from(lat)))
        return 9.5 * np.interp(off_wind, [0, 45, 90, 140, 180], [0.45, 0.6, 0.95, 1.0, 0.85])

    @staticmethod
    def moon_crossings(from_hour, to_hour, east):
        """The hour since sailing when the moon stands highest over a ship `east` degrees from the harbour, or None.

        Every ship sails at the same point in the moon's round: over the harbour at MOON_START_MIN.
        """
        period = MOON_PATTERN_MIN / 60
        first = MOON_START_MIN / 60 + east / 360 * period
        k = np.ceil((from_hour - first) / period)
        t = first + k * period
        return t if t < to_hour else None

    @cached_property
    def sea_share(self):
        w = np.cos(np.radians(90 - (np.arange(ROWS) + 0.5) / PER_DEG))[:, None]
        return float((self.sea * w).sum() / (w.sum() * COLS))
