import {
  useEffect,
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

const ZOOM_SENSITIVITY = 0.0015;

const HUD_OVERLAP_ZOOM = 1.5;
const HUD_SAFE_GAP = 8;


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

  HUD здесь намеренно НЕ ограничивает pan.
  Safe-zone реализуется визуальным clipping
  в radar.css до zoom 1.5x.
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
    world.offsetWidth * zoom;

  const worldHeight =
    world.offsetHeight * zoom;

  const maxX =
    Math.abs(
      viewportWidth -
      worldWidth
    ) / 2;

  const maxY =
    Math.abs(
      viewportHeight -
      worldHeight
    ) / 2;

  return {
    x:
      clamp(
        x,
        -maxX,
        maxX,
      ),

    y:
      clamp(
        y,
        -maxY,
        maxY,
      ),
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

  const hudRef =
    useRef(null);

  const dragRef =
    useRef({
      active: false,
      pointerId: null,
      lastX: 0,
      lastY: 0,
    });


  const [zoom, setZoom] =
    useState(1);

  const [pan, setPan] =
    useState({
      x: 0,
      y: 0,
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
    cameraMetrics,
    setCameraMetrics,
  ] = useState({
    safeTop: 0,
    worldSize: null,
  });


  const mapConfig =
    MAP_CONFIG[mapName];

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

  const hudOverlapEnabled =
    zoom >= HUD_OVERLAP_ZOOM;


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
    Если Radar размонтируется с открытым окном,
    снимаем глобальный focus-lock.
  */
  useEffect(() => {
    return () => {
      onFocusChange?.(false);
    };
  }, [onFocusChange]);


  /*
    Размер базовой карты рассчитывается не только
    по ширине, но и по доступной высоте.

    Это исправляет ситуацию, когда квадратный world
    шире по высоте, чем viewport, и нижняя часть
    Ancient обрезается на 1440px и мобильных экранах.
  */
  useEffect(() => {
    const radar =
      radarRef.current;

    const hud =
      hudRef.current;

    if (
      !radar ||
      !hud
    ) {
      return undefined;
    }


    function updateMetrics() {
      const radarRect =
        radar.getBoundingClientRect();

      const hudRect =
        hud.getBoundingClientRect();

      const safeTop =
        Math.max(
          0,
          hudRect.bottom -
            radarRect.top +
            HUD_SAFE_GAP,
        );

      /*
        Делаем симметричный запас сверху/снизу.
        На zoom=1 вся карта гарантированно помещается
        в viewport и не теряет нижнюю границу.
      */
      const availableHeight =
        Math.max(
          1,
          radar.clientHeight -
            safeTop * 2,
        );

      const worldSize =
        Math.max(
          1,
          Math.min(
            radar.clientWidth,
            availableHeight,
          ),
        );


      setCameraMetrics(
        (current) => {
          if (
            Math.abs(
              current.safeTop -
                safeTop,
            ) < 0.5 &&
            current.worldSize !== null &&
            Math.abs(
              current.worldSize -
                worldSize,
            ) < 0.5
          ) {
            return current;
          }

          return {
            safeTop,
            worldSize,
          };
        },
      );
    }


    updateMetrics();

    const resizeObserver =
      new ResizeObserver(
        updateMetrics,
      );

    resizeObserver.observe(
      radar,
    );

    resizeObserver.observe(
      hud,
    );


    return () => {
      resizeObserver.disconnect();
    };
  }, [
    mapName,
    frame.state?.phase,
  ]);


  /*
    После resize / смены размера world / zoom
    возвращаем pan в допустимый диапазон.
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
        setPan((currentPan) =>
          clampPan({
            ...currentPan,
            zoom,
            viewport: radar,
            world,
          }),
        );
      });


    return () => {
      cancelAnimationFrame(
        animationFrameId,
      );
    };
  }, [
    mapName,
    zoom,
    cameraMetrics.worldSize,
  ]);


  /*
    Zoom относительно положения курсора,
    как в map-viewer.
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


      setZoom((currentZoom) => {
        const zoomFactor =
          Math.exp(
            -event.deltaY *
              ZOOM_SENSITIVITY,
          );

        const nextZoom =
          clamp(
            currentZoom *
              zoomFactor,
            MIN_ZOOM,
            MAX_ZOOM,
          );

        const zoomRatio =
          nextZoom /
          currentZoom;


        setPan((currentPan) => {
          const nextX =
            pointerX -
            (
              pointerX -
              currentPan.x
            ) *
              zoomRatio;

          const nextY =
            pointerY -
            (
              pointerY -
              currentPan.y
            ) *
              zoomRatio;


          return clampPan({
            x: nextX,
            y: nextY,
            zoom: nextZoom,
            viewport: radar,
            world,
          });
        });


        return nextZoom;
      });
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


    setPan((currentPan) =>
      clampPan({
        x:
          currentPan.x +
          deltaX,

        y:
          currentPan.y +
          deltaY,

        zoom,
        viewport: radar,
        world,
      }),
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


  const viewportStyle = {
    "--radar-safe-top":
      hudOverlapEnabled
        ? "0px"
        : `${cameraMetrics.safeTop}px`,
  };

  if (
    cameraMetrics.worldSize !==
    null
  ) {
    viewportStyle[
      "--radar-world-size"
    ] =
      `${cameraMetrics.worldSize}px`;
  }


  return (
    <div
      className={
        `radar-stage ${
          hudOverlapEnabled
            ? "hud-overlap-enabled"
            : ""
        } ${
          isFocusLocked
            ? "is-focus-locked"
            : ""
        }`
      }
    >
      <div
        ref={hudRef}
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
              `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) ` +
              `scale(${zoom})`,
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
