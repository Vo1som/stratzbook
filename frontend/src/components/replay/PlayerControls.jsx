function formatTime(seconds) {
  if (!Number.isFinite(seconds)) {
    return "0:00";
  }

  const safeSeconds =
    Math.max(0, seconds);

  const minutes =
    Math.floor(
      safeSeconds / 60,
    );

  const secs =
    Math.floor(
      safeSeconds % 60,
    );

  return (
    `${minutes}:` +
    `${String(secs).padStart(2, "0")}`
  );
}


function PlayerControls({
  frame,
  frameIndex,
  frameCount,
  totalDuration,
  replayFps,
  isPlaying,
  speed,
  onTogglePlayback,
  onJumpFrames,
  onTimelineChange,
  onSpeedChange,
  disabled = false,
}) {
  return (
    <div
      className={
        `player-controls ${
          disabled
            ? "is-disabled"
            : ""
        }`
      }
      aria-disabled={
        disabled
      }
    >
      <div className="controls-row">
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            onJumpFrames(-replayFps)
          }
          aria-label="Jump backward one second"
        >
          −1s
        </button>

        <button
          type="button"
          className="play-button"
          disabled={disabled}
          onClick={onTogglePlayback}
          aria-label={
            isPlaying
              ? "Pause replay"
              : "Play replay"
          }
        >
          {isPlaying
            ? "❚❚"
            : "▶"}
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            onJumpFrames(replayFps)
          }
          aria-label="Jump forward one second"
        >
          +1s
        </button>

        <div className="time-display">
          {formatTime(frame.time)}
          {" / "}
          {formatTime(totalDuration)}
        </div>

        <select
          value={speed}
          disabled={disabled}
          onChange={(event) =>
            onSpeedChange(
              Number(
                event.target.value,
              ),
            )
          }
          aria-label="Playback speed"
        >
          <option value={0.25}>
            0.25×
          </option>

          <option value={0.5}>
            0.5×
          </option>

          <option value={1}>
            1×
          </option>

          <option value={2}>
            2×
          </option>

          <option value={4}>
            4×
          </option>
        </select>
      </div>

      <input
        className="timeline"
        type="range"
        disabled={disabled}
        min="0"
        max={
          Math.max(
            frameCount - 1,
            0,
          )
        }
        value={frameIndex}
        onChange={onTimelineChange}
        aria-label="Replay timeline"
      />

      <div className="timeline-info">
        <span>
          Tick {frame.tick}
        </span>

        <span>
          Frame {frameIndex + 1}
          {" / "}
          {frameCount}
        </span>
      </div>
    </div>
  );
}


export default PlayerControls;