(() => {
  "use strict";

  const SAVE_KEY = "jangwang.shop.v1";
  const catalog = Object.freeze([
    Object.freeze({ id: "mint-bandana", name: "민트 스카프", cost: 3 }),
    Object.freeze({ id: "pink-bow", name: "분홍 리본", cost: 5 }),
    Object.freeze({ id: "fish-badge", name: "붕어빵 배지", cost: 8 })
  ]);
  const itemsById = new Map(catalog.map(item => [item.id, item]));
  const coinIdIsValid = id => typeof id === "string" && id.length > 0 && id.length <= 160;

  class MazeShop {
    constructor() {
      this.collected = new Set();
      this.owned = new Set();
      this.wearing = null;
      this.lastSave = undefined;
      this.savedWallet = null;
      this.refresh();
      window.addEventListener("storage", event => {
        if (event.key === SAVE_KEY || event.key === null) this.refresh();
      });
    }

    get items() {
      return catalog;
    }

    get balance() {
      let spent = 0;
      for (const item of this.owned) spent += itemsById.get(item).cost;
      return Math.max(0, this.collected.size - spent);
    }

    get equipped() {
      return this.wearing;
    }

    hasCollected(id) {
      return this.collected.has(id);
    }

    collect(id) {
      if (!coinIdIsValid(id)) return false;
      this.refresh();
      if (this.hasCollected(id)) return false;
      this.collected.add(id);
      this.save();
      return true;
    }

    owns(id) {
      return this.owned.has(id);
    }

    use(id) {
      const item = itemsById.get(id);
      if (!item) return false;
      this.refresh();
      if (!this.owns(id)) {
        if (this.balance < item.cost) return false;
        this.owned.add(id);
      }
      this.wearing = this.wearing === id ? null : id;
      this.save();
      return true;
    }

    setSaveProtected(enabled) {
      if (enabled === Boolean(this.savedWallet)) return;
      if (enabled) {
        this.refresh();
        this.savedWallet = {
          collected: new Set(this.collected),
          owned: new Set(this.owned),
          wearing: this.wearing
        };
      } else {
        const { collected, owned, wearing } = this.savedWallet;
        this.savedWallet = null;
        this.collected = collected;
        this.owned = owned;
        this.wearing = wearing;
        this.refresh();
      }
    }

    refresh() {
      if (this.savedWallet) return;
      try {
        const raw = localStorage.getItem(SAVE_KEY);
        if (raw === this.lastSave) return;
        const data = JSON.parse(raw);
        this.collected = new Set(Array.isArray(data?.collected) ? data.collected.filter(coinIdIsValid) : []);
        this.owned = new Set(Array.isArray(data?.owned) ? data.owned.filter(id => itemsById.has(id)) : []);
        this.wearing = this.owned.has(data?.equipped) ? data.equipped : null;
        this.lastSave = raw;
      } catch { /* Keep the current session playable when saved data is unavailable. */ }
    }

    save() {
      if (this.savedWallet) return;
      const raw = JSON.stringify({
        collected: [...this.collected], owned: [...this.owned], equipped: this.wearing
      });
      try {
        localStorage.setItem(SAVE_KEY, raw);
        this.lastSave = raw;
      } catch { /* Keep purchases and pickups in memory for this session. */ }
    }
  }

  window.MazeShop = MazeShop;
})();
