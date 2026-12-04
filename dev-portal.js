(() => {
  "use strict";

  function escapeHtml(text) {
    return String(text ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function buildFeatureUrl({ features = [], dev = true, autostart = true, stage = 1 } = {}) {
    const params = new URLSearchParams();
    if (dev) params.set("dev", "1");
    if (features.length) params.set("features", features.join(","));
    if (autostart) params.set("autostart", "1");
    if (stage > 1 || autostart) params.set("stage", String(stage));
    const qs = params.toString();
    return "index.html" + (qs ? "?" + qs : "");
  }

  function initPortal() {
    const layout = document.getElementById("portal-layout");
    const frame = document.getElementById("portal-frame");
    const statusPill = document.getElementById("portal-status");
    const featureListEl = document.getElementById("feature-list");
    const devCheck = document.getElementById("opt-dev");
    const autostartCheck = document.getElementById("opt-autostart");
    const stageInput = document.getElementById("opt-stage");
    const openTabBtn = document.getElementById("btn-open-tab");
    const reloadBtn = document.getElementById("btn-reload");
    const toggleSidebarBtn = document.getElementById("btn-toggle-sidebar");
    const runComboBtn = document.getElementById("btn-run-combo");
    const runVanillaBtn = document.getElementById("btn-run-vanilla");

    const selectedFeatures = new Set();
    let currentUrl = "";

    function launch(url, label) {
      currentUrl = url;
      statusPill.textContent = label;
      openTabBtn.href = url;
      frame.src = url;
    }

    function launchFeatureSelection(ids, label) {
      const stage = Math.min(100, Math.max(1, Math.trunc(Number(stageInput.value)) || 1));
      const url = buildFeatureUrl({
        features: ids,
        dev: devCheck.checked,
        autostart: autostartCheck.checked,
        stage
      });
      launch(url, label);
    }

    function updateComboButton() {
      const count = selectedFeatures.size;
      runComboBtn.textContent = count > 0 ? `선택 조합 실행 (${count})` : "선택 조합 실행";
      runComboBtn.disabled = count === 0;
    }

    function renderFeatures() {
      const features = window.MazeFeatures?.list?.() || [];
      featureListEl.innerHTML = "";
      if (!features.length) {
        featureListEl.innerHTML = `<p class="portal-note">등록된 피처가 없습니다.</p>`;
        return;
      }

      for (const feature of features) {
        const card = document.createElement("article");
        card.className = "portal-card" + (selectedFeatures.has(feature.id) ? " selected" : "");
        const badgeClass = ["review", "draft", "ready"].includes(feature.status) ? feature.status : "draft";
        card.innerHTML = `
          <div class="portal-card-head">
            <label class="portal-card-title">
              <input type="checkbox" ${selectedFeatures.has(feature.id) ? "checked" : ""}>
              <span>${escapeHtml(feature.name)}</span>
            </label>
            <span class="portal-badge ${badgeClass}">${escapeHtml(feature.status)}</span>
          </div>
          <p class="portal-card-desc">${escapeHtml(feature.description)}</p>
          <div class="portal-card-foot">
            <div class="dev-chips">${feature.tags.map(t => `<span class="dev-chip">${escapeHtml(t)}</span>`).join("")}</div>
            <button type="button" class="portal-btn primary-sm btn-solo">적용 실행</button>
          </div>
        `;

        const checkbox = card.querySelector("input[type='checkbox']");
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) selectedFeatures.add(feature.id);
          else selectedFeatures.delete(feature.id);
          card.classList.toggle("selected", checkbox.checked);
          updateComboButton();
        });

        card.querySelector(".btn-solo").addEventListener("click", () => {
          selectedFeatures.clear();
          selectedFeatures.add(feature.id);
          renderFeatures();
          launchFeatureSelection([feature.id], feature.name);
        });

        featureListEl.append(card);
      }
      updateComboButton();
    }

    runComboBtn.addEventListener("click", () => {
      const ids = Array.from(selectedFeatures);
      if (!ids.length) return;
      launchFeatureSelection(ids, ids.join(" + "));
    });

    runVanillaBtn.addEventListener("click", () => {
      selectedFeatures.clear();
      renderFeatures();
      launchFeatureSelection([], "순정 버전");
    });

    reloadBtn.addEventListener("click", () => {
      if (currentUrl) frame.src = currentUrl;
    });

    toggleSidebarBtn.addEventListener("click", () => {
      const hidden = layout.classList.toggle("sidebar-hidden");
      toggleSidebarBtn.textContent = hidden ? "목록 열기" : "목록 접기";
    });

    renderFeatures();
    launchFeatureSelection([], "순정 버전");
  }

  window.MazeDevPortal = { buildFeatureUrl };

  if (typeof document !== "undefined" && document.getElementById("portal-layout")) {
    initPortal();
  }
})();
