from pathlib import Path
import json

from demoparser2 import DemoParser


BASE_DIR = Path(__file__).resolve().parent.parent

DEMO_PATH = BASE_DIR / "data" / "demos" / "test.dem"
OUTPUT_DIR = BASE_DIR / "data" / "parsed"

ROUND_NUMBER = 1

TICK_RATE = 64
FRAME_STEP = 4

# 64 tick / 4 = 16 кадров в секунду
REPLAY_FPS = TICK_RATE // FRAME_STEP


def main():
    print("=== StratzbookCS Round Exporter ===")
    print()

    OUTPUT_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    parser = DemoParser(str(DEMO_PATH))

    # --------------------------------------------------
    # 1. HEADER
    # --------------------------------------------------

    header = parser.parse_header()

    map_name = header.get(
        "map_name",
        "unknown",
    )

    print(f"Map: {map_name}")
    print()

    # --------------------------------------------------
    # 2. ROUND STARTS
    # --------------------------------------------------

    print("Reading round_start events...")

    rounds = parser.parse_event(
        "round_start",
        other=[
            "total_rounds_played",
            "is_warmup_period",
            "game_time",
        ],
    )

    rounds = rounds[
        rounds["is_warmup_period"] == False
    ].copy()

    rounds = rounds.sort_values("tick")

    # В начале demo могут быть служебные round_start.
    # Для каждого total_rounds_played оставляем последний.
    rounds = rounds.drop_duplicates(
        subset=["total_rounds_played"],
        keep="last",
    )

    rounds = rounds.sort_values(
        "tick"
    ).reset_index(drop=True)

    print()
    print("Detected match rounds:")

    for _, row in rounds.iterrows():
        number = (
            int(row["total_rounds_played"])
            + 1
        )

        print(
            f"Round {number}: "
            f"start tick {int(row['tick'])}"
        )

    # --------------------------------------------------
    # 3. НАХОДИМ ГРАНИЦЫ НУЖНОГО РАУНДА
    # --------------------------------------------------

    target_total_rounds = ROUND_NUMBER - 1

    current_round = rounds[
        rounds["total_rounds_played"]
        == target_total_rounds
    ]

    if current_round.empty:
        print(
            f"ERROR: Round "
            f"{ROUND_NUMBER} not found."
        )
        return

    round_start_tick = int(
        current_round.iloc[0]["tick"]
    )

    next_rounds = rounds[
        rounds["tick"] > round_start_tick
    ]

    if next_rounds.empty:
        next_round_start_tick = None
    else:
        next_round_start_tick = int(
            next_rounds.iloc[0]["tick"]
        )

    print()
    print(
        f"Round start tick: "
        f"{round_start_tick}"
    )

    print(
        f"Next round tick:  "
        f"{next_round_start_tick}"
    )

    # --------------------------------------------------
    # 4. FREEZE END
    # --------------------------------------------------

    print()
    print("Reading round_freeze_end events...")

    freeze_ends = parser.parse_event(
        "round_freeze_end"
    )

    # Не доверяем здесь номеру раунда.
    # Берём freeze_end, который физически находится
    # между start текущего и start следующего раунда.

    freeze_mask = (
        freeze_ends["tick"]
        >= round_start_tick
    )

    if next_round_start_tick is not None:
        freeze_mask &= (
            freeze_ends["tick"]
            < next_round_start_tick
        )

    current_freeze_ends = (
        freeze_ends[freeze_mask]
        .sort_values("tick")
    )

    if current_freeze_ends.empty:
        print(
            "WARNING: round_freeze_end "
            "not found."
        )

        print(
            "Using round_start as "
            "playback start."
        )

        playback_start_tick = (
            round_start_tick
        )

    else:
        playback_start_tick = int(
            current_freeze_ends.iloc[-1][
                "tick"
            ]
        )

    print(
        f"Playback start:   "
        f"{playback_start_tick}"
    )

    print(
        "Removed before playback: "
        f"{(
            playback_start_tick
            - round_start_tick
        ) / TICK_RATE:.2f} sec"
    )

    # --------------------------------------------------
    # 5. ROUND END
    # --------------------------------------------------

    print()
    print("Reading round_end events...")

    round_ends = parser.parse_event(
        "round_end"
    )

    end_mask = (
        round_ends["tick"]
        >= playback_start_tick
    )

    if next_round_start_tick is not None:
        end_mask &= (
            round_ends["tick"]
            < next_round_start_tick
        )

    current_round_ends = (
        round_ends[end_mask]
        .sort_values("tick")
    )

    if current_round_ends.empty:
        print(
            "WARNING: round_end "
            "not found."
        )

        playback_end_tick = (
            next_round_start_tick
        )

    else:
        playback_end_tick = int(
            current_round_ends.iloc[0][
                "tick"
            ]
        )

    print(
        f"Playback end:     "
        f"{playback_end_tick}"
    )

    # --------------------------------------------------
    # 6. PLAYER TICKS
    # --------------------------------------------------

    print()
    print("Parsing player positions...")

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

    mask = (
        (
            ticks["total_rounds_played"]
            == target_total_rounds
        )
        & (
            ticks["tick"]
            >= playback_start_tick
        )
    )

    if playback_end_tick is not None:
        mask &= (
            ticks["tick"]
            <= playback_end_tick
        )

    round_ticks = ticks[
        mask
    ].copy()

    # Только T и CT
    round_ticks = round_ticks[
        round_ticks["team_num"].isin(
            [2, 3]
        )
    ]

    print(
        f"Raw player rows: "
        f"{len(round_ticks)}"
    )

    # --------------------------------------------------
    # 7. DOWNSAMPLING
    # --------------------------------------------------

    unique_ticks = sorted(
        round_ticks[
            "tick"
        ].unique().tolist()
    )

    sampled_ticks = (
        unique_ticks[::FRAME_STEP]
    )

    round_ticks = round_ticks[
        round_ticks["tick"].isin(
            sampled_ticks
        )
    ]

    print(
        f"Original ticks: "
        f"{len(unique_ticks)}"
    )

    print(
        f"Replay frames:  "
        f"{len(sampled_ticks)}"
    )

    # --------------------------------------------------
    # 8. FRAMES
    # --------------------------------------------------

    frames = []

    for tick, group in (
        round_ticks.groupby("tick")
    ):
        players = []

        for _, player in group.iterrows():
            name = player["player_name"]

            if name is None:
                continue

            players.append(
                {
                    "name": str(name),

                    "steam_id": str(
                        int(
                            player[
                                "player_steamid"
                            ]
                        )
                    ),

                    "team": int(
                        player["team_num"]
                    ),

                    "x": float(
                        player["X"]
                    ),

                    "y": float(
                        player["Y"]
                    ),

                    "z": float(
                        player["Z"]
                    ),

                    "yaw": float(
                        player["yaw"]
                    ),

                    "health": int(
                        player["health"]
                    ),

                    "alive": bool(
                        player["is_alive"]
                    ),

                    "weapon": str(
                        player[
                            "active_weapon_name"
                        ]
                    ),
                }
            )

        elapsed_time = (
            int(tick)
            - playback_start_tick
        ) / TICK_RATE

        frames.append(
            {
                "tick": int(tick),

                "time": round(
                    elapsed_time,
                    3,
                ),

                "players": players,
            }
        )

    # --------------------------------------------------
    # 9. OUTPUT
    # --------------------------------------------------

    duration = 0

    if frames:
        duration = frames[-1]["time"]

    output = {
        "map": map_name,

        "round": ROUND_NUMBER,

        "round_start_tick":
            round_start_tick,

        "playback_start_tick":
            playback_start_tick,

        "playback_end_tick":
            playback_end_tick,

        "tick_rate":
            TICK_RATE,

        "replay_fps":
            REPLAY_FPS,

        "duration":
            duration,

        "frame_count":
            len(frames),

        "frames":
            frames,
    }

    output_path = (
        OUTPUT_DIR
        / f"round_{ROUND_NUMBER}.json"
    )

    print()
    print("Writing JSON...")

    with open(
        output_path,
        "w",
        encoding="utf-8",
    ) as file:
        json.dump(
            output,
            file,
            ensure_ascii=False,
            indent=2,
        )

    print()
    print("SUCCESS")
    print()

    print(
        f"Round start:    "
        f"{round_start_tick}"
    )

    print(
        f"Playback start: "
        f"{playback_start_tick}"
    )

    print(
        f"Playback end:   "
        f"{playback_end_tick}"
    )

    print(
        f"Duration:       "
        f"{duration:.2f} sec"
    )

    print(
        f"Frames:         "
        f"{len(frames)}"
    )

    print()
    print(
        f"Saved to: "
        f"{output_path}"
    )


if __name__ == "__main__":
    main()