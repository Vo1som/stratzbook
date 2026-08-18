import PlayerCard from "./PlayerCard";

function Sidebar({
  roundNumber,
  frame,
}) {
  const terrorists =
    frame.players.filter(
      (player) => player.team === 2,
    );

  const counterTerrorists =
    frame.players.filter(
      (player) => player.team === 3,
    );

  return (
    <aside
      className="sidebar"
      aria-label="Round players"
    >
      <h2>
        Round {roundNumber}
      </h2>

      <div className="frame-meta">
        <div>
          Time:{" "}
          {frame.time.toFixed(2)} sec
        </div>

        <div>
          Tick: {frame.tick}
        </div>
      </div>

      <section>
        <h3 className="team-title">
          Terrorists
        </h3>

        <div className="player-list">
          {terrorists.map(
            (player) => (
              <PlayerCard
                key={player.steam_id}
                player={player}
              />
            ),
          )}
        </div>
      </section>

      <section>
        <h3 className="team-title ct-title">
          Counter-Terrorists
        </h3>

        <div className="player-list">
          {counterTerrorists.map(
            (player) => (
              <PlayerCard
                key={player.steam_id}
                player={player}
              />
            ),
          )}
        </div>
      </section>
    </aside>
  );
}

export default Sidebar;