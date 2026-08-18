function formatRoundTime(seconds) {
  if (
    seconds == null ||
    !Number.isFinite(seconds)
  ) {
    return "--:--";
  }

  const safeSeconds =
    Math.max(0, seconds);

  const minutes =
    Math.floor(
      safeSeconds / 60,
    );

  const remainingSeconds =
    Math.floor(
      safeSeconds % 60,
    );

  return (
    `${String(minutes).padStart(2, "0")}:` +
    `${String(remainingSeconds).padStart(2, "0")}`
  );
}


function getEndReasonLabel(
  reason,
) {
  const labels = {
    bomb_defused:
      "Bomb Defused",

    bomb_exploded:
      "Bomb Exploded",

    terrorists_win:
      "Terrorists Win",

    counter_terrorists_win:
      "Counter-Terrorists Win",

    target_saved:
      "Bomb Saved",

    elimination:
      "Team Eliminated",
  };

  return (
    labels[reason] ??
    reason ??
    "Round Finished"
  );
}


function getWinnerLabel(
  winner,
) {
  if (winner === "CT") {
    return "CT WIN";
  }

  if (winner === "T") {
    return "T WIN";
  }

  return "ROUND OVER";
}


function ActionProgress({
  label,
  playerName,
  progress,
  type,
  meta,
}) {
  const safeProgress =
    Math.max(
      0,
      Math.min(
        1,
        progress ?? 0,
      ),
    );

  return (
    <div className="action-progress">
      <div className="action-progress-header">
        <span>
          {label}
        </span>

        {playerName && (
          <strong>
            {playerName}
          </strong>
        )}
      </div>

      <div
        className="action-progress-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={
          Math.round(
            safeProgress * 100,
          )
        }
      >
        <div
          className={
            `action-progress-fill ${type}`
          }
          style={{
            width:
              `${safeProgress * 100}%`,
          }}
        />
      </div>

      {meta && (
        <div className="action-progress-meta">
          {meta}
        </div>
      )}
    </div>
  );
}


function RoundStateHud({
  state,
}) {
  if (!state) {
    return null;
  }


  /* =========================
     FREEZE TIME
     ========================= */

  if (
    state.phase ===
    "freeze_time"
  ) {
    return (
      <div className="round-state-hud freeze">
        <div className="hud-phase-label">
          Freeze Time
        </div>

        <div className="hud-clock">
          {formatRoundTime(
            state.freeze_clock,
          )}
        </div>
      </div>
    );
  }


  /* =========================
     LIVE
     ========================= */

  if (state.phase === "live") {
    return (
      <div className="round-state-hud live">
        <div className="hud-clock">
          {formatRoundTime(
            state.round_clock,
          )}
        </div>
      </div>
    );
  }


  /* =========================
     PLANTING
     ========================= */

  if (
    state.phase === "planting"
  ) {
    return (
      <div className="round-state-hud planting">
        <div className="hud-clock">
          {formatRoundTime(
            state.round_clock,
          )}
        </div>

        <ActionProgress
          label="Planting Bomb"
          playerName={
            state.plant?.player_name
          }
          progress={
            state.plant?.progress
          }
          type="plant"
          meta={
            state.plant?.site
              ? `Site ${state.plant.site}`
              : null
          }
        />
      </div>
    );
  }


  /* =========================
     BOMB PLANTED
     ========================= */

  if (
    state.phase ===
    "bomb_planted"
  ) {
    const defuse =
      state.defuse;

    const defuseMeta =
      defuse?.active
        ? (
          defuse.has_kit
            ? "KIT · 5 SEC"
            : "NO KIT · 10 SEC"
        )
        : null;

    return (
      <div className="round-state-hud bomb">
        <div className="bomb-header">
          <span
            className="bomb-indicator"
            aria-hidden="true"
          />

          <span>
            Bomb Planted
          </span>
        </div>

        <div className="hud-clock bomb-clock">
          {formatRoundTime(
            state.bomb_clock,
          )}
        </div>

        {defuse?.active && (
          <ActionProgress
            label="Defusing"
            playerName={
              defuse.player_name
            }
            progress={
              defuse.progress
            }
            type="defuse"
            meta={defuseMeta}
          />
        )}
      </div>
    );
  }


  /* =========================
     POST-ROUND
     ========================= */

  if (
    state.phase ===
    "post_round"
  ) {
    const winnerClass =
      state.winner === "CT"
        ? "ct"
        : state.winner === "T"
          ? "t"
          : "";

    return (
      <div className="round-state-hud post-round">
        <div
          className={
            `hud-status ${winnerClass}`
          }
        >
          {getWinnerLabel(
            state.winner,
          )}
        </div>

        <div className="hud-result">
          {getEndReasonLabel(
            state.end_reason,
          )}
        </div>
      </div>
    );
  }


  /*
    Temporary backward compatibility
    for old v2 round JSON.
  */
  if (
    state.phase ===
    "round_over"
  ) {
    return (
      <div className="round-state-hud post-round">
        <div className="hud-status">
          Round Over
        </div>

        <div className="hud-result">
          {getEndReasonLabel(
            state.end_reason,
          )}
        </div>
      </div>
    );
  }


  return null;
}


export default RoundStateHud;
