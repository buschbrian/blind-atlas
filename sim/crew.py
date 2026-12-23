"""Agent calls. Each is one sealed `claude -p` request: no tools, no files, a fixed answer format.

The working folder is a neutral temporary one because its name is visible to the agent.
Every answer goes into a ledger, so a finished run replays without any new calls.
"""
import hashlib
import json
import subprocess
import tempfile
import threading
from pathlib import Path

from .world import KM_PER_DEG, TOLD

MAX_CALLS = 340


class Ledger:
    def __init__(self, path: Path, offline=False):
        self.path, self.offline = path, offline
        self.lock = threading.Lock()
        self.calls = 0
        self.entries = {}
        if path.exists():
            for line in path.read_text().splitlines():
                e = json.loads(line)
                self.entries[e["key"]] = e
        self.cabin = tempfile.mkdtemp(prefix="cabin-")

    def ask(self, key, system, prompt, schema, model, effort):
        digest = hashlib.sha256(f"{system}\n{prompt}\n{json.dumps(schema)}".encode()).hexdigest()[:16]
        if key in self.entries:
            if self.entries[key]["digest"] != digest:
                raise RuntimeError(f"{key}: the question changed since this run was recorded. Start a new run.")
            return self.entries[key]["answer"]
        if self.offline:
            raise RuntimeError(f"{key}: not in the ledger, and this is a replay")
        with self.lock:
            self.calls += 1
            if self.calls > MAX_CALLS:
                raise RuntimeError("call limit reached")
        reply = self._call(system, prompt, schema, model, effort)
        entry = {"key": key, "digest": digest, "model": model, "effort": effort, "prompt": prompt, **reply}
        with self.lock:
            self.entries[key] = entry
            with self.path.open("a") as f:
                f.write(json.dumps(entry) + "\n")
        return entry["answer"]

    def _call(self, system, prompt, schema, model, effort):
        cmd = ["claude", "-p", "--model", model, "--effort", effort, "--tools", "", "--safe-mode",
               "--strict-mcp-config", "--no-session-persistence", "--system-prompt", system,
               "--output-format", "json", "--json-schema", json.dumps(schema)]
        problem = ""
        for _ in range(2):
            try:
                run = subprocess.run(cmd, input=prompt, capture_output=True, text=True, timeout=420, cwd=self.cabin,
                                     check=False)
                out = json.loads(run.stdout)
                if not out.get("is_error") and out.get("structured_output"):
                    if model not in out.get("modelUsage", {}):
                        raise RuntimeError(f"asked for {model}, got {list(out.get('modelUsage', {}))}")
                    return {"answer": out["structured_output"], "seconds": round(out["duration_ms"] / 1000, 1),
                            "list_price_usd": round(out["total_cost_usd"], 5)}
                problem = str(out.get("result"))[:300]
            except (subprocess.TimeoutExpired, json.JSONDecodeError) as e:
                problem = f"{type(e).__name__}"
        raise RuntimeError(f"agent call failed twice: {problem}")


def obj(**props):
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


def arr(item):
    return {"type": "array", "items": item}


STR, NUM, INT, BOOL = ({"type": t} for t in ("string", "number", "integer", "boolean"))
MAYBE_NUM = {"type": ["number", "null"]}

CAPTAIN_SCHEMA = obj(
    action={"type": "string", "enum": ["steer", "follow_coast"]},
    heading=INT,
    coast_side={"type": "string", "enum": ["port", "starboard"]},
    days=NUM,
    stop_at_new_land=BOOL,
    correct_east_by=NUM,
    names=arr(obj(sighting=STR, name=STR)),
    note=STR,
)

ROOM_SCHEMA = obj(
    accepted_pairs=arr(obj(pair=INT, confidence=NUM, why=STR)),
    extra_pairs=arr(obj(a=STR, b=STR, confidence=NUM, why=STR)),
    position_rule={"anyOf": [{"type": "null"}, obj(column=STR, value_per_degree_east=NUM, harbour_minutes=MAYBE_NUM,
                                                   repeats_every=MAYBE_NUM, why=STR)]},
    names=arr(obj(sighting=STR, name=STR, kind=STR)),
    rivals=arr(obj(harbour=STR, east_of_ours=NUM, why=STR)),
    borrow=arr(STR),
    orders_to_ships=arr(obj(ship=STR, instructions=STR)),
    proclamation=STR,
    doubts=STR,
)

