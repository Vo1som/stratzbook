from pathlib import Path

from demoparser2 import DemoParser


BASE_DIR = Path(__file__).resolve().parent.parent
DEMO_PATH = BASE_DIR / "data" / "demos" / "test.dem"


def main():
    parser = DemoParser(str(DEMO_PATH))

    header = parser.parse_header()

    print("=== DEMO HEADER ===")

    for key, value in header.items():
        print(f"{key}: {value}")

    print()
    print("MAP:")
    print(header.get("map_name"))


if __name__ == "__main__":
    main()