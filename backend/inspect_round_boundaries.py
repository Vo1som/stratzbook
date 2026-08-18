from pathlib import Path

import pandas as pd
from demoparser2 import DemoParser


BASE_DIR = Path(__file__).resolve().parent.parent
DEMO_PATH = BASE_DIR / "data" / "demos" / "test.dem"

ROUND_NUMBER = 1

# Пока только для удобного вывода секунд в диагностике.
# На следующем шаге source_tick_rate вынесем отдельно
# и перестанем считать это частью replay_fps.
DISPLAY_TICK_RATE = 64

POST_ROUND_FALLBACK_SECONDS = 7.0


STATE_PROPS = [
    "is_freeze_period",
    "is_terrorist_timeout",
    "is_ct_timeout",
    "is_technical_timeout",
    "is_waiting_for_resume",
    "round_in_progress",
    "round_win_status",
    "round_win_reason",
    "total_rounds_played",
]


def safe_parse_event(parser, event_name, **kwargs):
    try:
        return parser.parse_event(
            event_name,
            **kwargs,
        )
    except Exception as exc:
        print(
            f"[WARN] event {event_name!r} "
            f"could not be parsed: {exc}"
        )
        return None


def events_between(
    dataframe,
    start_tick,
    end_tick,
):
    if dataframe is None:
        return None

    if dataframe.empty:
        return dataframe

    if "tick" not in dataframe.columns:
        return dataframe.iloc[0:0]

    return (
        dataframe[
            (dataframe["tick"] >= start_tick)
            & (dataframe["tick"] <= end_tick)
        ]
        .sort_values("tick")
        .copy()
    )


def first_tick(
    dataframe,
    start_tick,
    end_tick,
):
    data = events_between(
        dataframe,
        start_tick,
        end_tick,
    )

    if data is None or data.empty:
        return None

    return int(data.iloc[0]["tick"])


def bool_value(value):
    if value is None:
        return False

    try:
        if pd.isna(value):
            return False
    except (TypeError, ValueError):
        pass

    return bool(value)


def int_or_none(value):
    if value is None:
        return None

    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass

    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def tick_delta_text(start_tick, end_tick):
    if (
        start_tick is None
        or end_tick is None
    ):
        return "n/a"

    ticks = end_tick - start_tick

    seconds = (
        ticks / DISPLAY_TICK_RATE
    )

    return (
        f"{ticks} ticks "
        f"(~{seconds:.3f}s @ "
        f"{DISPLAY_TICK_RATE} tick)"
    )


def normalize_state_timeline(
    ticks,
    start_tick,
    end_tick,
):
    if ticks.empty:
        return ticks

    data = ticks[
        (ticks["tick"] >= start_tick)
        & (ticks["tick"] <= end_tick)
    ].copy()

    if data.empty:
        return data

    # Game-state props повторяются для каждого игрока.
    # Для диагностики оставляем одну строку на tick.
    columns = [
        "tick",
        *[
            prop
            for prop in STATE_PROPS
            if prop in data.columns
        ],
    ]

    data = (
        data[columns]
        .sort_values("tick")
        .drop_duplicates(
            subset=["tick"],
            keep="last",
        )
        .reset_index(drop=True)
    )

    for column in [
        "is_freeze_period",
        "is_terrorist_timeout",
        "is_ct_timeout",
        "is_technical_timeout",
        "is_waiting_for_resume",
        "round_in_progress",
    ]:
        if column not in data.columns:
            data[column] = False

        data[column] = (
            data[column]
            .map(bool_value)
        )

    for column in [
        "round_win_status",
        "round_win_reason",
        "total_rounds_played",
    ]:
        if column not in data.columns:
            data[column] = None

    data["is_paused"] = (
        data["is_terrorist_timeout"]
        | data["is_ct_timeout"]
        | data["is_technical_timeout"]
        | data["is_waiting_for_resume"]
    )

    data["valid_freeze"] = (
        data["is_freeze_period"]
        & ~data["is_paused"]
    )

    return data


