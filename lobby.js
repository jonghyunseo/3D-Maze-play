(() => {
  "use strict";

  function displayTime(seconds) {
    const tenths = Math.max(0, Math.floor(seconds * 10));
    const minutes = Math.floor(tenths / 600).toString().padStart(2, "0");
    const remainder = Math.floor(tenths / 10 % 60).toString().padStart(2, "0");
    return minutes + ":" + remainder + "." + (tenths % 10);
  }

  function placeTile(node, index, columns, count, layout) {
    const row = Math.floor(index / columns);
    const offset = index % columns;
    const reverses = row % 2 === 1;
    const column = reverses ? columns - offset : offset + 1;
    node.style.setProperty("--" + layout + "-column", column);
    node.style.setProperty("--" + layout + "-row", row + 1);
    if (index + 1 < count) {
      node.dataset[layout + "Link"] = offset + 1 === columns
        ? "down"
        : reverses ? "left" : "right";
    }
  }

  function createMap(level) {
    const canvas = document.createElement("canvas");
    canvas.className = "lobby-map";
    canvas.width = canvas.height = 132;
    canvas.setAttribute("aria-hidden", "true");
    const ink = canvas.getContext("2d");
    if (!ink) return canvas;

    const scale = 120 / level.size;
    const edge = index => 6 + Math.floor(index * scale);
    const drawCell = (col, row) => ink.fillRect(edge(col), edge(row), edge(col + 1) - edge(col), edge(row + 1) - edge(row));
    ink.fillStyle = "#bc8858";
    level.grid.forEach((row, z) => row.forEach((tile, x) => {
      if (tile === 0) drawCell(x, z);
    }));
    ink.fillStyle = "#fff1d5";
    drawCell(Math.floor(level.start.x / level.cellSize), Math.floor(level.start.z / level.cellSize));
    ink.fillStyle = "#ffbd6e";
    drawCell(Math.floor(level.exit.x / level.cellSize), Math.floor(level.exit.z / level.cellSize));
    return canvas;
  }

  class MazeLobby {
    constructor(container, { play, back }) {
      this.container = container;
      this.count = window.MazeGame.stageCount;
      this.stagesPerTheme = window.MazeGame.stagesPerTheme;
      this.maps = new Map();

      container.innerHTML = `
        <div class="lobby-shell">
          <header class="lobby-header">
            <div>
              <h2 class="lobby-title">미로 지도</h2>
              <p class="lobby-progress"></p>
            </div>
            <button type="button" class="secondary lobby-back">처음 화면</button>
          </header>
          <div class="lobby-chart">
            <div class="lobby-themes">
              <div class="lobby-theme-heading">
                <h3 class="lobby-theme-name"></h3>
                <span class="lobby-theme-range"></span>
              </div>
              <nav class="lobby-theme-list" aria-label="미로 테마"></nav>
            </div>
            <ol class="lobby-route" aria-label="미로 목록"></ol>
          </div>
          <div class="lobby-actions">
            <div class="lobby-message" aria-live="polite">
              <p class="lobby-result" hidden></p>
              <p class="lobby-prompt" hidden></p>
            </div>
            <div class="lobby-buttons">
              <button type="button" class="primary lobby-play"></button>
              <button type="button" class="secondary lobby-later" hidden>나중에</button>
            </div>
          </div>
        </div>`;

      this.route = container.querySelector(".lobby-route");
      this.themeList = container.querySelector(".lobby-theme-list");
      this.themeName = container.querySelector(".lobby-theme-name");
      this.themeRange = container.querySelector(".lobby-theme-range");
      this.themeButtons = Array.from({ length: window.MazeGame.themeCount }, (_, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = index + 1;
        button.addEventListener("click", () => this.browseTheme(index));
        this.themeList.append(button);
        return button;
      });
      this.progress = container.querySelector(".lobby-progress");
      this.playButton = container.querySelector(".lobby-play");
      this.laterButton = container.querySelector(".lobby-later");
      this.result = container.querySelector(".lobby-result");
      this.prompt = container.querySelector(".lobby-prompt");
      container.querySelector(".lobby-back").addEventListener("click", back);
      this.playButton.addEventListener("click", event => {
        if (this.canPlay(this.selection)) play(this.selection, event);
      });
      this.laterButton.addEventListener("click", () => {
        this.askToContinue = false;
        this.updateControls();
        this.playButton.focus({ preventScroll: true });
      });
      this.route.addEventListener("click", event => {
        const tile = event.target.closest(".lobby-tile");
        if (!tile) return;
        const stage = Number(tile.dataset.stage);
        if (!this.canPlay(stage)) return;
        this.selection = stage;
        this.askToContinue = false;
        this.updateControls();
      });
    }

    canPlay(stage) {
      if (!Number.isInteger(stage) || stage < 1 || stage > this.count) return false;
      if (this.unlockAll) return true;
      if (this.activeStage) return stage === this.activeStage;
      return this.records[stage - 1] !== null || stage === this.suggestedStage;
    }

    show({ records, seed, justCleared = null, suggestedStage = null, activeStage = null, clearTime = null, unlockAll = false }) {
      this.unlockAll = Boolean(unlockAll);
      this.records = Array.from({ length: this.count }, (_, index) => {
        const time = records?.[index];
        return Number.isFinite(time) && time >= 0 ? time : null;
      });
      if (this.seed !== seed) {
        this.seed = seed;
        this.maps.clear();
      }
      this.justCleared = justCleared;
      this.suggestedStage = suggestedStage;
      this.activeStage = activeStage;
      this.clearTime = clearTime;
      this.completedCount = this.records.filter(time => time !== null).length;
      this.askToContinue = !!justCleared && !!suggestedStage && !activeStage;
      const firstCompleted = this.records.findIndex(time => time !== null) + 1;
      this.selection = activeStage || suggestedStage || justCleared || firstCompleted;

      this.progress.textContent = "완료  " + this.completedCount + " / " + this.count;
      this.renderTheme(window.MazeGame.themeForStage(justCleared || this.selection || 1).index);
      this.updateControls();
      this.container.scrollTop = 0;
      this.playButton.focus({ preventScroll: true });
    }

    browseTheme(index) {
      if (index === this.themeIndex) return;
      const first = index * this.stagesPerTheme + 1;
      const last = Math.min(first + this.stagesPerTheme - 1, this.count);
      const next = this.activeStage || this.suggestedStage;
      this.selection = next >= first && next <= last ? next : null;
      if (this.selection === null) {
        for (let stage = first; stage <= last; stage++) {
          if (!this.canPlay(stage)) continue;
          this.selection = stage;
          break;
        }
      }
      this.askToContinue = false;
      this.renderTheme(index);
      this.updateControls();
    }

    renderTheme(index) {
      this.themeIndex = index;
      this.themeButtons.forEach((button, theme) => {
        const start = theme * this.stagesPerTheme;
        const records = this.records.slice(start, start + this.stagesPerTheme);
        const completed = records.filter(time => time !== null).length;
        const { name } = window.MazeGame.themeForStage(start + 1);
        button.setAttribute("aria-label", name + ", " + completed + " / " + records.length + " 완료");
        button.setAttribute("aria-pressed", String(theme === index));
        const next = this.activeStage || this.suggestedStage;
        button.dataset.status = completed === records.length ? "complete" :
          (this.unlockAll || (next > start && next <= start + records.length)) ? "available" : "locked";
      });

      const start = index * this.stagesPerTheme;
      const records = this.records.slice(start, start + this.stagesPerTheme);
      const { name } = window.MazeGame.themeForStage(start + 1);
      this.themeName.textContent = name;
      this.themeRange.textContent = (start + 1) + "–" + (start + records.length);
      this.route.setAttribute("aria-label", name + " 미로 목록");
      this.route.replaceChildren(...records.map((time, offset) => this.createTile(time, start + offset + 1, offset, records.length)));

      const active = this.themeButtons[index];
      this.themeList.scrollLeft = active.offsetLeft + (active.offsetWidth - this.themeList.clientWidth) / 2;
    }

    createTile(time, stage, index, count) {
      const complete = time !== null;
      const playable = this.canPlay(stage);
      const item = document.createElement("li");
      item.className = "lobby-node";
      placeTile(item, index, 5, count, "wide");
      placeTile(item, index, 2, count, "compact");
      item.dataset.complete = String(complete);

      const button = document.createElement("button");
      button.type = "button";
      button.className = "lobby-tile";
      button.dataset.stage = stage;
      button.dataset.status = complete ? "complete" : playable ? "available" : "locked";
      button.disabled = !playable;
      if (stage === this.justCleared && complete) button.dataset.newlyCleared = "true";

      const summary = document.createElement("span");
      summary.className = "lobby-tile-summary";
      const number = document.createElement("span");
      number.className = "lobby-stage-number";
      number.textContent = String(stage).padStart(2, "0");
      summary.append(number);
      button.append(summary);

      let description = stage === this.activeStage ? "진행 중" : playable ? "도전 가능" : "잠김";
      if (complete) {
        const record = document.createElement("time");
        record.className = "lobby-record";
        record.dateTime = "PT" + (Math.floor(time * 10) / 10) + "S";
        record.textContent = displayTime(time);
        summary.append(record);
        if (!this.maps.has(stage)) {
          this.maps.set(stage, createMap(window.MazeGame.createLevel(stage, this.seed)));
        }
        button.append(this.maps.get(stage));
        description = "완료, 최고 기록 " + displayTime(time);
        if (stage === this.activeStage) description += ", 재도전 진행 중";
      } else {
        const symbol = document.createElement("span");
        symbol.className = "lobby-symbol";
        symbol.setAttribute("aria-hidden", "true");
        button.append(symbol);
      }
      button.setAttribute("aria-label", "미로 " + stage + ", " + description);
      if (playable) button.setAttribute("aria-pressed", String(stage === this.selection));
      item.append(button);
      return item;
    }

    updateControls() {
      for (const tile of this.route.querySelectorAll(".lobby-tile:not(:disabled)")) {
        tile.setAttribute("aria-pressed", String(Number(tile.dataset.stage) === this.selection));
      }

      const allCompleted = this.completedCount === this.count;
      const showTime = this.justCleared && Number.isFinite(this.clearTime);
      this.result.hidden = !allCompleted && !showTime;
      if (allCompleted) this.result.textContent = "모든 미로 완료";
      else if (showTime) this.result.textContent = "미로 " + this.justCleared + " 완료  ·  " + displayTime(this.clearTime);

      this.prompt.hidden = !this.askToContinue;
      this.prompt.textContent = this.askToContinue ? "미로 " + this.suggestedStage + "에 도전할까요?" : "";
      this.laterButton.hidden = !this.askToContinue;
      this.playButton.hidden = !this.canPlay(this.selection);
      if (this.playButton.hidden) return;

      const selected = "미로 " + this.selection;
      if (this.askToContinue) this.playButton.textContent = "도전";
      else if (this.selection === this.activeStage) this.playButton.textContent = selected + " 계속하기";
      else if (this.records[this.selection - 1] !== null) this.playButton.textContent = selected + " 다시 도전";
      else this.playButton.textContent = selected + " 도전";
    }
  }

  window.MazeLobby = MazeLobby;
})();
