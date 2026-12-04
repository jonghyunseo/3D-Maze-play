(function () {
  "use strict";

  const CELL_SIZE = 2.8;
  const WALL_HEIGHT = 8;
  const PLAYER_RADIUS = 0.52;
  const EXIT_RADIUS = 0.86;
  const DIRECTIONS = [
    { x: 0, z: -1, yaw: Math.PI },
    { x: 1, z: 0, yaw: Math.PI / 2 },
    { x: 0, z: 1, yaw: 0 },
    { x: -1, z: 0, yaw: -Math.PI / 2 },
  ];
  const STAGES_PER_THEME = 10;
  const THEME_NAMES = [
    "석양 성벽", "침수 회랑", "이끼 정원", "백석 신전", "용광로",
    "빙결 동굴", "폐광", "수정 지대", "황혼 폐허", "흑요 미궁",
  ];
  const STAGE_COUNT = STAGES_PER_THEME * THEME_NAMES.length;

  // Keep the original seeds, routes and exits for saved progress in the first ten mazes.
  const LEGACY_STAGES = [
    { size: 9, targetLength: 22, branchChance: 0.16 },
    { size: 11, targetLength: 36, branchChance: 0.17 },
    { size: 13, targetLength: 46, branchChance: 0.18 },
    { size: 15, targetLength: 56, branchChance: 0.19 },
    { size: 17, targetLength: 66, branchChance: 0.20 },
    { size: 19, targetLength: 76, branchChance: 0.21 },
    { size: 21, targetLength: 86, branchChance: 0.22 },
    { size: 23, targetLength: 96, branchChance: 0.23 },
    { size: 25, targetLength: 106, branchChance: 0.24 },
    { size: 27, targetLength: 116, branchChance: 0.25 },
  ];

  function clampStage(stage) {
    return Math.min(STAGE_COUNT, Math.max(1, Math.trunc(stage) || 1));
  }

  function themeForStage(stage) {
    const index = Math.floor((clampStage(stage) - 1) / STAGES_PER_THEME);
    return { index, name: THEME_NAMES[index] };
  }

  function seededRandom(seed) {
    let state = seed >>> 0;
    return function () {
      state = (state + 0x6d2b79f5) >>> 0;
      let value = Math.imul(state ^ (state >>> 15), state | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }

  function carveRoom(grid, frontier, from, col, row) {
    grid[(from.row + row) / 2][(from.col + col) / 2] = 0;
    grid[row][col] = 0;
    const room = { col, row, depth: from.depth + 2 };
    frontier.push(room);
    return room;
  }

  function addLongRoute(grid, frontier) {
    let room = frontier[0];
    let step = 2;
    const lastRoom = grid.length - 2;

    // A connected serpentine route gives the last-resort layout enough depth at every size.
    for (let row = 5; row <= lastRoom; row += 2) {
      const edge = step > 0 ? lastRoom : 1;
      while (room.col !== edge) room = carveRoom(grid, frontier, room, room.col + step, row);
      if (row < lastRoom) room = carveRoom(grid, frontier, room, room.col, row + 2);
      step = -step;
    }
  }

  function carveGrid(size, branchChance, random, { minimumDepth = 0, fallback = false } = {}) {
    const grid = Array.from({ length: size }, () => Array(size).fill(1));
    // Keep the entrance sightline clear, with a right turn at the far wall.
    for (let row = 1; row <= 5; row += 1) grid[row][1] = 0;
    grid[5][2] = 0;
    grid[5][3] = 0;

    const frontier = [{ col: 3, row: 5, depth: 6 }];
    if (fallback) addLongRoute(grid, frontier);
    let canBranch = fallback || frontier[0].depth >= minimumDepth;
    while (frontier.length) {
      // First establish a winding seeded route, then use the full frontier for side paths.
      const index = random() < (canBranch ? branchChance : 0)
        ? Math.floor(random() * frontier.length)
        : frontier.length - 1;
      const room = frontier[index];
      const options = DIRECTIONS.filter((direction) => {
        const col = room.col + direction.x * 2;
        const row = room.row + direction.z * 2;
        return col > 0 && row > 0 && col < size - 1 && row < size - 1
          && grid[row][col] === 1;
      });

      if (!options.length) {
        frontier.splice(index, 1);
        continue;
      }

      const direction = options[Math.floor(random() * options.length)];
      const col = room.col + direction.x * 2;
      const row = room.row + direction.z * 2;
      const carved = carveRoom(grid, frontier, room, col, row);
      canBranch ||= carved.depth >= minimumDepth;
    }

    return grid;
  }

  function findExit(grid, targetLength) {
    const size = grid.length;
    const distance = new Int16Array(size * size).fill(-1);
    const queue = [{ col: 1, row: 1 }];
    distance[size + 1] = 0;
    let best;

    for (let head = 0; head < queue.length; head += 1) {
      const { col, row } = queue[head];
      const steps = distance[row * size + col];
      let neighbors = 0;
      let exitYaw = 0;

      for (const direction of DIRECTIONS) {
        const nextCol = col - direction.x;
        const nextRow = row - direction.z;
        if (grid[nextRow][nextCol] !== 0) continue;

        neighbors += 1;
        exitYaw = direction.yaw;
        const index = nextRow * size + nextCol;
        if (distance[index] !== -1) continue;
        distance[index] = steps + 1;
        queue.push({ col: nextCol, row: nextRow });
      }

      if (steps <= 6 || neighbors !== 1) continue;
      const score = Math.abs(steps - targetLength) + Math.max(0, targetLength - steps);
      if (!best || score < best.score) best = { col, row, yaw: exitYaw, score };
    }

    return best;
  }

  function cellCenter(index) {
    return (index + 0.5) * CELL_SIZE;
  }

  function selectLayout(config, levelSeed, attempts) {
    const { size, targetLength, branchChance } = config;
    let best;

    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const seed = (levelSeed + Math.imul(attempt, 0x9e3779b9)) >>> 0;
      const grid = carveGrid(size, branchChance, seededRandom(seed));
      const exit = findExit(grid, targetLength);
      if (!best || exit.score < best.exit.score) best = { grid, exit, seed };
      if (exit.score === 0) break;
    }

    return best;
  }

  function extendedConfig(stageNumber) {
    const offset = stageNumber - LEGACY_STAGES.length - 1;
    return {
      size: 29 + 2 * Math.floor(offset / 4),
      targetLength: 125 + 4 * offset,
      branchChance: 0.26 + 0.001 * offset,
    };
  }

  function findExtendedExit(grid, targetLength) {
    const size = grid.length;
    const distances = new Int16Array(size * size).fill(-1);
    const arrivals = new Uint8Array(distances.length);
    const queue = new Int32Array(distances.length);
    const start = size + 1;
    let tail = 1;
    let best;
    queue[0] = start;
    distances[start] = 0;

    for (let head = 0; head < tail; head += 1) {
      const cell = queue[head];
      const steps = distances[cell];
      const col = cell % size;
      const row = Math.floor(cell / size);
      if (steps >= targetLength - 1) {
        const walls = DIRECTIONS.filter(({ x, z }) => grid[row + z][col + x] === 1);
        const forward = walls.find(wall => wall === DIRECTIONS[arrivals[cell]]);
        if (walls.length > 0) {
          const score = Math.abs(steps - targetLength) + (walls.length === 3 ? 0 : forward ? 3 : 6);
          if (!best || score < best.score) best = { col, row, yaw: (forward ?? walls[0]).yaw, score };
        }
      }

      if (steps >= targetLength + 1) continue;
      for (let index = 0; index < DIRECTIONS.length; index += 1) {
        const { x, z } = DIRECTIONS[index];
        const neighbor = cell + z * size + x;
        if (grid[row + z][col + x] !== 0 || distances[neighbor] !== -1) continue;
        distances[neighbor] = steps + 1;
        arrivals[neighbor] = index;
        queue[tail++] = neighbor;
      }
    }

    return best;
  }

  function selectExtendedLayout({ size, targetLength, branchChance }, levelSeed) {
    const minimumDepth = targetLength + 1;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const seed = (levelSeed + Math.imul(attempt, 0x9e3779b9)) >>> 0;
      const grid = carveGrid(size, branchChance, seededRandom(seed), { minimumDepth });
      const exit = findExtendedExit(grid, targetLength);
      if (exit) return { grid, exit, seed };
    }

    const seed = (levelSeed ^ 0x6b31d549) >>> 0;
    const grid = carveGrid(size, branchChance, seededRandom(seed), { fallback: true });
    // On a sufficiently long route, an odd depth always falls between two rooms.
    // That connector has side walls, so it can host the gate even without a nearby dead end.
    return { grid, exit: findExtendedExit(grid, targetLength), seed };
  }

  function placeLandmarks(grid, exit, stage, seed) {
    const kindFor = index => (stage - 1 + index) % 5;
    const landmarks = [{ column: 1, row: 5, wallX: 0, wallZ: 1, kind: kindFor(0) }];
    const candidates = [];
    const random = seededRandom(seed ^ 0x5a93bd67);

    for (let row = 1; row < grid.length - 1; row += 1) {
      for (let column = 1; column < grid[row].length - 1; column += 1) {
        if (grid[row][column] !== 0 || (column === 1 && row <= 5)) continue;
        if (Math.abs(column - exit.col) + Math.abs(row - exit.row) < 3) continue;

        const walls = DIRECTIONS.filter(({ x, z }) => grid[row + z][column + x] === 1);
        if (walls.length > 2) continue;
        if (walls.length === 2 && walls[0].x === -walls[1].x && walls[0].z === -walls[1].z) continue;

        candidates.push({ column, row, walls, order: random() });
      }
    }

    // Prefer junctions to corners. Leave enough room between markers to form distinct places.
    candidates.sort((left, right) => left.walls.length - right.walls.length || left.order - right.order);
    const limit = Math.min(5, 2 + Math.floor(stage / 2));
    for (const candidate of candidates) {
      const { column, row, walls } = candidate;
      if (landmarks.some(marker => Math.abs(column - marker.column) + Math.abs(row - marker.row) < 4)) {
        continue;
      }

      const wall = walls.length > 0 ? walls[Math.floor(random() * walls.length)] : null;
      landmarks.push({ column, row, wallX: wall?.x ?? 0, wallZ: wall?.z ?? 0, kind: kindFor(landmarks.length) });
      if (landmarks.length === limit) break;
    }
    return landmarks;
  }

  function placeCoins(grid, exit, stage, campaignSeed) {
    const size = grid.length;
    const start = size + 1;
    const goal = exit.row * size + exit.col;
    const parents = new Int32Array(size * size).fill(-1);
    const queue = [start];
    parents[start] = start;

    for (let front = 0; front < queue.length; front++) {
      const cell = queue[front];
      const column = cell % size;
      const row = Math.floor(cell / size);
      for (const { x, z } of DIRECTIONS) {
        const neighbor = cell + x + z * size;
        if (grid[row + z][column + x] !== 0 || parents[neighbor] !== -1) continue;
        parents[neighbor] = cell;
        queue.push(neighbor);
      }
    }

    const route = new Set([start]);
    for (let cell = goal; cell !== start; cell = parents[cell]) route.add(cell);

    const random = seededRandom(campaignSeed ^ Math.imul(stage, 0x9e3779b9));
    const candidates = [];
    for (const cell of queue) {
      const column = cell % size;
      const row = Math.floor(cell / size);
      if (column + row - 2 < 6 || Math.abs(column - exit.col) + Math.abs(row - exit.row) < 3) continue;

      const exits = DIRECTIONS.filter(({ x, z }) => grid[row + z][column + x] === 0);
      const isCorner = exits.length === 2 && ((exits[0].x === 0) !== (exits[1].x === 0));
      const hidingSpot = exits.length === 1 ? 2 : Number(isCorner);
      const priority = (route.has(cell) ? 0 : 4) + hidingSpot + random();
      candidates.push({ cell, column, row, priority });
    }

    const selected = [];
    if (stage === 1) {
      // Introduce the collectible on the route just beyond the entrance corridor.
      const first = candidates.find(({ cell }) => route.has(cell));
      if (first) selected.push(first);
    }
    candidates.sort((left, right) => right.priority - left.priority);
    const limit = Math.min(10, 4 + Math.floor((stage - 1) / 12));
    const spacing = Math.min(8, 3 + Math.floor(stage / 16));
    for (const gap of [spacing, 1]) {
      for (const candidate of candidates) {
        if (selected.length === limit) break;
        const separated = selected.every(coin =>
          Math.abs(coin.column - candidate.column) + Math.abs(coin.row - candidate.row) >= gap
        );
        if (separated) selected.push(candidate);
      }
    }

    const campaign = campaignSeed.toString(36);
    return selected.map(({ cell, column, row }) => ({
      id: campaign + ":" + stage + ":" + cell,
      x: cellCenter(column),
      z: cellCenter(row),
    }));
  }

  function createLevel(stage, runSeed) {
    const stageNumber = clampStage(stage);
    const legacy = stageNumber <= LEGACY_STAGES.length;
    const config = legacy ? LEGACY_STAGES[stageNumber - 1] : extendedConfig(stageNumber);
    const stageSalt = Math.imul(stageNumber, 0x85ebca6b);
    const campaignSeed = Number(runSeed) >>> 0;
    const levelSeed = (campaignSeed ^ stageSalt) >>> 0;
    const attempts = stageNumber === 1 ? 8 : 24;
    let best = legacy ? selectLayout(config, levelSeed, attempts) : selectExtendedLayout(config, levelSeed);

    // Preserve the original fallback candidates for stages two through ten.
    if (legacy && stageNumber > 1 && best.exit.score > 4) {
      best = selectLayout(config, stageSalt >>> 0, attempts);
    }

    return {
      grid: best.grid,
      size: config.size,
      cellSize: CELL_SIZE,
      wallHeight: WALL_HEIGHT,
      start: { x: cellCenter(1), z: cellCenter(1), yaw: 0 },
      exit: { x: cellCenter(best.exit.col), z: cellCenter(best.exit.row), yaw: best.exit.yaw },
      stage: stageNumber,
      themeIndex: themeForStage(stageNumber).index,
      seed: best.seed,
      landmarks: placeLandmarks(best.grid, best.exit, stageNumber, best.seed),
      coins: placeCoins(best.grid, best.exit, stageNumber, campaignSeed),
    };
  }

  function hasClearance(level, x, z, radius = PLAYER_RADIUS) {
    const size = level.cellSize;
    const lowerCol = Math.floor((x - radius) / size);
    const upperCol = Math.floor((x + radius) / size);
    const lowerRow = Math.floor((z - radius) / size);
    const upperRow = Math.floor((z + radius) / size);

    for (let row = lowerRow; row <= upperRow; row += 1) {
      for (let col = lowerCol; col <= upperCol; col += 1) {
        if (level.grid[row]?.[col] === 0) continue;
        const nearX = Math.min((col + 1) * size, Math.max(col * size, x));
        const nearZ = Math.min((row + 1) * size, Math.max(row * size, z));
        if ((x - nearX) ** 2 + (z - nearZ) ** 2 < radius ** 2) return false;
      }
    }

    return true;
  }

  function move(level, player, dx, dz) {
    if (!Number.isFinite(dx) || !Number.isFinite(dz) || (!dx && !dz)) return;
    const steps = Math.ceil(Math.hypot(dx, dz) / (PLAYER_RADIUS * 0.75));
    const stepX = dx / steps;
    const stepZ = dz / steps;
    if (!stepX && !stepZ) return;

    for (let step = 0; step < steps; step += 1) {
      const nextX = player.x + stepX;
      const nextZ = player.z + stepZ;
      const canMoveX = stepX !== 0 && hasClearance(level, nextX, player.z);
      if (canMoveX) player.x = nextX;
      const canMoveZ = stepZ !== 0 && hasClearance(level, player.x, nextZ);
      if (canMoveZ) player.z = nextZ;
      if (!canMoveX && !canMoveZ) break;
    }
  }

  function isAtExit(level, player) {
    return Math.hypot(player.x - level.exit.x, player.z - level.exit.z) <= EXIT_RADIUS;
  }

  window.MazeGame = {
    stageCount: STAGE_COUNT,
    themeCount: THEME_NAMES.length,
    stagesPerTheme: STAGES_PER_THEME,
    themeForStage,
    createLevel,
    hasClearance,
    move,
    isAtExit,
  };
})();