def collapse_state_segments(
    timeline,
):
    if timeline.empty:
        return []

    state_columns = [
        "is_freeze_period",
        "is_terrorist_timeout",
        "is_ct_timeout",
        "is_technical_timeout",
        "is_waiting_for_resume",
        "is_paused",
        "valid_freeze",
        "round_in_progress",
        "round_win_status",
        "round_win_reason",
        "total_rounds_played",
    ]

    def signature(row):
        result = []

        for column in state_columns:
            value = row[column]

            try:
                if pd.isna(value):
                    value = None
            except (TypeError, ValueError):
                pass

            result.append(value)

        return tuple(result)

    segments = []

    start_row = timeline.iloc[0]
    previous_row = start_row

    current_signature = signature(
        start_row
    )

    for index in range(
        1,
        len(timeline),
    ):
        row = timeline.iloc[index]
        row_signature = signature(row)

        if (
            row_signature
            != current_signature
        ):
            segments.append(
                {
                    "start_tick":
                        int(
                            start_row["tick"]
                        ),
                    "end_tick":
                        int(
                            previous_row["tick"]
                        ),
                    **{
                        column:
                            start_row[column]
                        for column
                        in state_columns
                    },
                }
            )

            start_row = row
            current_signature = (
                row_signature
            )

        previous_row = row

    segments.append(
        {
            "start_tick":
                int(start_row["tick"]),
            "end_tick":
                int(previous_row["tick"]),
            **{
                column:
                    start_row[column]
                for column
                in state_columns
            },
        }
    )

    return segments


def infer_normal_freeze_start(
    segments,
    live_start_tick,
):
    candidates = [
        segment
        for segment in segments
        if (
            bool(
                segment[
                    "valid_freeze"
                ]
            )
            and
            segment["start_tick"]
            <= live_start_tick
        )
    ]

    if not candidates:
        return None

    # Берём последний НЕ pause/timeout freeze-блок
    # непосредственно перед live.
    return int(
        candidates[-1]["start_tick"]
    )


def infer_win_state_tick(
    timeline,
    live_start_tick,
):
    if timeline.empty:
        return None

    after_live = timeline[
        timeline["tick"]
        >= live_start_tick
    ]

    if after_live.empty:
        return None

    # round_win_status обычно 0 пока исход
    # раунда не определён.
    win_rows = after_live[
        after_live[
            "round_win_status"
        ].map(
            lambda value:
                (
                    int_or_none(value)
                    not in (None, 0)
                )
        )
    ]

    if not win_rows.empty:
        return int(
            win_rows.iloc[0]["tick"]
        )

    return None


def print_event_summary(
    name,
    dataframe,
    start_tick,
    end_tick,
):
    data = events_between(
        dataframe,
        start_tick,
        end_tick,
    )

    print()
    print(
        f"=== EVENT: {name} ==="
    )

    if data is None:
        print("not available")
        return

    if data.empty:
        print("no events in round window")
        return

    print(
        "columns:",
        data.columns.tolist(),
    )

    print(
        data.head(10).to_string(
            index=False,
        )
    )


