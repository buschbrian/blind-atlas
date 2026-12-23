"""Pack the true world into one small file, so that the game can run it in a browser.

    uv run python -m sim.pack
"""
import gzip
import json
import struct

import numpy as np

from .expedition import ROOT, SEED
from .fetch import PATH
from .world import (
    MINUTES_LATE_PER_DEG,
    MOON_MAX_LAT,
    MOON_PATTERN_MIN,
    MOON_START_MIN,
    SEA_LEVEL,
    TOLD,
    World,
)

OUT = ROOT / "viewer" / "data" / "world.bin"
STEP_M = 10


def pack(world):
    """A JSON header, then heights as row differences, the sea as bits, and the coast."""
    z = np.round((world.z - SEA_LEVEL) / STEP_M).astype("<i2")
    header = json.dumps({
        "rows": z.shape[0], "cols": z.shape[1], "step_m": STEP_M, "coast": len(world.coast_lat), "told": TOLD,
        "ports": world.ports, "phase": world._phase.tolist(),
        "moon": {"per_deg": MINUTES_LATE_PER_DEG, "start": MOON_START_MIN, "period": MOON_PATTERN_MIN, "max_lat": MOON_MAX_LAT},
    }).encode()
    header += b" " * (-(len(header) + 4) % 8)
    parts = [struct.pack("<I", len(header)), header, np.diff(z, axis=1, prepend=np.int16(0)).astype("<i2").tobytes(),
             np.packbits(world.sea).tobytes(), world.coast_lat.astype("<f8").tobytes(), world.coast_lon.astype("<f8").tobytes(),
             world.coast_trend.astype("<f4").tobytes(), world.coast_line.astype("<u4").tobytes()]
    return gzip.compress(b"".join(parts), 9, mtime=0)


if __name__ == "__main__":
    data = pack(World(PATH, SEED))
    OUT.write_bytes(data)
    print(OUT.name, f"{len(data) / 1e6:.1f} MB")
