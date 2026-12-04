(() => {
  "use strict";

  const fishToken = '<span class="fish-token" aria-hidden="true"></span>';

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
    constructor(container, { play, back, shop, getOneHand, toggleOneHand }) {
      this.container = container;
      this.count = window.MazeGame.stageCount;
      this.stagesPerTheme = window.MazeGame.stagesPerTheme;
      this.maps = new Map();
      this.shop = shop;
      this.getOneHand = getOneHand;

      container.innerHTML = `
        <div class="lobby-shell">
          <header class="lobby-header">
            <div>
              <h2 class="lobby-title">미로 지도</h2>
              <div class="lobby-meta">
                <p class="lobby-progress"></p>
                <p class="lobby-wallet shop-wallet">${fishToken} 붕어빵 <span class="shop-balance"></span></p>
              </div>
            </div>
            <div class="lobby-header-controls">
              <button type="button" class="secondary lobby-one-hand" aria-label="한 손 조작" aria-pressed="false" hidden>
                한 손 조작 <strong></strong>
              </button>
              <button type="button" class="secondary lobby-shop-open">꾸미기 상점</button>
              <button type="button" class="secondary lobby-back">처음 화면</button>
            </div>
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
        </div>
        <section class="shop-shell" aria-labelledby="shop-title" hidden>
          <header class="shop-header">
            <div>
              <h2 id="shop-title" class="lobby-title" tabindex="-1">꾸미기 상점</h2>
              <p class="shop-wallet">${fishToken} 붕어빵 <span class="shop-balance"></span></p>
            </div>
            <button type="button" class="secondary shop-back">미로 지도로</button>
          </header>
          <ul class="shop-items"></ul>
          <p class="shop-message" role="status"></p>
          <dialog class="shop-preview-dialog" aria-labelledby="shop-preview-title">
            <header class="shop-preview-header">
              <h3 id="shop-preview-title"></h3>
              <button type="button" class="shop-preview-close" autofocus>닫기</button>
            </header>
            <div class="shop-preview-stage">
              <canvas class="shop-preview-canvas" role="img"></canvas>
              <p class="shop-preview-fallback" hidden>착용 미리보기를 불러오지 못했어요.</p>
            </div>
            <button type="button" class="shop-preview-turn">돌려보기</button>
          </dialog>
        </section>`;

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
      this.lobbyShell = container.querySelector(".lobby-shell");
      this.oneHandButton = container.querySelector(".lobby-one-hand");
      this.oneHandState = this.oneHandButton.querySelector("strong");
      if (typeof toggleOneHand === "function") {
        this.oneHandButton.hidden = false;
        this.oneHandButton.addEventListener("click", () => this.updateOneHand(toggleOneHand()));
      }
      this.wallets = container.querySelectorAll(".shop-balance");
      this.shopOpenButton = container.querySelector(".lobby-shop-open");
      this.shopPanel = container.querySelector(".shop-shell");
      this.shopTitle = container.querySelector("#shop-title");
      this.shopMessage = container.querySelector(".shop-message");
      this.previewDialog = container.querySelector(".shop-preview-dialog");
      this.previewTitle = container.querySelector("#shop-preview-title");
      this.previewCanvas = container.querySelector(".shop-preview-canvas");
      this.previewFallback = container.querySelector(".shop-preview-fallback");
      this.previewTurn = container.querySelector(".shop-preview-turn");
      container.querySelector(".shop-preview-close").addEventListener("click", () => this.previewDialog.close());
      this.previewTurn.addEventListener("click", () => {
        this.previewAngle += Math.PI / 2;
        this.renderShopPreview();
      });
      this.previewDialog.addEventListener("close", () => {
        if (this.previewDialog.open) return;
        this.previewRenderer?.dispose();
        this.previewRenderer = null;
        if (!this.shopPanel.hidden) this.previewTrigger?.focus({ preventScroll: true });
      });
      window.addEventListener("resize", () => this.renderShopPreview());
      this.shopOpenButton.addEventListener("click", () => this.openShop());
      container.querySelector(".shop-back").addEventListener("click", () => this.closeShop());
      container.addEventListener("keydown", event => {
        if (event.key === "Escape" && !event.repeat && !this.shopPanel.hidden && !this.previewDialog.open) {
          event.preventDefault();
          this.closeShop();
        }
      });
      const shopList = container.querySelector(".shop-items");
      this.shopCards = this.shop.items.map(item => this.createShopCard(shopList, item));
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
      this.closeShop(false);
      this.shop.refresh();
      this.updateWallets();
      if (this.getOneHand) this.updateOneHand(this.getOneHand());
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

    updateOneHand(enabled) {
      this.oneHandButton.setAttribute("aria-pressed", String(enabled));
      this.oneHandState.textContent = enabled ? "켜짐" : "꺼짐";
    }

    updateWallets() {
      for (const wallet of this.wallets) wallet.textContent = this.shop.balance + "개";
    }

    openShop() {
      this.lobbyScroll = this.container.scrollTop;
      this.shop.refresh();
      this.shopMessage.textContent = "미로에 숨은 붕어빵으로 아이템을 살 수 있어요.";
      this.updateShopCards();
      this.lobbyShell.hidden = true;
      this.shopPanel.hidden = false;
      this.container.scrollTop = 0;
      this.shopTitle.focus({ preventScroll: true });
    }

    closeShop(restoreFocus = true) {
      this.shopPanel.hidden = true;
      if (this.previewDialog.open) this.previewDialog.close();
      this.lobbyShell.hidden = false;
      if (restoreFocus) {
        this.container.scrollTop = this.lobbyScroll;
        this.shopOpenButton.focus({ preventScroll: true });
      }
    }

    openShopPreview(item, trigger) {
      this.previewFailed = false;
      this.previewCanvas.hidden = false;
      this.previewTurn.hidden = false;
      this.previewFallback.hidden = true;
      this.previewItem = item;
      this.previewTrigger = trigger;
      this.previewAngle = 0;
      this.previewTitle.textContent = item.name + " 착용 미리보기";
      this.previewCanvas.setAttribute("aria-label", "고양이 착용 모습 · " + item.name);
      this.previewDialog.showModal();
      this.renderShopPreview();
    }

    renderShopPreview() {
      if (!this.previewDialog.open || this.previewFailed) return;
      try {
        this.previewRenderer ??= new window.MazeShopPreview(this.previewCanvas);
        this.previewRenderer.renderPreview(this.previewItem.id, this.previewAngle);
      } catch {
        this.previewFailed = true;
        this.previewCanvas.hidden = true;
        this.previewTurn.hidden = true;
        this.previewFallback.hidden = false;
      }
    }

    createShopCard(list, item) {
      const card = document.createElement("li");
      card.className = "shop-card";
      card.dataset.item = item.id;
      card.innerHTML = `
        <button class="shop-art" type="button" aria-haspopup="dialog">
          <span class="shop-item-shape" aria-hidden="true"></span>
          <span class="shop-preview-caption">미리보기</span>
        </button>
        <div class="shop-card-details">
          <h3 class="shop-item-name"></h3>
          <p class="shop-price">${fishToken} <span></span></p>
          <p class="shop-item-status"></p>
          <button class="primary shop-use" type="button"></button>
        </div>`;
      card.querySelector(".shop-item-name").textContent = item.name;
      if (item.id === "fish-badge") card.querySelector(".shop-item-shape").classList.add("fish-token");
      const price = card.querySelector(".shop-price");
      price.lastElementChild.textContent = "붕어빵 " + item.cost + "개";
      const status = card.querySelector(".shop-item-status");
      const button = card.querySelector(".shop-use");
      const preview = card.querySelector(".shop-art");
      preview.setAttribute("aria-label", item.name + " 착용 미리보기");
      card.addEventListener("click", event => {
        if (!button.contains(event.target)) this.openShopPreview(item, preview);
      });
      button.addEventListener("click", () => {
        const wasOwned = this.shop.owns(item.id);
        const changed = this.shop.use(item.id);
        if (!changed) {
          this.shopMessage.textContent = "붕어빵이 부족해요.";
        } else if (!wasOwned) {
          this.shopMessage.textContent = item.name + " 구매 및 장착 완료";
        } else {
          this.shopMessage.textContent = item.name + (this.shop.equipped === item.id ? " 장착 완료" : " 장착 해제");
        }
        this.updateShopCards();
      });
      list.append(card);
      return { item, card, price, status, button };
    }

    updateShopCards() {
      this.updateWallets();
      for (const { item, card, price, status, button } of this.shopCards) {
        const owned = this.shop.owns(item.id);
        const equipped = this.shop.equipped === item.id;
        const shortfall = Math.max(0, item.cost - this.shop.balance);
        const action = equipped ? "장착 해제" : owned ? "장착" : "구매";
        card.dataset.equipped = String(equipped);
        price.hidden = owned;
        status.textContent = equipped ? "장착 중" : owned ? "보유 중" : shortfall ? "붕어빵 " + shortfall + "개 부족" : "";
        status.hidden = !status.textContent;
        button.textContent = action;
        button.setAttribute("aria-label", item.name + " " + action);
        button.disabled = !owned && shortfall > 0;
      }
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
