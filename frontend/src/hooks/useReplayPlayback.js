import {
  useCallback,
  useEffect,
  useState,
} from "react";


const PLAYBACK_SPEEDS = [
  0.25,
  0.5,
  1,
  2,
  4,
];


function useReplayPlayback({
  frameCount,
  replayFps,
}) {
  const [frameIndex, setFrameIndex] =
    useState(0);

  const [isPlaying, setIsPlaying] =
    useState(false);

  const [speed, setSpeed] =
    useState(1);


  // =========================================
  // PLAYBACK LOOP
  // =========================================

  useEffect(() => {
    if (
      !isPlaying ||
      frameCount <= 1 ||
      !replayFps
    ) {
      return undefined;
    }

    let animationFrameId = null;

    let previousTime =
      performance.now();

    let accumulatedTime = 0;

    const frameDuration =
      1000 /
      (replayFps * speed);


    function animate(currentTime) {
      const deltaTime =
        currentTime - previousTime;

      previousTime =
        currentTime;

      accumulatedTime +=
        deltaTime;


      if (
        accumulatedTime >=
        frameDuration
      ) {
        const framesToAdvance =
          Math.floor(
            accumulatedTime /
              frameDuration,
          );

        accumulatedTime %=
          frameDuration;


        setFrameIndex(
          (currentFrame) => {
            const lastFrame =
              frameCount - 1;

            const nextFrame =
              Math.min(
                currentFrame +
                  framesToAdvance,
                lastFrame,
              );

            if (
              nextFrame >=
              lastFrame
            ) {
              setIsPlaying(false);
            }

            return nextFrame;
          },
        );
      }


      animationFrameId =
        requestAnimationFrame(
          animate,
        );
    }


    animationFrameId =
      requestAnimationFrame(
        animate,
      );


    return () => {
      if (
        animationFrameId !== null
      ) {
        cancelAnimationFrame(
          animationFrameId,
        );
      }
    };
  }, [
    isPlaying,
    speed,
    frameCount,
    replayFps,
  ]);


  // =========================================
  // PLAY / PAUSE
  // =========================================

  const togglePlayback =
    useCallback(() => {
      if (frameCount <= 0) {
        return;
      }

      setIsPlaying(
        (currentPlaying) => {
          if (!currentPlaying) {
            setFrameIndex(
              (currentFrame) =>
                currentFrame >=
                frameCount - 1
                  ? 0
                  : currentFrame,
            );
          }

          return !currentPlaying;
        },
      );
    }, [frameCount]);


  // =========================================
  // PAUSE
  // =========================================

  const pausePlayback =
    useCallback(() => {
      setIsPlaying(false);
    }, []);


  // =========================================
  // RELATIVE SEEK
  // =========================================

  const jumpFrames =
    useCallback(
      (amount) => {
        if (frameCount <= 0) {
          return;
        }

        setFrameIndex(
          (currentFrame) =>
            Math.max(
              0,
              Math.min(
                currentFrame + amount,
                frameCount - 1,
              ),
            ),
        );
      },
      [frameCount],
    );


  // =========================================
  // ABSOLUTE SEEK
  // =========================================

  const seekToFrame =
    useCallback(
      (index) => {
        if (frameCount <= 0) {
          return;
        }

        setFrameIndex(
          Math.max(
            0,
            Math.min(
              index,
              frameCount - 1,
            ),
          ),
        );
      },
      [frameCount],
    );


  // =========================================
  // PLAYBACK SPEED
  // =========================================

  const stepSpeed =
    useCallback((direction) => {
      setSpeed((currentSpeed) => {
        const currentIndex =
          PLAYBACK_SPEEDS.indexOf(
            currentSpeed,
          );

        const safeIndex =
          currentIndex === -1
            ? PLAYBACK_SPEEDS.indexOf(1)
            : currentIndex;

        const nextIndex =
          Math.max(
            0,
            Math.min(
              safeIndex + direction,
              PLAYBACK_SPEEDS.length - 1,
            ),
          );

        return PLAYBACK_SPEEDS[
          nextIndex
        ];
      });
    }, []);


  return {
    frameIndex,
    isPlaying,
    speed,

    setSpeed,

    togglePlayback,
    jumpFrames,
    seekToFrame,
    stepSpeed,
    pausePlayback,
  };
}


export default useReplayPlayback;