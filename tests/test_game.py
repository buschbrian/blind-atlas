"""The game sails its own copy of the ship. These tests hold it to the Python original."""
import json
import shutil
import subprocess
from itertools import pairwise

import numpy as np
import pytest

from sim.chartroom import adjust
from sim.expedition import ROOT, SEED
from sim.export import segments
from sim.fetch import PATH
from sim.pack import OUT, pack
from sim.voyage import Voyage
from sim.world import R_KM, SEA_LEVEL, World, wrap

pytestmark = pytest.mark.skipif(not PATH.exists() or not shutil.which("node"), reason="needs the terrain and node")
MOON = {"per_deg": 5.802, "start": 368, "period": 648.58}
ENDED = {"time": "time ran out", "land": "stopped: new land", "blocked": "stopped: land or shoals", "no coast": "no coast",
         "hemmed in": "stopped: hemmed in"}


class NoLuck:
    def normal(self, mean, sd):
        return mean

    def random(self):
        return 0.5


@pytest.fixture(scope="module")
def world():
    return World(PATH, SEED)


def test_the_packed_world_is_up_to_date(world):
    assert OUT.read_bytes() == pack(world)


@pytest.mark.parametrize("port", ["Corrow", "Tamsin", "Ostrel", "Hask"])
def test_the_browser_ship_sails_like_the_python_one(world, port, monkeypatch):
    monkeypatch.setattr(np.random, "default_rng", lambda seed=None: NoLuck())
    game = [{"action": "hug", "side": "port", "days": 6, "shift": 0}] * 3
    game += [{"action": "steer", "heading": h, "days": 5, "stop": h == 200, "shift": 1.5 if h == 200 else 0} for h in (90, 200, 310)]
    game += [{"action": "hug", "side": "starboard", "days": 6, "shift": 0}] * 3
    v, ended = Voyage(world, port, port, 1, (0,)), []
    for o in game:
        ended.append(v.execute({
            "action": "follow_coast" if o["action"] == "hug" else "steer", "coast_side": o.get("side"), "heading": o.get("heading"),
            "days": o["days"], "stop_at_new_land": o.get("stop"), "correct_east_by": o["shift"]})["ended"])
    out = subprocess.run(["node", str(ROOT / "tests" / "sail.mjs")], input=json.dumps({"port": port, "orders": game, "moon": MOON}),
                         capture_output=True, text=True, check=True)
    js = json.loads(out.stdout)

    assert all(a.startswith(ENDED[b]) for a, b in zip(ended, js["ended"], strict=True)), (ended, js["ended"])
    a, b = np.array(v.truth["track"]), np.array(js["track"])
    assert a.shape == b.shape
    assert np.abs(wrap(a - b)).max() < 1e-6
    seen, js_seen = [[s[:2] for s in map(tuple, x)] for x in (v.truth["seen"], js["seen"])]
    assert sorted(seen) == sorted(js_seen)
    joined = {(seen[k], seen[m]) for k, m in segments(world, v.truth["seen"])}
    assert joined == {(js_seen[k], js_seen[m]) for k, m in zip(js["segments"][::2], js["segments"][1::2])}
    assert [f"land {x} km" if x else "open sea" for x in js["view"]] == list(v.view().values())
    for p, q in zip(v.sightings, js["sightings"], strict=True):
        i = q["vertex"]
        twins = (world.coast_lat == world.coast_lat[i]) & (world.coast_lon == world.coast_lon[i])  # where a coastline closes
        for k in ("id", "hour", "from_ship", "moon_highest", *([] if twins.sum() > 1 else ["coast_runs"])):
            assert p[k] == q[k]
        assert p.get("note") == q["note"]
        for k in ("ship_east", "coast_lat", "coast_east"):
            assert p[k] == pytest.approx(q[k], abs=0.101)
        assert p["depth_m"] == pytest.approx(q["depth_m"], abs=21)
        tall = [int(x["high_ground"].split()[1]) if x["high_ground"].startswith("about") else 0 for x in (p, q)]
        assert tall[0] == pytest.approx(tall[1], abs=101) or max(tall) <= 400
    voyage = {"key": "x", "days": -(-v.hour // 24), "daily_lat": (a[:, 1] + a[:, 3])[::24].tolist(), "sightings": v.sightings}
    assert np.abs(adjust([voyage], [], MOON)["x"] - js["corrections"]).max() < 0.05


@pytest.fixture(scope="module")
def starts():
    out = subprocess.run(["node", str(ROOT / "tests" / "starts.mjs")], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def test_a_start_somewhere_unknown_is_a_place_to_sail_from(world, starts):
    voyages = starts
    assert len({tuple(v["start"]) for v in voyages}) == len(voyages)
    for v in voyages:
        assert v["start"] == v["again"]
        lat, lon = v["start"]
        assert world.is_sea(lat, lon) and 0 < lat < 63
        assert 20 < world.nearest_coast(lat, lon)[0] < 40
    legs = [x for v in voyages for x in v["legs"]]
    assert min(x["km"] for x in legs) > 60  # no ship is caught in a bay
    assert np.median([x["off"] for x in legs]) < 15  # the button names the way the ship sets out
    assert np.percentile([x["off"] for x in legs], 95) < 45


def test_the_ring_grows_until_something_shows_the_place(starts):
    rings = [r for v in starts for r in v["rings"]]
    assert all(b["ring"] > a["ring"] for a, b in pairwise(rings) if b["k"])
    assert 0.7 < np.mean([r["off"] < r["ring"] for r in rings]) < 0.97


def test_every_shore_in_the_trailer_goes_well_both_ways():
    out = subprocess.run(["node", str(ROOT / "tests" / "trailer.mjs")], capture_output=True, text=True, check=True)
    voyages = json.loads(out.stdout)
    assert sorted(v["sky"] for v in voyages) == sorted([*range(1, 7)] * 2)
    for v in voyages:
        assert v["sky"] == v["given"] and v["way"] is not None and set(v["ended"]) == {"time"}
        assert 5 < v["off"] < v["ring"]  # the guess has a point, and the ring keeps its word


def test_the_sea_refills_to_its_own_volume(world):
    out = subprocess.run(["node", str(ROOT / "tests" / "refill.mjs")], capture_output=True, text=True, check=True)
    js = json.loads(out.stdout)
    rows, cols = world.z.shape
    edges = np.sin(np.radians(90 - np.arange(rows + 1) * 180 / rows))
    area = (R_KM**2 * 2 * np.pi / cols * -np.diff(edges))[:, None]
    depth = np.where(world.sea, np.maximum(SEA_LEVEL - world.z, 0), 0) / 1000
    assert js["volume"] == pytest.approx((depth * area).sum(), rel=1e-3)
    for share, drop in js["levels"]:
        assert (np.maximum(depth - drop, 0) * area).sum() == pytest.approx(share * js["volume"], abs=2e-3 * js["volume"])
    # the ending says these in words
    kg = js["volume"] * 1e12
    assert js["volume"] / 1e6 == pytest.approx(12.8, abs=0.05)
    assert 1 / js["full"]["europa"] == pytest.approx(200, abs=15)
    assert js["volume"] / 0.92 / (4 * np.pi * 1560.8**2) == pytest.approx(0.45, abs=0.01)
    assert kg * 6479**2 / 2 / 6.2e20 == pytest.approx(430_000, rel=0.01)
    assert 1 / 3 < 0.034 * 4 * np.pi * R_KM**2 / js["volume"] < 0.4


def test_bringing_it_back_takes_every_century():
    out = subprocess.run(["node", str(ROOT / "tests" / "restore.mjs")], capture_output=True, text=True, check=True)
    js = json.loads(out.stdout)
    # today's Mars, and the published points the sketch has to pass through
    today, cap, study, five = (js["cases"][k] for k in ("today", "cap", "study", "five"))
    assert today["now"] == {"air": 6, "warm": 0, "water": 0} and today["km2"] == 0
    assert 11 < today["floor"] < 14  # mbar on the floor of Hellas
    assert cap["now"]["air"] == 12  # Jakosky and Edwards 2018: the polar cap doubles the air
    assert study["now"]["warm"] == 30  # Ansari and others 2024
    assert 63 <= five["floor"] < 70  # a study of a warm Mars (arXiv 2611.13321): about five times today's air clears 63 mbar in Hellas
    assert five["km2"] == 0  # thick enough there, but colder than the South Pole
    dry, wet = js["cases"]["dry"], js["cases"]["wet"]
    assert dry["now"]["air"] == wet["now"]["air"] and 0 < wet["km2"] < 0.6 * dry["km2"]  # a sea is not open ground
    # the puzzle: all four harbours can be saved, but only with all twelve centuries
    assert js["four"] and all(len(p["done"]) == 12 for p in js["four"])
    assert all(p["done"].count("rods") == 4 and p["now"]["water"] == 1 for p in js["four"])
    assert len(js["four"]) < 0.05 * js["plans"]
    assert js["most"]["km2"] > 0.9 * 4 * np.pi * R_KM**2 and not js["most"]["alive"]  # the other way to play: land, no sea


def test_standing_on_mars(world):
    out = subprocess.run(["node", str(ROOT / "tests" / "place.mjs")], capture_output=True, text=True, check=True)
    js = json.loads(out.stdout)
    rows, cols = world.z.shape
    for s in js["spots"].values():
        assert s["km"] * 1000 == pytest.approx(world.z[int((90 - s["lat"]) * rows / 180), int(s["lon"] * cols / 360)], abs=6)
    s = js["spots"]
    assert s["peak"]["km"] > 21 and s["peak"]["boils"] is None and s["peak"]["mbar"] < 1
    assert s["olympus"]["near"]["name"] == "Hera Patera"  # the crater at the top is a place of its own
    assert s["hellas"]["km"] < -7.5 and s["hellas"]["mbar"] > 12 and 8 < s["hellas"]["boils"] < 13
    assert s["corrow"]["km"] == pytest.approx(SEA_LEVEL / 1000, abs=0.5)
    assert s["gale"]["near"]["name"] == "Aeolis Mons"  # the mountain inside Gale: the smaller place wins
    assert s["hellas"]["near"]["origin"] == "Town in California, USA."  # the lowest crater on Mars is named Badwater
    assert "Marineris" not in s["far"]["near"]["name"]  # a canyon's length is not its width
    assert s["canyon"]["near"]["name"] == "Coprates Chasma" and not s["canyon"]["near"]["inside"]
    assert all(s[k]["near"]["name"] == "Meridiani Planum" and s[k]["near"]["inside"] for k in ("seam", "east"))  # both sides of 0 degrees
    assert s["viking"]["near"]["name"] != "Xanthe Dorsa"  # listed with no size and a box 40 degrees wide
    assert s["ring"]["near"]["name"] != "Tenuis Cavus"  # small, but listed as going all the way round
    assert not s["range"]["near"]["inside"]  # a range of mountains is long, not round
    assert js["days"][0]["long"]["hours"] == pytest.approx(12.33)
    north, south = js["days"][1], js["days"][3]
    assert all(north[k][j] == pytest.approx(south[k][j]) for k in north for j in north[k])
    assert north["long"]["noon"] == pytest.approx(75.19) and north["long"]["hours"] == pytest.approx(15.51, abs=0.01)
    assert js["days"][2]["long"]["hours"] == pytest.approx(24.66) and js["days"][2]["short"]["hours"] == 0
    assert js["phobos"][1]["up"] == pytest.approx(10.2, abs=0.1) and js["phobos"][2]["up"] < 1 and js["phobos"][1]["wide"] < 0.16
    assert js["boils"][0] is None and 0 < js["boils"][1] < 0.1
    assert js["phobos"][3] is None and js["phobos"][0]["wide"] == pytest.approx(0.212, abs=0.003)  # about 2/5 of our Moon
    # five degrees each way on Earth, at its size and not Mars's
    assert js["utah"]["south"] == pytest.approx(444, rel=0.02) and js["utah"]["tall"] == pytest.approx(556, rel=0.02)
    assert js["atPole"] > 5  # an outline laid on the pole is still an outline
    assert all(c["wide"] == 600 and c["points"] > 50 and c["rises"] > 0.1 for c in js["slice"])
    assert js["overhead"]["up"] == pytest.approx(90, abs=1e-4)


def test_the_list_of_places_is_sound():
    places = json.loads((ROOT / "viewer" / "data" / "places.json").read_text(encoding="utf-8"))
    assert len(places) == len({json.dumps(p) for p in places}) == 1928
    assert {p[0] for p in places if p[9] > 350} == {"Vastitas Borealis", "Planum Boreum", "Boreales Scopuli", "Planum Australe"}
    assert not [p[0] for p in places if p[5].endswith("(")]


def test_the_clock_on_mars_agrees_with_nasa():
    out = subprocess.run(["node", str(ROOT / "tests" / "place.mjs")], capture_output=True, text=True, check=True)
    js = json.loads(out.stdout)
    # the worked examples on the Mars24 page
    assert js["t0"]["ls"] == pytest.approx(277.18758, abs=1e-4) and js["t0"]["eot"] == pytest.approx(-5.18774, abs=1e-4)
    assert js["t0"]["mean"] == pytest.approx(23.99425, abs=1e-4) and js["t0"]["lon"] == pytest.approx(360 - 174.726, abs=1e-3)
    assert min(js["spirit"]["hour"], 24 - js["spirit"]["hour"]) < 0.001 and 90 - js["spirit"]["up"] == pytest.approx(151.94, abs=0.3)
    # Mars was closest to Earth on January 12, 2025, at 0.642 au, and behind the Sun in early January 2026
    assert js["closest"]["au"] == pytest.approx(0.642, abs=0.002) and abs(js["closest"]["ms"] / 864e5 - 20100) < 1.5
    assert js["behind"]["apart"] < 2 and abs(js["behind"]["ms"] / 864e5 - 20462) < 5
    assert js["before"]["evening"] and not js["after"]["evening"]  # Earth passes from the evening to the morning as it overtakes


def test_the_sky_from_mars_agrees_with_nasa():
    out = subprocess.run(["node", str(ROOT / "tests" / "sky.mjs")], capture_output=True, text=True, check=True)
    js = json.loads(out.stdout)
    # 704 places in the sky from NASA's Horizons service (sim/moons.py), from four spots between 2012 and 2049
    for name, w in js["worst"].items():
        assert w["n"] == 64, name
        assert w["apart"] < (0.15 if name in ("jupiter", "saturn", "deimos") else 0.04), name  # degrees
        assert w["far"] < 0.002 and w["mag"] < 0.1 and w["among"] < 0.15, name
        assert w["wide"] < (0.21 if name in ("phobos", "deimos") else 0.002), name  # NASA gives the longest side of a lumpy moon
    assert js["suns"] < 0.02  # the same Sun as on the page for walking around
    for p in js["poles"]:  # the still point stands due north, as high as the latitude
        assert p["up"] == pytest.approx(p["lat"], abs=0.35) and (abs(p["lat"]) == 90 or min(p["az"], 360 - p["az"]) < 1e-6)
    assert js["lit"] < 1e-4  # the bright side faces the Sun
    # Earth is an evening star or a morning star by its side of the Sun, whatever the hour at the spot
    assert 19 < js["olympus"]["km"] < 22 and 0.1 < js["olympus"]["moves"] < 0.17, js["olympus"]
    assert js["evenings"] == [True, True, False]
    # asked for something, the page finds a dark moment with it clear of the land, or says that there is none
    assert all(s and s["clear"] and s["seen"] for s in js["looks"].values()), js["looks"]
    assert js["looks"]["earth"]["days"] < 1.1 and js["looks"]["deimosFar"]["days"] > 41  # past the end of a polar summer
    assert js["never"] == [None, None, None]
    assert [r["rises"] for r in js["reach"]] == [True, False, True, False] and all(r["rises"] == (r["up"] > 0) for r in js["reach"]), js["reach"]
    # Curiosity's picture of January 31, 2014: 80 minutes after sunset, Earth 160 million km off with the Moon just below it
    photo = js["photo"]
    assert photo["sunset"] == pytest.approx(0, abs=0.5) and photo["earth"]["au"] * 149.6 == pytest.approx(160, abs=3)
    assert -0.12 < photo["moon"]["up"] - photo["earth"]["up"] < -0.09 and abs(photo["moon"]["az"] - photo["earth"]["az"]) < 0.03
    # Mount Sharp stands over Gale: about 2.8 km up at 20 km away
    assert js["belts"] == 6 and 6 < js["sharp"] < 9 and js["north"] < 4
    assert 3 < js["dusk"]["hours"] < 8 and js["dusk"]["up"] <= -12 < js["dusk"]["before"]
    assert js["summer"]["days"] > 100 and js["summer"]["up"] <= -12  # near the pole the night is months away
    midsummer, equinox = js["shadow"]  # Phobos misses the shadow of Mars at midsummer, and spends 42 degrees of each round in it at the equinox
    assert midsummer == 0 and equinox == pytest.approx(42.4 / 360, abs=0.01)


def test_the_stars_are_sound():
    sky = json.loads((ROOT / "viewer" / "data" / "sky.json").read_text(encoding="utf-8"))
    stars = np.array(sky["stars"]).reshape(-1, 4) / [1000, 1000, 100, 100]
    assert len(stars) == 8870 and (np.diff(stars[:, 2]) >= 0).all() and stars[-1, 2] <= 6.5
    where = {name: (*stars[k, :3], home) for k, name, home, _ in sky["named"]}
    for name, ra, dec, mag, home in (("Sirius", 101.28, -16.72, -1.44, "CMa"), ("Betelgeuse", 88.79, 7.41, 0.45, "Ori"), ("Rigil Kentaurus", 219.87, -60.83, -0.01, "Cen"), ("Polaris", 37.95, 89.26, 1.97, "UMi")):
        assert where[name][0] == pytest.approx(ra, abs=0.4) and where[name][1] == pytest.approx(dec, abs=0.02)
        assert where[name][2] == pytest.approx(mag, abs=0.05) and where[name][3] == home
    assert {n[1]: n[3] for n in sky["named"]}["Sirius"] == 8.6  # light years
    homes = {f[0] for f in sky["figures"]}
    assert len(homes) == 88 and {n[2] for n in sky["named"]} <= homes and {key for key, _ in sky["lines"]} == homes
    # the ends of the lines are stars

    def ways(ra, dec):
        ra, dec = np.radians(ra), np.radians(dec)
        return np.stack([np.cos(dec) * np.cos(ra), np.cos(dec) * np.sin(ra), np.sin(dec)], -1)

    ends = np.array([p for _, lines in sky["lines"] for line in lines for p in zip(line[::2], line[1::2], strict=True)])
    gap = np.degrees(np.arccos(np.clip((ways(*ends.T) @ ways(stars[:, 0], stars[:, 1]).T).max(1), -1, 1)))
    assert np.quantile(gap, 0.95) < 0.1


def test_the_famous_names_are_on_the_list():
    names = {n[0]: n[1:] for n in json.loads((ROOT / "viewer" / "data" / "names.json").read_text())}
    famous = (ROOT / "viewer" / "play.js").read_text().split("const FAMOUS = [")[1].split("]")[0].replace("\n", "").replace("'", "").split(",")
    assert len(famous) > 10 and all(f.strip() in names for f in famous)
    assert names["Olympus Mons"] == [18.65, 226.2, 610]
