(() => {
  "use strict";

  const DEV_STORAGE_KEY = "jangwang.dev";
  const THEME_NAMES = [
    "석양 성벽", "침수 회랑", "이끼 정원", "백석 신전", "용광로",
    "빙결 동굴", "폐광", "수정 지대", "황혼 폐허", "흑요 미궁"
  ];

  function isEnabled(search = typeof location !== "undefined" ? location.search : "") {
    const params = new URLSearchParams(search);
    if (params.get("dev") === "0") return false;
    if (params.get("dev") === "1") return true;
    try {
      return localStorage.getItem(DEV_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  }

  function solvePath(level, fromCol, fromRow) {
    if (!level?.grid) return [];
    const { grid, size, cellSize, exit } = level;
    const startCol = Math.max(0, Math.min(size - 1, fromCol));
    const startRow = Math.max(0, Math.min(size - 1, fromRow));
    const goalCol = Math.floor(exit.x / cellSize);
    const goalRow = Math.floor(exit.z / cellSize);
    if (grid[startRow]?.[startCol] !== 0 || grid[goalRow]?.[goalCol] !== 0) return [];

    const start = startRow * size + startCol;
    const goal = goalRow * size + goalCol;
    const parents = new Int32Array(size * size).fill(-1);
    const queue = new Int32Array(size * size);
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    parents[start] = start;

    while (head < tail) {
      const cell = queue[head++];
      if (cell === goal) break;
      const col = cell % size;
      const row = Math.floor(cell / size);
      for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
        const nc = col + dx;
        const nr = row + dz;
        if (grid[nr]?.[nc] !== 0) continue;
        const next = nr * size + nc;
        if (parents[next] !== -1) continue;
        parents[next] = cell;
        queue[tail++] = next;
      }
    }

    if (parents[goal] === -1) return [];
    const path = [];
    for (let cell = goal; cell !== start; cell = parents[cell]) {
      path.push({ col: cell % size, row: Math.floor(cell / size) });
    }
    path.push({ col: startCol, row: startRow });
    path.reverse();
    return path;
  }

  function init(bridge) {
    if (!bridge || !isEnabled()) return;

    bridge.setOption("protectSave", true);

    const activeFeatures = window.MazeFeatures?.getActiveIds?.() || [];
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "dev-toggle";
    toggle.title = "개발자 패널 열기/닫기 (` 또는 F9)";
    toggle.innerHTML = `<span class="dev-toggle-dot" aria-hidden="true"></span>DEV` +
      (activeFeatures.length ? ` · ${activeFeatures.length}F` : "");

    const panel = document.createElement("aside");
    panel.className = "dev-panel";
    panel.setAttribute("aria-label", "개발자 도구");
    panel.hidden = true;

    const escapeHtml = text => String(text)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

    const inFrame = window.self !== window.top;
    panel.innerHTML = `
      <div class="dev-panel-head">
        <span class="dev-panel-title">DEV MODE</span>
        ${inFrame ? "" : '<a class="dev-panel-link" href="dev.html">개발 포털 열기</a>'}
      </div>
      ${activeFeatures.length ? `
        <div class="dev-section">
          <div class="dev-label"><span>활성 피처</span><span>${activeFeatures.length}개</span></div>
          <div class="dev-chips">${activeFeatures.map(id => `<span class="dev-chip">${escapeHtml(id)}</span>`).join("")}</div>
        </div>
      ` : ""}
      <div class="dev-section">
        <div class="dev-label"><span>실시간 상태</span><span class="dev-fps">-- FPS</span></div>
        <div class="dev-stats">
          <div>스테이지: <b class="dev-stat-stage">-</b></div>
          <div>테마: <b class="dev-stat-theme">-</b></div>
          <div>셀: <b class="dev-stat-cell">-</b></div>
          <div>시선: <b class="dev-stat-yaw">-</b></div>
          <div>좌표: <b class="dev-stat-pos">-</b></div>
          <div>분필: <b class="dev-stat-chalk">-</b></div>
        </div>
      </div>
      <div class="dev-section">
        <div class="dev-label">
          <span>미니맵 · 정답 경로</span>
          <label class="dev-check"><input type="checkbox" class="dev-show-path" checked>경로</label>
        </div>
        <div class="dev-map-wrap">
          <canvas class="dev-map" width="220" height="220"></canvas>
        </div>
      </div>
      <div class="dev-section">
        <div class="dev-label"><span>스테이지 / 테마 점프</span></div>
        <div class="dev-row">
          <button type="button" class="dev-btn dev-prev">-1</button>
          <input type="number" class="dev-input dev-stage-input" min="1" max="100" value="1">
          <button type="button" class="dev-btn dev-jump">이동</button>
          <button type="button" class="dev-btn dev-next">+1</button>
        </div>
        <div class="dev-themes">
          ${THEME_NAMES.map((name, i) => `<button type="button" class="dev-btn dev-theme-btn" data-theme="${i}" title="${i * 10 + 1}단계 · ${name}">T${i + 1}</button>`).join("")}
        </div>
        <label class="dev-check"><input type="checkbox" class="dev-unlock-all">로비 전체 스테이지 해금</label>
      </div>
      <div class="dev-section">
        <div class="dev-label"><span>이동 · 테스트 치트</span></div>
        <div class="dev-row">
          <button type="button" class="dev-btn dev-speed active" data-speed="1">1x</button>
          <button type="button" class="dev-btn dev-speed" data-speed="2">2x</button>
          <button type="button" class="dev-btn dev-speed" data-speed="4">4x</button>
          <button type="button" class="dev-btn dev-exit-tp">출구 앞</button>
          <button type="button" class="dev-btn dev-clear-now">즉시 클리어</button>
          <button type="button" class="dev-btn dev-restart">재시작</button>
        </div>
        <label class="dev-check"><input type="checkbox" class="dev-noclip">벽 통과 (No-clip)</label>
        <div class="dev-row">
          <label class="dev-check"><input type="checkbox" class="dev-inf-chalk">분필 무제한</label>
          <button type="button" class="dev-btn dev-reset-chalk">분필 지우기</button>
        </div>
      </div>
      <div class="dev-section">
        <div class="dev-label"><span>시드 · 세이브 보호</span></div>
        <div class="dev-row">
          <input type="number" class="dev-input dev-seed-input" placeholder="시드 번호">
          <button type="button" class="dev-btn dev-seed-apply">적용</button>
          <button type="button" class="dev-btn dev-seed-random">랜덤</button>
        </div>
        <div class="dev-row" style="justify-content:space-between;">
          <label class="dev-check"><input type="checkbox" class="dev-protect-save" checked>실제 세이브 보호</label>
          <button type="button" class="dev-btn danger dev-reset-save">세이브 초기화</button>
        </div>
      </div>
    `;

    document.body.append(toggle, panel);

    const $ = selector => panel.querySelector(selector);
    const mapCanvas = $(".dev-map");
    const mapCtx = mapCanvas.getContext("2d");
    const stageInput = $(".dev-stage-input");
    const seedInput = $(".dev-seed-input");
    const showPathCheck = $(".dev-show-path");
    const fpsEl = $(".dev-fps");
    const statStage = $(".dev-stat-stage");
    const statTheme = $(".dev-stat-theme");
    const statCell = $(".dev-stat-cell");
    const statYaw = $(".dev-stat-yaw");
    const statPos = $(".dev-stat-pos");
    const statChalk = $(".dev-stat-chalk");

    let cachedPathKey = "";
    let cachedPath = [];
    let fpsFrames = 0;
    let fpsStart = performance.now();

    function stopPropagation(event) {
      event.stopPropagation();
    }
    panel.addEventListener("keydown", stopPropagation);
    panel.addEventListener("pointerdown", stopPropagation);
    toggle.addEventListener("pointerdown", stopPropagation);

    function syncInputs() {
      const info = bridge.getState();
      stageInput.value = String(info.stage);
      seedInput.value = String(info.seed);
      panel.querySelectorAll(".dev-theme-btn").forEach(btn => {
        btn.classList.toggle("active", Number(btn.dataset.theme) === info.theme.index);
      });
    }

    function togglePanel(force) {
      const next = typeof force === "boolean" ? force : panel.hidden;
      panel.hidden = !next;
      if (!panel.hidden) {
        if (document.pointerLockElement) document.exitPointerLock?.();
        syncInputs();
      }
    }

    toggle.addEventListener("click", () => togglePanel());
    window.addEventListener("keydown", event => {
      if ((event.code === "Backquote" || event.code === "F9") && !event.repeat &&
          !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        togglePanel();
      }
    });

    $(".dev-jump").addEventListener("click", () => {
      bridge.jumpToStage(stageInput.value, true);
      syncInputs();
    });
    $(".dev-prev").addEventListener("click", () => {
      const { stage } = bridge.getState();
      bridge.jumpToStage(Math.max(1, stage - 1), true);
      syncInputs();
    });
    $(".dev-next").addEventListener("click", () => {
      const { stage, stageCount } = bridge.getState();
      bridge.jumpToStage(Math.min(stageCount, stage + 1), true);
      syncInputs();
    });
    panel.querySelectorAll(".dev-theme-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const themeIndex = Number(btn.dataset.theme);
        bridge.jumpToStage(themeIndex * 10 + 1, true);
        syncInputs();
      });
    });

    $(".dev-unlock-all").addEventListener("change", event => {
      bridge.setOption("unlockAll", event.target.checked);
    });
    panel.querySelectorAll(".dev-speed").forEach(btn => {
      btn.addEventListener("click", () => {
        const speed = Number(btn.dataset.speed);
        bridge.setOption("speedMultiplier", speed);
        panel.querySelectorAll(".dev-speed").forEach(other => {
          other.classList.toggle("active", other === btn);
        });
      });
    });
    $(".dev-noclip").addEventListener("change", event => {
      bridge.setOption("noClip", event.target.checked);
    });
    $(".dev-inf-chalk").addEventListener("change", event => {
      bridge.setOption("infiniteChalk", event.target.checked);
    });
    $(".dev-reset-chalk").addEventListener("click", () => bridge.resetChalk());
    $(".dev-exit-tp").addEventListener("click", () => {
      if (bridge.getState().state !== "playing") bridge.jumpToStage(bridge.getState().stage, true);
      bridge.teleportToExit();
    });
    $(".dev-clear-now").addEventListener("click", () => bridge.clearStageNow());
    $(".dev-restart").addEventListener("click", () => bridge.restartStage());

    $(".dev-seed-apply").addEventListener("click", () => {
      bridge.setSeed(seedInput.value);
      cachedPathKey = "";
      syncInputs();
    });
    $(".dev-seed-random").addEventListener("click", () => {
      const randomSeed = crypto.getRandomValues(new Uint32Array(1))[0];
      bridge.setSeed(randomSeed);
      cachedPathKey = "";
      syncInputs();
    });
    $(".dev-protect-save").addEventListener("change", event => {
      bridge.setOption("protectSave", event.target.checked);
    });
    $(".dev-reset-save").addEventListener("click", () => {
      if (confirm("로컬에 저장된 캠페인 기록과 시드를 초기화할까요?")) {
        bridge.resetCampaign();
        syncInputs();
      }
    });

    function drawDevMap(level, player) {
      if (!mapCtx || !level || !player) return;
      const w = mapCanvas.width;
      const h = mapCanvas.height;
      mapCtx.fillStyle = "#0b080b";
      mapCtx.fillRect(0, 0, w, h);

      const pad = 6;
      const span = w - pad * 2;
      const scale = span / level.size;
      const edge = i => pad + Math.floor(i * scale);
      const cellRect = (c, r) => mapCtx.fillRect(edge(c), edge(r), Math.max(1, edge(c + 1) - edge(c)), Math.max(1, edge(r + 1) - edge(r)));

      mapCtx.fillStyle = "#4d3a35";
      for (let r = 0; r < level.size; r++) {
        for (let c = 0; c < level.size; c++) {
          if (level.grid[r][c] === 0) cellRect(c, r);
        }
      }

      const col = Math.floor(player.x / level.cellSize);
      const row = Math.floor(player.z / level.cellSize);

      if (showPathCheck.checked) {
        const key = `${level.stage}:${level.seed}:${col}:${row}`;
        if (key !== cachedPathKey) {
          cachedPathKey = key;
          cachedPath = solvePath(level, col, row);
        }
        if (cachedPath.length > 1) {
          mapCtx.strokeStyle = "#ffca85";
          mapCtx.lineWidth = Math.max(1.5, scale * 0.34);
          mapCtx.lineCap = "round";
          mapCtx.lineJoin = "round";
          mapCtx.beginPath();
          cachedPath.forEach((pt, idx) => {
            const cx = pad + (pt.col + 0.5) * scale;
            const cy = pad + (pt.row + 0.5) * scale;
            if (idx === 0) mapCtx.moveTo(cx, cy);
            else mapCtx.lineTo(cx, cy);
          });
          mapCtx.stroke();
        }
      }

      mapCtx.fillStyle = "#67e8f9";
      for (const landmark of level.landmarks || []) {
        cellRect(landmark.column, landmark.row);
      }

      mapCtx.fillStyle = "#fff1d5";
      cellRect(Math.floor(level.start.x / level.cellSize), Math.floor(level.start.z / level.cellSize));

      mapCtx.fillStyle = "#fb923c";
      cellRect(Math.floor(level.exit.x / level.cellSize), Math.floor(level.exit.z / level.cellSize));

      const px = pad + (player.x / (level.size * level.cellSize)) * span;
      const py = pad + (player.z / (level.size * level.cellSize)) * span;
      mapCtx.save();
      mapCtx.translate(px, py);
      mapCtx.rotate(-player.yaw);
      mapCtx.fillStyle = "#4ade80";
      mapCtx.beginPath();
      mapCtx.moveTo(0, 5.5);
      mapCtx.lineTo(-4, -4);
      mapCtx.lineTo(4, -4);
      mapCtx.closePath();
      mapCtx.fill();
      mapCtx.restore();
    }

    bridge.onLevelLoad(() => {
      cachedPathKey = "";
      syncInputs();
    });

    bridge.onFrame(({ now, level, player }) => {
      fpsFrames += 1;
      if (now - fpsStart >= 450) {
        const fps = Math.round((fpsFrames * 1000) / (now - fpsStart));
        const ms = ((now - fpsStart) / fpsFrames).toFixed(1);
        fpsEl.textContent = `${fps} FPS (${ms}ms)`;
        fpsFrames = 0;
        fpsStart = now;
      }
      if (panel.hidden || !level || !player) return;
      const info = bridge.getState();
      const col = Math.floor(player.x / level.cellSize);
      const row = Math.floor(player.z / level.cellSize);
      const deg = ((Math.round((player.yaw * 180) / Math.PI) % 360) + 360) % 360;
      statStage.textContent = `${info.stage}/${info.stageCount} (${level.size}×${level.size})`;
      statTheme.textContent = info.theme.name;
      statCell.textContent = `(${col}, ${row})`;
      statYaw.textContent = `${deg}°`;
      statPos.textContent = `${player.x.toFixed(1)}, ${player.z.toFixed(1)}`;
      statChalk.textContent = info.options.infiniteChalk
        ? `${info.markedCount}/∞`
        : `${info.markedCount}/${info.options.chalkLimit}`;
      drawDevMap(level, player);
    });

    syncInputs();
  }

  window.MazeDev = {
    isEnabled,
    solvePath,
    init,
    enable() {
      localStorage.setItem(DEV_STORAGE_KEY, "1");
      location.reload();
    },
    disable() {
      localStorage.removeItem(DEV_STORAGE_KEY);
      location.reload();
    }
  };
})();
