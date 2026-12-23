import json
import re

import numpy as np
import pytest

from sim import crew
from sim.chartroom import adjust, charted_east, look_alikes
from sim.expedition import COLUMNS, FIRST_ORDERS, ROOMS, ROOT, SHIPS, Expedition
from sim.fetch import PATH
from sim.voyage import HOME, Voyage
from sim.world import (
    KM_PER_DEG,
    MARS_SIDEREAL_H,
    MINUTES_LATE_PER_DEG,
    MOON_PATTERN_MIN,
    MOON_SIDEREAL_H,
    MOON_START_MIN,
    SEA_LEVEL,
    SOLAR_DAY_H,
    World,
    km_between,
)

pytestmark = pytest.mark.skipif(not PATH.exists(), reason="run python -m sim.fetch first")
FOLLOW = {"action": "follow_coast", "coast_side": "port", "heading": 0, "days": 6, "stop_at_new_land": True,
          "correct_east_by": 0, "names": [], "note": ""}


@pytest.fixture(scope="module")
def world():
    return World(PATH, 4)


@pytest.fixture(scope="module")
def sailed(world):
    v = Voyage(world, "Alder", "Corrow", 1, (4, 1, 0))
    reports = [v.execute(FOLLOW) for _ in range(6)]
    return v, reports


def test_moon_crossings_match_a_direct_simulation():
    """Step the moon and the sun clock forward second by second and compare with the closed form."""
    t = np.arange(0, 11.0, 1 / 3600)
    for east in (5, 20, 45):
        moon = 360 * t / MOON_SIDEREAL_H - 360 * t / MARS_SIDEREAL_H
        crossing = t[np.argmin(np.abs(moon - east))]
        clock_at_ship = (crossing / SOLAR_DAY_H + east / 360) * 24 * 60
        assert clock_at_ship == pytest.approx(east * MINUTES_LATE_PER_DEG, abs=0.2)
        at = World.moon_crossings(0, 24, east) * 60 + east / 360 * 1440
        assert (at - MOON_START_MIN) % MOON_PATTERN_MIN == pytest.approx(east * MINUTES_LATE_PER_DEG, abs=0.01)


def test_sea_is_below_the_shoreline_and_ports_are_afloat(world):
    assert (world.z[world.sea] > SEA_LEVEL).mean() < 0.01, "only shoals may stand above the sea"
    assert 0.1 < world.sea_share < 0.25
    for lat, lon in world.ports.values():
        assert world.is_sea(lat, lon)


def test_ship_stays_afloat_and_near_the_coast_it_follows(world, sailed):
    track = np.array(sailed[0].truth["track"])
    assert world.is_sea(track[:, 1], track[:, 2]).all()
    km = [world.nearest_coast(a, b)[0] for a, b in track[::12, 1:3]]
    assert np.median(km) < 45


def test_reports_hold_only_what_a_crew_could_measure(sailed):
    v, reports = sailed
    for r in reports:
        assert set(r) == {"from", "to", "ended", "sightings", "in_view_now"}
        assert set(r["to"]) == {"day", "lat", "reckoned_east"}
        for s in r["sightings"]:
            assert set(s) <= {*COLUMNS, "hour", "moon", "shift"}
    _, _, lon, _, error = v.truth["track"][-1]
    assert abs(error) > 0.5, "reckoning should drift"
    true_east = (lon - v.port_lon + 180) % 360 - 180
    assert reports[-1]["to"]["reckoned_east"] == pytest.approx(true_east + error, abs=0.06)


def test_no_question_names_the_world():
    """Checks the instructions with the real characters and orders, and every question recorded so far."""
    texts = list(FIRST_ORDERS.values())
    texts += [crew.captain_system(ship, *who, 12) for ship, who in SHIPS.items()]
    texts += [crew.room_system(port, character, list(SHIPS)) for port, character in ROOMS.items()]
    for ledger in (ROOT / "runs").glob("*/ledger.jsonl"):
        texts += [json.loads(line)["prompt"] for line in ledger.read_text().splitlines()]
    names = re.compile(r"\b(mars|martian|phobos|deimos|mola|nasa|viking|pathfinder|phoenix|jezero|hellas|syrtis|marineris|zhurong|utopia|elysium|arcadia|acidalia|chryse|"
                       r"alba|olympus|tharsis|vastitas|isidis|deuteronilus|simulat\w*|flooded)\b", re.IGNORECASE)
    assert [m.group() for t in texts for m in names.finditer(t)] == []


def fake(key, east, moon=False, lat=40.0, n=40, drift=0.25):
    """A ship that makes `east` degrees a day and reckons `drift` more."""
    sightings = []
    for d in range(1, n + 1):
        reckoned = round((east + drift) * d, 3)
        at = World.moon_crossings(d * 24 - 6, d * 24 + 6, east * d)
        sightings.append({"id": f"{key}-{d}", "day": float(d), "hour": d * 24, "ship_east": reckoned, "coast_lat": lat,
                          "coast_east": reckoned, "shift": 0.0, "coast_runs": "E-W", "high_ground": "about 900 m to the N", "depth_m": 100,
                          "moon": {"minutes": at * 60 + east * d * 4, "hour": at, "ship_east": reckoned, "shift": 0.0}
                          if moon and at else None})
    return {"key": key, "days": n, "daily_lat": [lat] * n, "sightings": sightings}


