function PlayerCard({ player }) {
  const health =
    player.health ?? 0;

  const armor =
    player.armor ?? 0;

  const weaponName =
    player.weapon?.name ?? "—";

  const clampedHealth =
    Math.max(
      0,
      Math.min(100, health),
    );

  function getHealthClass(value) {
    if (!player.alive) {
      return "hp-dead";
    }

    if (value > 60) {
      return "hp-high";
    }

    if (value > 25) {
      return "hp-medium";
    }

    return "hp-low";
  }

  function getUtilityLabel(name) {
    const labels = {
      Smoke: "S",
      Flash: "F",
      HE: "HE",
      Molotov: "M",
      Incendiary: "I",
      Decoy: "D",
    };

    return labels[name] ?? name;
  }

  const healthClass =
    getHealthClass(health);

  return (
    <div
      className={
        `player-card ${
          player.team === 2
            ? "t"
            : "ct"
        } ${
          !player.alive
            ? "dead-card"
            : ""
        }`
      }
    >
      <div className="player-row-top">
        <strong>
          {player.name}
        </strong>

        <span
          className={
            `player-hp ${healthClass}`
          }
        >
          {player.alive
            ? health
            : "DEAD"}
        </span>
      </div>

      <div className="compact-hp-bar">
        <div
          className={
            `compact-hp-fill ${healthClass}`
          }
          style={{
            width:
              `${clampedHealth}%`,
          }}
        />
      </div>

      <div className="player-row-bottom">
        <span className="compact-weapon">
          {weaponName}
        </span>

        <div className="compact-equipment">
          {armor > 0 && (
            <span>
              AR {armor}
            </span>
          )}

          {player.helmet && (
            <span>
              H
            </span>
          )}

          {player.defuser && (
            <span className="mini-kit">
              KIT
            </span>
          )}

          {player.has_bomb && (
            <span className="mini-c4">
              C4
            </span>
          )}

          {player.utility?.map(
            (utility, index) => (
              <span
                key={
                  `${utility}-${index}`
                }
                className="mini-utility"
              >
                {getUtilityLabel(
                  utility,
                )}
              </span>
            ),
          )}
        </div>
      </div>
    </div>
  );
}

export default PlayerCard;