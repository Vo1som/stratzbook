from pathlib import Path

from demoparser2 import DemoParser


BASE_DIR = Path(__file__).resolve().parent.parent
DEMO_PATH = BASE_DIR / "data" / "demos" / "test.dem"


def main():
    parser = DemoParser(str(DEMO_PATH))

    print("Parsing round_start events...")

    rounds = parser.parse_event(
        "round_start",
        other=[
            "total_rounds_played",
            "is_warmup_period",
            "game_time",
            "round_start_time",
        ],
    )

    print()
    print("Columns:")
    print(rounds.columns.tolist())

    print()
    print("Round start events:")
    print(rounds.to_string())


if __name__ == "__main__":
    main()