from pathlib import Path

from demoparser2 import DemoParser


BASE_DIR = Path(__file__).resolve().parent.parent
DEMO_PATH = BASE_DIR / "data" / "demos" / "test.dem"


def main():
    parser = DemoParser(str(DEMO_PATH))

    print("=" * 70)
    print("AVAILABLE GAME EVENTS")
    print("=" * 70)

    events = parser.list_game_events()

    interesting_words = [
        "round",
        "player",
        "bomb",
        "grenade",
        "flash",
        "smoke",
        "inferno",
        "weapon",
        "item",
    ]

    interesting_events = []

    for event in events:
        event_name = str(event)

        if any(
            word in event_name.lower()
            for word in interesting_words
        ):
            interesting_events.append(event_name)

    for event in sorted(interesting_events):
        print(event)

    print()
    print("=" * 70)
    print("PLAYER HUD DATA")
    print("=" * 70)

    ticks = parser.parse_ticks(
        [
            "player_name",
            "player_steamid",
            "team_num",

            "health",
            "armor_value",

            "has_helmet",
            "has_defuser",

            "inventory",

            "active_weapon_name",
            "active_weapon_ammo",
            "total_ammo_left",

            "is_alive",
            "is_scoped",
            "is_defusing",

            "is_bomb_planted",
            "round_in_progress",

            "total_rounds_played",
        ]
    )

    print()
    print("Columns:")
    print(ticks.columns.tolist())

    print()
    print("Sample player state:")

    useful = ticks[
        ticks["team_num"].isin([2, 3])
    ].copy()

    print(
        useful.head(20).to_string()
    )

    print()
    print("=" * 70)
    print("GRENADE DATA")
    print("=" * 70)

    try:
        grenades = parser.parse_grenades()

        print()
        print("Columns:")
        print(grenades.columns.tolist())

        print()
        print("First grenades:")
        print(
            grenades.head(20).to_string()
        )

    except Exception as error:
        print(
            "parse_grenades error:",
            error,
        )

    print()
    print("=" * 70)
    print("IMPORTANT EVENTS")
    print("=" * 70)

    event_names = set(
        str(event)
        for event in events
    )

    wanted_events = [
        "player_death",
        "player_hurt",

        "bomb_planted",
        "bomb_defused",
        "bomb_exploded",
        "bomb_dropped",
        "bomb_pickup",

        "weapon_fire",

        "round_end",
    ]

    for event_name in wanted_events:

        if event_name not in event_names:
            print()
            print(
                f"{event_name}: NOT AVAILABLE"
            )
            continue

        print()
        print("-" * 70)
        print(event_name)
        print("-" * 70)

        try:
            data = parser.parse_event(
                event_name
            )

            print("Columns:")
            print(
                data.columns.tolist()
            )

            print()

            print(
                data.head(10).to_string()
            )

        except Exception as error:
            print(
                f"ERROR: {error}"
            )


if __name__ == "__main__":
    main()