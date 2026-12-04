(() => {
  "use strict";

  const registry = new Map();
  const activeIds = new Set();

  function parseRequestedIds(search = typeof location !== "undefined" ? location.search : "") {
    const params = new URLSearchParams(search);
    const raw = params.get("features");
    if (!raw) return [];
    const tokens = raw.split(",").map(item => item.trim()).filter(Boolean);
    if (tokens.includes("all")) return Array.from(registry.keys());
    return Array.from(new Set(tokens));
  }

  function register(feature) {
    if (!feature || typeof feature.id !== "string" || !feature.id.trim()) {
      throw new Error("Feature registration requires a non-empty string id.");
    }
    const id = feature.id.trim();
    registry.set(id, {
      id,
      name: feature.name || id,
      author: feature.author || "team",
      branch: feature.branch || "",
      status: feature.status || "draft",
      description: feature.description || "",
      tags: Array.isArray(feature.tags) ? feature.tags.slice() : [],
      apply: typeof feature.apply === "function" ? feature.apply : null
    });
    return registry.get(id);
  }

  function list() {
    return Array.from(registry.values()).map(({ apply, ...meta }) => meta);
  }

  function get(id) {
    return registry.get(id) || null;
  }

  function getActiveIds() {
    return Array.from(activeIds);
  }

  function isEnabled(id) {
    return activeIds.has(id);
  }

  function applyEnabled(bridge, search) {
    activeIds.clear();
    const requested = parseRequestedIds(search);
    const applied = [];
    for (const id of requested) {
      const feature = registry.get(id);
      if (!feature) continue;
      activeIds.add(id);
      if (feature.apply) {
        try {
          feature.apply(bridge);
          applied.push(id);
        } catch (error) {
          console.error("[Feature:" + id + "] 적용 중 오류가 발생했습니다.", error);
        }
      } else {
        applied.push(id);
      }
    }
    return applied;
  }

  window.MazeFeatures = {
    register,
    list,
    get,
    parseRequestedIds,
    getActiveIds,
    isEnabled,
    applyEnabled
  };
})();
