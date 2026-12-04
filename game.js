(() => {
  "use strict";

  const STAGES = window.MazeGame.stageCount;
  const CHALK_LIMIT = 3;
  const GAIT_STRIDE = 1.54;
  const COIN_PICKUP_RADIUS = 0.62;
  const AUTO_PITCH = 0.16;
  const MEOW_DURATION = 0.8;
  const CAMPAIGN_KEY = "jangwang.campaign.v1";
  const SOUND_KEY = "jangwang.sound.v1";
  const QUALITY_KEY = "jangwang.high-quality.v1";
  const ONE_HAND_KEY = "jangwang.one-hand.v1";
  const keys = new Set();
  const movementKeys = new Set([
    "KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"
  ]);
  const elements = Object.fromEntries([
    "game", "scene", "hud", "stage-count", "clock", "pause", "stick", "stick-knob", "look-tip", "look-tip-label",
    "title-screen", "start", "load-error", "pause-screen", "resume", "sound", "quality", "pause-lobby", "pause-one-hand",
    "chalk-button", "chalk-count", "chalk-hint", "chalk-screen", "chalk-title", "chalk-pad",
    "chalk-cancel", "chalk-clear", "chalk-save", "lobby-screen", "announcement", "coin-balance", "coin-notice", "meow"
  ].map(id => [id, document.getElementById(id)]));
  const { game, scene, hud, clock, pause, stick, start, resume, sound, meow } = elements;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const coarsePointer = matchMedia("(pointer: coarse)");
  const joystick = { pointer: null, originX: 0, originY: 0, x: 0, z: 0 };
  const aim = { pointer: null, x: 0, y: 0 };
  let state = "loading";
  let renderer;
  let stage = 1;
  let runtime;
  let level;
  let stageCoins = [];
  let player;
  let lobby;
  let chalkPad;
  let hasActiveStage = false;
  const markedFaces = new Set();
  let drawingFace = null;
  let hintTimer = 0;
  let coinNoticeTimer = 0;
  let hadPointerLock = false;
  let usedTouch = coarsePointer.matches;
  let triedTouchLook = false;
  let triedJoystick = false;
  let movementYaw = null;
  let lastFrame = 0;
  let lastDraw = 0;
  let savedCampaign = null;
  const devOptions = {
    speedMultiplier: 1,
    noClip: false,
    infiniteChalk: false,
    unlockAll: false,
    protectSave: false,
    chalkLimit: CHALK_LIMIT
  };
  const hooks = { frame: [], stateChange: [], levelLoad: [] };
  const speedModifiers = new Map();

  function effectiveSpeedMultiplier() {
    let total = devOptions.speedMultiplier;
    for (const factor of speedModifiers.values()) total *= factor;
    return total;
  }

  function readPreference(key) {
    try { return localStorage.getItem(key); }
    catch { return null; }
  }

  function writePreference(key, value) {
    try { localStorage.setItem(key, value); }
    catch { /* Play remains available when storage is blocked. */ }
  }

  const audio = new window.MazeAudio();
  audio.enabled = readPreference(SOUND_KEY) !== "off";
  const shop = new window.MazeShop();
  let oneHandPreference = readPreference(ONE_HAND_KEY);
  let oneHand = oneHandPreference === null ? usedTouch : oneHandPreference === "on";
  const campaign = readCampaign();

  function readCampaign() {
    let saved;
    try { saved = JSON.parse(readPreference(CAMPAIGN_KEY)); }
    catch { /* An invalid local save starts a new campaign. */ }
    const seed = Number.isInteger(saved?.seed) ? saved.seed >>> 0 :
      crypto.getRandomValues(new Uint32Array(1))[0];
    const records = Array.from({ length: STAGES }, (_, index) => {
      const time = saved?.records?.[index];
      return Number.isFinite(time) && time > 0 ? time : null;
    });
    return { seed, records };
  }

  function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
    const remainder = Math.floor(seconds % 60).toString().padStart(2, "0");
    return minutes + ":" + remainder;
  }

  function updateClock() {
    const stageTime = runtime.elapsed;
    const formatted = formatTime(stageTime);
    if (clock.textContent === formatted) return;
    clock.textContent = formatted;
    clock.dateTime = "PT" + Math.floor(stageTime) + "S";
  }

  function loadLevel(number) {
    stage = number;
    level = window.MazeGame.createLevel(stage, campaign.seed);
    stageCoins = level.coins;
    syncStageCoins();
    releaseInput();
    drawingFace = null;
    chalkPad.cancelStroke();
    runtime.load(level);
    player = runtime.player;
    Object.assign(player, {
      pitch: oneHand ? AUTO_PITCH : 0, facingYaw: player.yaw, focusYaw: player.yaw,
      gaitPhase: 0, gaitWeight: 0
    });
    setMeowProgress(null);
    renderer.setLevel(level);
    if (state === "playing") runtime.start();
    lastFrame = 0;
    markedFaces.clear();
    updateChalkCount();
    elements["stage-count"].textContent = "미로 " + stage + " / " + STAGES;
    updateClock();
    for (const fn of hooks.levelLoad) fn({ stage, level, player: runtime.player });
  }

  function resetJoystick() {
    joystick.pointer = null;
    joystick.x = 0;
    joystick.z = 0;
    movementYaw = null;
    stick.classList.remove("active");
    stick.removeAttribute("style");
    elements["stick-knob"].removeAttribute("style");
  }

  function releaseInput() {
    keys.clear();
    aim.pointer = null;
    resetJoystick();
  }

  function changeState(next) {
    if (next !== state) lastFrame = 0;
    state = next;
    if (next === "playing") runtime.start();
    else runtime?.pause();
    game.dataset.state = next;
    hud.hidden = next !== "playing";
    elements["title-screen"].hidden = next !== "title" && next !== "error";
    elements["pause-screen"].hidden = next !== "paused";
    elements["lobby-screen"].hidden = next !== "lobby";
    elements["chalk-screen"].hidden = next !== "drawing";
    audio.setWalking(next === "playing");
    if (next !== "playing") {
      releaseInput();
      if (player?.meowProgress != null) setMeowProgress(null);
      elements["chalk-hint"].hidden = true;
      elements["coin-notice"].hidden = true;
      if (document.pointerLockElement === scene) {
        hadPointerLock = false;
        document.exitPointerLock();
      }
    }
    for (const fn of hooks.stateChange) fn(next);
  }

  function wantsTouch(event) {
    return usedTouch || event?.pointerType === "touch" || event?.pointerType === "pen";
  }

  function captureMouse(event) {
    if (oneHand || wantsTouch(event) || !scene.requestPointerLock || document.pointerLockElement === scene) return;
    try {
      scene.requestPointerLock()?.catch(() => {});
    } catch {
      // Drag look can still be used if pointer lock isn't supported.
    }
  }

  function nextUnclearedStage() {
    const index = campaign.records.indexOf(null);
    return index < 0 ? null : index + 1;
  }

  function openLobby(justCleared = null) {
    changeState("lobby");
    lobby.show({
      records: campaign.records,
      seed: campaign.seed,
      justCleared,
      clearTime: justCleared !== null ? runtime.elapsed : null,
      suggestedStage: hasActiveStage ? stage : nextUnclearedStage(),
      activeStage: hasActiveStage ? stage : null,
      unlockAll: devOptions.unlockAll
    });
  }

  function playStage(number, event) {
    if (state !== "lobby") return;
    const allowed = devOptions.unlockAll || (hasActiveStage ? number === stage :
      number === nextUnclearedStage() || Number.isFinite(campaign.records[number - 1]));
    if (!allowed) return;
    if (!hasActiveStage || (devOptions.unlockAll && number !== stage)) loadLevel(number);
    updateCoinBalance();
    hasActiveStage = true;
    audio.open();
    changeState("playing");
    elements["announcement"].textContent = elements["stage-count"].textContent;
    captureMouse(event);
  }

  function pauseGame(focus = true) {
    if (state !== "playing") return;
    changeState("paused");
    if (focus) resume.focus({ preventScroll: true });
  }

  function resumeGame(event) {
    if (state !== "paused") return;
    audio.open();
    changeState("playing");
    captureMouse(event);
  }

  function returnToTitle() {
    changeState("title");
    start.focus({ preventScroll: true });
  }

  function completeLevel() {
    const previous = campaign.records[stage - 1];
    const clearedTime = Math.max(runtime.elapsed, 0.001);
    campaign.records[stage - 1] = previous === null ? clearedTime : Math.min(previous, clearedTime);
    if (!devOptions.protectSave) writePreference(CAMPAIGN_KEY, JSON.stringify(campaign));
    hasActiveStage = false;
    audio.exit(nextUnclearedStage() === null);
    openLobby(stage);
  }

  function updateChalkCount() {
    const button = elements["chalk-button"];
    if (devOptions.infiniteChalk) {
      elements["chalk-count"].textContent = "∞";
      button.disabled = false;
      button.setAttribute("aria-label", "분필 무제한");
      return;
    }
    const remaining = Math.max(0, devOptions.chalkLimit - markedFaces.size);
    elements["chalk-count"].textContent = remaining;
    button.disabled = remaining === 0;
    button.setAttribute("aria-label", "분필 " + remaining + "개");
  }

  function updateCoinBalance() {
    elements["coin-balance"].textContent = shop.balance;
  }

  function syncStageCoins() {
    level.coins = stageCoins.filter(coin => !shop.hasCollected(coin.id));
    updateCoinBalance();
  }

  function campaignSnapshot() {
    return { seed: campaign.seed, records: [...campaign.records] };
  }

  function setSaveProtection(enabled) {
    if (enabled === devOptions.protectSave) return;
    devOptions.protectSave = enabled;
    shop.setSaveProtected(enabled);
    if (enabled) {
      savedCampaign = campaignSnapshot();
      if (level) syncStageCoins();
    } else {
      const changedSeed = campaign.seed !== savedCampaign.seed;
      Object.assign(campaign, savedCampaign);
      savedCampaign = null;
      if (changedSeed) {
        if (state === "drawing") closeChalk();
        loadLevel(stage);
      } else {
        syncStageCoins();
      }
    }
    if (state === "lobby") openLobby();
  }

  function collectCoins() {
    for (let index = level.coins.length - 1; index >= 0; index--) {
      const coin = level.coins[index];
      if (Math.hypot(coin.x - player.x, coin.z - player.z) > COIN_PICKUP_RADIUS) continue;
      level.coins.splice(index, 1);
      if (!shop.collect(coin.id)) continue;
      updateCoinBalance();
      audio.coin();
      const notice = elements["coin-notice"];
      notice.textContent = "붕어빵 +1";
      notice.hidden = false;
      elements["announcement"].textContent = "붕어빵 획득. 보유 " + shop.balance + "개";
      clearTimeout(coinNoticeTimer);
      coinNoticeTimer = setTimeout(() => { notice.hidden = true; }, 1400);
    }
  }

  function showChalkHint(text) {
    const hint = elements["chalk-hint"];
    hint.textContent = text;
    hint.hidden = false;
    elements["announcement"].textContent = text;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hint.hidden = true; }, 1850);
  }

  function chalkTarget() {
    return oneHand ? renderer.pickNearbyWall(player, markedFaces) : renderer.pickWall(player);
  }

  function openChalk() {
    if (state !== "playing" || (!devOptions.infiniteChalk && markedFaces.size >= devOptions.chalkLimit)) return;
    const face = chalkTarget();
    if (!face) {
      showChalkHint(oneHand ? "분필을 남길 벽에 가까이 가세요." : "가까운 벽면을 조준하세요.");
      return;
    }
    if (markedFaces.has(face.id)) {
      showChalkHint("이미 표시한 벽면입니다.");
      return;
    }
    if (oneHand) {
      player.focusYaw = Math.atan2(face.hitX - player.x, face.hitZ - player.z);
      player.yaw = player.focusYaw;
    }
    drawingFace = face;
    chalkPad.clear();
    changeState("drawing");
    elements["chalk-title"].focus({ preventScroll: true });
  }

  function closeChalk(event) {
    if (state !== "drawing") return;
    chalkPad.cancelStroke();
    drawingFace = null;
    changeState("playing");
    if (event) captureMouse(event);
  }

  function saveChalk(event) {
    if (state !== "drawing" || elements["chalk-save"].disabled || !drawingFace) return;
    const committed = renderer.addChalkMark(drawingFace, chalkPad.canvas);
    if (committed) {
      markedFaces.add(drawingFace.id);
      updateChalkCount();
    }
    closeChalk(event);
    if (committed) elements["announcement"].textContent = elements["chalk-button"].getAttribute("aria-label");
  }

  function updateSoundButton() {
    sound.textContent = audio.enabled ? "소리 켜짐" : "소리 꺼짐";
    sound.setAttribute("aria-pressed", String(audio.enabled));
  }

  function setQuality(enabled) {
    renderer.setHighQuality(enabled);
    elements.quality.textContent = enabled ? "고화질 켜짐" : "고화질 꺼짐";
    elements.quality.setAttribute("aria-pressed", String(enabled));
  }

  function setMeowProgress(progress) {
    player.meowProgress = progress;
    meow.classList.toggle("is-meowing", progress !== null);
    meow.setAttribute("aria-disabled", String(progress !== null));
  }

  function startMeow() {
    if (state !== "playing" || player.meowProgress !== null) return;
    setMeowProgress(0);
    audio.meow();
    elements["announcement"].textContent = "고양이가 야옹 울었어요.";
  }

  function updateOneHand() {
    game.dataset.oneHand = String(oneHand);
    const button = elements["pause-one-hand"];
    button.setAttribute("aria-pressed", String(oneHand));
    button.textContent = "한 손 조작 " + (oneHand ? "켜짐" : "꺼짐");
    elements["look-tip-label"].textContent = oneHand ? "밀어서 이동 · 카메라 자동 추적" : "밀어서 둘러보기";
  }

  function setOneHand(enabled, remember = true) {
    oneHand = enabled;
    if (remember) {
      oneHandPreference = enabled ? "on" : "off";
      writePreference(ONE_HAND_KEY, oneHandPreference);
    }
    releaseInput();
    player.focusYaw = player.yaw;
    updateOneHand();
    return oneHand;
  }

  function toggleOneHand() {
    return setOneHand(!oneHand);
  }

  function turn(dx, dy, yawSpeed, pitchSpeed = yawSpeed) {
    runtime.look(dx * yawSpeed, -dy * pitchSpeed);
  }

  function updateJoystick(event) {
    const dx = event.clientX - joystick.originX;
    const dy = event.clientY - joystick.originY;
    const distance = Math.hypot(dx, dy);
    const radius = 46;
    const stickOffset = Math.min(distance, radius * 0.67) / (distance || 1);
    const force = Math.max(0, Math.min(1, (distance - 5) / (radius - 5))) / (distance || 1);
    joystick.x = dx * force;
    joystick.z = -dy * force;
    if (oneHand && distance <= 5) movementYaw = null;
    if (distance > 12) triedJoystick = true;
    const knob = elements["stick-knob"];
    knob.style.setProperty("--stick-x", dx * stickOffset + "px");
    knob.style.setProperty("--stick-y", dy * stickOffset + "px");
  }

  function startPointer(event) {
    if (state !== "playing" || event.button !== 0) return;
    const touch = event.pointerType !== "mouse";
    if (touch) {
      usedTouch = true;
      game.dataset.input = "touch";
      if (oneHandPreference === null && !oneHand) setOneHand(true, false);
    }
    if (!touch && document.pointerLockElement === scene) return;
    const bounds = scene.getBoundingClientRect();
    const rightHalf = event.clientX >= bounds.left + bounds.width * 0.5;
    const moving = (oneHand || (touch && !rightHalf)) && event.clientY > bounds.top + bounds.height * 0.38;
    if (moving && joystick.pointer === null) {
      joystick.pointer = event.pointerId;
      joystick.originX = event.clientX;
      joystick.originY = event.clientY;
      if (oneHand) game.dataset.hand = rightHalf ? "right" : "left";
      stick.style.left = (event.clientX - bounds.left) + "px";
      stick.style.top = (event.clientY - bounds.top) + "px";
      stick.style.bottom = "auto";
      stick.style.transform = "translate(-50%, -50%)";
      stick.classList.add("active");
    } else if (!oneHand && !moving && aim.pointer === null) {
      aim.pointer = event.pointerId;
      aim.x = event.clientX;
      aim.y = event.clientY;
    } else {
      return;
    }
    scene.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function movePointer(event) {
    if (state !== "playing") return;
    if (event.pointerId === joystick.pointer) {
      updateJoystick(event);
    } else if (event.pointerId === aim.pointer) {
      const dx = event.clientX - aim.x;
      const dy = event.clientY - aim.y;
      const touch = event.pointerType !== "mouse";
      if (touch) turn(dx, dy, 0.01, 0.0062);
      else turn(dx, dy, 0.004);
      aim.x = event.clientX;
      aim.y = event.clientY;
      if (touch && Math.abs(dx) + Math.abs(dy) > 3) triedTouchLook = true;
    }
  }

  function finishPointer(event) {
    if (event.pointerId === joystick.pointer) resetJoystick();
    if (event.pointerId === aim.pointer) aim.pointer = null;
  }

  function followHeading(current, target, rate, dt) {
    const delta = target - current;
    return current + Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-rate * dt));
  }

  function readMovementInput() {
    const right = Number(keys.has("ArrowRight"));
    const left = Number(keys.has("ArrowLeft"));
    const strafe = joystick.x + Number(keys.has("KeyD")) - Number(keys.has("KeyA")) + (oneHand ? right - left : 0);
    const forward = joystick.z + Number(keys.has("KeyW") || keys.has("ArrowUp")) -
      Number(keys.has("KeyS") || keys.has("ArrowDown"));
    const turn = Number(right || keys.has("KeyE")) - Number(left || keys.has("KeyQ"));
    // A continuous gesture keeps its world heading while the follow camera turns.
    movementYaw = oneHand && (strafe || forward) ? movementYaw ?? player.yaw : null;
    if (movementYaw !== null) player.focusYaw = movementYaw + Math.atan2(strafe, forward);
    return {
      strafe, forward, turn: oneHand ? 0 : turn, heading: movementYaw,
      speedMultiplier: effectiveSpeedMultiplier(), noClip: devOptions.noClip, reducedMotion: reducedMotion.matches
    };
  }

  function onMovementTick({ dx, dz, dt, enteredExit }) {
    const travelled = Math.hypot(dx, dz);
    const walking = travelled > 0.0001;
    if (walking) {
      const nextFacing = Math.atan2(dx, dz);
      player.facingYaw = followHeading(player.facingYaw, nextFacing, 14, dt);
      if (oneHand) player.focusYaw = nextFacing;
      player.gaitPhase = (player.gaitPhase + travelled / GAIT_STRIDE) % 1;
    }
    const gaitTarget = walking && !reducedMotion.matches ? 1 : 0;
    player.gaitWeight += (gaitTarget - player.gaitWeight) * Math.min(1, dt * 18);
    if (oneHand) {
      player.yaw = followHeading(player.yaw, player.focusYaw, 7, dt);
      player.pitch += (AUTO_PITCH - player.pitch) * Math.min(1, dt * 6);
    }
    if (player.meowProgress !== null) {
      const progress = player.meowProgress + dt / MEOW_DURATION;
      if (progress >= 1) setMeowProgress(null);
      else player.meowProgress = progress;
    }
    collectCoins();
    if (enteredExit) completeLevel();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = lastFrame ? Math.max(0, (now - lastFrame) / 1000) : 0;
    lastFrame = now;
    if (state === "playing") {
      runtime.advance(dt, readMovementInput(), onMovementTick);
      updateClock();
      const target = (devOptions.infiniteChalk || markedFaces.size < devOptions.chalkLimit)
        ? chalkTarget() : null;
      game.classList.toggle("chalk-in-reach", Boolean(target && !markedFaces.has(target.id)));
      elements["look-tip"].hidden = (oneHand ? triedJoystick : triedTouchLook) || stage > 1 || runtime.elapsed >= 8;
    }
    for (const fn of hooks.frame) {
      fn({ dt, now, state, level: runtime.level, player: runtime.player, stageTime: runtime.elapsed });
    }

    const renderInterval = state === "playing" ? 0 : 32;
    if (state !== "error" && now - lastDraw >= renderInterval) {
      lastDraw = now;
      player.outfit = shop.equipped;
      const camera = state === "title" && !reducedMotion.matches
        ? { ...player, yaw: player.yaw + Math.sin(now / 3800) * 0.025,
          pitch: player.pitch + Math.sin(now / 4700) * 0.013 }
        : player;
      renderer.render(camera, now / 1000);
    }
  }

  start.addEventListener("click", () => openLobby());
  pause.addEventListener("click", () => pauseGame());
  resume.addEventListener("click", resumeGame);
  elements["pause-one-hand"].addEventListener("click", toggleOneHand);
  elements.quality.addEventListener("click", () => {
    const enabled = !renderer.highQuality;
    setQuality(enabled);
    writePreference(QUALITY_KEY, enabled ? "on" : "off");
  });
  elements["pause-lobby"].addEventListener("click", () => openLobby());
  elements["chalk-button"].addEventListener("click", openChalk);
  meow.addEventListener("click", startMeow);
  elements["chalk-cancel"].addEventListener("click", closeChalk);
  elements["chalk-save"].addEventListener("click", saveChalk);
  sound.addEventListener("click", () => {
    audio.enabled = !audio.enabled;
    writePreference(SOUND_KEY, audio.enabled ? "on" : "off");
    if (audio.enabled) audio.open();
    audio.setWalking(false);
    updateSoundButton();
  });
  scene.addEventListener("pointerdown", startPointer);
  scene.addEventListener("pointermove", movePointer);
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    scene.addEventListener(name, finishPointer);
  }
  scene.addEventListener("contextmenu", event => event.preventDefault());
  scene.addEventListener("webglcontextlost", () => {
    closeChalk();
    pauseGame(false);
  });
  document.addEventListener("pointerlockchange", () => {
    const locked = document.pointerLockElement === scene;
    if (hadPointerLock && !locked && state === "playing") pauseGame();
    hadPointerLock = locked;
  });
  document.addEventListener("mousemove", event => {
    if (state === "playing" && document.pointerLockElement === scene) turn(event.movementX, event.movementY, 0.0027);
  });
  window.addEventListener("keydown", event => {
    if (event.code === "Escape" && !event.repeat) {
      if (state === "playing") pauseGame();
      else if (state === "paused") resumeGame();
      else if (state === "drawing") closeChalk(event);
    }
    if (state === "playing" && event.code === "KeyF" && !event.repeat &&
        !event.altKey && !event.ctrlKey && !event.metaKey) openChalk();
    if (state === "playing" && event.code === "KeyM" && !event.repeat &&
        !event.altKey && !event.ctrlKey && !event.metaKey) startMeow();
    if (state === "playing" && movementKeys.has(event.code) && !event.altKey && !event.ctrlKey && !event.metaKey) {
      keys.add(event.code);
      event.preventDefault();
    }
  });
  window.addEventListener("keyup", event => keys.delete(event.code));
  window.addEventListener("blur", () => {
    chalkPad?.cancelStroke();
    pauseGame(false);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      chalkPad?.cancelStroke();
      pauseGame(false);
    }
    lastFrame = 0;
  });

  function createBridge() {
    return {
      elements,
      keys,
      audio,
      renderer,
      getState() {
        return {
          state,
          stage,
          stageCount: STAGES,
          theme: window.MazeGame.themeForStage(stage),
          level: runtime.level,
          player: runtime.player,
          stageTime: runtime.elapsed,
          hasActiveStage,
          markedCount: markedFaces.size,
          seed: campaign.seed,
          records: campaign.records,
          options: { ...devOptions }
        };
      },
      setOption(key, value) {
        if (!(key in devOptions)) return;
        if (key === "protectSave") {
          setSaveProtection(Boolean(value));
          return;
        }
        devOptions[key] = value;
        if (key === "infiniteChalk" || key === "chalkLimit") updateChalkCount();
        if (key === "unlockAll" && state === "lobby") openLobby();
      },
      setSpeedModifier(name, factor) {
        if (!Number.isFinite(factor) || factor === 1) speedModifiers.delete(name);
        else speedModifiers.set(name, Math.max(0.1, factor));
      },
      jumpToStage(targetStage, autoPlay = true) {
        const clamped = Math.min(STAGES, Math.max(1, Math.trunc(Number(targetStage)) || 1));
        loadLevel(clamped);
        hasActiveStage = autoPlay;
        if (autoPlay) {
          audio.open();
          changeState("playing");
          elements["announcement"].textContent = elements["stage-count"].textContent;
        }
      },
      restartStage() {
        loadLevel(stage);
        hasActiveStage = true;
        audio.open();
        changeState("playing");
        elements["announcement"].textContent = elements["stage-count"].textContent;
      },
      abandonStage() {
        hasActiveStage = false;
        openLobby();
      },
      teleportToExit() {
        const { level, player } = runtime;
        if (!level || !player) return;
        const backX = Math.sin(level.exit.yaw);
        const backZ = Math.cos(level.exit.yaw);
        const dist = 1.35;
        const candidateX = level.exit.x - backX * dist;
        const candidateZ = level.exit.z - backZ * dist;
        const col = Math.floor(candidateX / level.cellSize);
        const row = Math.floor(candidateZ / level.cellSize);
        if (level.grid[row]?.[col] === 0) {
          player.x = candidateX;
          player.z = candidateZ;
        } else {
          player.x = level.exit.x;
          player.z = level.exit.z;
        }
        player.yaw = level.exit.yaw;
        player.focusYaw = player.yaw;
        player.facingYaw = player.yaw;
        player.pitch = oneHand ? AUTO_PITCH : 0.04;
        movementYaw = null;
      },
      clearStageNow() {
        if (state !== "playing") {
          hasActiveStage = true;
          changeState("playing");
        }
        completeLevel();
      },
      setSeed(nextSeed) {
        const parsed = Number(nextSeed);
        if (!Number.isFinite(parsed)) return;
        if (state === "drawing") closeChalk();
        campaign.seed = parsed >>> 0;
        if (!devOptions.protectSave) writePreference(CAMPAIGN_KEY, JSON.stringify(campaign));
        loadLevel(stage);
        if (state === "lobby") openLobby();
      },
      resetCampaign() {
        campaign.seed = crypto.getRandomValues(new Uint32Array(1))[0];
        campaign.records.fill(null);
        hasActiveStage = false;
        writePreference(CAMPAIGN_KEY, JSON.stringify(campaign));
        if (devOptions.protectSave) savedCampaign = campaignSnapshot();
        loadLevel(1);
        openLobby();
      },
      resetChalk() {
        markedFaces.clear();
        renderer.clearChalkMarks();
        updateChalkCount();
      },
      openLobby,
      pauseGame,
      resumeGame,
      onFrame(fn) { hooks.frame.push(fn); },
      onStateChange(fn) { hooks.stateChange.push(fn); },
      onLevelLoad(fn) { hooks.levelLoad.push(fn); }
    };
  }

  try {
    runtime = new window.MazeRuntime(window.MazeGame);
    renderer = new window.MazeRenderer(scene);
    setQuality(readPreference(QUALITY_KEY) === "on");
    lobby = new window.MazeLobby(elements["lobby-screen"], {
      play: playStage, back: returnToTitle, shop, getOneHand: () => oneHand, toggleOneHand
    });
    chalkPad = new window.ChalkPad(elements["chalk-pad"], elements["chalk-clear"],
      elements["chalk-save"], speed => audio.chalk(speed));
    const params = new URLSearchParams(location.search);
    const seedParam = params.get("seed");
    if (seedParam !== null && seedParam.trim() !== "" && Number.isFinite(Number(seedParam))) {
      setSaveProtection(true);
      campaign.seed = Number(seedParam) >>> 0;
    }
    const startStage = Math.min(STAGES, Math.max(1, Math.trunc(Number(params.get("stage"))) || 1));
    loadLevel(startStage);
    updateSoundButton();
    game.dataset.hand = "right";
    updateOneHand();
    const bridge = createBridge();
    window.MazeBridge = bridge;
    window.MazeFeatures?.applyEnabled(bridge);
    window.MazeDev?.init(bridge);
    if (params.get("autostart") === "1" || (params.get("dev") === "1" && params.has("stage"))) {
      hasActiveStage = true;
      changeState("playing");
    } else {
      changeState("title");
    }
    if (!devOptions.protectSave) writePreference(CAMPAIGN_KEY, JSON.stringify(campaign));
    start.disabled = false;
    requestAnimationFrame(frame);
  } catch (error) {
    console.error(error);
    changeState("error");
    elements["load-error"].textContent = "3D 화면을 켤 수 없어요. WebGL을 지원하는 브라우저에서 다시 열어 주세요.";
    elements["load-error"].hidden = false;
  }
})();
