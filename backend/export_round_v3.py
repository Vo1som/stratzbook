from pathlib import Path
from statistics import median
from copy import deepcopy
import json

import pandas as pd
from demoparser2 import DemoParser


BASE_DIR = Path(__file__).resolve().parent.parent

DEMO_PATH = BASE_DIR / "data" / "demos" / "test.dem"
OUTPUT_DIR = BASE_DIR / "data" / "parsed"

ROUND_NUMBER = 1

SOURCE_TICK_RATE = 64
REPLAY_FPS = 32

if SOURCE_TICK_RATE % REPLAY_FPS != 0:
    raise ValueError(
        "SOURCE_TICK_RATE must be divisible "
        "by REPLAY_FPS for this exporter."
    )

FRAME_STEP = (
    SOURCE_TICK_RATE // REPLAY_FPS
)

# Если demo не содержит round_officially_ended,
# post-round заканчиваем непосредственно перед
# следующим round_start. Для последнего раунда
# используем fallback.
POST_ROUND_FALLBACK_SECONDS = 7.0

# Пока это fallback для competitive.
# Позже вынесем настройки матча отдельно.
ROUND_CLOCK_SECONDS = 115


UTILITY_NAMES = {
    "Smoke Grenade",
    "Flashbang",
    "High Explosive Grenade",
    "HE Grenade",
    "Molotov",
    "Molotov Grenade",
    "Incendiary Grenade",
    "Decoy Grenade",
}


def safe_parse_event(parser, event_name):
    try:
        return parser.parse_event(event_name)
    except Exception as exc:
        print(
            f"[WARN] event {event_name!r} "
            f"could not be parsed: {exc}"
        )
        return None


def safe_int(value):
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


def safe_float(value):
    if value is None:
        return None

    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass

    try:
        return float(value)
    except (TypeError, ValueError):
        return None

def safe_string(value):
    if value is None:
        return None

    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass

    text = str(value).strip()

    if not text:
        return None

    if text.lower() in {
        "nan",
        "none",
        "null",
    }:
        return None

    return text

def normalize_inventory(value):
    if value is None:
        return []

    if isinstance(value, list):
        return [
            str(item)
            for item in value
            if item is not None
        ]

    if hasattr(value, "tolist"):
        result = value.tolist()

        if isinstance(result, list):
            return [
                str(item)
                for item in result
                if item is not None
            ]

    return []


def events_between(dataframe, start_tick, end_tick):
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


