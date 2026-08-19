import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import PlayerMarker from "./PlayerMarker";
import RoundStateHud from "./RoundStateHud";
import EntityPopover from "./EntityPopover";


const MAP_CONFIG = {
  de_ancient: {
    image: "/maps/de_ancient_clean.png",
    posX: -2953,
    posY: 2164,
    scale: 5,
  },
};


const RADAR_BASE_SIZE = 1024;

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 5.5;

const ZOOM_SENSITIVITY = 0.0012;

/*
  Exponential camera response.
  Larger value = faster / tighter movement.
*/
/*
  Zoom is eased.

  Active drag is intentionally direct:
  the map follows the pointer 1:1.
*/
const CAMERA_ZOOM_RESPONSE = 11;

const CAMERA_ZOOM_EPSILON = 0.0001;
const CAMERA_PAN_EPSILON = 0.05;


/*
  These values affect PAN LIMITS only.
  They do not resize the map canvas.

  A part of the map must remain visible in the
  unobstructed area, so it cannot disappear fully
  behind the right sidebar / future left toolbar.
*/
const CAMERA_EDGE_GAP = 12;

const CAMERA_MIN_VISIBLE_PIXELS = 112;
const CAMERA_MIN_VISIBLE_FRACTION = 0.28;


/*
  INITIAL SAFE FIT

  The map canvas still occupies the WHOLE workspace.
  These values only define the initial camera view.

  On first load / map change we fit the whole radar
  into the unobstructed region between:
    - round HUD / timer
    - right sidebar
    - playback controls / timeline
    - future left sidebar / tool rail
*/
/*
  COMPOSITION FIT

  All non-sidebar UI shares one central stage:
    timer
    radar initial view
    future round selector
    timeline / controls

  Keep only small screen-space gaps so the radar
  stays visually dominant like the references.
*/
const CAMERA_FIT_HORIZONTAL_GAP = 12;
const CAMERA_FIT_TOP_GAP = 10;
const CAMERA_FIT_BOTTOM_GAP = 12;

/*
  Visual tuning from the approved reference state.

  The preferred manual view was ~12.6% larger than
  the automatic composition fit, so use the same
  scale as the default camera view.
*/
const CAMERA_FIT_SCALE = 1.125;


function worldToRadar(
  x,
  y,
  mapConfig,
) {
  const radarX =
    (x - mapConfig.posX) /
    mapConfig.scale;

  const radarY =
    (mapConfig.posY - y) /
    mapConfig.scale;

  return {
    x:
      (radarX / RADAR_BASE_SIZE) *
      100,

    y:
      (radarY / RADAR_BASE_SIZE) *
      100,
  };
}


function clamp(
  value,
  min,
  max,
) {
  return Math.max(
    min,
    Math.min(value, max),
  );
}


/*
  Camera bounds.

  Если world меньше viewport:
  его можно перемещать до краёв viewport.

  Если world больше viewport:
  можно перемещаться по нему до противоположных
  краёв, поэтому низ/верх карты всегда можно
  полностью просмотреть.

  UI overlays do not participate in
  camera bounds. The map can move underneath
  timer / sidebar / controls.
*/
function getOverlayInset({
  viewportRect,
  overlay,
  side,
}) {
  if (!overlay) {
    return 0;
  }

  const rect =
    overlay.getBoundingClientRect();

  const intersectsVertically =
    rect.bottom >
      viewportRect.top &&
    rect.top <
      viewportRect.bottom;

  const intersectsHorizontally =
    rect.right >
      viewportRect.left &&
    rect.left <
      viewportRect.right;

  if (
    !intersectsVertically ||
    !intersectsHorizontally
  ) {
    return 0;
  }


  if (side === "left") {
    return Math.max(
      0,
      rect.right -
        viewportRect.left +
        CAMERA_EDGE_GAP,
    );
  }


  if (side === "right") {
    return Math.max(
      0,
      viewportRect.right -
        rect.left +
        CAMERA_EDGE_GAP,
    );
  }


  return 0;
}


