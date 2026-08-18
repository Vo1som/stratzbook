function PlayerMarker({
  player,
  position,

  isHovered,
  isSelected,

  onHover,
  onLeave,
  onSelect,
}) {
  const teamClass =
    player.team === 2
      ? "t"
      : "ct";

  const stateClass =
    player.alive
      ? ""
      : "dead";

  const yaw =
    Number.isFinite(player.yaw)
      ? player.yaw
      : 0;

  const hasBomb =
    Boolean(
      player.has_bomb ||
      player.hasBomb,
    );

  /*
    Render priority:
    selected > hovered > bomb carrier > alive > dead.

    Это не меняет координаты игрока — только
    определяет, кто рисуется поверх при наложении.
  */
  const markerZIndex =
    isSelected
      ? 90
      : isHovered
        ? 80
        : hasBomb
          ? 50
          : player.alive
            ? 30
            : 20;


  return (
    <div
      className={
        `player-marker
        ${teamClass}
        ${stateClass}
        ${isHovered
          ? "is-hovered"
          : ""}
        ${isSelected
          ? "is-selected"
          : ""}`
      }
      style={{
        left:
          `${position.x}%`,

        top:
          `${position.y}%`,

        zIndex:
          markerZIndex,
      }}
      onPointerEnter={() => {
        onHover?.(player);
      }}
      onPointerLeave={() => {
        onLeave?.();
      }}
      onPointerDown={(event) => {
        /*
          Клик по игроку НЕ должен
          запускать pan карты.
        */
        event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();

        onSelect?.(
          player,
          event,
        );
      }}
    >
      <div className="player-marker-visual">
        <div
          className="view-marker"
          style={{
            transform:
              `rotate(${-yaw}deg)`,
          }}
        >
          <div className="view-marker-center" />
        </div>

        <div className="player-name">
          {player.name}
        </div>
      </div>
    </div>
  );
}


export default PlayerMarker;