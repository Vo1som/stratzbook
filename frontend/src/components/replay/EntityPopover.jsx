import {
  useEffect,
  useRef,
} from "react";


function EntityPopover({
  entity,
  onClose,
}) {
  const popoverRef =
    useRef(null);


  useEffect(() => {
    if (!entity) {
      return;
    }

    popoverRef.current?.focus();
  }, [entity]);


  if (!entity) {
    return null;
  }

  const {
    type,
    data,
    x,
    y,
  } = entity;


  if (type === "player") {
    const weaponName =
      data.weapon?.name ??
      data.active_weapon_name ??
      "—";

    const armor =
      data.armor ?? 0;

    return (
      <div
        ref={popoverRef}
        className="entity-popover"
        role="dialog"
        aria-modal="true"
        aria-label={`Player details: ${data.name}`}
        tabIndex={-1}
        style={{
          left: `${x}px`,
          top: `${y}px`,
        }}
        onPointerDown={
          (event) => {
            event.stopPropagation();
          }
        }
        onClick={(event) => {
          event.stopPropagation();
        }}
      >
        <div className="entity-popover-header">
          <strong>
            {data.name}
          </strong>

          <button
            type="button"
            className="entity-popover-close"
            onClick={onClose}
            aria-label="Close player details"
          >
            ×
          </button>
        </div>


        <div className="entity-popover-row">
          <span>Team</span>

          <strong>
            {data.team === 2
              ? "Terrorists"
              : "Counter-Terrorists"}
          </strong>
        </div>


        <div className="entity-popover-row">
          <span>Health</span>

          <strong>
            {data.alive
              ? data.health ?? 0
              : "Dead"}
          </strong>
        </div>


        <div className="entity-popover-row">
          <span>Armor</span>

          <strong>
            {armor}
          </strong>
        </div>


        <div className="entity-popover-row">
          <span>Weapon</span>

          <strong>
            {weaponName}
          </strong>
        </div>


        {(data.helmet ||
          data.defuser ||
          data.has_bomb) && (
          <div className="entity-popover-tags">
            {data.helmet && (
              <span>Helmet</span>
            )}

            {data.defuser && (
              <span>Kit</span>
            )}

            {data.has_bomb && (
              <span>C4</span>
            )}
          </div>
        )}


        {data.utility?.length > 0 && (
          <div className="entity-popover-utility">
            <span>Utility</span>

            <div>
              {data.utility.map(
                (grenade, index) => (
                  <span
                    key={`${grenade}-${index}`}
                  >
                    {grenade}
                  </span>
                ),
              )}
            </div>
          </div>
        )}
      </div>
    );
  }


  return null;
}


export default EntityPopover;