function getCameraSafeInsets(
  viewport,
) {
  const viewportRect =
    viewport.getBoundingClientRect();

  const workspace =
    viewport.closest(
      ".replay-workspace",
    );


  let left =
    CAMERA_EDGE_GAP;

  let right =
    CAMERA_EDGE_GAP;


  if (workspace) {
    const rightSidebar =
      workspace.querySelector(
        ":scope > .sidebar",
      );


    /*
      Future left-side navigation can use:
        .left-sidebar
        .tool-rail
        data-camera-overlay="left"
    */
    const leftSidebar =
      workspace.querySelector(
        [
          ":scope > .left-sidebar",
          ":scope > .tool-rail",
          ':scope > [data-camera-overlay="left"]',
        ].join(", "),
      );


    left =
      Math.max(
        left,
        getOverlayInset({
          viewportRect,
          overlay:
            leftSidebar,
          side: "left",
        }),
      );


    right =
      Math.max(
        right,
        getOverlayInset({
          viewportRect,
          overlay:
            rightSidebar,
          side: "right",
        }),
      );
  }


  /*
    Safety cap: overlays must never consume the
    whole camera navigation area.
  */
  const maxHorizontalInset =
    Math.max(
      0,
      viewport.clientWidth *
        0.45,
    );


  return {
    left:
      Math.min(
        left,
        maxHorizontalInset,
      ),

    right:
      Math.min(
        right,
        maxHorizontalInset,
      ),

    top:
      CAMERA_EDGE_GAP,

    bottom:
      CAMERA_EDGE_GAP,
  };
}


/*
  Camera pan bounds.

  Overlay UI does NOT affect map size.
  It only limits how far the map may be moved.

  A configurable part of the map must remain
  visible inside the safe navigation area.
*/
function clampPan({
  x,
  y,
  zoom,
  viewport,
  world,
}) {
  if (
    !viewport ||
    !world
  ) {
    return {
      x: 0,
      y: 0,
    };
  }


  const viewportWidth =
    viewport.clientWidth;

  const viewportHeight =
    viewport.clientHeight;

  const worldWidth =
    world.offsetWidth *
    zoom;

  const worldHeight =
    world.offsetHeight *
    zoom;


  const safeInsets =
    getCameraSafeInsets(
      viewport,
    );


  /*
    pan.x / pan.y are measured from viewport center.
  */
  const safeLeft =
    safeInsets.left -
    viewportWidth / 2;

  const safeRight =
    viewportWidth / 2 -
    safeInsets.right;

  const safeTop =
    safeInsets.top -
    viewportHeight / 2;

  const safeBottom =
    viewportHeight / 2 -
    safeInsets.bottom;


  const minVisibleX =
    Math.min(
      worldWidth,
      Math.max(
        CAMERA_MIN_VISIBLE_PIXELS,
        worldWidth *
          CAMERA_MIN_VISIBLE_FRACTION,
      ),
    );

  const minVisibleY =
    Math.min(
      worldHeight,
      Math.max(
        CAMERA_MIN_VISIBLE_PIXELS,
        worldHeight *
          CAMERA_MIN_VISIBLE_FRACTION,
      ),
    );


  let minX =
    safeLeft +
    minVisibleX -
    worldWidth / 2;

  let maxX =
    safeRight -
    minVisibleX +
    worldWidth / 2;

  let minY =
    safeTop +
    minVisibleY -
    worldHeight / 2;

  let maxY =
    safeBottom -
    minVisibleY +
    worldHeight / 2;


  /*
    If the map is too small to satisfy both limits,
    lock that axis to the safe area's center.
  */
  if (minX > maxX) {
    const safeCenterX =
      (
        safeLeft +
        safeRight
      ) / 2;

    minX =
      safeCenterX;

    maxX =
      safeCenterX;
  }


  if (minY > maxY) {
    const safeCenterY =
      (
        safeTop +
        safeBottom
      ) / 2;

    minY =
      safeCenterY;

    maxY =
      safeCenterY;
  }


  return {
    x:
      clamp(
        x,
        minX,
        maxX,
      ),

    y:
      clamp(
        y,
        minY,
        maxY,
      ),
  };
}


