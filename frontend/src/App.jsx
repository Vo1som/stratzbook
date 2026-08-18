import {
  useCallback,
  useEffect,
  useState,
} from "react";

import Radar
  from "./components/replay/Radar";

import Sidebar
  from "./components/replay/Sidebar";

import PlayerControls
  from "./components/replay/PlayerControls";

import useReplayPlayback
  from "./hooks/useReplayPlayback";

import "./App.css";


const API_URL = "http://127.0.0.1:8000";


function App() {
  const [roundData, setRoundData] = useState(null);
  const [error, setError] = useState(null);

  const [
    isFocusOverlayOpen,
    setIsFocusOverlayOpen,
  ] = useState(false);

  // ---------------------------------------------
  // Загружаем Round 1
  // ---------------------------------------------
useEffect(() => {
  async function loadRound() {
    try {
      setError(null);

      const response =
        await fetch(
          `${API_URL}/api/rounds/1`,
        );

      if (!response.ok) {
        throw new Error(
          `HTTP ${response.status}`,
        );
      }

      const data =
        await response.json();

      setRoundData(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load round",
      );
    }
  }

  loadRound();
}, []);

  const frameCount =
    roundData?.frames?.length ?? 0;

  const replayFps =
    roundData?.replay_fps ?? 0;

  const {
    frameIndex,
    isPlaying,
    speed,
    setSpeed,
    togglePlayback,
    jumpFrames,
    seekToFrame,
    stepSpeed,
    pausePlayback,
  } = useReplayPlayback({
    frameCount,
    replayFps,
  });

  const handleFocusOverlayChange =
    useCallback(
      (isOpen) => {
        setIsFocusOverlayOpen(
          isOpen,
        );

        if (isOpen) {
          pausePlayback();
        }
      },
      [pausePlayback],
    );


  // ---------------------------------------------
  // Playback
  // ---------------------------------------------

// ---------------------------------------------
// Keyboard controls
//
// Space              = Play / Pause
// ArrowLeft           = -1 second
// ArrowRight          = +1 second
// Shift + ArrowLeft   = Previous frame
// Shift + ArrowRight  = Next frame
// ArrowUp             = Increase playback speed
// ArrowDown           = Decrease playback speed
// ---------------------------------------------

useEffect(() => {
  function handleKeyDown(event) {
    if (
      frameCount <= 0 ||
      isFocusOverlayOpen
    ) {
      return;
    }

    const target =
      event.target;

    const isTextInput =
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      target?.isContentEditable ||
      (
        target instanceof HTMLInputElement &&
        target.type !== "range"
      );

    if (isTextInput) {
      return;
    }


    // -----------------------------------------
    // LEFT
    // -----------------------------------------

    if (event.key === "ArrowLeft") {
      event.preventDefault();

      if (event.shiftKey) {
        jumpFrames(-1);
      } else {
        jumpFrames(-replayFps);
      }

      return;
    }


    // -----------------------------------------
    // RIGHT
    // -----------------------------------------

    if (event.key === "ArrowRight") {
      event.preventDefault();

      if (event.shiftKey) {
        jumpFrames(1);
      } else {
        jumpFrames(replayFps);
      }

      return;
    }


    // -----------------------------------------
    // SPEED UP
    // -----------------------------------------

    if (event.key === "ArrowUp") {
      event.preventDefault();

      stepSpeed(1);

      return;
    }


    // -----------------------------------------
    // SPEED DOWN
    // -----------------------------------------

    if (event.key === "ArrowDown") {
      event.preventDefault();

      stepSpeed(-1);

      return;
    }


    // -----------------------------------------
    // PLAY / PAUSE
    // -----------------------------------------

    if (event.code === "Space") {
      event.preventDefault();

      togglePlayback();
    }
  }


  window.addEventListener(
    "keydown",
    handleKeyDown,
  );


  return () => {
    window.removeEventListener(
      "keydown",
      handleKeyDown,
    );
  };
}, [
  frameCount,
  replayFps,
  togglePlayback,
  jumpFrames,
  stepSpeed,
  isFocusOverlayOpen,
]);
  if (error) {
    return (
      <div className="status error">
        Error: {error}
      </div>
    );
  }

  if (!roundData) {
    return (
      <div className="status">
        Loading round...
      </div>
    );
  }

    const frame =
    roundData.frames[frameIndex];

  if (!frame) {
    return (
      <div className="status error">
        Frame {frameIndex} not found
      </div>
    );
  }


  const totalDuration =
    roundData.frames[
      roundData.frames.length - 1
    ].time;


  function handleTimeline(event) {
    seekToFrame(
      Number(event.target.value),
    );
  }


  return (
    <div
      className={
        `app ${
          isFocusOverlayOpen
            ? "is-focus-locked"
            : ""
        }`
      }
    >
      <header className="header">
        <div>
          <h1>StratzbookCS</h1>
          <p>2D Replay Player</p>
        </div>

        <div className="round-info">
          <span>{roundData.map}</span>
          <span>
            Round {roundData.round}
          </span>
          <span>
            {roundData.replay_fps} FPS
          </span>
        </div>
      </header>

      <main className="replay-layout">
        <section className="replay-main">

              <Radar
                mapName={roundData.map}
                frame={frame}
                onFocusChange={
                  handleFocusOverlayChange
                }
              />

              <PlayerControls
                frame={frame}
                frameIndex={frameIndex}
                frameCount={
                  roundData.frames.length
                }
                totalDuration={
                  totalDuration
                }
                replayFps={
                  roundData.replay_fps
                }
                isPlaying={
                  isPlaying
                }
                speed={
                  speed
                }
                onTogglePlayback={
                  togglePlayback
                }
                onJumpFrames={
                  jumpFrames
                }
                onTimelineChange={
                  handleTimeline
                }
                onSpeedChange={
                  setSpeed
                }
                disabled={
                  isFocusOverlayOpen
                }
              />

        </section>
        <Sidebar
          roundNumber={roundData.round}
          frame={frame}
        />
      </main>
    </div>
  );
}


export default App;