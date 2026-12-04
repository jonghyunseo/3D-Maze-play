(() => {
  "use strict";

  window.MazeFeatures?.register({
    id: "stage-restart",
    name: "스테이지 재시작 / 포기",
    author: "starter",
    branch: "feat/stage-restart",
    status: "review",
    description: "일시정지 메뉴에 '처음부터 다시 시작'과 '도전 포기 (로비)' 버튼을 추가합니다.",
    tags: ["UX", "일시정지"],
    apply(bridge) {
      const panel = bridge.elements["pause-screen"]?.querySelector(".panel");
      if (!panel) return;

      const restartButton = document.createElement("button");
      restartButton.type = "button";
      restartButton.className = "secondary";
      restartButton.textContent = "처음부터 다시 시작";
      restartButton.addEventListener("click", () => bridge.restartStage());

      const abandonButton = document.createElement("button");
      abandonButton.type = "button";
      abandonButton.className = "secondary";
      abandonButton.textContent = "도전 포기 (다른 미로)";
      abandonButton.addEventListener("click", () => bridge.abandonStage());

      panel.append(restartButton, abandonButton);
    }
  });
})();