function intersectsViewport(
  viewportRect,
  overlayRect,
) {
  return (
    overlayRect.bottom >
      viewportRect.top &&
    overlayRect.top <
      viewportRect.bottom &&
    overlayRect.right >
      viewportRect.left &&
    overlayRect.left <
      viewportRect.right
  );
}


function getInitialCameraSafeRect(
  viewport,
) {
  const viewportRect =
    viewport.getBoundingClientRect();

  const workspace =
    viewport.closest(
      ".replay-workspace",
    );

  const radarStage =
    viewport.closest(
      ".radar-stage",
    );


  let left =
    CAMERA_FIT_HORIZONTAL_GAP;

  let top =
    CAMERA_FIT_TOP_GAP;

  let right =
    viewport.clientWidth -
    CAMERA_FIT_HORIZONTAL_GAP;

  let bottom =
    viewport.clientHeight -
    CAMERA_FIT_BOTTOM_GAP;


  /*
    TOP: round timer / HUD.

    We reserve the whole horizontal strip below
    the HUD for the initial view. After the user
    pans/zooms, the map may move underneath it.
  */
  const hud =
    radarStage?.querySelector(
      ".radar-hud-slot",
    );

  if (hud) {
    const rect =
      hud.getBoundingClientRect();

    if (
      intersectsViewport(
        viewportRect,
        rect,
      )
    ) {
      top =
        Math.max(
          top,
          rect.bottom -
            viewportRect.top +
            CAMERA_FIT_TOP_GAP,
        );
    }
  }


  if (workspace) {
    /*
      CANONICAL CENTRAL STAGE

      PlayerControls already occupies exactly the
      horizontal region that belongs to non-sidebar
      UI. Reuse its real DOM bounds for the initial
      camera fit.

      This guarantees:
        timer center
        map center
        timeline center

      all share the same horizontal axis.
    */
    const controls =
      workspace.querySelector(
        ":scope > .player-controls",
      );

    let hasCentralStageBounds =
      false;


    if (controls) {
      const rect =
        controls.getBoundingClientRect();

      if (
        intersectsViewport(
          viewportRect,
          rect,
        )
      ) {
        left =
          Math.max(
            left,
            rect.left -
              viewportRect.left +
              CAMERA_FIT_HORIZONTAL_GAP,
          );

        right =
          Math.min(
            right,
            rect.right -
              viewportRect.left -
              CAMERA_FIT_HORIZONTAL_GAP,
          );

        bottom =
          Math.min(
            bottom,
            rect.top -
              viewportRect.top -
              CAMERA_FIT_BOTTOM_GAP,
          );

        hasCentralStageBounds =
          true;
      }
    }


    /*
      Fallback when controls are not measurable:
      derive the horizontal stage from side overlays.
    */
    if (!hasCentralStageBounds) {
      const rightSidebar =
        workspace.querySelector(
          ":scope > .sidebar",
        );

      if (rightSidebar) {
        const rect =
          rightSidebar.getBoundingClientRect();

        if (
          intersectsViewport(
            viewportRect,
            rect,
          )
        ) {
          right =
            Math.min(
              right,
              rect.left -
                viewportRect.left -
                CAMERA_FIT_HORIZONTAL_GAP,
            );
        }
      }


      const leftSidebar =
        workspace.querySelector(
          [
            ":scope > .left-sidebar",
            ":scope > .tool-rail",
            ':scope > [data-camera-overlay="left"]',
          ].join(", "),
        );

      if (leftSidebar) {
        const rect =
          leftSidebar.getBoundingClientRect();

        if (
          intersectsViewport(
            viewportRect,
            rect,
          )
        ) {
          left =
            Math.max(
              left,
              rect.right -
                viewportRect.left +
                CAMERA_FIT_HORIZONTAL_GAP,
            );
        }
      }
    }
  }


  /*
    Defensive fallback for very small responsive
    layouts. We never return an inverted rectangle.
  */
  const minimumSize = 64;

  if (
    right - left <
    minimumSize
  ) {
    left =
      CAMERA_FIT_HORIZONTAL_GAP;

    right =
      viewport.clientWidth -
      CAMERA_FIT_HORIZONTAL_GAP;
  }


  if (
    bottom - top <
    minimumSize
  ) {
    top =
      CAMERA_FIT_TOP_GAP;

    bottom =
      viewport.clientHeight -
      CAMERA_FIT_BOTTOM_GAP;
  }


  return {
    left,
    top,
    right,
    bottom,
  };
}


