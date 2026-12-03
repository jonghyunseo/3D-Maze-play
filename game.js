(() => {
  "use strict";

  const STAGES = window.MazeGame.stageCount;
  const CHALK_LIMIT = 3;
  const WALK_SPEED = 3.05;
  const STEP_LENGTH = 0.77;
  const CAMPAIGN_KEY = "jangwang.campaign.v1";
  const SOUND_KEY = "jangwang.sound.v1";
  const CAT_LOOK_KEY = "jangwang.cat.lookSpeed.v1";
  const CAMERA_ASSIST_KEY = "jangwang.cameraAssist.v1";
  const CAT_LOOK_SPEEDS = { low: 0.6, normal: 1, high: 1.5 };
  const CAT_VIEW_PITCH = -0.18;
  const keys = new Set();
  const movementKeys = new Set([
    "KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"
  ]);
  const elements = Object.fromEntries([
    "game", "scene", "hud", "stage-count", "clock", "pause", "stick", "stick-knob", "look-tip",
    "title-screen", "start", "load-error", "pause-screen", "resume", "sound", "pause-lobby",
    "chalk-button", "chalk-count", "chalk-hint", "chalk-screen", "chalk-title", "chalk-pad",
    "chalk-cancel", "chalk-clear", "chalk-save", "lobby-screen", "announcement",
    "center-view", "cat-guide", "cat-options", "look-speed"
  ].map(id => [id, document.getElementById(id)]));
  const { game, scene, hud, clock, pause, stick, start, resume, sound } = elements;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const coarsePointer = matchMedia("(pointer: coarse)");
  const joystick = { pointer: null, originX: 0, originY: 0, x: 0, z: 0 };
  const aim = { pointer: null, x: 0, y: 0 };
  let state = "loading";
  let renderer;
  let stage = 1;
  let level;
  let player;
  let lobby;
  let chalkPad;
  let hasActiveStage = false;
  let stageTime = 0;
  const markedFaces = new Set();
  let drawingFace = null;
  let hintTimer = 0;
  let stepDistance = 0;
  let gaitPhase = 0;
  let hadPointerLock = false;
  let usedTouch = coarsePointer.matches;
  let triedTouchLook = false;
  let lastFrame = 0;
  let lastDraw = 0;
  let studioMode = false;
  let studioSeed = 42;
  let campaignSnapshot = null;
  let experiment = null;
  let lastExperiment = null;
  let sceneSession = null;
  let studioCameraChoice = null;
  let centerYaw = null;
  const settingsStore = new window.MazeGameSettings.GameSettingsStore({
    getItem: key => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value)
  });
  const initialSettings = settingsStore.load();
  let gameSettings = initialSettings.settings;
  let settingsMessage = initialSettings.warning;
  let settingsReturnState = 'title';
  let settingsReturnFocus = null;
  const cameraAssist = new window.MazeCameraAssist();
  const savedAssist = readPreference(CAMERA_ASSIST_KEY);
  let cameraAssistMode = ['off','gentle','normal'].includes(savedAssist) ? savedAssist : 'normal';
  const cameraMode = () => studioMode ? studioCameraChoice ?? level.layout?.camera.mode ?? gameSettings.cameraMode : gameSettings.cameraMode;
  const isCatView = () => cameraMode() === 'third-person';
  const cameraSettings = () => level.layout?.camera ?? {eyeHeight:1.65,stride:STEP_LENGTH,bob:.045,speed:WALK_SPEED};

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
  const campaign = readCampaign();
  const storedLookSpeed = readPreference(CAT_LOOK_KEY);
  let catLookSpeed = Object.hasOwn(CAT_LOOK_SPEEDS, storedLookSpeed) ? storedLookSpeed : "normal";
  elements["look-speed"].value = catLookSpeed;
  document.getElementById('camera-assist').value = cameraAssistMode;
  document.getElementById('camera-assist').addEventListener('change',event=>{
    cameraAssistMode = event.target.value;
    cameraAssist.stop(); cameraAssist.manualLook();
    writePreference(CAMERA_ASSIST_KEY,cameraAssistMode);
  });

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
    const formatted = formatTime(stageTime);
    if (clock.textContent === formatted) return;
    clock.textContent = formatted;
    clock.dateTime = "PT" + Math.floor(stageTime) + "S";
  }

  function loadLevel(number) {
    stage = number;
    level = window.MazeGame.createLevel(stage, campaign.seed);
    player = { ...level.start, pitch: 0.045, eyeY: 1.65 };
    stageTime = 0;
    stepDistance = 0;
    gaitPhase = 0;
    renderer.setLevel(level, gameSettings.environment ?? window.MazeEnvironment.campaignEnvironment(level));
    renderer.setQuality(gameSettings.quality);
    applyStudioCamera();
    audio.setEnvironment?.(renderer.config);
    markedFaces.clear();
    updateChalkCount();
    elements["stage-count"].textContent = "미로 " + stage + " / " + STAGES;
    updateClock();
  }

  function resetJoystick() {
    joystick.pointer = null;
    joystick.x = 0;
    joystick.z = 0;
    stick.classList.remove("active");
    stick.removeAttribute("style");
    elements["stick-knob"].removeAttribute("style");
  }

  function releaseInput() {
    keys.clear();
    aim.pointer = null;
    centerYaw = null;
    cameraAssist.stop();
    resetJoystick();
  }

  function changeState(next) {
    state = next;
    game.dataset.state = next;
    hud.hidden = next !== "playing";
    const catView = isCatView();
    game.classList.toggle("cat-view", catView);
    elements["center-view"].hidden = !catView;
    elements["cat-options"].hidden = !catView;
    elements["pause-lobby"].hidden = Boolean(sceneSession);
    elements["cat-guide"].hidden = !catView || next !== "playing" || stageTime >= 8;
    if (catView) {
      elements["cat-guide"].querySelector(".desktop-guide").textContent = sceneSession
        ? "방향키로 이동 · Shift로 달리기 · 드래그 또는 Q/E로 둘러보기"
        : "방향키로 이동 · 드래그로 둘러보기 · 벽을 향해 F로 분필 쓰기";
      elements["cat-guide"].querySelector(".touch-guide").textContent = sceneSession
        ? "왼쪽 스틱으로 이동 · 끝까지 밀어 달리기 · 오른쪽에서 둘러보기"
        : "왼쪽 스틱으로 이동 · 오른쪽에서 둘러보기 · 벽을 향해 분필 쓰기";
    }
    elements["title-screen"].hidden = next !== "title" && next !== "error";
    elements["pause-screen"].hidden = next !== "paused";
    elements["lobby-screen"].hidden = next !== "lobby";
    elements["chalk-screen"].hidden = next !== "drawing";
    document.getElementById('studio-screen').hidden = next !== 'studio';
    document.getElementById('game-settings-screen').hidden = next !== 'settings';
    document.getElementById('pause-game-settings').hidden = studioMode;
    document.getElementById('restart-stage').hidden = studioMode;
    document.getElementById('return-studio').hidden = !studioMode || !['playing', 'paused'].includes(next);
    game.classList.toggle('studio-open', next === 'studio');
    audio.setWalking(next === "playing");
    if(sceneSession)sceneSession.paused=next!=='playing';
    if(next!=='playing')audio.stopSpatialCues?.();
    if (next !== "playing") {
      releaseInput();
      elements["chalk-hint"].hidden = true;
      if (document.pointerLockElement === scene) {
        hadPointerLock = false;
        document.exitPointerLock();
      }
    }
  }

  function wantsTouch(event) {
    return usedTouch || coarsePointer.matches || event?.pointerType === "touch" || event?.pointerType === "pen";
  }

  function captureMouse(event) {
    if (isCatView() || wantsTouch(event) || !scene.requestPointerLock || document.pointerLockElement === scene) return;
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
    if (studioMode) { finishExperiment('aborted'); changeState('studio'); window.dispatchEvent(new Event('studio-refresh')); return; }
    changeState("lobby");
    lobby.show({
      records: campaign.records,
      seed: campaign.seed,
      justCleared,
      clearTime: justCleared !== null ? stageTime : null,
      suggestedStage: hasActiveStage ? stage : nextUnclearedStage(),
      activeStage: hasActiveStage ? stage : null
    });
  }

  function playStage(number, event) {
    if (state !== "lobby") return;
    const allowed = hasActiveStage ? number === stage :
      number === nextUnclearedStage() || Number.isFinite(campaign.records[number - 1]);
    if (!allowed) return;
    if (!hasActiveStage) loadLevel(number);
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

  function fillGameSettings() {
    document.getElementById('game-camera-mode').value = gameSettings.cameraMode;
    document.getElementById('game-quality').value = gameSettings.quality;
    const select = document.getElementById('game-environment');
    select.replaceChildren(new Option('스테이지에 맞춰 자동 선택', 'auto'));
    if (gameSettings.environment) select.add(new Option('현재 적용 환경 · ' + gameSettings.environment.label, 'current'));
    for (const environment of window.MazeEnvironment.environments) select.add(new Option(environment.label, environment.id));
    select.value = gameSettings.environment ? 'current' : 'auto';
    document.getElementById('game-settings-status').textContent = settingsMessage;
  }

  function openGameSettings() {
    if (studioMode || !['title', 'paused'].includes(state)) return;
    settingsReturnState = state;
    settingsReturnFocus = document.getElementById(state === 'paused' ? 'pause-game-settings' : 'open-game-settings');
    fillGameSettings(); changeState('settings');
    document.getElementById('game-settings-title').focus();
  }

  function closeGameSettings() {
    if (state !== 'settings') return;
    changeState(settingsReturnState);
    settingsReturnFocus?.focus();
  }

  function persistGameSettings() {
    try {
      settingsStore.save(gameSettings);
      settingsMessage = '게임 설정을 적용하고 저장했습니다.';
    } catch {
      settingsMessage = '현재 게임에는 적용했지만 저장하지 못했습니다. 브라우저 저장소를 확인하고 다시 저장해 주세요. 다음 실행에는 이전 설정이 사용됩니다.';
    }
    const warning = document.getElementById('game-settings-warning');
    warning.textContent = settingsMessage;
    warning.hidden = !settingsMessage.includes('못했습니다');
    return settingsMessage;
  }

  function applyGameSettings(value) {
    if (studioMode || state !== 'settings') throw new Error('게임 설정 화면에서 적용하세요.');
    const next = window.MazeGameSettings.validateGameSettings(value);
    renderer.setEnvironment(next.environment ?? window.MazeEnvironment.campaignEnvironment(level));
    const changedCamera = next.cameraMode !== gameSettings.cameraMode;
    gameSettings = next;
    renderer.setQuality(next.quality);
    if (changedCamera) applyStudioCamera();
    else renderer.setSceneCameraMode(cameraMode(), cameraSettings().speed);
    audio.setEnvironment(renderer.config);
    changeState('settings');
    persistGameSettings(); fillGameSettings();
  }

  document.getElementById('open-game-settings').addEventListener('click', openGameSettings);
  document.getElementById('pause-game-settings').addEventListener('click', openGameSettings);
  document.getElementById('game-settings-close').addEventListener('click', closeGameSettings);
  document.getElementById('game-settings-form').addEventListener('submit', event => {
    event.preventDefault();
    const choice = document.getElementById('game-environment').value;
    const environment = choice === 'auto' ? null : choice === 'current' ? gameSettings.environment :
      window.MazeEnvironment.environments.find(item => item.id === choice);
    try {
      applyGameSettings({schemaVersion: 1, environment,
        cameraMode: document.getElementById('game-camera-mode').value,
        quality: document.getElementById('game-quality').value});
    } catch (error) { document.getElementById('game-settings-status').textContent = error.message; }
  });
  document.getElementById('game-settings-reset').addEventListener('click', () => {
    try { applyGameSettings(window.MazeGameSettings.defaultGameSettings()); }
    catch (error) { document.getElementById('game-settings-status').textContent = error.message; }
  });
  document.getElementById('restart-stage').addEventListener('click', event => {
    if (studioMode || state !== 'paused') return;
    loadLevel(stage); hasActiveStage = true; audio.open(); changeState('playing'); captureMouse(event);
  });
  document.getElementById('game-settings-screen').addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const controls = [...event.currentTarget.querySelectorAll('select, button')];
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement.id === 'game-settings-title')) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });

  function completeLevel() {
    if (studioMode) {
      finishExperiment('cleared'); audio.exit(false); changeState('studio');
      window.dispatchEvent(new Event('studio-refresh')); return;
    }
    const previous = campaign.records[stage - 1];
    const clearedTime = Math.max(stageTime, 0.001);
    campaign.records[stage - 1] = previous === null ? clearedTime : Math.min(previous, clearedTime);
    writePreference(CAMPAIGN_KEY, JSON.stringify(campaign));
    hasActiveStage = false;
    audio.exit(nextUnclearedStage() === null);
    openLobby(stage);
  }

  function updateChalkCount() {
    document.getElementById('chalk-label').textContent=sceneSession?(isCatView()?'발자국 남기기':'바닥 표식'):'분필';
    clock.hidden=Boolean(sceneSession);
    if(sceneSession) {
      elements['chalk-count'].textContent=sceneSession.remaining;
      elements['chalk-button'].disabled=false;
      elements['chalk-button'].title=isCatView()?'앞발 앞에 발자국 남기기 / 회수 (F)':'바닥 표식 남기기 / 회수 (F)';
      elements['chalk-button'].setAttribute('aria-label',(isCatView()?'발자국 ':'바닥 표식 ')+sceneSession.remaining+'개');return;
    }
    const remaining = CHALK_LIMIT - markedFaces.size;
    elements["chalk-count"].textContent = remaining;
    const button = elements["chalk-button"];
    button.title = "분필 (F)";
    button.disabled = remaining === 0;
    button.setAttribute("aria-label", "분필 " + remaining + "개");
  }

  function showChalkHint(text) {
    const hint = elements["chalk-hint"];
    hint.textContent = text;
    hint.hidden = false;
    elements["announcement"].textContent = text;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hint.hidden = true; }, 1850);
  }

  function openChalk() {
    if(sceneSession) {
      if(state!=='playing')return;
      const result=sceneSession.act(player);renderer.updateScene(sceneSession);updateChalkCount();
      const hints = isCatView()
        ? {place:'발자국을 남겼습니다.',recover:'발자국을 회수했습니다.',invalid:'고양이를 빈 바닥 쪽으로 움직여 주세요.',full:'기존 발자국 앞으로 가서 회수하세요.'}
        : {place:'바닥에 표식을 남겼습니다.',recover:'표식을 회수했습니다.',invalid:'앞의 걸을 수 있는 바닥을 바라보세요.',full:'기존 표식 앞에서 F를 눌러 회수하세요.'};
      showChalkHint(hints[result]);return;
    }
    if (state !== "playing" || markedFaces.size >= CHALK_LIMIT) return;
    const face = renderer.pickWall(player);
    if (!face) {
      showChalkHint(isCatView() ? "고양이를 가까운 벽 쪽으로 돌려 주세요." : "가까운 벽면을 조준하세요.");
      return;
    }
    if (markedFaces.has(face.id)) {
      showChalkHint("이미 표시한 벽면입니다.");
      return;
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

  function turn(dx, dy, yawSpeed, pitchSpeed = yawSpeed) {
    if (isCatView()) {
      centerYaw = null;
      cameraAssist.manualLook();
      const sensitivity = CAT_LOOK_SPEEDS[catLookSpeed];
      player.viewYaw += dx * yawSpeed * sensitivity;
      player.viewPitch = Math.max(-0.72, Math.min(0.16, player.viewPitch - dy * pitchSpeed * sensitivity));
      return;
    }
    player.yaw += dx * yawSpeed;
    player.pitch = Math.max(-0.84, Math.min(0.79, player.pitch - dy * pitchSpeed));
  }

  function centerCatView() {
    if (!isCatView() || state !== "playing") return;
    cameraAssist.manualLook();
    centerYaw = player.yaw;
    if (reducedMotion.matches) {
      player.viewYaw = centerYaw;
      player.viewPitch = CAT_VIEW_PITCH;
      centerYaw = null;
    }
  }

  function updateCatView(dt) {
    if (centerYaw === null) return;
    const difference = centerYaw - player.viewYaw;
    const yawDelta = Math.atan2(Math.sin(difference), Math.cos(difference));
    const pitchDelta = CAT_VIEW_PITCH - player.viewPitch;
    const blend = 1 - Math.exp(-16 * dt);
    player.viewYaw += yawDelta * blend;
    player.viewPitch += pitchDelta * blend;
    if (Math.max(Math.abs(yawDelta), Math.abs(pitchDelta)) < 0.003) {
      player.viewYaw = centerYaw;
      player.viewPitch = CAT_VIEW_PITCH;
      centerYaw = null;
    }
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
      if (document.pointerLockElement) {
        hadPointerLock = false;
        document.exitPointerLock();
      }
    }
    if (!touch && document.pointerLockElement === scene) return;
    const bounds = scene.getBoundingClientRect();
    const leftHalf = event.clientX < bounds.left + bounds.width * 0.5;
    const moving = touch && leftHalf && event.clientY > bounds.top + bounds.height * 0.38;
    if (isCatView() && touch && leftHalf && !moving) return;
    if (moving && joystick.pointer === null) {
      joystick.pointer = event.pointerId;
      joystick.originX = event.clientX;
      joystick.originY = event.clientY;
      stick.style.left = (event.clientX - bounds.left) + "px";
      stick.style.top = (event.clientY - bounds.top) + "px";
      stick.style.bottom = "auto";
      stick.style.transform = "translate(-50%, -50%)";
      stick.classList.add("active");
    } else if (!moving && aim.pointer === null) {
      aim.pointer = event.pointerId;
      aim.x = event.clientX;
      aim.y = event.clientY;
    } else {
      return;
    }
    if (!document.pointerLockElement) scene.setPointerCapture(event.pointerId);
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

  function movePlayer(dt) {
    const catView = isCatView();
    const left = keys.has("ArrowLeft");
    const right = keys.has("ArrowRight");
    let strafe = joystick.x + Number(keys.has("KeyD") || (catView && right)) -
      Number(keys.has("KeyA") || (catView && left));
    let forward = joystick.z + Number(keys.has("KeyW") || keys.has("ArrowUp")) -
      Number(keys.has("KeyS") || keys.has("ArrowDown"));
    const yawInput = Number(keys.has("KeyE") || (!catView && right)) -
      Number(keys.has("KeyQ") || (!catView && left));
    if (yawInput) turn(yawInput, 0, 1.82 * dt);
    if (catView) updateCatView(dt);
    const magnitude = Math.max(1, Math.hypot(strafe, forward));
    strafe /= magnitude;
    forward /= magnitude;

    const movementYaw = catView ? cameraAssist.movementYaw(player.viewYaw,strafe,forward,
      cameraAssistMode !== 'off' && !reducedMotion.matches) : player.yaw;
    const sin = Math.sin(movementYaw);
    const cos = Math.cos(movementYaw);
    const oldX = player.x;
    const oldZ = player.z;
    if (strafe || forward) {
      const stickForce = Math.hypot(joystick.x, joystick.z);
      const shiftHeld = keys.has("ShiftLeft") || keys.has("ShiftRight");
      const runInput = shiftHeld ? 1 : Math.max(0, (stickForce - .8) / .2);
      const speed = cameraSettings().speed * (catView && sceneSession ? 1 + .65 * runInput : 1) * dt;
      window.MazeGame.move(level, player, (sin * forward + cos * strafe) * speed,
        (cos * forward - sin * strafe) * speed);
    }
    const travelled = Math.hypot(player.x - oldX, player.z - oldZ);
    if(catView) cameraAssist.update(level,player,{dt,dx:player.x-oldX,dz:player.z-oldZ,forward,
      mode:cameraAssistMode,manual:aim.pointer!==null || centerYaw!==null,reducedMotion:reducedMotion.matches});
    if (travelled > 0.0001) {
      if (catView) player.yaw = Math.atan2(player.x - oldX, player.z - oldZ);
      stepDistance += travelled;
      gaitPhase += travelled * Math.PI / cameraSettings().stride;
      if (stepDistance >= cameraSettings().stride) {
        stepDistance -= cameraSettings().stride;
        audio.footstep(0.72 + 0.28 * Math.hypot(strafe, forward));
      }
    }
    const bob = travelled > 0.0001 && !catView && !reducedMotion.matches ? Math.sin(gaitPhase * 2) * cameraSettings().bob : 0;
    player.eyeY += (cameraSettings().eyeHeight + bob - player.eyeY) * Math.min(1, dt * 17);
    return travelled;
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = lastFrame ? Math.max(0, (now - lastFrame) / 1000) : 0;
    lastFrame = now;
    if (state === "playing") {
      stageTime += dt;
      const travelled = movePlayer(Math.min(dt, 0.05));
      experiment?.tick(dt, travelled, studioMode);
      updateClock();
      const catView = isCatView();
      elements["cat-guide"].hidden = !catView || stageTime >= 8;
      elements["look-tip"].hidden = catView || triedTouchLook || stage > 1 || stageTime >= 8;
      if(sceneSession) {
        audio.setListener(catView ? {...player, yaw:player.viewYaw} : player);
        for(const cue of sceneSession.tick(Math.min(dt,.05)))audio.playSpatialCue(cue);
        renderer.updateScene(sceneSession);
        const action=sceneSession.target(player);
        const label = catView
          ? (action.kind === 'recover' ? '발자국 회수' : '발자국 남기기')
          : (action.kind === 'recover' ? '표식 회수' : '바닥 표식');
        document.getElementById('chalk-label').textContent = label;
        elements['chalk-button'].setAttribute('aria-label',(catView ? label : action.label)+', 남은 표식 '+sceneSession.remaining+'개');
        game.classList.toggle('chalk-in-reach',['place','recover'].includes(action.kind));
      } else {
        const target = markedFaces.size < CHALK_LIMIT ? renderer.pickWall(player) : null;
        game.classList.toggle("chalk-in-reach", Boolean(target && !markedFaces.has(target.id)));
        if (window.MazeGame.isAtExit(level, player)) completeLevel();
      }
    }

    const renderInterval = state === "playing" ? 0 : 32;
    if (state !== "error" && now - lastDraw >= renderInterval) {
      lastDraw = now;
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
  elements["pause-lobby"].addEventListener("click", () => openLobby());
  elements["chalk-button"].addEventListener("click", openChalk);
  elements["chalk-cancel"].addEventListener("click", closeChalk);
  elements["chalk-save"].addEventListener("click", saveChalk);
  elements["center-view"].addEventListener("click", centerCatView);
  elements["look-speed"].addEventListener("change", () => {
    const value = elements["look-speed"].value;
    if (!Object.hasOwn(CAT_LOOK_SPEEDS, value)) return;
    catLookSpeed = value;
    writePreference(CAT_LOOK_KEY, value);
  });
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
      else if (state === 'settings') closeGameSettings();
    }
    if (state === "playing" && event.code === "KeyF" && !event.repeat &&
        !event.altKey && !event.ctrlKey && !event.metaKey) openChalk();
    if (state === "playing" && isCatView() && event.code === "KeyR" && !event.repeat &&
        !event.altKey && !event.ctrlKey && !event.metaKey) {
      centerCatView();
      event.preventDefault();
    }
    const sprintKey = sceneSession && isCatView() && (event.code === "ShiftLeft" || event.code === "ShiftRight");
    if (state === "playing" && (movementKeys.has(event.code) || sprintKey) && !event.altKey && !event.ctrlKey && !event.metaKey) {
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

  function finishExperiment(outcome) {
    const result = experiment?.finish(outcome, markedFaces.size);
    if (!result) return;
    lastExperiment = result;
    try { window.MazeEnvironment.saveExperiment(localStorage, result); }
    catch { result.saveError = '실험 기록을 저장하지 못했습니다. 저장소 상태를 확인하세요.'; }
  }

  function openStudio() {
    if (!studioMode) {
      campaignSnapshot = { level, stage, player: { ...player }, stageTime, stepDistance, gaitPhase,
        hasActiveStage, marks: [...renderer.chalkMarks.values()], environment: { ...renderer.config }, quality: renderer.quality };
      studioSeed = campaign.seed; studioMode = true; experiment = null; lastExperiment = null;
      applyStudioCamera();
    }
    changeState('studio'); window.dispatchEvent(new Event('studio-refresh'));
    document.getElementById('studio-close').focus();
  }
  function previewStage(number, seed) {
    if (!Number.isInteger(number) || number < 1 || number > STAGES || !Number.isInteger(seed) || seed < 0 || seed > 4294967295) throw new Error('단계는 1~100, 시드는 0~4294967295 정수로 입력하세요.');
    finishExperiment('aborted'); experiment = null;
    const environment = renderer.config;
    const nextLevel = window.MazeGame.createLevel(number, seed);
    renderer.setLevel(nextLevel, environment);
    sceneSession=null;
    stage = number; studioSeed = seed; level = nextLevel;
    player = { ...level.start, pitch: .045, eyeY: 1.65 };
    if (isCatView()) applyStudioCamera();
    stageTime = 0; stepDistance = 0; gaitPhase = 0;
    markedFaces.clear(); updateChalkCount(); updateClock();
    elements['stage-count'].textContent = '실험 · 미로 ' + stage;
  }
  function previewAuthored(data=window.MazeScenes.apartmentScene, environment=window.MazeEnvironment.environments.find(p=>p.id==='homeward')) {
    if(!studioMode)throw new Error('스튜디오에서 장면을 불러오세요.');
    const next=window.MazeScenes.createAuthoredLevel(data);
    if (studioCameraChoice) next.layout.camera.mode = studioCameraChoice;
    renderer.setLevel(next,environment);
    finishExperiment('aborted');experiment=null;level=next;
    sceneSession=new window.MazeScenes.SceneSession(level);
    resetScenePlayer();
    stageTime=0;stepDistance=0;gaitPhase=0;
    markedFaces.clear();updateChalkCount();renderer.updateScene(sceneSession);
    elements['stage-count'].textContent=level.layout.title;
    audio.setEnvironment(environment);
    window.dispatchEvent(new Event('studio-refresh'));
  }
  function resetScenePlayer() {
    player = { ...level.start, pitch: .015, eyeY: cameraSettings().eyeHeight };
    centerYaw = null;
    cameraAssist.reset();
    if (isCatView()) {
      player.viewYaw = player.yaw;
      player.viewPitch = CAT_VIEW_PITCH;
    }
  }
  function applyStudioCamera() {
    renderer.setSceneCameraMode(cameraMode(), cameraSettings().speed);
    centerYaw = null;
    cameraAssist.reset();
    player.pitch = sceneSession ? .015 : .045;
    player.viewYaw = player.yaw;
    player.viewPitch = CAT_VIEW_PITCH;
    updateChalkCount();
  }
  function setStudioCameraMode(mode) {
    if (state !== 'studio' || !['first-person', 'third-person'].includes(mode)) throw new Error('스튜디오에서 플레이 시점을 선택하세요.');
    const changed = cameraMode() !== mode;
    studioCameraChoice = mode;
    if (sceneSession) level.layout.camera.mode = mode;
    if (changed) {
      applyStudioCamera();
      if (experiment && !experiment.finished) experiment.mode = 'exploration';
    }
  }
  window.MazeApp = {
    openStudio,
    previewStage,
    previewAuthored,
    setStudioCameraMode,
    useStudioSettings() {
      if (state !== 'studio') throw new Error('스튜디오에서 설정을 적용하세요.');
      const next = window.MazeGameSettings.validateGameSettings({schemaVersion:1,
        cameraMode:cameraMode(), environment:renderer.config, quality:renderer.quality});
      this.closeStudio(next);
      persistGameSettings();
      openGameSettings();
    },
    setSceneCamera(patch) {
      if(!sceneSession||state!=='studio')throw new Error('고정 장면 제작실에서 카메라를 조절하세요.');
      const next=window.MazeScenes.createAuthoredLevel({...level.layout,camera:{...level.layout.camera,...patch}});
      if ('mode' in patch) setStudioCameraMode(next.layout.camera.mode);
      level.layout.camera=next.layout.camera;player.eyeY=next.layout.camera.eyeHeight;
    },
    previewComposition() {if(sceneSession&&state==='studio')resetScenePlayer();},
    schedulePreviewCue(cue) {if(!sceneSession||state!=='studio')throw new Error('고정 장면 제작실에서 음향 큐를 추가하세요.');sceneSession.schedule(cue);},
    setEnvironment(config, rebuild = false) {
      if (!studioMode) throw new Error('스튜디오에서 환경을 변경하세요.');
      if (rebuild) {
        renderer.setEnvironment(config);
        renderer.setSceneCameraMode(cameraMode(), cameraSettings().speed);
      } else renderer.updateEnvironment(config);
      if(sceneSession)renderer.updateScene(sceneSession);
      audio.setEnvironment?.(config);
      if (experiment && !experiment.finished) experiment.changeEnvironment(config);
    },
    setQuality(value) { renderer.setQuality(value); },
    rotatePreview(amount) {
      if (state !== 'studio') return;
      if (isCatView()) player.viewYaw += amount;
      else player.yaw += amount;
    },
    playExperiment(event) {
      if(sceneSession){previewAuthored(level.layout,renderer.config);audio.open();changeState('playing');captureMouse(event);return;}
      previewStage(stage, studioSeed);
      experiment = new window.MazeEnvironment.Experiment({ seed: studioSeed, stage, environment: renderer.config });
      audio.open(); audio.setEnvironment?.(renderer.config); changeState('playing'); captureMouse(event);
    },
    resumeExperiment(event) {
      if(sceneSession){audio.open();changeState('playing');captureMouse(event);return;}
      if (!experiment || experiment.finished) return;
      audio.open(); changeState('playing'); captureMouse(event);
    },
    endExperiment() { finishExperiment('aborted'); window.dispatchEvent(new Event('studio-refresh')); },
    closeStudio(settings = null) {
      const next = settings ? window.MazeGameSettings.validateGameSettings(settings) : gameSettings;
      const saved = campaignSnapshot;
      renderer.setLevel(saved.level, settings ? next.environment ?? window.MazeEnvironment.campaignEnvironment(saved.level) : saved.environment);
      finishExperiment('aborted'); experiment = null; studioMode = false;
      sceneSession=null;
      for (const mark of saved.marks) renderer.addChalkMark(mark.face, mark.canvas);
      level = saved.level; stage = saved.stage; player = saved.player; stageTime = saved.stageTime;
      stepDistance = saved.stepDistance; gaitPhase = saved.gaitPhase; hasActiveStage = saved.hasActiveStage;
      const changedCamera = next.cameraMode !== gameSettings.cameraMode;
      gameSettings = next;
      renderer.setQuality(settings ? next.quality : saved.quality);
      if (changedCamera) applyStudioCamera();
      else renderer.setSceneCameraMode(cameraMode(), cameraSettings().speed);
      cameraAssist.reset(); centerYaw = null;
      markedFaces.clear(); saved.marks.forEach(mark => markedFaces.add(mark.face.id));
      audio.setEnvironment?.(renderer.config); updateChalkCount(); updateClock();
      elements['stage-count'].textContent = '미로 ' + stage + ' / ' + STAGES;
      changeState(hasActiveStage ? 'paused' : 'title');
      (hasActiveStage ? resume : start).focus();
    },
    inspect() {
      return { state, stage, cameraMode: cameraMode(), seed: studioMode ? studioSeed : campaign.seed, environment: structuredClone(renderer.config),
        gameSettings: structuredClone(gameSettings), stageTime,
        cameraAssist: {mode:cameraAssistMode,wait:cameraAssist.wait,delta:cameraAssist.lastDelta},
        scene:sceneSession?{id:level.sceneId,title:level.layout.title,camera:{...cameraSettings()},anchors:structuredClone(level.layout.anchors),...sceneSession.inspect()}:null,
        stats: renderer.stats(), quality: renderer.quality, player: { ...player }, level: { size: level.size, themeIndex: level.themeIndex },
        chalkCount: markedFaces.size, activeExperiment: Boolean(experiment && !experiment.finished), lastExperiment };
    }
  };
  document.getElementById('open-studio').addEventListener('click', openStudio);
  document.getElementById('pause-studio').addEventListener('click', openStudio);
  document.getElementById('return-studio').addEventListener('click', openStudio);

  try {
    renderer = new window.MazeRenderer(scene);
    lobby = new window.MazeLobby(elements["lobby-screen"], { play: playStage, back: returnToTitle });
    chalkPad = new window.ChalkPad(elements["chalk-pad"], elements["chalk-clear"],
      elements["chalk-save"], speed => audio.chalk(speed));
    loadLevel(1);
    updateSoundButton();
    changeState("title");
    start.disabled = false;
    requestAnimationFrame(frame);
    window.dispatchEvent(new Event('maze-ready'));
    document.getElementById('open-studio').disabled = false;
    document.getElementById('open-game-settings').disabled = false;
    document.getElementById('game-settings-warning').textContent = settingsMessage;
    document.getElementById('game-settings-warning').hidden = !settingsMessage;
  } catch (error) {
    console.error(error);
    changeState("error");
    elements["load-error"].textContent = "3D 화면을 켤 수 없어요. WebGL을 지원하는 브라우저에서 다시 열어 주세요.";
    elements["load-error"].hidden = false;
  }
})();
