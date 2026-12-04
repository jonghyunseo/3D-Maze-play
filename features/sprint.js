(() => {
  "use strict";

  window.MazeFeatures?.register({
    id: "sprint",
    name: "달리기 (Shift)",
    author: "starter",
    branch: "feat/sprint",
    status: "review",
    description: "Shift 키를 누르고 있는 동안 이동 속도가 1.75배 빨라지며, HUD에 달리기 상태 배지가 표시됩니다.",
    tags: ["이동", "조작", "대형맵"],
    apply(bridge) {
      let sprinting = false;
      const badge = document.createElement("div");
      badge.className = "feat-sprint-badge";
      badge.textContent = "달리기";
      badge.hidden = true;
      badge.style.cssText = [
        "position:absolute",
        "left:50%",
        "bottom:max(24px,env(safe-area-inset-bottom))",
        "transform:translateX(-50%)",
        "padding:6px 14px",
        "border:1px solid #ffd9a070",
        "border-radius:999px",
        "background:#1a1316d6",
        "color:#ffca85",
        "font-size:.78rem",
        "font-weight:750",
        "letter-spacing:.12em",
        "pointer-events:none"
      ].join(";");
      bridge.elements.hud.append(badge);

      function setSprint(active) {
        if (sprinting === active) return;
        sprinting = active;
        bridge.setSpeedModifier("feat-sprint", active ? 1.75 : 1);
        badge.hidden = !active;
      }

      window.addEventListener("keydown", event => {
        if (event.code === "ShiftLeft" || event.code === "ShiftRight") {
          if (bridge.getState().state === "playing") setSprint(true);
        }
      });
      window.addEventListener("keyup", event => {
        if (event.code === "ShiftLeft" || event.code === "ShiftRight") setSprint(false);
      });
      bridge.onStateChange(next => {
        if (next !== "playing") setSprint(false);
      });
    }
  });
})();
