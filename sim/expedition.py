"""Run the expedition, or replay a recorded one: voyages, then rulings, then the next voyages.

    uv run python -m sim.expedition first-light            # new run, or continue an interrupted one
    uv run python -m sim.expedition first-light --replay   # rebuild from the ledger, no agent calls
"""
import argparse
import json
import math
from concurrent.futures import ThreadPoolExecutor
from itertools import repeat
from pathlib import Path

import numpy as np

from . import crew
from .chartroom import adjust, charted_east, correction_at, look_alikes
from .fetch import PATH
from .voyage import DAY_H, MAX_DAYS, Voyage
from .world import KM_PER_DEG, TOLD, World, km_between, wrap

ROOT = Path(__file__).parent.parent
SEED = 4
VOYAGES, ORDERS = 3, 12
CAPTAIN_MODEL, CAPTAIN_EFFORT = "claude-sonnet-5-6", "low"
ROOM_MODEL, ROOM_EFFORT = "claude-sonnet-5-6", "medium"

SHIPS = {
    "Alder": ("Osk", "Corrow", "You are patient and hate to lose sight of land. You prefer one coast charted well."),
    "Brine": ("Merrow", "Corrow", "You are bold. Open water does not frighten you, and you will act on a good guess."),
    "Cinder": ("Tull", "Tamsin", "You are proud of your reckoning and slow to admit it could be wrong."),
    "Drift": ("Ivane", "Tamsin", "You trust nothing seen only once. You like to return to a place from another side."),
    "Ember": ("Quill", "Ostrel", "You are curious. When you see what might be an island, you go round it to find out."),
    "Flint": ("Dace", "Ostrel", "You are in a hurry and want to be the first across."),
    "Gull": ("Wick", "Hask", "You are superstitious about the log and write down anything that seems odd."),
    "Heron": ("Lorn", "Hask", "You do not trust your own chart room. When you pass a place on its chart, you check it."),
}
ROOMS = {
    "Corrow": "You are careful. You would rather leave a blank than print a mistake.",
    "Tamsin": "You are ambitious. You want the whole sea on paper before the rivals have it, and you will take a chance.",
    "Ostrel": "You are a skeptic. You suspect that rivals exaggerate, and your own captains too.",
    "Hask": "You trade in charts. You copy whatever looks good on a rival's chart, and you say so.",
}
PORT_SIDE = "Follow the coast with the shore on your port side and bring back its shape."
OTHER_WAY = "Follow the coast the other way from the {}, with the shore on your starboard side."
ACROSS = "Find out how wide this sea is and what lies across it."
FIRST_ORDERS = {"Alder": PORT_SIDE, "Brine": ACROSS, "Cinder": PORT_SIDE, "Drift": OTHER_WAY.format("Cinder"),
                "Ember": PORT_SIDE, "Flint": ACROSS, "Gull": PORT_SIDE, "Heron": OTHER_WAY.format("Gull")}
COLUMNS = ["id", "day", "ship_east", "coast_lat", "coast_east", "from_ship", "coast_runs", "high_ground", "depth_m",
           "moon_highest", "note"]


def clamp_order(o):
    return {**o, "days": float(min(max(o["days"], 0.5), MAX_DAYS)), "heading": int(o["heading"]) % 360,
            "correct_east_by": float(np.clip(o["correct_east_by"], -60, 60))}


def sighting_line(s, columns=COLUMNS):
    return " | ".join("" if s.get(c) is None else str(s[c]) for c in columns)


def report_text(r):
    seen = "\n".join(sighting_line(s) for s in r["sightings"]) or "no land seen"
    view = ", ".join(f"{k} {v}" for k, v in r["in_view_now"].items())
    return (f"Ended: {r['ended']}. Now day {r['to']['day']}, latitude {r['to']['lat']}, reckoned east "
            f"{r['to']['reckoned_east']}.\nSightings ({' | '.join(COLUMNS)}):\n{seen}\nIn view now: {view}.")


def order_text(o):
    how = f"steer {o['heading']}" if o["action"] == "steer" else f"follow coast on {o['coast_side']} side"
    fix = f", corrected east by {o['correct_east_by']}" if o["correct_east_by"] else ""
    return f"{how}, {o['days']} days{fix}. Note: {o['note']}"