function calculateInitialFitCamera({
  viewport,
  world,
}) {
  if (
    !viewport ||
    !world
  ) {
    return null;
  }


  const safeRect =
    getInitialCameraSafeRect(
      viewport,
    );

  const safeWidth =
    Math.max(
      1,
      safeRect.right -
        safeRect.left,
    );

  const safeHeight =
    Math.max(
      1,
      safeRect.bottom -
        safeRect.top,
    );


  const worldWidth =
    Math.max(
      1,
      world.offsetWidth,
    );

  const worldHeight =
    Math.max(
      1,
      world.offsetHeight,
    );


  /*
    Fit the actual radar world into the already
    padded SAFE RECT.

    The safe rect itself contains enough screen-space
    breathing room for player labels. This keeps the
    radar large while still avoiding HUD/timeline
    overlap on initial load.
  */
  const fitZoom =
    clamp(
      Math.min(
        safeWidth /
          worldWidth,
        safeHeight /
          worldHeight,
      ) *
        CAMERA_FIT_SCALE,
      MIN_ZOOM,
      MAX_ZOOM,
    );


  /*
    pan.x / pan.y are relative to the viewport
    center, while safeRect uses top-left coords.
  */
  const safeCenterX =
    (
      safeRect.left +
      safeRect.right
    ) / 2;

  const safeCenterY =
    (
      safeRect.top +
      safeRect.bottom
    ) / 2;


  return {
    zoom:
      fitZoom,

    x:
      safeCenterX -
      viewport.clientWidth / 2,

    y:
      safeCenterY -
      viewport.clientHeight / 2,
  };
}


