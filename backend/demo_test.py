from pathlib import Path

from demoparser2 import DemoParser


BASE_DIR = Path(__file__).resolve().parent.parent
DEMO_PATH = BASE_DIR / "data" / "demos" / "test.dem"


def main():
    print(f"Demo path: {DEMO_PATH}")

    if not DEMO_PATH.exists():
        print("ERROR: Demo file was not found")
        return

    print("Demo found")
    print("Creating parser...")

    parser = DemoParser(str(DEMO_PATH))

    print("Parsing player ticks...")

    ticks = parser.parse_ticks(
        [
            "X",
            "Y",
            "Z",
            "player_name",
            "player_steamid",
            "team_num",
            "health",
            "is_alive",
            "yaw",
            "active_weapon_name",
            "total_rounds_played",
        ]
    )

    print()
    print("Parsing completed")
    print(f"Rows: {len(ticks)}")

    print()
    print("Columns:")
    print(ticks.columns.tolist())

    print()
    print("First 20 rows:")
    print(ticks.head(20))


if __name__ == "__main__":
    main()