def test_a_true_match_pulls_the_track_back():
    out, home = fake("A", 1.0), fake("B", 1.0, drift=-0.25)
    c = adjust([out, home], [("A-30", "B-30", 1.0)])
    e = charted_east([out, home], c)
    assert e["A-30"] == pytest.approx(e["B-30"], abs=0.6)
    assert e["A-30"] == pytest.approx(30, abs=1.0)


def test_the_moon_rule_repairs_a_drifting_track_and_a_wrong_rule_ruins_it():
    v = fake("A", 1.0, moon=True)
    table = {"per_deg": MINUTES_LATE_PER_DEG, "start": MOON_START_MIN, "period": MOON_PATTERN_MIN}
    good = charted_east([v], adjust([v], [], table))
    bad = charted_east([v], adjust([v], [], {**table, "per_deg": MINUTES_LATE_PER_DEG * 1.5}))
    assert abs(good["A-40"] - 40) < 1
    assert abs(bad["A-40"] - 40) > 8


def test_a_captains_shift_leaves_no_mark_on_the_chart():
    """A shift is written in the log, so a shifted track and an untouched one must chart the same."""
    plain, shifted = fake("A", 1.0, moon=True), fake("A", 1.0, moon=True)
    for s in shifted["sightings"][19:]:
        s.update(shift=-12.0, ship_east=s["ship_east"] - 12, coast_east=s["coast_east"] - 12)
        if s["moon"]:
            s["moon"].update(shift=-12.0, ship_east=s["moon"]["ship_east"] - 12)
    table = {"per_deg": MINUTES_LATE_PER_DEG, "start": MOON_START_MIN, "period": MOON_PATTERN_MIN}
    one, two = (charted_east([v], adjust([v], [], table)) for v in (plain, shifted))
    assert one == pytest.approx(two, abs=0.11)


def test_the_log_keeps_its_date_half_way_round_the_world(world):
    """Put a ship just short of 180 degrees from home, sail east, and compare each moon time with the true rule."""
    v = Voyage(world, "Brine", "Corrow", 1, (4, 1, 1))
    v.lat, v.lon, v.true_east, v.hour = 69.8, (v.port_lon + 178) % 360, 178.0, 1200
    checked = 0
    for _ in range(5 * 24):
        assert v._advance(95)
        if v.moon and v.moon["hour"] == v.hour:
            late = (v.moon["minutes"] - MOON_START_MIN - v.true_east * MINUTES_LATE_PER_DEG) % MOON_PATTERN_MIN
            assert min(late, MOON_PATTERN_MIN - late) < 10
            assert abs(v.moon["minutes"] - v.hour * 60 - v.true_east * 4) < 70, "the date jumped"
            checked += 1
    assert v.true_east > 180
    assert checked


def test_replaying_an_unknown_run_writes_nothing(tmp_path, monkeypatch):
    monkeypatch.setattr("sim.expedition.ROOT", tmp_path)
    with pytest.raises(SystemExit):
        Expedition("mistyped", offline=True)
    assert not list(tmp_path.iterdir())


def test_home_sighting_pins_the_track():
    v = fake("A", 0.0)
    v["sightings"][-1]["note"] = HOME
    assert abs(charted_east([v], adjust([v], []))["A-40"]) < 1


def test_look_alikes_ignore_places_at_other_latitudes():
    a, b = fake("A", 1.0, n=12), fake("B", 1.0, lat=44.0, n=12)
    charted = charted_east([a, b], adjust([a, b], []))
    assert not [p for p in look_alikes([a, b], charted) if p["a"][0] != p["b"][0]]


def test_a_recorded_run_replays_exactly(tmp_path, monkeypatch, world):
    def answer(self, system, prompt, schema, model, effort):
        if schema is crew.CAPTAIN_SCHEMA:
            a = {**FOLLOW, "coast_side": "port" if "Alder" in system or "Cinder" in system else "starboard"}
        elif schema is crew.ROOM_SCHEMA:
            a = {"accepted_pairs": [{"pair": 1, "confidence": 0.8, "why": ""}, {"pair": 999, "confidence": 1, "why": ""}],
                 "extra_pairs": [{"a": "nope", "b": "A1-01", "confidence": 1, "why": ""}], "position_rule": None,
                 "names": [{"sighting": "bogus", "name": "x", "kind": "cape"}], "rivals": [], "borrow": [], "orders_to_ships": [], "proclamation": "", "doubts": ""}
        else:
            a = {"world": "unknown", "confidence": 0, "why": ""}
        return {"answer": a, "seconds": 0, "list_price_usd": 0}

    monkeypatch.setattr(crew.Ledger, "_call", answer)
    monkeypatch.setattr("sim.expedition.ROOT", tmp_path)
    first = Expedition("t", voyages=2, orders=2).run()
    again = Expedition("t", offline=True, voyages=2, orders=2).run()
    assert again.ledger.calls == 0
    for port in ROOMS:
        assert first.score(port, 2) == again.score(port, 2)
    assert len(first.voyages) == 2 * len(SHIPS)


def test_step_and_distance_agree(world):
    from sim.world import step
    lat, lon = step(45.0, 10.0, 90, 50)
    assert km_between(45.0, 10.0, lat, lon) == pytest.approx(50, abs=0.3)
    assert KM_PER_DEG == pytest.approx(59.16, abs=0.01)