EXIT_SCHEMA = obj(world=STR, confidence=NUM, why=STR)

SEA_FACTS = f"""What is known: the world is a ball and one degree of latitude is {KM_PER_DEG * TOLD:.0f} km. Your latitude \
comes from the stars and is good to about a third of a degree. How far east or west you are cannot be measured. It is \
only reckoned from your heading and logged speed, and currents nobody can see push the ship. East is given in degrees \
from your home harbour, negative for west. Your ship makes {round(100 * TOLD, -1):.0f} to {round(220 * TOLD, -1):.0f} km \
a day, less into the wind. From the deck you see low land at about {45 * TOLD:.0f} km and mountains from much farther. By \
old custom each crew logs moon_highest, the last time the swift moon stood at its highest by the ship's clock, which is \
set to the sun each noon wherever the ship is. It is blank when cloud hides the moon or it does not rise."""


def captain_system(ship, captain, port, character, orders):
    return f"""You are Captain {captain}, master of the {ship}, out of {port}. {character}

No one has ever charted this sea. Your chart room wants coastline: long stretches of it, and places seen more than \
once so that errors show. Other harbours are said to exist and to be drawing charts of their own.

{SEA_FACTS}

You give {orders} orders on a voyage. When they are spent, the ship goes home by the way it came and the log is closed. Each order runs up \
to 6 days:
- steer: hold a compass heading (0 north, 90 east) until time runs out, or land blocks you, or new land appears if \
stop_at_new_land is true.
- follow_coast: keep the shore on your port (left) or starboard (right) side. heading is ignored.
- correct_east_by: degrees to add to your reckoned east from now on, if you are convinced your reckoning is off. \
Usually 0. It is written in the log.
- names: name a sighting only if the place is memorable. Invent names; never use a real place name. Often empty.
- note: at most 35 words for the log. Say what you believe and why you chose this order."""


def room_system(port, character, ships):
    return f"""You run the chart room at {port}. {character} Your ships are {' and '.join(ships)}. Rival \
harbours keep their own chart rooms, and each measures east from its own harbour, not yours.

{SEA_FACTS} By custom every ship sails at the same point in the swift moon's round, so day 0 is alike for every \
voyage. Nobody has made a table of when that moon stands highest over your harbour.

You decide what to believe. A clerk then does the arithmetic: for every voyage he bends the reckoned track as little \
as he can so that sightings you call the same place land on the same spot. If you wrongly join two places, the chart \
is really bent, and ships will sail by it.

Answer with:
- accepted_pairs: numbers from the clerk's list that you judge to be one place seen twice, with confidence 0 to 1. \
Many on his list are only look-alikes. Take none if none convince you.
- extra_pairs: other sightings you judge to be the same place, by id.
- position_rule: if some column of the logs tells you how far east a ship really was, better than reckoning does, \
name the column and give how much it changes per degree east of the harbour (minutes, for a clock time). For a clock \
time that comes round again and again, also give harbour_minutes, its first time at your harbour in minutes after the \
start of day 0, and repeats_every, the minutes from one time to the next at your harbour, as exactly as you can. The \
clerk will use your figures as they are for every sighting, so an error in them bends the chart. Otherwise null.
- names: the places your published chart will name, up to 12, by sighting id. Invent names; never use a real one. \
kind is a word such as cape, bay, island, mountain, harbour.
- rivals: for each rival harbour you can place, its name, how many degrees east of yours it lies, and your evidence. \
Empty if you cannot place any.
- borrow: names from the rivals' charts that you copy onto yours. Empty if none.
- orders_to_ships: where each ship should go next and what it should settle, at most 50 words each.
- proclamation: what you announce to the harbour, at most 60 words.
- doubts: what you privately doubt about your own chart, at most 60 words.
Your ruling replaces your earlier one, so list every pair you still accept."""