def main():
    print(
        "=== StratzbookCS Round Boundary "
        "Inspector ==="
    )
    print()

    parser = DemoParser(
        str(DEMO_PATH)
    )

    header = parser.parse_header()

    print(
        "Map:",
        header.get(
            "map_name",
            "unknown",
        ),
    )

    rounds = parser.parse_event(
        "round_start",
        other=[
            "total_rounds_played",
            "is_warmup_period",
        ],
    )

    rounds = rounds[
        rounds["is_warmup_period"]
        == False
    ].copy()

    rounds = (
        rounds
        .sort_values("tick")
        .drop_duplicates(
            subset=[
                "total_rounds_played"
            ],
            keep="last",
        )
        .sort_values("tick")
        .reset_index(drop=True)
    )

    target_total_rounds = (
        ROUND_NUMBER - 1
    )

    current_round = rounds[
        rounds[
            "total_rounds_played"
        ]
        == target_total_rounds
    ]

    if current_round.empty:
        raise RuntimeError(
            f"Round {ROUND_NUMBER} "
            "not found."
        )

    round_start_tick = int(
        current_round.iloc[0]["tick"]
    )

    next_rounds = rounds[
        rounds["tick"]
        > round_start_tick
    ]

    next_round_start_tick = (
        int(
            next_rounds.iloc[0][
                "tick"
            ]
        )
        if not next_rounds.empty
        else None
    )

    search_end_tick = (
        next_round_start_tick - 1
        if next_round_start_tick
        is not None
        else 10**12
    )

    freeze_end = safe_parse_event(
        parser,
        "round_freeze_end",
    )

    round_end = safe_parse_event(
        parser,
        "round_end",
    )

    official_end = safe_parse_event(
        parser,
        "round_officially_ended",
    )

    bomb_defused = safe_parse_event(
        parser,
        "bomb_defused",
    )

    bomb_exploded = safe_parse_event(
        parser,
        "bomb_exploded",
    )

    live_start_tick = first_tick(
        freeze_end,
        round_start_tick,
        search_end_tick,
    )

    if live_start_tick is None:
        live_start_tick = (
            round_start_tick
        )

    round_end_tick = first_tick(
        round_end,
        live_start_tick,
        search_end_tick,
    )

    defuse_tick = first_tick(
        bomb_defused,
        live_start_tick,
        search_end_tick,
    )

    explode_tick = first_tick(
        bomb_exploded,
        live_start_tick,
        search_end_tick,
    )

    print()
    print("=== RAW BOUNDARIES ===")
    print(
        "round_start_tick:      ",
        round_start_tick,
    )
    print(
        "live_start_tick:       ",
        live_start_tick,
    )
    print(
        "next_round_start_tick: ",
        next_round_start_tick,
    )

    print()
    print(
        "round_start -> live:",
        tick_delta_text(
            round_start_tick,
            live_start_tick,
        ),
    )

    print()
    print(
        "Parsing game-state props..."
    )

    state_ticks = parser.parse_ticks(
        STATE_PROPS
    )

    timeline = (
        normalize_state_timeline(
            state_ticks,
            round_start_tick,
            search_end_tick,
        )
    )

    segments = (
        collapse_state_segments(
            timeline
        )
    )

    normal_freeze_start_tick = (
        infer_normal_freeze_start(
            segments,
            live_start_tick,
        )
    )

    win_state_tick = (
        infer_win_state_tick(
            timeline,
            live_start_tick,
        )
    )

    result_candidates = [
        tick
        for tick in [
            round_end_tick,
            defuse_tick,
            explode_tick,
            win_state_tick,
        ]
        if tick is not None
    ]

    result_tick = (
        min(result_candidates)
        if result_candidates
        else None
    )

    official_end_tick = (
        first_tick(
            official_end,
            (
                result_tick
                if result_tick
                is not None
                else live_start_tick
            ),
            search_end_tick,
        )
    )

    if (
        result_tick is not None
        and official_end_tick
        is not None
        and official_end_tick
        > result_tick
    ):
        playback_end_tick = (
            official_end_tick
        )

    elif result_tick is not None:
        fallback_end = int(
            result_tick
            + POST_ROUND_FALLBACK_SECONDS
            * DISPLAY_TICK_RATE
        )

        if (
            next_round_start_tick
            is not None
        ):
            playback_end_tick = min(
                fallback_end,
                next_round_start_tick - 1,
            )
        else:
            playback_end_tick = (
                fallback_end
            )

    else:
        playback_end_tick = None

    print()
    print(
        "=== STATE SEGMENTS "
        "(only changes are shown) ==="
    )

    for segment in segments:
        print(
            f"{segment['start_tick']:>8}"
            f" -> "
            f"{segment['end_tick']:<8}"
            f" | freeze="
            f"{int(bool(segment['is_freeze_period']))}"
            f" paused="
            f"{int(bool(segment['is_paused']))}"
            f" T_TO="
            f"{int(bool(segment['is_terrorist_timeout']))}"
            f" CT_TO="
            f"{int(bool(segment['is_ct_timeout']))}"
            f" tech="
            f"{int(bool(segment['is_technical_timeout']))}"
            f" wait="
            f"{int(bool(segment['is_waiting_for_resume']))}"
            f" live="
            f"{int(bool(segment['round_in_progress']))}"
            f" win_status="
            f"{int_or_none(segment['round_win_status'])}"
            f" win_reason="
            f"{int_or_none(segment['round_win_reason'])}"
            f" total_rounds="
            f"{int_or_none(segment['total_rounds_played'])}"
        )

    print()
    print(
        "=== RECOMMENDED V3 BOUNDARIES ==="
    )
    print(
        "playback_start_tick:   ",
        normal_freeze_start_tick,
    )
    print(
        "live_start_tick:       ",
        live_start_tick,
    )
    print(
        "result_tick:           ",
        result_tick,
    )
    print(
        "official_end_tick:     ",
        official_end_tick,
    )
    print(
        "playback_end_tick:     ",
        playback_end_tick,
    )

    print()

    if normal_freeze_start_tick is not None:
        print(
            "freeze duration:",
            tick_delta_text(
                normal_freeze_start_tick,
                live_start_tick,
            ),
        )

    if (
        result_tick is not None
        and playback_end_tick
        is not None
    ):
        print(
            "post-round duration:",
            tick_delta_text(
                result_tick,
                playback_end_tick,
            ),
        )

    print_event_summary(
        "round_end",
        round_end,
        live_start_tick,
        search_end_tick,
    )

    print_event_summary(
        "round_officially_ended",
        official_end,
        live_start_tick,
        search_end_tick,
    )

    print_event_summary(
        "bomb_defused",
        bomb_defused,
        live_start_tick,
        search_end_tick,
    )

    print_event_summary(
        "bomb_exploded",
        bomb_exploded,
        live_start_tick,
        search_end_tick,
    )


if __name__ == "__main__":
    main()