def first_event_tick(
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


def event_time(tick, playback_start_tick):
    return round(
        (
            int(tick)
            - playback_start_tick
        )
        / SOURCE_TICK_RATE,
        3,
    )


def infer_bomb_timer(
    bomb_planted,
    bomb_exploded,
):
    """
    Определяем bomb timer непосредственно
    по этой demo:

    bomb_planted -> bomb_exploded.

    Если в demo нет ни одного взрыва,
    возвращаем None.
    """

    if (
        bomb_planted is None
        or bomb_exploded is None
        or bomb_planted.empty
        or bomb_exploded.empty
    ):
        return None

    plant_ticks = sorted(
        int(tick)
        for tick
        in bomb_planted["tick"].tolist()
    )

    durations = []

    for explosion_tick in (
        bomb_exploded["tick"].tolist()
    ):
        explosion_tick = int(
            explosion_tick
        )

        previous_plants = [
            tick
            for tick in plant_ticks
            if tick < explosion_tick
        ]

        if not previous_plants:
            continue

        plant_tick = max(
            previous_plants
        )

        duration = (
            explosion_tick
            - plant_tick
        ) / SOURCE_TICK_RATE

        # Защита от случайного сопоставления
        # plant из другого раунда.
        if 20 <= duration <= 60:
            durations.append(
                duration
            )

    if not durations:
        return None

    return round(
        median(durations),
        3,
    )


def serialize_basic_event(
    event_type,
    row,
    playback_start_tick,
):
    tick = int(row["tick"])

    event = {
        "type": event_type,
        "tick": tick,
        "time": event_time(
            tick,
            playback_start_tick,
        ),
    }

    optional_fields = [
        "user_name",
        "user_steamid",
        "attacker_name",
        "attacker_steamid",
        "assister_name",
        "assister_steamid",
        "weapon",
        "headshot",
        "thrusmoke",
        "noscope",
        "site",
        "winner",
        "reason",
        "round",
        "x",
        "y",
        "z",
    ]

    for field in optional_fields:
        if field not in row.index:
            continue

        value = row[field]

        try:
            missing = pd.isna(value)
        except (TypeError, ValueError):
            missing = False

        if missing:
            continue

        if field.endswith(
            "_steamid"
        ):
            value = str(
                int(value)
            )

        elif field in {
            "site",
            "round",
        }:
            value = int(value)

        elif field in {
            "x",
            "y",
            "z",
        }:
            value = float(value)

        elif field in {
            "headshot",
            "thrusmoke",
            "noscope",
        }:
            value = bool(value)

        else:
            value = str(value)

        event[field] = value

    return event


def normalize_grenade_type(
    grenade_type,
):
    mapping = {
        "CSmokeGrenade": "smoke",
        "CHEGrenade": "he",
        "CFlashbang": "flash",
        "CMolotovGrenade": "molotov",
        "CIncendiaryGrenade":
            "incendiary",
        "CDecoyGrenade": "decoy",
    }

    return mapping.get(
        str(grenade_type),
        str(grenade_type),
    )

def clamp01(value):
    return max(
        0.0,
        min(1.0, float(value)),
    )


def latest_event_tick(
    dataframe,
    start_tick,
    current_tick,
):
    data = events_between(
        dataframe,
        start_tick,
        current_tick,
    )

    if data is None or data.empty:
        return None

    return int(
        data.iloc[-1]["tick"]
    )

STATE_PROPS = [
    "is_freeze_period",
    "is_terrorist_timeout",
    "is_ct_timeout",
    "is_technical_timeout",
    "is_waiting_for_resume",
    "round_win_status",
    "round_win_reason",
    "total_rounds_played",
]


def bool_value(value):
    if value is None:
        return False

    try:
        if pd.isna(value):
            return False
    except (TypeError, ValueError):
        pass

    return bool(value)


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


def infer_normal_freeze_start(
    timeline,
    live_start_tick,
):
    if timeline.empty:
        return None

    candidates = timeline[
        (timeline["tick"] <= live_start_tick)
        & timeline["valid_freeze"]
    ]

    if candidates.empty:
        return None

    # Ищем начало последнего непрерывного normal-freeze
    # блока непосредственно перед live.
    valid_ticks = (
        candidates["tick"]
        .astype(int)
        .tolist()
    )

    last_tick = valid_ticks[-1]
    start_tick = last_tick

    for tick in reversed(valid_ticks[:-1]):
        if tick == start_tick - 1:
            start_tick = tick
        else:
            break

    return int(start_tick)


def infer_win_state_tick(
    timeline,
    live_start_tick,
):
    if timeline.empty:
        return None

    after_live = timeline[
        timeline["tick"] >= live_start_tick
    ]

    if after_live.empty:
        return None

    win_rows = after_live[
        after_live["round_win_status"].map(
            lambda value:
                safe_int(value)
                not in (None, 0)
        )
    ]

    if win_rows.empty:
        return None

    return int(
        win_rows.iloc[0]["tick"]
    )


def get_round_end_info(
    round_end_events,
    result_tick,
):
    if (
        round_end_events is None
        or round_end_events.empty
        or result_tick is None
    ):
        return {
            "winner": None,
            "end_reason": None,
        }

    rows = round_end_events[
        round_end_events["tick"]
        == result_tick
    ]

    if rows.empty:
        rows = round_end_events[
            round_end_events["tick"]
            >= result_tick
        ].head(1)

    if rows.empty:
        return {
            "winner": None,
            "end_reason": None,
        }

    row = rows.iloc[0]

    winner = (
        safe_string(row["winner"])
        if "winner" in row.index
        else None
    )

    end_reason = (
        safe_string(row["reason"])
        if "reason" in row.index
        else None
    )

    return {
        "winner": winner,
        "end_reason": end_reason,
    }


def main():
    print(
        "=== StratzbookCS Round Exporter v3 ==="
    )
    print()

    OUTPUT_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    parser = DemoParser(
        str(DEMO_PATH)
    )

    # ------------------------------------------
    # HEADER
    # ------------------------------------------

    header = parser.parse_header()

    map_name = header.get(
        "map_name",
        "unknown",
    )

    print(f"Map: {map_name}")

    # ------------------------------------------
    # ROUND START
    # ------------------------------------------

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

    rounds = rounds.sort_values(
        "tick"
    )

    rounds = rounds.drop_duplicates(
        subset=[
            "total_rounds_played"
        ],
        keep="last",
    )

    rounds = (
        rounds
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
        print(
            f"ERROR: Round "
            f"{ROUND_NUMBER} not found."
        )
        return

    round_start_tick = int(
        current_round.iloc[0][
            "tick"
        ]
    )

    next_rounds = rounds[
        rounds["tick"]
        > round_start_tick
    ]

    if next_rounds.empty:
        next_round_start_tick = None
        search_end_tick = 10**12
    else:
        next_round_start_tick = int(
            next_rounds.iloc[0][
                "tick"
            ]
        )

        search_end_tick = (
            next_round_start_tick - 1
        )

    # ------------------------------------------
    # EVENTS
    # ------------------------------------------

    freeze_ends = safe_parse_event(
        parser,
        "round_freeze_end",
    )

    round_ends = safe_parse_event(
        parser,
        "round_end",
    )

    official_ends = safe_parse_event(
        parser,
        "round_officially_ended",
    )

    player_deaths = safe_parse_event(
        parser,
        "player_death",
    )

    bomb_beginplant = safe_parse_event(
        parser,
        "bomb_beginplant",
    )

    bomb_planted = safe_parse_event(
        parser,
        "bomb_planted",
    )

    bomb_begindefuse = safe_parse_event(
        parser,
        "bomb_begindefuse",
    )

    bomb_defused = safe_parse_event(
        parser,
        "bomb_defused",
    )

    bomb_exploded = safe_parse_event(
        parser,
        "bomb_exploded",
    )

    bomb_dropped = safe_parse_event(
        parser,
        "bomb_dropped",
    )

    bomb_pickup = safe_parse_event(
        parser,
        "bomb_pickup",
    )

    # ------------------------------------------
    # ROUND MODEL V3
    # ------------------------------------------

    live_start_tick = (
        first_event_tick(
            freeze_ends,
            round_start_tick,
            search_end_tick,
        )
    )

    if live_start_tick is None:
        live_start_tick = (
            round_start_tick
        )

    print()
    print(
        "Parsing round-state timeline..."
    )

    state_ticks = parser.parse_ticks(
        STATE_PROPS
    )

    state_timeline = (
        normalize_state_timeline(
            state_ticks,
            round_start_tick,
            search_end_tick,
        )
    )

    playback_start_tick = (
        infer_normal_freeze_start(
            state_timeline,
            live_start_tick,
        )
    )

    if playback_start_tick is None:
        playback_start_tick = (
            live_start_tick
        )

    round_end_tick = first_event_tick(
        round_ends,
        live_start_tick,
        search_end_tick,
    )

    defuse_tick = first_event_tick(
        bomb_defused,
        live_start_tick,
        search_end_tick,
    )

    explode_tick = first_event_tick(
        bomb_exploded,
        live_start_tick,
        search_end_tick,
    )

    win_state_tick = (
        infer_win_state_tick(
            state_timeline,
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

    if result_tick is None:
        print(
            "ERROR: Could not determine "
            "round result tick."
        )
        return

    official_end_tick = (
        first_event_tick(
            official_ends,
            result_tick,
            search_end_tick,
        )
    )

    if (
        official_end_tick is not None
        and official_end_tick > result_tick
    ):
        playback_end_tick = (
            official_end_tick
        )

    elif next_round_start_tick is not None:
        # Для этой demo round_officially_ended отсутствует.
        # Поэтому post-round идёт до момента перед
        # следующим round_start.
        playback_end_tick = (
            next_round_start_tick - 1
        )

    else:
        playback_end_tick = int(
            result_tick
            + POST_ROUND_FALLBACK_SECONDS
            * SOURCE_TICK_RATE
        )

    round_end_info = (
        get_round_end_info(
            events_between(
                round_ends,
                live_start_tick,
                search_end_tick,
            ),
            result_tick,
        )
    )

    winner = round_end_info["winner"]
    end_reason = (
        round_end_info["end_reason"]
    )

    print()
    print(
        f"Round start:     "
        f"{round_start_tick}"
    )

    print(
        f"Playback start:  "
        f"{playback_start_tick}"
    )

    print(
        f"Live start:      "
        f"{live_start_tick}"
    )

    print(
        f"Result tick:     "
        f"{result_tick}"
    )

    print(
        f"Playback end:    "
        f"{playback_end_tick}"
    )

    print(
        f"Freeze duration: "
        f"{(live_start_tick - playback_start_tick) / SOURCE_TICK_RATE:.3f}s"
    )

    print(
        f"Post-round:      "
        f"{(playback_end_tick - result_tick) / SOURCE_TICK_RATE:.3f}s"
    )

        # ------------------------------------------
    # BOMB DATA
    # ------------------------------------------

    plant_tick = first_event_tick(
        bomb_planted,
        playback_start_tick,
        playback_end_tick,
    )

    plant_begin_tick = first_event_tick(
        bomb_beginplant,
        playback_start_tick,
        plant_tick
        if plant_tick is not None
        else playback_end_tick,
    )

    plant_duration_ticks = None

    if (
        plant_begin_tick is not None
        and plant_tick is not None
        and plant_tick > plant_begin_tick
    ):
        plant_duration_ticks = (
            plant_tick
            - plant_begin_tick
        )

    plant_player_name = None
    plant_site = None

    planted_events = events_between(
        bomb_planted,
        playback_start_tick,
        playback_end_tick,
    )

    if (
        planted_events is not None
        and not planted_events.empty
    ):
        planted_row = (
            planted_events.iloc[0]
        )

        if (
            "user_name"
            in planted_row.index
        ):
            plant_player_name = str(
                planted_row[
                    "user_name"
                ]
            )

        if (
            "site"
            in planted_row.index
            and not pd.isna(
                planted_row["site"]
            )
        ):
            plant_site = int(
                planted_row["site"]
            )

    bomb_timer_seconds = (
        infer_bomb_timer(
            bomb_planted,
            bomb_exploded,
        )
    )

    print(
        f"Bomb timer inferred: "
        f"{bomb_timer_seconds}"
    )


    # ------------------------------------------
    # PLAYER DATA
    # ------------------------------------------

    print()
    print(
        "Parsing player states..."
    )

    ticks = parser.parse_ticks(
        [
            "X",
            "Y",
            "Z",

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

            "yaw",

            "total_rounds_played",
        ]
    )

    # В v3 НЕ фильтруем player states через
    # total_rounds_played: сразу после result_tick
    # счётчик уже увеличивается, хотя post-round ещё
    # должен отображать реальное движение игроков.
    mask = (
        (
            ticks["tick"]
            >= playback_start_tick
        )
        &
        (
            ticks["tick"]
            <= playback_end_tick
        )
    )

    round_ticks = ticks[
        mask
    ].copy()

    round_ticks = round_ticks[
        round_ticks[
            "team_num"
        ].isin([2, 3])
    ]

    # ------------------------------------------
    # SAMPLE TICKS
    # ------------------------------------------

    unique_ticks = sorted(
        int(tick)
        for tick
        in round_ticks[
            "tick"
        ].unique().tolist()
    )

    sampled_ticks = (
        unique_ticks[::FRAME_STEP]
    )

    # Последний реальный tick игрока
    # всегда сохраняем.
    if unique_ticks:
        final_tick = unique_ticks[-1]

        if final_tick not in sampled_ticks:
            sampled_ticks.append(
                final_tick
            )

    sampled_tick_set = set(
        sampled_ticks
    )

    round_ticks = round_ticks[
        round_ticks[
            "tick"
        ].isin(
            sampled_tick_set
        )
    ]

    print(
        f"Replay frames: "
        f"{len(sampled_ticks)}"
    )

    # ------------------------------------------
    # GRENADE TRAJECTORIES
    # ------------------------------------------

    print(
        "Parsing grenades..."
    )

    try:
        grenades = (
            parser.parse_grenades()
        )
    except Exception:
        grenades = None

    grenades_by_tick = {}

    if (
        grenades is not None
        and not grenades.empty
    ):
        grenades = grenades[
            (
                grenades["tick"]
                >= playback_start_tick
            )
            &
            (
                grenades["tick"]
                <= playback_end_tick
            )
        ].copy()

        # Граната, которая просто лежит
        # в inventory, часто имеет NaN.
        grenades = grenades[
            grenades["x"].notna()
            & grenades["y"].notna()
            & grenades["z"].notna()
        ]

        grenades = grenades[
            grenades[
                "tick"
            ].isin(
                sampled_tick_set
            )
        ]

        for tick, group in (
            grenades.groupby("tick")
        ):
            current = []

            for _, grenade in (
                group.iterrows()
            ):
                current.append(
                    {
                        "type":
                            normalize_grenade_type(
                                grenade[
                                    "grenade_type"
                                ]
                            ),

                        "entity_id":
                            safe_int(
                                grenade[
                                    "grenade_entity_id"
                                ]
                            ),

                        "x":
                            safe_float(
                                grenade["x"]
                            ),

                        "y":
                            safe_float(
                                grenade["y"]
                            ),

                        "z":
                            safe_float(
                                grenade["z"]
                            ),

                        "owner":
                            str(
                                grenade[
                                    "name"
                                ]
                            ),

                        "owner_steam_id":
                            str(
                                int(
                                    grenade[
                                        "steamid"
                                    ]
                                )
                            ),
                    }
                )

            grenades_by_tick[
                int(tick)
            ] = current

    # ------------------------------------------
    # TIMELINE EVENTS
    # ------------------------------------------

    events = []

    event_sources = {
        "round_end":
            round_ends,

        "kill":
            player_deaths,

        "bomb_beginplant":
            bomb_beginplant,

        "bomb_planted":
            bomb_planted,

        "bomb_begindefuse":
            bomb_begindefuse,

        "bomb_defused":
            bomb_defused,

        "bomb_exploded":
            bomb_exploded,

        "bomb_dropped":
            bomb_dropped,

        "bomb_pickup":
            bomb_pickup,
    }

    utility_event_names = [
        "smokegrenade_detonate",
        "smokegrenade_expired",
        "flashbang_detonate",
        "hegrenade_detonate",
        "inferno_startburn",
        "inferno_expire",
    ]

    for event_type, dataframe in (
        event_sources.items()
    ):
        data = events_between(
            dataframe,
            playback_start_tick,
            playback_end_tick,
        )

        if (
            data is None
            or data.empty
        ):
            continue

        for _, row in (
            data.iterrows()
        ):
            events.append(
                serialize_basic_event(
                    event_type,
                    row,
                    playback_start_tick,
                )
            )

    for event_type in (
        utility_event_names
    ):
        dataframe = (
            safe_parse_event(
                parser,
                event_type,
            )
        )

        data = events_between(
            dataframe,
            playback_start_tick,
            playback_end_tick,
        )

        if (
            data is None
            or data.empty
        ):
            continue

        for _, row in (
            data.iterrows()
        ):
            events.append(
                serialize_basic_event(
                    event_type,
                    row,
                    playback_start_tick,
                )
            )

    events.sort(
        key=lambda event:
            event["tick"]
    )

    # ------------------------------------------
    # FRAMES
    # ------------------------------------------

    frames = []

    for tick, group in (
        round_ticks.groupby(
            "tick",
            sort=True,
        )
    ):
        tick = int(tick)

        elapsed = (
            tick
            - playback_start_tick
        ) / SOURCE_TICK_RATE

        # ----------------------------------
        # PLANT STATE
        # ----------------------------------

        plant_active = False
        plant_progress = None

        if (
            plant_begin_tick
            is not None
            and plant_tick
            is not None
            and plant_duration_ticks
            is not None
            and plant_begin_tick
            <= tick
            < plant_tick
        ):
            plant_active = True

            plant_progress = clamp01(
                (
                    tick
                    - plant_begin_tick
                )
                / plant_duration_ticks
            )

        # ----------------------------------
        # DEFUSE STATE
        # ----------------------------------

        defuse_active = False
        defuse_progress = None

        defuse_player_name = None
        defuse_has_kit = False
        defuse_duration_seconds = None
        defuse_begin_tick = None

        defusing_players = group[
            group["is_defusing"]
            == True
        ]

        if (
            plant_tick is not None
            and tick >= plant_tick
            and not defusing_players.empty
        ):
            defusing_player = (
                defusing_players.iloc[0]
            )

            defuse_active = True

            defuse_player_name = str(
                defusing_player[
                    "player_name"
                ]
            )

            defuse_has_kit = bool(
                defusing_player[
                    "has_defuser"
                ]
            )

            defuse_duration_seconds = (
                5.0
                if defuse_has_kit
                else 10.0
            )

            defuse_begin_tick = (
                latest_event_tick(
                    bomb_begindefuse,
                    plant_tick,
                    tick,
                )
            )

            if defuse_begin_tick is not None:
                defuse_progress = clamp01(
                    (
                        tick
                        - defuse_begin_tick
                    )
                    /
                    (
                        defuse_duration_seconds
                        * SOURCE_TICK_RATE
                    )
                )

        # ----------------------------------
        # ROUND PHASE V3
        # ----------------------------------

        if tick < live_start_tick:
            phase = "freeze_time"

        elif tick >= result_tick:
            phase = "post_round"

        elif (
            plant_tick is not None
            and tick >= plant_tick
        ):
            phase = "bomb_planted"

        elif plant_active:
            phase = "planting"

        else:
            phase = "live"

        # ----------------------------------
        # CLOCKS
        # ----------------------------------

        freeze_clock = None
        round_clock = None
        bomb_clock = None

        if phase == "freeze_time":
            freeze_clock = max(
                0.0,
                (
                    live_start_tick
                    - tick
                )
                / SOURCE_TICK_RATE,
            )

        elif phase in {
            "live",
            "planting",
        }:
            live_elapsed = (
                tick
                - live_start_tick
            ) / SOURCE_TICK_RATE

            round_clock = max(
                0.0,
                ROUND_CLOCK_SECONDS
                - live_elapsed,
            )

        elif (
            phase == "bomb_planted"
            and plant_tick is not None
            and bomb_timer_seconds is not None
        ):
            bomb_clock = max(
                0.0,
                bomb_timer_seconds
                - (
                    (tick - plant_tick)
                    / SOURCE_TICK_RATE
                ),
            )

        players = []

        for _, player in (
            group.iterrows()
        ):
            inventory = (
                normalize_inventory(
                    player[
                        "inventory"
                    ]
                )
            )

            utility = [
                item
                for item
                in inventory
                if item
                in UTILITY_NAMES
            ]

            has_bomb = any(
                "C4"
                in item
                for item
                in inventory
            )

            players.append(
                {
                    "name":
                        str(
                            player[
                                "player_name"
                            ]
                        ),

                    "steam_id":
                        str(
                            int(
                                player[
                                    "player_steamid"
                                ]
                            )
                        ),

                    "team":
                        int(
                            player[
                                "team_num"
                            ]
                        ),

                    "x":
                        float(
                            player["X"]
                        ),

                    "y":
                        float(
                            player["Y"]
                        ),

                    "z":
                        float(
                            player["Z"]
                        ),

                    "yaw":
                        float(
                            player["yaw"]
                        ),

                    "alive":
                        bool(
                            player[
                                "is_alive"
                            ]
                        ),

                    "health":
                        safe_int(
                            player[
                                "health"
                            ]
                        ),

                    "armor":
                        safe_int(
                            player[
                                "armor_value"
                            ]
                        ),

                    "helmet":
                        bool(
                            player[
                                "has_helmet"
                            ]
                        ),

                    "defuser":
                        bool(
                            player[
                                "has_defuser"
                            ]
                        ),

                    "scoped":
                        bool(
                            player[
                                "is_scoped"
                            ]
                        ),

                    "defusing":
                        bool(
                            player[
                                "is_defusing"
                            ]
                        ),

                    "has_bomb":
                        has_bomb,

                    "inventory":
                        inventory,

                    "utility":
                        utility,

                    "weapon": {
                        "name":
                            safe_string(
                                player[
                                    "active_weapon_name"
                                ]
                            ),

                        "ammo":
                            safe_int(
                                player[
                                    "active_weapon_ammo"
                                ]
                            ),

                        "reserve":
                            safe_int(
                                player[
                                    "total_ammo_left"
                                ]
                            ),
                    },
                }
            )

        frames.append(
            {
                "tick":
                    tick,

                "time":
                    round(
                        elapsed,
                        3,
                    ),

                                "state": {
                    "phase":
                        phase,

                    "winner":
                        (
                            winner
                            if phase
                            == "post_round"
                            else None
                        ),

                    "end_reason":
                        (
                            end_reason
                            if phase
                            == "post_round"
                            else None
                        ),

                    "freeze_clock":
                        (
                            round(
                                freeze_clock,
                                3,
                            )
                            if freeze_clock
                            is not None
                            else None
                        ),

                    "round_clock":
                        (
                            round(
                                round_clock,
                                3,
                            )
                            if round_clock
                            is not None
                            else None
                        ),

                    "bomb_clock":
                        (
                            round(
                                bomb_clock,
                                3,
                            )
                            if bomb_clock
                            is not None
                            else None
                        ),

                    "bomb_planted":
                        (
                            plant_tick is not None
                            and tick >= plant_tick
                            and (
                                defuse_tick is None
                                or tick < defuse_tick
                            )
                            and (
                                explode_tick is None
                                or tick < explode_tick
                            )
                        ),

                    "plant": {
                        "active":
                            plant_active,

                        "progress":
                            (
                                round(
                                    plant_progress,
                                    4,
                                )
                                if plant_progress
                                is not None
                                else None
                            ),

                        "player_name":
                            (
                                plant_player_name
                                if plant_active
                                else None
                            ),

                        "site":
                            plant_site,
                    },

                    "defuse": {
                        "active":
                            defuse_active,

                        "progress":
                            (
                                round(
                                    defuse_progress,
                                    4,
                                )
                                if defuse_progress
                                is not None
                                else None
                            ),

                        "player_name":
                            (
                                defuse_player_name
                                if defuse_active
                                else None
                            ),

                        "has_kit":
                            (
                                defuse_has_kit
                                if defuse_active
                                else False
                            ),

                        "duration":
                            (
                                defuse_duration_seconds
                                if defuse_active
                                else None
                            ),
                    },
                },

                "players":
                    players,

                "grenades":
                    grenades_by_tick.get(
                        tick,
                        [],
                    ),
            }
        )

        # ------------------------------------------
    # FINAL ROUND FRAME V3
    # ------------------------------------------

    # sampled_ticks уже включает последний реальный
    # tick игрока. Если parser не вернул ровно
    # playback_end_tick, добавляем snapshot последнего
    # состояния, но phase оставляем post_round.
    if frames and (
        frames[-1]["tick"]
        < playback_end_tick
    ):
        final_frame = deepcopy(
            frames[-1]
        )

        final_frame["tick"] = (
            playback_end_tick
        )

        final_frame["time"] = round(
            (
                playback_end_tick
                - playback_start_tick
            )
            / SOURCE_TICK_RATE,
            3,
        )

        final_frame["state"][
            "phase"
        ] = "post_round"

        final_frame["state"][
            "winner"
        ] = winner

        final_frame["state"][
            "end_reason"
        ] = end_reason

        final_frame["state"][
            "freeze_clock"
        ] = None

        final_frame["state"][
            "round_clock"
        ] = None

        final_frame["state"][
            "bomb_clock"
        ] = None

        frames.append(
            final_frame
        )

    # ------------------------------------------
    # OUTPUT
    # ------------------------------------------

    output = {
        "version": 3,

        "map":
            map_name,

        "round":
            ROUND_NUMBER,

        "source_tick_rate":
            SOURCE_TICK_RATE,

        # Временно оставляем alias для текущего frontend.
        "tick_rate":
            SOURCE_TICK_RATE,

        "replay_fps":
            REPLAY_FPS,

        "round_start_tick":
            round_start_tick,

        "playback_start_tick":
            playback_start_tick,

        "live_start_tick":
            live_start_tick,

        "result_tick":
            result_tick,

        "playback_end_tick":
            playback_end_tick,

        "winner":
            winner,

        "end_reason":
            end_reason,

        "bomb_timer_seconds":
            bomb_timer_seconds,

        "duration":
            (
                frames[-1]["time"]
                if frames
                else 0
            ),

        "frame_count":
            len(frames),

        "events":
            events,

        "frames":
            frames,
    }

    output_path = (
        OUTPUT_DIR
        / f"round_{ROUND_NUMBER}_v3.json"
    )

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
    print(
        f"Frames: "
        f"{len(frames)}"
    )

    print(
        f"Events: "
        f"{len(events)}"
    )

    print(
        f"Duration: "
        f"{output['duration']:.2f}"
    )

    print(
        f"Saved to: "
        f"{output_path}"
    )

    if frames:
        print()
        print(
            "Phase transitions:"
        )

        previous_phase = None

        for frame in frames:
            phase = frame["state"][
                "phase"
            ]

            if phase != previous_phase:
                print(
                    f"  {phase:<14} "
                    f"tick={frame['tick']} "
                    f"time={frame['time']:.3f}s"
                )
                previous_phase = phase

        print()
        print(
            "First frame state:"
        )

        print(
            json.dumps(
                frames[0][
                    "state"
                ],
                indent=2,
            )
        )

        print()
        print(
            "Last frame state:"
        )

        print(
            json.dumps(
                frames[-1][
                    "state"
                ],
                indent=2,
            )
        )


if __name__ == "__main__":
    main()