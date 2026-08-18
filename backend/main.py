from pathlib import Path
import re

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse


BASE_DIR = Path(__file__).resolve().parent.parent
PARSED_DIR = BASE_DIR / "data" / "parsed"

CURRENT_ROUND_DATA_VERSION = 3


app = FastAPI(
    title="StratzbookCS API",
    version="0.2.0",
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def root():
    return {
        "name": "StratzbookCS",
        "version": "0.2.0",
        "status": "running",
        "round_data_version":
            CURRENT_ROUND_DATA_VERSION,
    }


@app.get("/health")
def health():
    return {
        "status": "ok",
    }


def extract_round_number(
    file_path: Path,
):
    """
    Supports both:
      round_1.json
      round_1_v3.json
    """

    match = re.fullmatch(
        r"round_(\d+)(?:_v\d+)?",
        file_path.stem,
    )

    if match is None:
        return None

    return int(match.group(1))


@app.get("/api/rounds")
def get_rounds():
    rounds = set()

    for file_path in PARSED_DIR.glob(
        "round_*.json"
    ):
        round_number = (
            extract_round_number(
                file_path
            )
        )

        if round_number is not None:
            rounds.add(round_number)

    return {
        "rounds": sorted(rounds),
    }


@app.get("/api/rounds/{round_number}")
def get_round(
    round_number: int,
):
    """
    During the v3 migration we prefer
    round_N_v3.json.

    If it does not exist yet, the API falls
    back to the legacy round_N.json file.
    """

    v3_path = (
        PARSED_DIR
        / (
            f"round_{round_number}"
            f"_v{CURRENT_ROUND_DATA_VERSION}.json"
        )
    )

    legacy_path = (
        PARSED_DIR
        / f"round_{round_number}.json"
    )

    if v3_path.exists():
        file_path = v3_path

    elif legacy_path.exists():
        file_path = legacy_path

    else:
        raise HTTPException(
            status_code=404,
            detail=(
                f"Round {round_number} "
                "not found"
            ),
        )

    return FileResponse(
        file_path,
        media_type="application/json",
    )
