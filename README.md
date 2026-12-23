# The Blind Atlas

Eight AI captains sail a flooded Mars without being told where they are. They can measure latitude but must guess how far
east they are. Four rival chart rooms, also AI, decide what to believe, and a globe replays the maps they made.

Local project. Nothing here is published.

## See it

    python3 -m http.server 8795 --bind 127.0.0.1 --directory viewer

Open http://127.0.0.1:8795. Press Play, switch between the charts, then press Reveal Mars. Click any stretch of coast
to see who drew it and why it sits where it does.

## Run it

    uv sync
    uv run python -m sim.fetch                                # terrain, 33 MB, once
    uv run python -m sim.expedition my-run                    # new run, about 310 agent calls
    uv run python -m sim.expedition my-run --replay           # same result again, no agent calls
    uv run python -m sim.export my-run                        # write the viewer's data

A new run uses the signed-in Claude subscription through the `claude` command. An interrupted run continues where it
stopped.

The first two runs, `first-light` and `late-table`, had four captains and simpler rules. The globe still shows them, but
the current code cannot replay them. To do that, check out the tag `first-two-runs`.

## Check it

    uv run ruff check .
    uv run pytest -q

See [docs/design.md](docs/design.md) for how it works and what is real or invented.
