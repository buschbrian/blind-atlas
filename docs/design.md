# How the Blind Atlas works

The idea: draw a map of a world whose makers never knew where they were, so that every wrong coastline can be traced to
a decision somebody made.

## Who does what

| Part | File | Kind |
|---|---|---|
| The true world: terrain, sea, currents, wind, moon | `sim/world.py` | Code. Never shown to an agent |
| A ship: carries out orders, measures, drifts | `sim/voyage.py` | Code |
| Captains: where to go, what to note, when to doubt | `sim/crew.py` | AI, four of them |
| Chart rooms: which sightings are the same place, what to name, whom to believe | `sim/crew.py` | AI, two of them |
| The clerk: finds look-alikes, bends tracks to fit the ruling | `sim/chartroom.py` | Code |
| The replay | `viewer/` | Code |

The agents make judgments and the code does all the arithmetic. No agent draws a line on the map.

## The wall between truth and belief

- Agents are called through `claude -p` with no tools, so they cannot open a file or run code.
- They run from a temporary folder with a neutral name, because an agent can see the name of its folder.
- Reports hold only what a crew could measure. A test checks the fields.
- No prompt names Mars, its moons or its places. A test checks the instructions and every recorded question. After the last voyage each captain is asked
  whether they recognized the world.

## What is real and what is invented

Real: the terrain (NASA MOLA), the sea level (the mean height of the proposed Deuteronilus shoreline, -3,792 m, from Carr
and Head 2003, which is disputed), the length of the day, and the orbit of Phobos.

Invented: the currents, the winds, the ships and their speed, and the size of every measuring error.

## How longitude goes wrong, and right

A captain reckons distance east from heading and logged speed. A hidden current and a log that reads a few percent wrong
push the reckoning off by hundreds of kilometers in a voyage.

Crews also write down when the fast moon stood highest by the ship's own sun clock. Phobos moves about 32.4 degrees an
hour over the ground, so a ship farther east sees it later by 5.80 minutes of ship's time per degree. With a table of the
moon for the home harbour, that gives longitude. Nobody tells the agents this. The pattern repeats every 111.8 degrees,
and Phobos never rises poleward of about 70.4 degrees.

## From ruling to chart

For each voyage the clerk solves for one correction to the reckoned east per day, by weighted least squares:

- the correction is zero on leaving harbour, and in sight of the home harbour the ship is known to be home;
- it changes slowly, by about 14 km a day;
- two sightings ruled to be one place must land together, more firmly the more confident the ruling;
- if the room has a moon rule and a table, each moon reading pulls the ship to the longitude that the rule gives.

A wrong join therefore bends the chart in earnest, and the viewer can show which join did it.

Known limits:

**Sudden shifts.** The clerk assumes that the correction changes slowly. When a captain shifts the ship's reckoning by several
degrees in one order, the clerk smears the jump over a few days, which can leave a false strip of coast. The shift is in
the log, so the clerk could remove it first. Changing that would change later questions, so it needs a new run.

**The date line.** `sim/voyage.py` drops the log's date by a day when a ship is more than half way round the world from
home. A real crew's date would not jump. In `first-light` the Brine crossed that line on voyage 3, and the Corrow chart
room noticed: "add one day to the logged moon date (past 180 degrees)". The clerk now checks each date against the days
since sailing. The jump itself is still in the logs, because removing it would change recorded questions. Fix it before
the next new run.

## What the first two runs showed

| Run | Moon table | Corrow's chart error after each ruling | Tamsin's |
|---|---|---|---|
| `first-light` | From the start | 5, 5, 4 km | 6, 5, 5 km |
| `late-table` | From ruling 3 | 299, 178, 5 km | 214, 81, 6 km |

These are median east-west errors along the coast. Both runs use the same world and the same voyage 1 orders.

- In both runs, both chart rooms worked out the moon rule at their first ruling, at 5.8 minutes per degree. In
  `late-table` they had no table, so they inferred one from the ships' logs. By ruling 2 both had the moon's period to
  within 10 seconds. The clerk could not use it, because this version lets him use only the harbour's own table.
- Joins were cautious and mostly right.
- After the last voyage, six of the eight captain interviews named Mars, from the size of the world and its fast moon.
  No log or ruling named it before that, and none matched the coastline. A later run should change the size of the world.

## The record

Every question and answer goes into `runs/<name>/ledger.jsonl`. A replay uses the ledger and makes no calls. If the
code or a prompt has changed so that a question would differ, the replay stops and says so.
