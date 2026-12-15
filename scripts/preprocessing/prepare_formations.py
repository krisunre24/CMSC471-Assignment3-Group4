"""Generate the formation definitions used by the squad builder.

Coordinates are percentages of the pitch, seen with the team attacking
upward: x runs from the left touchline (0) to the right (100), and y
runs from the team's own goal line (0) to the opponent's (100).

Usage:
    python -m scripts.preprocessing.prepare_formations
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUTPUT_PATH = ROOT / "data" / "processed" / "formations.json"

SCHEMA_VERSION = 1
SLOTS_PER_FORMATION = 11

# Position codes that appear in a player's listed FC26 positions. Each one
# is also a key of the exported position_ratings object.
ALLOWED_ROLES = frozenset(
    [
        "GK",
        "CB",
        "LB",
        "RB",
        "LWB",
        "RWB",
        "CDM",
        "CM",
        "CAM",
        "LM",
        "RM",
        "LW",
        "RW",
        "CF",
        "ST",
    ]
)

# Slots are (slot_id, role, x, y). Links are "slot-slot" pairs of
# tactical neighbours, later used to draw and score chemistry.
FORMATIONS = {
    "4-3-3": {
        "slots": [
            ("GK", "GK", 50, 6),
            ("LB", "LB", 14, 27),
            ("LCB", "CB", 37, 22),
            ("RCB", "CB", 63, 22),
            ("RB", "RB", 86, 27),
            ("CDM", "CDM", 50, 40),
            ("LCM", "CM", 30, 54),
            ("RCM", "CM", 70, 54),
            ("LW", "LW", 17, 76),
            ("ST", "ST", 50, 84),
            ("RW", "RW", 83, 76),
        ],
        "links": """
            GK-LCB GK-RCB LB-LCB LCB-RCB RCB-RB
            LCB-CDM RCB-CDM LB-LCM RB-RCM CDM-LCM CDM-RCM LCM-RCM
            LCM-LW LCM-ST RCM-ST RCM-RW LW-ST ST-RW
        """,
    },
    "4-4-2": {
        "slots": [
            ("GK", "GK", 50, 6),
            ("LB", "LB", 14, 27),
            ("LCB", "CB", 37, 22),
            ("RCB", "CB", 63, 22),
            ("RB", "RB", 86, 27),
            ("LM", "LM", 14, 55),
            ("LCM", "CM", 37, 50),
            ("RCM", "CM", 63, 50),
            ("RM", "RM", 86, 55),
            ("LST", "ST", 37, 80),
            ("RST", "ST", 63, 80),
        ],
        "links": """
            GK-LCB GK-RCB LB-LCB LCB-RCB RCB-RB
            LB-LM LCB-LCM RCB-RCM RB-RM LM-LCM LCM-RCM RCM-RM
            LM-LST LCM-LST RCM-RST RM-RST LST-RST
        """,
    },
    "4-2-3-1": {
        "slots": [
            ("GK", "GK", 50, 6),
            ("LB", "LB", 14, 27),
            ("LCB", "CB", 37, 22),
            ("RCB", "CB", 63, 22),
            ("RB", "RB", 86, 27),
            ("LDM", "CDM", 37, 43),
            ("RDM", "CDM", 63, 43),
            ("LM", "LM", 17, 65),
            ("CAM", "CAM", 50, 64),
            ("RM", "RM", 83, 65),
            ("ST", "ST", 50, 84),
        ],
        "links": """
            GK-LCB GK-RCB LB-LCB LCB-RCB RCB-RB
            LB-LM RB-RM LCB-LDM RCB-RDM LDM-RDM
            LDM-LM LDM-CAM RDM-CAM RDM-RM LM-CAM CAM-RM
            LM-ST CAM-ST RM-ST
        """,
    },
    "3-5-2": {
        "slots": [
            ("GK", "GK", 50, 6),
            ("LCB", "CB", 26, 23),
            ("CB", "CB", 50, 21),
            ("RCB", "CB", 74, 23),
            ("LWB", "LWB", 11, 49),
            ("LCM", "CM", 34, 55),
            ("CDM", "CDM", 50, 41),
            ("RCM", "CM", 66, 55),
            ("RWB", "RWB", 89, 49),
            ("LST", "ST", 37, 80),
            ("RST", "ST", 63, 80),
        ],
        "links": """
            GK-LCB GK-CB GK-RCB LCB-CB CB-RCB
            LCB-LWB CB-CDM RCB-RWB LCB-CDM RCB-CDM
            LWB-LCM LCM-CDM CDM-RCM RCM-RWB LCM-RCM
            LWB-LST LCM-LST RCM-RST RWB-RST LST-RST
        """,
    },
    "3-4-3": {
        "slots": [
            ("GK", "GK", 50, 6),
            ("LCB", "CB", 26, 23),
            ("CB", "CB", 50, 21),
            ("RCB", "CB", 74, 23),
            ("LM", "LM", 12, 52),
            ("LCM", "CM", 37, 48),
            ("RCM", "CM", 63, 48),
            ("RM", "RM", 88, 52),
            ("LW", "LW", 19, 77),
            ("ST", "ST", 50, 84),
            ("RW", "RW", 81, 77),
        ],
        "links": """
            GK-LCB GK-CB GK-RCB LCB-CB CB-RCB
            LCB-LM LCB-LCM CB-LCM CB-RCM RCB-RCM RCB-RM
            LM-LCM LCM-RCM RCM-RM
            LM-LW LCM-LW LCM-ST RCM-ST RCM-RW RM-RW LW-ST ST-RW
        """,
    },
    "4-1-4-1": {
        "slots": [
            ("GK", "GK", 50, 6),
            ("LB", "LB", 14, 27),
            ("LCB", "CB", 37, 22),
            ("RCB", "CB", 63, 22),
            ("RB", "RB", 86, 27),
            ("CDM", "CDM", 50, 40),
            ("LM", "LM", 14, 60),
            ("LCM", "CM", 37, 62),
            ("RCM", "CM", 63, 62),
            ("RM", "RM", 86, 60),
            ("ST", "ST", 50, 84),
        ],
        "links": """
            GK-LCB GK-RCB LB-LCB LCB-RCB RCB-RB
            LCB-CDM RCB-CDM LB-LM RB-RM CDM-LCM CDM-RCM
            LM-LCM LCM-RCM RCM-RM
            LM-ST LCM-ST RCM-ST RM-ST
        """,
    },
}


def build_formation(formation_id, definition):
    """Convert one compact definition into its JSON structure."""
    return {
        "id": formation_id,
        "slots": [
            {"slot_id": slot_id, "role": role, "x": x, "y": y}
            for slot_id, role, x, y in definition["slots"]
        ],
        "links": [pair.split("-") for pair in definition["links"].split()],
    }


def validate_formation(formation):
    """Raise ValueError if a formation would break the squad builder."""
    name = formation["id"]
    slots = formation["slots"]
    slot_ids = [slot["slot_id"] for slot in slots]

    if len(slots) != SLOTS_PER_FORMATION:
        raise ValueError(f"{name}: expected 11 slots, found {len(slots)}.")

    if len(set(slot_ids)) != len(slot_ids):
        raise ValueError(f"{name}: slot IDs must be unique.")

    if [slot["role"] for slot in slots].count("GK") != 1:
        raise ValueError(f"{name}: exactly one goalkeeper is required.")

    for slot in slots:
        if slot["role"] not in ALLOWED_ROLES:
            raise ValueError(f"{name}: unknown role {slot['role']}.")

        if not (0 <= slot["x"] <= 100 and 0 <= slot["y"] <= 100):
            raise ValueError(f"{name}: {slot['slot_id']} is off the pitch.")

    neighbours = {slot_id: set() for slot_id in slot_ids}
    seen_links = set()

    for first, second in formation["links"]:
        if first not in neighbours or second not in neighbours:
            raise ValueError(f"{name}: link {first}-{second} is unknown.")

        link = frozenset((first, second))

        if first == second or link in seen_links:
            raise ValueError(f"{name}: invalid link {first}-{second}.")

        seen_links.add(link)
        neighbours[first].add(second)
        neighbours[second].add(first)

    # Every player must connect to the rest of the team through links.
    reached = set()
    pending = [slot_ids[0]]

    while pending:
        slot_id = pending.pop()

        if slot_id not in reached:
            reached.add(slot_id)
            pending.extend(neighbours[slot_id])

    if len(reached) != len(slot_ids):
        raise ValueError(f"{name}: links leave some slots disconnected.")


def build_formations():
    """Build and validate the complete formation dataset."""
    formations = [
        build_formation(formation_id, definition)
        for formation_id, definition in FORMATIONS.items()
    ]

    for formation in formations:
        validate_formation(formation)

    return {"schema_version": SCHEMA_VERSION, "formations": formations}


def main():
    """Write the formation dataset for the website."""
    dataset = build_formations()

    OUTPUT_PATH.write_text(
        json.dumps(dataset, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )

    print(f"Wrote {len(dataset['formations'])} formations to {OUTPUT_PATH}")


if __name__ == "__main__":
    main()
