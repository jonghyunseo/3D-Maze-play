(() => {
  "use strict";

  const STAGES = window.MazeGame.stageCount;
  const CHALK_LIMIT = 3;
  const CAMPAIGN_KEY = "jangwang.campaign.v1";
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
  const markedFaces = new Set();
  let drawingFace = null;
  let hintTimer = 0;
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
  let journey = null;
  let journeyStudio = null;
  let nextChime = 0;
  const journal = new window.MazeJourney.JourneyJournal({
    getItem: key => localStorage.getItem(key), setItem: (key,value) => localStorage.setItem(key,value)
  });
  const journeyUI = window.MazeJourney.createJourneyUI({
    start: () => startJourney(false), resume: () => startJourney(true),
    enter: enterJourney, act: actInJourney, showMap: showJourneyMap, leave: leaveJourney
  });
  const settingsStore = new window.MazeGameSettings.GameSettingsStore({
    getItem: key => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value)
  });
  const initialSettings = settingsStore.load();
  let gameSettings = initialSettings.settings;
  let settingsMessage = initialSettings.warning;
  let settingsReturnState = 'title';
  let settingsReturnFocus = null;
  const runtime = new window.MazeRuntime();
  const registry = window.MazeSettingsRegistry;
  let cameraAssist;
  let cameraAssistMode = gameSettings.controls.cameraAssist;
  const cameraMode = () => studioMode ? studioCameraChoice ?? level.layout?.camera.mode ?? gameSettings.cameraMode : gameSettings.cameraMode;
  const isCatView = () => cameraMode() === 'third-person';
  const cameraSettings = () => level.layout?.camera ?? registry.campaignCamera;
  const runtimeOptions = () => ({cameraMode:cameraMode(),camera:cameraSettings(),controls:gameSettings.controls});
  function bindRuntime() {player=runtime.player;sceneSession=runtime.sceneSession;cameraAssist=runtime.controller.assist;}
  function syncRuntimeSettings() {
    runtime.configure(runtimeOptions());
    renderer.setSceneCameraMode(cameraMode(),cameraSettings().speed,gameSettings.controls.boomLength);
  }
  function updateControls(patch) {
    const previous=JSON.stringify(gameSettings.controls);
    gameSettings=window.MazeGameSettings.validateGameSettings({...gameSettings,controls:{...gameSettings.controls,...patch}});
    cameraAssistMode=gameSettings.controls.cameraAssist;
    audio.enabled=gameSettings.controls.sound;
    document.getElementById('camera-assist').value=cameraAssistMode;
    elements['look-speed'].value=gameSettings.controls.lookSpeed;
    if(runtime.level)syncRuntimeSettings();
    if(previous!==JSON.stringify(gameSettings.controls))updateExperimentSettings();
    updateSoundButton();
  }
  function experimentSettings() {return {...gameSettings,cameraMode:cameraMode(),environment:renderer.config,quality:renderer.quality};}
  function updateExperimentSettings() {if(experiment&&!experiment.finished)experiment.changeSettings(experimentSettings());}

  function readPreference(key) {
    try { return localStorage.getItem(key); }
    catch { return null; }
  }

  function writePreference(key, value) {
    try { localStorage.setItem(key, value); }
    catch { /* Play remains available when storage is blocked. */ }
  }

  const audio = new window.MazeAudio();
  audio.enabled = gameSettings.controls.sound;
  const campaign = readCampaign();
  elements['look-speed'].value=gameSettings.controls.lookSpeed;
  document.getElementById('camera-assist').value=cameraAssistMode;
  document.getElementById('camera-assist').addEventListener('change',event=>{
    updateControls({cameraAssist:event.target.value});cameraAssist.stop();cameraAssist.manualLook();
    persistGameSettings();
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
    const formatted = formatTime(runtime.elapsed);
    if (clock.textContent === formatted) return;
    clock.textContent = formatted;
    clock.dateTime = "PT" + Math.floor(runtime.elapsed) + "S";
  }

  function loadLevel(number) {
    stage = number;
    level = window.MazeGame.createLevel(stage, campaign.seed);
    renderer.setLevel(level, gameSettings.environment ?? window.MazeEnvironment.campaignEnvironment(level));
    runtime.load(level,runtimeOptions());bindRuntime();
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
    runtime.controller?.stop();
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
    elements["cat-guide"].hidden = !catView || next !== "playing" || runtime.elapsed >= 8;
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
    if(next==='playing')runtime.start();else runtime.pause();
    lastFrame=0;
    if(next!=='playing')audio.stopSpatialCues?.();
    if (next !== "playing") {
      releaseInput();
      elements["chalk-hint"].hidden = true;
      if (document.pointerLockElement === scene) {
        hadPointerLock = false;
        document.exitPointerLock();
      }
    }
    const visibleJourney = journey && ['playing', 'journey-map', 'journey-finished'].includes(next);
    journeyUI.render(visibleJourney ? journeyView() : null);
    const pauseMap = document.getElementById('journey-pause-map');
    if (pauseMap) pauseMap.hidden = !journey || next !== 'paused';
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
      clearTime: justCleared !== null ? runtime.elapsed : null,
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
    for(const [key,field] of Object.entries(registry.controlFields)) {
      const input=document.getElementById('setting-'+key);input.value=String(gameSettings.controls[key]);
      if(field.min!==undefined)document.getElementById('setting-value-'+key).textContent=input.value+(key==='assistDelay'?'초':' m');
    }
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
    document.getElementById('control-save-status').textContent=warning.hidden?'':settingsMessage;
    return settingsMessage;
  }

  function applyGameSettings(value) {
    if (studioMode || state !== 'settings') throw new Error('게임 설정 화면에서 적용하세요.');
    const next = window.MazeGameSettings.validateGameSettings(value);
    renderer.applyEnvironment(next.environment ?? window.MazeEnvironment.campaignEnvironment(level));
    const changedCamera = next.cameraMode !== gameSettings.cameraMode;
    gameSettings = next;
    updateControls({});
    renderer.setQuality(next.quality);
    if (changedCamera) applyStudioCamera();
    else syncRuntimeSettings();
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
      const controls=Object.fromEntries(Object.entries(registry.controlFields).map(([key,field])=>{
        const value=document.getElementById('setting-'+key).value;
        return [key,field.type==='boolean'?value==='true':field.min!==undefined?Number(value):value];
      }));
      applyGameSettings({...gameSettings, environment, controls,
        cameraMode: document.getElementById('game-camera-mode').value,
        quality: document.getElementById('game-quality').value});
    } catch (error) { document.getElementById('game-settings-status').textContent = error.message; }
  });
  document.getElementById('game-settings-reset').addEventListener('click', () => {
    try { applyGameSettings({...window.MazeGameSettings.defaultGameSettings(),controls:gameSettings.controls}); }
    catch (error) { document.getElementById('game-settings-status').textContent = error.message; }
  });
  document.getElementById('restart-stage').addEventListener('click', event => {
    if (studioMode || state !== 'paused') return;
    renderer.setLevel(level,renderer.config);runtime.restart();bindRuntime();applyStudioCamera();
    markedFaces.clear();updateChalkCount();updateClock();
    hasActiveStage = true; audio.open(); changeState('playing'); captureMouse(event);
  });
  document.getElementById('game-settings-screen').addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const controls = [...event.currentTarget.querySelectorAll('select, button, input, summary')].filter(el=>el.getClientRects().length);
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
    const clearedTime = Math.max(runtime.elapsed, 0.001);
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
    if (journey?.motion || journey?.perch) return;
    if(sceneSession) {
      if(state!=='playing')return;
      const result=sceneSession.act(player);renderer.updateScene(sceneSession);updateChalkCount();
      const hints = isCatView()
        ? {place:'발자국을 남겼습니다.',recover:'발자국을 회수했습니다.',invalid:'고양이를 빈 바닥 쪽으로 움직여 주세요.',full:'기존 발자국 앞으로 가서 회수하세요.'}
        : {place:'바닥에 표식을 남겼습니다.',recover:'표식을 회수했습니다.',invalid:'앞의 걸을 수 있는 바닥을 바라보세요.',full:'기존 표식 앞에서 F를 눌러 회수하세요.'};
      showChalkHint(hints[result]);return;
    }
    if (state !== "playing" || markedFaces.size >= CHALK_LIMIT) return;
    const face = runtime.pickWall();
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

  function turn(dx,dy,yawSpeed,pitchSpeed=yawSpeed) {runtime.controller.look(dx,dy,yawSpeed,pitchSpeed);}
  function centerCatView() {if(state==='playing')runtime.controller.center(reducedMotion.matches);}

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

  function readMovementInput() {
    const cat=isCatView(),left=keys.has('ArrowLeft'),right=keys.has('ArrowRight');
    if (journey?.motion) return {};
    if (journey?.perch) return {turn:Number(keys.has('KeyE')||right)-Number(keys.has('KeyQ')||left)};
    return {
      strafe:joystick.x+Number(keys.has('KeyD')||(cat&&right))-Number(keys.has('KeyA')||(cat&&left)),
      forward:joystick.z+Number(keys.has('KeyW')||keys.has('ArrowUp'))-Number(keys.has('KeyS')||keys.has('ArrowDown')),
      turn:Number(keys.has('KeyE')||(!cat&&right))-Number(keys.has('KeyQ')||(!cat&&left)),
      run:keys.has('ShiftLeft')||keys.has('ShiftRight')?1:Math.max(0,(Math.hypot(joystick.x,joystick.z)-.8)/.2),
      manualLook:aim.pointer!==null,reducedMotion:reducedMotion.matches
    };
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = lastFrame ? Math.max(0, (now - lastFrame) / 1000) : 0;
    lastFrame = now;
    if (state === "playing") {
      runtime.advance(dt,readMovementInput(),tick=>{
        if (journey) journey.tick(tick.dt,player);
        experiment?.tick(tick.dt,tick.distance,studioMode);
        for(let n=0;n<tick.footsteps;n++)audio.footstep(tick.footstepStrength);
        if(sceneSession)audio.setListener(isCatView()?{...player,yaw:player.viewYaw}:player);
        for(const cue of tick.cues)audio.playSpatialCue(cue);
        if(tick.exited)completeLevel();
      });
      updateClock();
      const catView = isCatView();
      elements["cat-guide"].hidden = !catView || runtime.elapsed >= 8;
      elements["look-tip"].hidden = catView || triedTouchLook || stage > 1 || runtime.elapsed >= 8;
      if(sceneSession) {
        if (journey) {
          journeyUI.updateAction(journey.actionAt(player)?.label || '');
          if (journey.keepsake === 'bell' && runtime.elapsed >= nextChime) {
            const mat = journey.area.journey.actions.find(action => action.kind === 'finish');
            if (mat && Math.hypot(player.x-mat.x,player.z-mat.z) < 9) {
              audio.playSpatialCue({kind:'chime',x:mat.x,z:mat.z});
              nextChime = runtime.elapsed + 4;
            }
          }
        }
        audio.setListener(catView ? {...player, yaw:player.viewYaw} : player);
        renderer.updateScene(sceneSession);
        const action=sceneSession.target(player);
        const label = catView
          ? (action.kind === 'recover' ? '발자국 회수' : '발자국 남기기')
          : (action.kind === 'recover' ? '표식 회수' : '바닥 표식');
        document.getElementById('chalk-label').textContent = label;
        elements['chalk-button'].setAttribute('aria-label',(catView ? label : action.label)+', 남은 표식 '+sceneSession.remaining+'개');
        game.classList.toggle('chalk-in-reach',['place','recover'].includes(action.kind));
      } else {
        const target = markedFaces.size < CHALK_LIMIT ? runtime.pickWall() : null;
        game.classList.toggle("chalk-in-reach", Boolean(target && !markedFaces.has(target.id)));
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
  elements['look-speed'].addEventListener('change',()=>{updateControls({lookSpeed:elements['look-speed'].value});persistGameSettings();});
  sound.addEventListener('click',()=>{
    updateControls({sound:!audio.enabled});persistGameSettings();
    if(audio.enabled)audio.open();audio.setWalking(false);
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
    if (journey && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey) {
      if (event.code === 'KeyM' && ['playing','paused','journey-map'].includes(state)) {
        event.preventDefault();
        if (state === 'journey-map') enterJourney(event); else showJourneyMap();
        return;
      }
      if (event.code === 'Space' && state === 'playing' && !event.target.closest?.('button:focus-visible')) {
        event.preventDefault(); actInJourney(); return;
      }
    }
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
    result.timing={fixedStep:runtime.inspect().fixedStep,droppedSeconds:runtime.droppedSeconds};
    lastExperiment = result;
    try { window.MazeEnvironment.saveExperiment(localStorage, result); }
    catch { result.saveError = '실험 기록을 저장하지 못했습니다. 저장소 상태를 확인하세요.'; }
  }

  function openStudio() {
    if (journey) { leaveJourney(); return; }
    if (!studioMode) {
      campaignSnapshot = { level, stage, runtime:runtime.snapshot(),
        hasActiveStage, marks: [...renderer.chalkMarks.values()], environment: { ...renderer.config }, quality: renderer.quality };
      studioSeed = campaign.seed; studioMode = true; experiment = null; lastExperiment = null;
      applyStudioCamera();
    }
    changeState('studio'); window.dispatchEvent(new Event('studio-refresh'));
    document.getElementById('studio-close').focus();
  }
  function previewStage(number, seed) {
    registry.validateSetting(registry.worldFields.stage,number);registry.validateSetting(registry.worldFields.seed,seed);
    finishExperiment('aborted'); experiment = null;
    const environment = renderer.config;
    const nextLevel = window.MazeGame.createLevel(number, seed);
    renderer.setLevel(nextLevel, environment);
    sceneSession=null;
    stage = number; studioSeed = seed; level = nextLevel;
    runtime.load(level,runtimeOptions());bindRuntime();applyStudioCamera();
    markedFaces.clear(); updateChalkCount(); updateClock();
    elements['stage-count'].textContent = '실험 · 미로 ' + stage;
  }
  function previewAuthored(data=window.MazeScenes.apartmentScene, environment=window.MazeEnvironment.environments.find(p=>p.id==='homeward')) {
    if(!studioMode)throw new Error('스튜디오에서 장면을 불러오세요.');
    const next=window.MazeScenes.createAuthoredLevel(data);
    if (studioCameraChoice) next.layout.camera.mode = studioCameraChoice;
    renderer.setLevel(next,environment);
    finishExperiment('aborted');experiment=null;level=next;
    runtime.load(level,runtimeOptions());bindRuntime();syncRuntimeSettings();
    markedFaces.clear();updateChalkCount();renderer.updateScene(sceneSession);
    elements['stage-count'].textContent=level.layout.title;
    audio.setEnvironment(environment);
    window.dispatchEvent(new Event('studio-refresh'));
  }
  function resetScenePlayer() {
    Object.assign(player,level.start,{eyeY:cameraSettings().eyeHeight});
    runtime.controller.resetView();
  }
  function applyStudioCamera() {
    syncRuntimeSettings();runtime.controller.resetView();updateChalkCount();
  }
  function setStudioCameraMode(mode) {
    if (state !== 'studio') throw new Error('스튜디오에서 플레이 시점을 선택하세요.');
    registry.validateSetting(registry.gameFields.cameraMode,mode);
    const changed = cameraMode() !== mode;
    studioCameraChoice = mode;
    if (sceneSession) level.layout.camera.mode = mode;
    if (changed) {
      applyStudioCamera();
      updateExperimentSettings();
    }
  }
  function journeyView() {
    return {area:journey.area, areaId:journey.area.journey.id, phase:journey.phase, path:[...journey.path],
      keepsake:journey.keepsake, visited:[...journal.visited], storageWarning:journal.warning,
      perched:Boolean(journey.perch), moving:Boolean(journey.motion), player:{x:player.x,z:player.z},
      action:journey.actionAt(player)?.id || null};
  }
  function loadJourneyRoom(next) {
    const room = window.MazeScenes.createAuthoredLevel(next.area);
    const light = window.MazeEnvironment.environments.find(pack => pack.id === 'homeward');
    renderer.setLevel(room,light);
    level = room;
    journey = next;
    runtime.load(level,runtimeOptions());bindRuntime();applyStudioCamera();
    player.journeyKeepsake = journey.keepsake;
    renderer.updateScene(sceneSession);
    elements['stage-count'].textContent = level.layout.title;
    audio.setEnvironment(light);
    nextChime = 1.2;
    journal.record(journey.path);
    changeState('journey-map');
  }
  function startJourney(resuming = false) {
    if (!studioMode || (state !== 'studio' && state !== 'journey-finished')) return;
    if (resuming && !journal.path) return;
    if (!journeyStudio) {
      journeyStudio = {snapshot:runtime.snapshot(), environment:renderer.config, marks:[...renderer.chalkMarks.values()],
        stageLabel:elements['stage-count'].textContent, experiment};
      experiment = null;
    }
    try { loadJourneyRoom(new window.MazeJourney.CatJourney(resuming ? journal.path : undefined)); }
    catch (error) { leaveJourney(); throw error; }
  }
  function enterJourney(event) {
    if (!journey || state !== 'journey-map') return;
    journey.phase = 'walk'; audio.open(); changeState('playing');
    scene.focus({preventScroll:true}); captureMouse(event);
  }
  function showJourneyMap() {
    if (!journey || !['playing','paused'].includes(state)) return;
    journey.phase = 'map'; changeState('journey-map');
  }
  function actInJourney() {
    if (!journey || state !== 'playing') return;
    const action = journey.actionAt(player);
    if (!action) return;
    if (action.kind === 'door') {
      try { loadJourneyRoom(new window.MazeJourney.CatJourney([...journey.path,action.destination])); }
      catch { showChalkHint('다음 구역을 열지 못했습니다. 문 앞에서 다시 시도해 주세요.'); }
    } else if (action.kind === 'finish') {
      player.x = action.x; player.z = action.z; player.yaw = 0;
      player.journeyResting = true;
      journey.phase = 'finished'; journal.record(journey.path,true);
      changeState('journey-finished');
    } else {
      releaseInput(); journey.beginMove(action,player);
      journeyUI.updateAction('');
    }
  }
  function leaveJourney() {
    if (!journeyStudio) return;
    const saved = journeyStudio;
    renderer.setLevel(saved.snapshot.level,saved.environment);
    journey = null; journeyStudio = null;
    level = saved.snapshot.level; runtime.restore(saved.snapshot); bindRuntime(); syncRuntimeSettings();
    for (const mark of saved.marks) renderer.addChalkMark(mark.face, mark.canvas);
    if (sceneSession) renderer.updateScene(sceneSession);
    experiment=saved.experiment; elements['stage-count'].textContent=saved.stageLabel;
    audio.setEnvironment(saved.environment); updateChalkCount(); updateClock();
    changeState('studio'); window.dispatchEvent(new Event('studio-refresh'));
    document.getElementById(journal.path ? 'journey-resume' : 'journey-start')?.focus();
  }
  window.MazeApp = {
    startJourney: () => startJourney(false), resumeJourney: () => startJourney(true),
    openStudio,
    previewStage,
    previewAuthored,
    setStudioCameraMode,
    useStudioSettings() {
      if (state !== 'studio') throw new Error('스튜디오에서 설정을 적용하세요.');
      const next = window.MazeGameSettings.validateGameSettings({...gameSettings,
        cameraMode:cameraMode(), environment:renderer.config, quality:renderer.quality});
      this.closeStudio(next);
      persistGameSettings();
      openGameSettings();
    },
    setSceneCamera(patch) {
      if(!sceneSession||state!=='studio')throw new Error('고정 장면 제작실에서 카메라를 조절하세요.');
      const next=window.MazeScenes.createAuthoredLevel({...level.layout,camera:{...level.layout.camera,...patch}});
      if ('mode' in patch) setStudioCameraMode(next.layout.camera.mode);
      level.layout.camera=next.layout.camera;player.eyeY=next.layout.camera.eyeHeight;syncRuntimeSettings();
    },
    previewComposition() {if(sceneSession&&state==='studio')resetScenePlayer();},
    schedulePreviewCue(cue) {if(!sceneSession||state!=='studio')throw new Error('고정 장면 제작실에서 음향 큐를 추가하세요.');sceneSession.schedule(cue);},
    setEnvironment(config, rebuild = false) {
      if (!studioMode) throw new Error('스튜디오에서 환경을 변경하세요.');
      if (rebuild) {
        renderer.setEnvironment(config);
        syncRuntimeSettings();
      } else {renderer.applyEnvironment(config);syncRuntimeSettings();}
      if(sceneSession)renderer.updateScene(sceneSession);
      audio.setEnvironment?.(config);
      if (experiment && !experiment.finished) {experiment.changeEnvironment(config);updateExperimentSettings();}
    },
    setQuality(value) {registry.validateSetting(registry.gameFields.quality,value);renderer.setQuality(value);updateExperimentSettings();},
    rotatePreview(amount) {
      if (state !== 'studio') return;
      if (isCatView()) player.viewYaw += amount;
      else player.yaw += amount;
    },
    playExperiment(event) {
      if(sceneSession){previewAuthored(level.layout,renderer.config);audio.open();changeState('playing');captureMouse(event);return;}
      previewStage(stage, studioSeed);
      experiment = new window.MazeEnvironment.Experiment({ seed: studioSeed, stage, environment: renderer.config,
        runtimeVersion:runtime.inspect().version,settings:experimentSettings() });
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
      level=saved.level;stage=saved.stage;runtime.restore(saved.runtime);bindRuntime();hasActiveStage=saved.hasActiveStage;
      const changedCamera = next.cameraMode !== gameSettings.cameraMode;
      gameSettings = next;
      renderer.setQuality(settings ? next.quality : saved.quality);
      if (changedCamera) applyStudioCamera();
      else syncRuntimeSettings();
      cameraAssist.reset();runtime.controller.stop();
      markedFaces.clear(); saved.marks.forEach(mark => markedFaces.add(mark.face.id));
      audio.setEnvironment?.(renderer.config); updateChalkCount(); updateClock();
      elements['stage-count'].textContent = '미로 ' + stage + ' / ' + STAGES;
      changeState(hasActiveStage ? 'paused' : 'title');
      (hasActiveStage ? resume : start).focus();
    },
    inspect() {
      return { state, stage, cameraMode: cameraMode(), seed: studioMode ? studioSeed : campaign.seed, environment: structuredClone(renderer.config),
        journey:journey ? journeyView() : null, journeyCheckpoint:Boolean(journal.path),
        gameSettings: structuredClone(gameSettings), stageTime:runtime.elapsed, runtime:runtime.inspect(),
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
    for(const [id,field] of [['game-camera-mode',registry.gameFields.cameraMode],['game-quality',registry.gameFields.quality],
      ['camera-assist',registry.controlFields.cameraAssist],['look-speed',registry.controlFields.lookSpeed]]) {
      document.getElementById(id).replaceChildren(...Object.entries(field.choices).map(([value,label])=>new Option(label,value)));
    }
    const fields=document.getElementById('game-controls-fields');
    for(const [key,field] of Object.entries(registry.controlFields)) {
      const label=document.createElement('label');label.htmlFor='setting-'+key;label.textContent=field.label;
      const input=document.createElement(field.min===undefined?'select':'input');input.id=label.htmlFor;
      if(field.min===undefined)for(const [value,name]of Object.entries(field.choices??{true:'켜기',false:'끄기'}))input.add(new Option(name,value));
      else {
        Object.assign(input,{type:'range',min:field.min,max:field.max,step:field.step});
        const output=document.createElement('output');output.id='setting-value-'+key;output.htmlFor=input.id;label.append(' ',output);
        input.addEventListener('input',()=>{output.textContent=input.value+(key==='assistDelay'?'초':' m');});
      }
      fields.append(label,input);
    }
    renderer = new window.MazeRenderer(scene);
    lobby = new window.MazeLobby(elements["lobby-screen"], { play: playStage, back: returnToTitle });
    chalkPad = new window.ChalkPad(elements["chalk-pad"], elements["chalk-clear"],
      elements["chalk-save"], speed => audio.chalk(speed));
    loadLevel(1);
    updateControls({});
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