function Radar({
  mapName,
  frame,
  onFocusChange,
}) {
  const radarRef =
    useRef(null);

  const worldRef =
    useRef(null);

  const dragRef =
    useRef({
      active: false,
      pointerId: null,
      lastX: 0,
      lastY: 0,
    });


  /*
    render camera:
    what is currently visible on screen.

    target camera:
    where wheel / drag wants the camera to go.

    requestAnimationFrame smoothly interpolates
    render camera toward target camera.
  */
  const initialCamera = {
    zoom: 1,
    x: 0,
    y: 0,
  };

  const [
    camera,
    setCamera,
  ] = useState(
    initialCamera,
  );

  const cameraRef =
    useRef(initialCamera);

  const targetCameraRef =
    useRef(initialCamera);


  /*
    While userAdjusted=false, resize/map changes may
    recompute the automatic fit.

    First manual wheel/drag permanently hands camera
    control to the user until another map is loaded.
  */
  const cameraFitRef =
    useRef({
      mapName: null,
      userAdjusted: false,
    });


  const [isDragging, setIsDragging] =
    useState(false);

  const [
  hoveredEntity,
  setHoveredEntity,
  ] = useState(null);

  const [
  selectedEntity,
  setSelectedEntity,
  ] = useState(null);

  const [
    worldSize,
    setWorldSize,
  ] = useState(null);


  const mapConfig =
    MAP_CONFIG[mapName];


  function fitCameraToSafeArea() {
    const radar =
      radarRef.current;

    const world =
      worldRef.current;

    const nextCamera =
      calculateInitialFitCamera({
        viewport: radar,
        world,
      });

    if (!nextCamera) {
      return false;
    }


    cameraRef.current =
      nextCamera;

    targetCameraRef.current =
      nextCamera;

    setCamera(
      nextCamera,
    );

    return true;
  }

  function handlePlayerHover(
  player,
  ) {
    setHoveredEntity({
      type: "player",
      id: player.steam_id,
    });
  }


  function handleEntityLeave() {
    setHoveredEntity(null);
  }


  function handlePlayerSelect(
    player,
    event,
  ) {
    const radar =
      radarRef.current;

    if (!radar) {
      return;
    }

    const rect =
      radar.getBoundingClientRect();

    setSelectedEntity({
      type: "player",
      id: player.steam_id,

      x:
        event.clientX -
        rect.left,

      y:
        event.clientY -
        rect.top,

      data: player,
    });
  }


  function closeEntityPopover() {
    setSelectedEntity(null);
  }


  const isFocusLocked =
    selectedEntity !== null;

  /*
    Сообщаем App, что открыт focus-popover.
    App ставит replay на паузу и блокирует
    keyboard/player controls.
  */
  useEffect(() => {
    onFocusChange?.(
      isFocusLocked,
    );
  }, [
    isFocusLocked,
    onFocusChange,
  ]);


  /*
    A focus popover makes the background truly
    static. Any unfinished zoom/pan animation is
    cancelled at the exact currently rendered
    camera position.
  */
  useEffect(() => {
    if (!isFocusLocked) {
      return;
    }

    targetCameraRef.current =
      cameraRef.current;
  }, [isFocusLocked]);


  /*
    Если Radar размонтируется с открытым окном,
    снимаем глобальный focus-lock.
  */
  useEffect(() => {
    return () => {
      onFocusChange?.(false);
    };
  }, [onFocusChange]);


  /*
    Base map size is calculated only from the
    real replay viewport.

    HUD / sidebar / controls are overlays and
    MUST NOT reduce the map canvas.
  */
  useEffect(() => {
    const radar =
      radarRef.current;

    if (!radar) {
      return undefined;
    }


    function updateWorldSize() {
      const nextWorldSize =
        Math.max(
          1,
          Math.min(
            radar.clientWidth,
            radar.clientHeight,
          ),
        );

      setWorldSize(
        (current) => {
          if (
            current !== null &&
            Math.abs(
              current -
              nextWorldSize,
            ) < 0.5
          ) {
            return current;
          }

          return nextWorldSize;
        },
      );
    }


    updateWorldSize();

    const resizeObserver =
      new ResizeObserver(
        updateWorldSize,
      );

    resizeObserver.observe(
      radar,
    );


    return () => {
      resizeObserver.disconnect();
    };
  }, [mapName]);


  /*
    INITIAL SAFE FIT

    - first load: fit radar between overlay UI
    - map change: reset to safe fit
    - resize before manual interaction: refit
    - resize after manual interaction: keep user's
      chosen camera and let the regular clamp effect
      below handle bounds

    useLayoutEffect avoids a visible "zoom 1 -> fit"
    jump during the initial render.
  */
  useLayoutEffect(() => {
    if (
      worldSize === null
    ) {
      return;
    }


    if (
      cameraFitRef.current
        .mapName !==
      mapName
    ) {
      cameraFitRef.current = {
        mapName,
        userAdjusted: false,
      };
    }


    if (
      cameraFitRef.current
        .userAdjusted
    ) {
      return;
    }


    fitCameraToSafeArea();
  }, [
    mapName,
    worldSize,
  ]);


  /*
    After resize / world-size changes, clamp both
    the rendered and target cameras to the new
    viewport without involving overlay UI.
  */
  useEffect(() => {
    const radar =
      radarRef.current;

    const world =
      worldRef.current;

    if (
      !radar ||
      !world
    ) {
      return undefined;
    }

    const animationFrameId =
      requestAnimationFrame(() => {
        function clampCamera(
          value,
        ) {
          const clampedPan =
            clampPan({
              x: value.x,
              y: value.y,
              zoom: value.zoom,
              viewport: radar,
              world,
            });

          return {
            zoom: value.zoom,
            x: clampedPan.x,
            y: clampedPan.y,
          };
        }


        const nextTarget =
          clampCamera(
            targetCameraRef.current,
          );

        const nextCurrent =
          clampCamera(
            cameraRef.current,
          );

        targetCameraRef.current =
          nextTarget;

        cameraRef.current =
          nextCurrent;

        setCamera(
          nextCurrent,
        );
      });


    return () => {
      cancelAnimationFrame(
        animationFrameId,
      );
    };
  }, [
    mapName,
    worldSize,
  ]);


  /*
    Camera renderer.

    Uses frame-rate independent exponential
    interpolation instead of CSS transition.
  */
  useEffect(() => {
    let animationFrameId = null;

    let previousTime =
      performance.now();

    const prefersReducedMotion =
      window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      ).matches ?? false;


    function animateCamera(
      currentTime,
    ) {
      const deltaSeconds =
        Math.min(
          Math.max(
            (
              currentTime -
              previousTime
            ) / 1000,
            0,
          ),
          0.05,
        );

      previousTime =
        currentTime;


      if (!isFocusLocked) {
        const radar =
          radarRef.current;

        const world =
          worldRef.current;

        const current =
          cameraRef.current;

        const target =
          targetCameraRef.current;


        if (
          radar &&
          world
        ) {
          const zoomDistance =
            Math.abs(
              target.zoom -
              current.zoom,
            );

          const xDistance =
            Math.abs(
              target.x -
              current.x,
            );

          const yDistance =
            Math.abs(
              target.y -
              current.y,
            );

          const isSettled =
            zoomDistance <=
              CAMERA_ZOOM_EPSILON &&
            xDistance <=
              CAMERA_PAN_EPSILON &&
            yDistance <=
              CAMERA_PAN_EPSILON;


          if (!isSettled) {
            const response =
              CAMERA_ZOOM_RESPONSE;

            const alpha =
              prefersReducedMotion
                ? 1
                : (
                  1 -
                  Math.exp(
                    -response *
                    deltaSeconds,
                  )
                );


            const nextZoom =
              current.zoom +
              (
                target.zoom -
                current.zoom
              ) *
                alpha;

            const nextX =
              current.x +
              (
                target.x -
                current.x
              ) *
                alpha;

            const nextY =
              current.y +
              (
                target.y -
                current.y
              ) *
                alpha;


            const clampedPan =
              clampPan({
                x: nextX,
                y: nextY,
                zoom: nextZoom,
                viewport: radar,
                world,
              });


            const nextCamera = {
              zoom: nextZoom,
              x: clampedPan.x,
              y: clampedPan.y,
            };


            cameraRef.current =
              nextCamera;

            setCamera(
              nextCamera,
            );
          } else if (
            current.zoom !==
              target.zoom ||
            current.x !==
              target.x ||
            current.y !==
              target.y
          ) {
            cameraRef.current =
              target;

            setCamera(
              target,
            );
          }
        }
      }


      animationFrameId =
        requestAnimationFrame(
          animateCamera,
        );
    }


    animationFrameId =
      requestAnimationFrame(
        animateCamera,
      );


    return () => {
      if (
        animationFrameId !==
        null
      ) {
        cancelAnimationFrame(
          animationFrameId,
        );
      }
    };
  }, [
    isFocusLocked,
    worldSize,
  ]);


  /*
    Smooth zoom to cursor.

    Wheel only changes the TARGET camera.
    The renderer above performs the visible
    interpolation.
  */
  useEffect(() => {
    const radar =
      radarRef.current;

    if (!radar) {
      return undefined;
    }


    function handleWheel(event) {
      event.preventDefault();

      if (isFocusLocked) {
        return;
      }


      cameraFitRef.current = {
        mapName,
        userAdjusted: true,
      };


      const world =
        worldRef.current;

      if (!world) {
        return;
      }


      const rect =
        radar.getBoundingClientRect();

      const pointerX =
        event.clientX -
        rect.left -
        rect.width / 2;

      const pointerY =
        event.clientY -
        rect.top -
        rect.height / 2;


      const renderedCamera =
        cameraRef.current;

      const currentTarget =
        targetCameraRef.current;


      /*
        Anchor to the camera the user can ACTUALLY
        see right now, not the ahead-of-screen target.
      */
      const worldPointX =
        (
          pointerX -
          renderedCamera.x
        ) /
        renderedCamera.zoom;

      const worldPointY =
        (
          pointerY -
          renderedCamera.y
        ) /
        renderedCamera.zoom;


      const zoomFactor =
        Math.exp(
          -event.deltaY *
          ZOOM_SENSITIVITY,
        );

      const nextZoom =
        clamp(
          currentTarget.zoom *
            zoomFactor,
          MIN_ZOOM,
          MAX_ZOOM,
        );


      if (
        Math.abs(
          nextZoom -
          currentTarget.zoom,
        ) <
        CAMERA_ZOOM_EPSILON
      ) {
        return;
      }


      /*
        Keep the exact visible world point under
        the pointer for the new target zoom.

        pointer = pan + worldPoint * zoom
      */
      const nextX =
        pointerX -
        worldPointX *
          nextZoom;

      const nextY =
        pointerY -
        worldPointY *
          nextZoom;


      const clampedPan =
        clampPan({
          x: nextX,
          y: nextY,
          zoom: nextZoom,
          viewport: radar,
          world,
        });


      targetCameraRef.current = {
        zoom: nextZoom,
        x: clampedPan.x,
        y: clampedPan.y,
      };
    }


    radar.addEventListener(
      "wheel",
      handleWheel,
      {
        passive: false,
      },
    );


    return () => {
      radar.removeEventListener(
        "wheel",
        handleWheel,
      );
    };
  }, [
    mapName,
    isFocusLocked,
  ]);

  useEffect(() => {
    function handleEscape(event) {
      if (
        event.key === "Escape"
      ) {
        setSelectedEntity(null);
      }
    }

    window.addEventListener(
      "keydown",
      handleEscape,
    );

    return () => {
      window.removeEventListener(
        "keydown",
        handleEscape,
      );
    };
  }, []);



  function handlePointerDown(
    event,
  ) {
    if (
      event.button !== 0 ||
      isFocusLocked
    ) {
      return;
    }

    const radar =
      radarRef.current;

    if (!radar) {
      return;
    }

    event.preventDefault();

    radar.setPointerCapture(
      event.pointerId,
    );


    cameraFitRef.current = {
      mapName,
      userAdjusted: true,
    };


    /*
      Start dragging from the exact visible
      position, not from an unfinished wheel
      target.
    */
    targetCameraRef.current =
      cameraRef.current;

    dragRef.current = {
      active: true,
      pointerId:
        event.pointerId,
      lastX:
        event.clientX,
      lastY:
        event.clientY,
    };

    setIsDragging(true);
  }


  function handlePointerMove(
    event,
  ) {
    if (isFocusLocked) {
      return;
    }

    const drag =
      dragRef.current;

    if (
      !drag.active ||
      drag.pointerId !==
        event.pointerId
    ) {
      return;
    }

    const radar =
      radarRef.current;

    const world =
      worldRef.current;

    if (
      !radar ||
      !world
    ) {
      return;
    }

    const deltaX =
      event.clientX -
      drag.lastX;

    const deltaY =
      event.clientY -
      drag.lastY;

    dragRef.current.lastX =
      event.clientX;

    dragRef.current.lastY =
      event.clientY;


    /*
      During drag the map is glued to the pointer.
      Easing here creates cursor lag / rubber-band
      behavior, so drag is intentionally direct.
    */
    const currentCamera =
      cameraRef.current;

    const clampedPan =
      clampPan({
        x:
          currentCamera.x +
          deltaX,

        y:
          currentCamera.y +
          deltaY,

        zoom:
          currentCamera.zoom,

        viewport: radar,
        world,
      });


    const nextCamera = {
      zoom:
        currentCamera.zoom,

      x:
        clampedPan.x,

      y:
        clampedPan.y,
    };


    cameraRef.current =
      nextCamera;

    targetCameraRef.current =
      nextCamera;

    setCamera(
      nextCamera,
    );
  }


  function stopDragging() {
    const radar =
      radarRef.current;

    const drag =
      dragRef.current;

    if (!drag.active) {
      return;
    }

    if (
      radar &&
      drag.pointerId !== null &&
      radar.hasPointerCapture(
        drag.pointerId,
      )
    ) {
      radar.releasePointerCapture(
        drag.pointerId,
      );
    }

    dragRef.current = {
      active: false,
      pointerId: null,
      lastX: 0,
      lastY: 0,
    };

    setIsDragging(false);
  }


  if (!mapConfig) {
    return (
      <div className="radar-stage">
        <div className="radar-unsupported">
          Unsupported map: {mapName}
        </div>
      </div>
    );
  }


  const viewportStyle = {};

  if (worldSize !== null) {
    viewportStyle[
      "--radar-world-size"
    ] =
      `${worldSize}px`;
  }


  return (
    <div
      className={
        `radar-stage ${
          isFocusLocked
            ? "is-focus-locked"
            : ""
        }`
      }
    >
      <div
        className="radar-hud-slot"
      >
        <RoundStateHud
          state={frame.state}
        />
      </div>

      <div
        ref={radarRef}
        className={
          `radar-viewport is-pannable ${
            isDragging
              ? "is-dragging"
              : ""
          }`
        }
        style={viewportStyle}
        onPointerDown={
          handlePointerDown
        }
        onPointerMove={
          handlePointerMove
        }
        onPointerUp={
          stopDragging
        }
        onPointerCancel={
          stopDragging
        }
        onLostPointerCapture={
          stopDragging
        }
      >
        <div
          ref={worldRef}
          className="radar-world"
          style={{
            transform:
              `translate(-50%, -50%) ` +
              `translate3d(${camera.x}px, ${camera.y}px, 0) ` +
              `scale(${camera.zoom})`,
          }}
        >
          <img
            className="radar-image"
            src={mapConfig.image}
            alt={`${mapName} radar`}
            draggable="false"
          />

          {frame.players.map(
            (player) => {
              const position =
                worldToRadar(
                  player.x,
                  player.y,
                  mapConfig,
                );

              return (
                <PlayerMarker
                  key={player.steam_id}
                  player={player}
                  position={position}

                  isHovered={
                    hoveredEntity?.type ===
                      "player" &&
                    hoveredEntity?.id ===
                      player.steam_id
                  }

                  isSelected={
                    selectedEntity?.type ===
                      "player" &&
                    selectedEntity?.id ===
                      player.steam_id
                  }

                  onHover={
                    handlePlayerHover
                  }

                  onLeave={
                    handleEntityLeave
                  }

                  onSelect={
                    handlePlayerSelect
                  }
                />
              );
            },
          )}
        </div>
      </div>

      {isFocusLocked && (
        <div
          className="radar-focus-backdrop"
          aria-hidden="true"
          onPointerDown={
            closeEntityPopover
          }
        />
      )}

      <EntityPopover
        entity={selectedEntity}
        onClose={
          closeEntityPopover
        }
      />
    </div>
  );
}


export default Radar;
