(() => {
  "use strict";

  window.MazeFeatures?.register({
    id: "minimap-hud",
    name: "탐험 미니맵 HUD (N)",
    author: "starter",
    branch: "feat/minimap-hud",
    status: "draft",
    description: "직접 걸어간 통로만 밝혀지는 탐험형 미니맵을 우측 상단에 표시합니다. N 키로 숨기거나 켤 수 있습니다.",
    tags: ["탐색", "HUD"],
    apply(bridge) {
      const wrap = document.createElement("div");
      wrap.className = "feat-minimap";
      wrap.style.cssText = [
        "position:absolute",
        "right:var(--right)",
        "top:calc(var(--top) + 56px)",
        "width:min(148px, 36dvh)",
        "padding:8px",
        "border:1px solid #fce2c248",
        "border-radius:4px",
        "background:#140f12cf",
        "backdrop-filter:blur(6px)",
        "pointer-events:none",
        "display:grid",
        "gap:4px"
      ].join(";");

      const label = document.createElement("div");
      label.textContent = "탐험 지도 (N)";
      label.style.cssText = "font-size:.7rem;letter-spacing:.08em;color:#ddd0c3;text-align:center;";

      const canvas = document.createElement("canvas");
      canvas.width = 132;
      canvas.height = 132;
      canvas.style.cssText = "width:100%;height:auto;display:block;border-radius:2px;background:#0d0a0d;";
      const ctx = canvas.getContext("2d");

      wrap.append(canvas, label);
      bridge.elements.hud.append(wrap);

      let visited = new Set();
      let visible = true;
      let lastCellKey = "";

      function revealAround(level, col, row) {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const nr = row + dr;
            const nc = col + dc;
            if (level.grid[nr]?.[nc] === 0) visited.add(nr * level.size + nc);
          }
        }
      }

      function draw(level, player) {
        if (!ctx || !level || !player || !visible) return;
        ctx.fillStyle = "#0d0a0d";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const pad = 6;
        const scale = (canvas.width - pad * 2) / level.size;
        const edge = i => pad + Math.floor(i * scale);
        const fillCell = (c, r) => ctx.fillRect(edge(c), edge(r), Math.max(1, edge(c + 1) - edge(c)), Math.max(1, edge(r + 1) - edge(r)));

        ctx.fillStyle = "#946d49";
        for (const index of visited) {
          const r = Math.floor(index / level.size);
          const c = index % level.size;
          fillCell(c, r);
        }

        const startCol = Math.floor(level.start.x / level.cellSize);
        const startRow = Math.floor(level.start.z / level.cellSize);
        ctx.fillStyle = "#fff1d5";
        fillCell(startCol, startRow);

        const px = pad + (player.x / (level.size * level.cellSize)) * (canvas.width - pad * 2);
        const py = pad + (player.z / (level.size * level.cellSize)) * (canvas.height - pad * 2);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(-(player.facingYaw ?? player.yaw));
        ctx.fillStyle = "#ffca85";
        ctx.beginPath();
        ctx.moveTo(0, 5);
        ctx.lineTo(-3.5, -4);
        ctx.lineTo(3.5, -4);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      bridge.onLevelLoad(({ level, player }) => {
        visited = new Set();
        lastCellKey = "";
        if (level && player) {
          revealAround(level, Math.floor(player.x / level.cellSize), Math.floor(player.z / level.cellSize));
          draw(level, player);
        }
      });

      bridge.onFrame(({ state, level, player }) => {
        if (state !== "playing" || !level || !player) return;
        const col = Math.floor(player.x / level.cellSize);
        const row = Math.floor(player.z / level.cellSize);
        const key = row + ":" + col;
        if (key !== lastCellKey) {
          lastCellKey = key;
          revealAround(level, col, row);
        }
        draw(level, player);
      });

      window.addEventListener("keydown", event => {
        if (event.code === "KeyN" && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey &&
            bridge.getState().state === "playing") {
          visible = !visible;
          wrap.hidden = !visible;
        }
      });
    }
  });
})();