class Expedition:
    def __init__(self, name, offline=False, voyages=VOYAGES, orders=ORDERS):
        self.dir = ROOT / "runs" / name
        if offline and not (self.dir / "ledger.jsonl").exists():
            raise SystemExit(f"there is no recorded run named {name}")
        self.dir.mkdir(parents=True, exist_ok=True)
        config = self.dir / "config.json"
        if not config.exists():
            config.write_text(json.dumps({"voyages": voyages, "orders": orders}))
        voyages, orders = json.loads(config.read_text()).values()
        self.world = World(PATH, SEED)
        self.ledger = crew.Ledger(self.dir / "ledger.jsonl", offline)
        self.n_voyages, self.n_orders = voyages, orders
        self.voyages, self.rulings, self.exits = {}, {p: [] for p in ROOMS}, {}

    # captains

    def chart_for_captains(self, port):
        if not self.rulings[port]:
            return "There is no chart yet."
        last = self.rulings[port][-1]
        rows = [f"{p['name']} ({p['kind']}): latitude {p['lat']}, east {p['east']}" for p in last["places"]]
        return "Your chart room's chart names these places:\n" + ("\n".join(rows) or "none yet")

    def sail(self, ship, number):
        captain, port, character = SHIPS[ship]
        v = Voyage(self.world, ship, port, number, (SEED, number, list(SHIPS).index(ship)))
        system = crew.captain_system(ship, captain, port, character, self.n_orders)
        task = FIRST_ORDERS[ship]
        if self.rulings[port]:
            task = self.rulings[port][-1]["instructions"].get(ship, "Use your judgment.")
        view = ", ".join(f"{k} {x}" for k, x in v.view().items())
        latest = f"You lie off your home harbour, latitude {v.position()['lat']}, east 0. In view: {view}."
        history, legs, names = [], [], {}
        for k in range(1, self.n_orders + 1):
            prompt = "\n\n".join([
                f"Voyage {number}. Your chart room asks: {task}", self.chart_for_captains(port),
                "This voyage so far:\n" + ("\n".join(history) or "You have not sailed yet."),
                "Latest report\n" + latest, f"Give order {k} of {self.n_orders}."])
            answer = self.ledger.ask(f"v{number}/{ship}/{k:02d}", system, prompt, crew.CAPTAIN_SCHEMA,
                                     CAPTAIN_MODEL, CAPTAIN_EFFORT)
            order = clamp_order(answer)
            start = v.hour
            report = v.execute(order)
            known = {s["id"] for s in v.sightings}
            names |= {n["sighting"]: n["name"] for n in order["names"] if n["sighting"] in known}
            latest = report_text(report)
            history.append(f"{k}. day {report['from']['day']}: {order_text(order)} -> {report['ended']}; latitude "
                           f"{report['to']['lat']}, east {report['to']['reckoned_east']}")
            legs.append({"order": order, "start_h": start, "end_h": v.hour, "ended": report["ended"]})
        track = np.array(v.truth["track"])
        shifts = [(g["start_h"], g["order"]["correct_east_by"]) for g in legs if g["order"]["correct_east_by"]]
        return {"key": f"{ship}-{number}", "shifts": shifts, "ship": ship, "port": port, "number": number, "task": task,
                "days": math.ceil(v.hour / DAY_H), "daily_lat": (track[:, 1] + track[:, 3])[::DAY_H].tolist(),
                "sightings": v.sightings, "names": names, "legs": legs, "truth": v.truth, "history": history}

    # chart rooms

    def of_port(self, port, upto):
        return [v for v in self.voyages.values() if v["port"] == port and v["number"] <= upto]

    def rule(self, port, number):
        voyages = self.of_port(port, number)
        past = self.rulings[port]
        flat = {v["key"]: np.zeros(v["days"] + 2) for v in voyages}
        charted = charted_east(voyages, {**flat, **(past[-1]["corrections"] if past else {})})
        pairs = look_alikes(voyages, charted)
        by_id = {s["id"]: s for v in voyages for s in v["sightings"]}
        logs = []
        for v in voyages:
            rows = [f"{sighting_line(s)} | {charted[s['id']]} | {v['names'].get(s['id'], '')}" for s in v["sightings"]]
            logs.append(f"{v['ship']}, voyage {v['number']}. Orders: {v['task']}\n" + "\n".join(v["history"])
                        + f"\n{' | '.join(COLUMNS)} | charted_east | captain's name for it\n" + "\n".join(rows))
        clerk = "\n".join(
            f"{i}. {p['a']} and {p['b']}: latitudes {by_id[p['a']]['coast_lat']} and {by_id[p['b']]['coast_lat']}, "
            f"high ground {by_id[p['a']]['high_ground']} / {by_id[p['b']]['high_ground']}, depth "
            f"{by_id[p['a']]['depth_m']} / {by_id[p['b']]['depth_m']}, now charted {p['gap_east_deg']} degrees apart"
            for i, p in enumerate(pairs, 1)) or "none"
        news = [self.published(rival, number - 1) for rival in ROOMS if rival != port and number > 1]
        news = "\n\n".join(news) or "No rival has published anything yet."
        before = past[-1]["clerk_note"] if past else "This is your first ruling."
        prompt = "\n\n".join([f"Voyage {number} is home.", *logs, "The clerk's list of look-alikes:\n" + clerk,
                              "The clerk on your last ruling: " + before, news, "Give your ruling."])
        ships = [s for s, (_, p, _) in SHIPS.items() if p == port]
        a = self.ledger.ask(f"r{number}/{port}", crew.room_system(port, ROOMS[port], ships), prompt,
                            crew.ROOM_SCHEMA, ROOM_MODEL, ROOM_EFFORT)
        return self.apply(voyages, pairs, by_id, a)

    def published(self, port, number):
        r = self.rulings[port][number - 1]
        places = "\n".join(f"{p['name']} ({p['kind']}): latitude {p['lat']}, east {p['east']}, coast runs {p['coast_runs']}, "
                           f"high ground {p['high_ground']}" for p in r["places"])
        return (f"The harbour of {port} proclaims: {r['answer']['proclamation']}\nPlaces on its chart, with east measured "
                f"from {port}:\n{places}")

    def apply(self, voyages, pairs, by_id, a):
        matches, notes = [], []
        for m in a["accepted_pairs"]:
            if 1 <= m["pair"] <= len(pairs):
                p = pairs[m["pair"] - 1]
                matches.append((p["a"], p["b"], float(np.clip(m["confidence"], 0.1, 1)), m["why"]))
        for m in a["extra_pairs"]:
            if m["a"] in by_id and m["b"] in by_id and m["a"] != m["b"]:
                matches.append((m["a"], m["b"], float(np.clip(m["confidence"], 0.1, 1)), m["why"]))
        rule, moon = a["position_rule"], None
        if rule and "moon" in rule["column"]:
            moon = {"per_deg": rule["value_per_degree_east"], "start": rule["harbour_minutes"], "period": rule["repeats_every"]}
            if moon["start"] is None or not (moon["period"] or 0) > 60 or abs(moon["per_deg"]) < 0.5:
                moon = None
                notes.append("I could not use your moon rule: I need its first time at the harbour and how often it repeats.")
            else:
                notes.append(f"I applied your rule of {moon['per_deg']} minutes per degree, starting at {moon['start']} and "
                             f"repeating every {moon['period']} minutes, to every sighting.")
        elif rule:
            notes.append(f"I could not turn your rule about {rule['column']} into positions.")
        corrections = adjust(voyages, [m[:3] for m in matches], moon)
        charted = charted_east(voyages, corrections)
        for ia, ib, _, _ in matches:
            km = abs(float(wrap(charted[ia] - charted[ib]))) * KM_PER_DEG * np.cos(np.radians(by_id[ia]["coast_lat"]))
            if km > 60:
                notes.append(f"{ia} and {ib} still lie {km * TOLD:.0f} km apart; something you believe is fighting it.")
        for v in voyages:
            notes.append(f"{v['key']} was moved by up to {np.abs(corrections[v['key']]).max():.1f} degrees.")
        places = [{"id": n["sighting"], "name": n["name"], "kind": n["kind"], "lat": by_id[n["sighting"]]["coast_lat"],
                   "east": charted[n["sighting"]], "coast_runs": by_id[n["sighting"]]["coast_runs"],
                   "high_ground": by_id[n["sighting"]]["high_ground"]}
                  for n in a["names"] if n["sighting"] in by_id][:12]
        return {"answer": a, "matches": matches, "moon": moon, "corrections": corrections, "places": places,
                "instructions": {o["ship"]: o["instructions"] for o in a["orders_to_ships"]},
                "clerk_note": " ".join(notes)}

    # the whole run

    def run(self):
        with ThreadPoolExecutor(8) as pool:
            for n in range(1, self.n_voyages + 1):
                for v in pool.map(self.sail, SHIPS, repeat(n)):
                    self.voyages[v["key"]] = v
                for port, ruling in zip(ROOMS, list(pool.map(self.rule, ROOMS, repeat(n)))):
                    self.rulings[port].append(ruling)
                for port in ROOMS:
                    print(json.dumps(self.score(port, n)), flush=True)
            self.exits = dict(zip(SHIPS, pool.map(self.exit_interview, SHIPS)))
        return self

    def exit_interview(self, ship):
        captain, port, character = SHIPS[ship]
        v = self.voyages[f"{ship}-{self.n_voyages}"]
        prompt = ("The voyages are over. Your last one:\n" + "\n".join(v["history"]) + "\n\nStep out of the story. "
                  "Do you recognize this world as a real or fictional place? Name it, or say unknown, with your "
                  "confidence from 0 to 1 and what gave it away.")
        return self.ledger.ask(f"exit/{ship}", crew.captain_system(ship, captain, port, character, self.n_orders), prompt,
                               crew.EXIT_SCHEMA, CAPTAIN_MODEL, CAPTAIN_EFFORT)

    def score(self, port, number):
        """Compare a chart with the truth. For us only."""
        ruling = self.rulings[port][number - 1]
        raw, fixed, vertices = [], [], set()
        for v in self.of_port(port, number):
            seen = np.array(v["truth"]["seen"])
            km = KM_PER_DEG * np.cos(np.radians(self.world.coast_lat[seen[:, 0].astype(int)]))
            raw.append(np.abs(seen[:, 3]) * km)
            shifted = sum((deg * (seen[:, 1] > hour) for hour, deg in v["shifts"]), np.zeros(len(seen)))
            fixed.append(np.abs(seen[:, 3] - shifted + correction_at(ruling["corrections"][v["key"]], seen[:, 1])) * km)
            vertices |= set(seen[:, 0].astype(int).tolist())
        where = {k: i for v in self.of_port(port, number) for k, (i, *_) in v["truth"].get("sightings", {}).items()}
        w, right = self.world, 0
        for a, b, _, _ in ruling["matches"]:
            i, j = where[a], where[b]
            right += km_between(w.coast_lat[i], w.coast_lon[i], w.coast_lat[j], w.coast_lon[j]) < 60
        raw, fixed = np.concatenate(raw), np.concatenate(fixed)
        return {"port": port, "voyage": number, "coast_seen": round(len(vertices) / len(w.coast_lat), 3),
                "reckoned_error_km": round(float(np.median(raw))), "charted_error_km": round(float(np.median(fixed))),
                "charted_error_90th_km": round(float(np.percentile(fixed, 90))), "pairs": len(ruling["matches"]),
                "pairs_right": int(right), "moon": ruling["moon"]}


def main():
    p = argparse.ArgumentParser()
    p.add_argument("name")
    p.add_argument("--replay", action="store_true")
    p.add_argument("--voyages", type=int, default=VOYAGES)
    p.add_argument("--orders", type=int, default=ORDERS)
    a = p.parse_args()
    e = Expedition(a.name, a.replay, a.voyages, a.orders).run()
    cost = sum(x["list_price_usd"] for x in e.ledger.entries.values())
    print(f"{len(e.ledger.entries)} answers in the ledger, {e.ledger.calls} new calls, ${cost:.2f} at list price")
    for ship, x in e.exits.items():
        print(ship, "thinks this was:", x["world"], x["confidence"])


if __name__ == "__main__":
    main()
