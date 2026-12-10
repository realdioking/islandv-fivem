(() => {
  var __defProp = Object.defineProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // src/client/core/events.ts
  function onEvent(name, handler) {
    onNet(name, (...args) => {
      Promise.resolve().then(() => handler(...args)).catch((e) => console.log(`^1[IslandV] Fehler im Client-Event ${name}: ${e instanceof Error ? e.stack : String(e)}^7`));
    });
  }
  function callLocal(name, ...args) {
    emit(name, ...args);
  }

  // src/shared/nui-protocol.ts
  var NUI_TRIGGER_CALLBACK = "mp_trigger";

  // src/client/core/nui.ts
  function sendNui(msg) {
    SendNuiMessage(JSON.stringify(msg));
  }
  function callComponent(target, method, args = [], optional = false) {
    sendNui({ type: "call", target, method, args, optional });
  }
  function setCursor(visible) {
    SetNuiFocus(visible, visible);
  }
  var WindowManager = class {
    constructor() {
      /** Name des offenen Fensters ("" = keins) – entspricht windows.window im Bestand. */
      __publicField(this, "window", "");
      __publicField(this, "progressbar", false);
      __publicField(this, "extra", -1);
    }
    init() {
      RegisterNuiCallback(NUI_TRIGGER_CALLBACK, (data, cb) => {
        cb({ ok: true });
        if (data && typeof data.name === "string") callLocal(data.name, ...Array.isArray(data.args) ? data.args : []);
      });
      onEvent("window_show", (name, args) => {
        if (this.window !== "" && name === "Deathscreen") this.closeWindow(this.window);
        if (this.window !== "" && name === "PaymentSelection") {
          this.closeWindow(this.window);
          setTimeout(() => {
            this.showWindow(name, args);
            this.window = name;
          }, 100);
          return;
        }
        if (this.window !== "") return;
        this.showWindow(name, args);
        this.window = name;
        if (name === "Login") {
          setCursor(true);
          [0, 100, 300, 500, 800, 1200, 2e3].forEach((ms) => setTimeout(() => this.window === "Login" && setCursor(true), ms));
        }
      });
      onEvent("window_showExtra", (name, args) => {
        if (this.window !== "") return;
        this.extra = args;
        this.window = name;
        this.showWindow(name);
      });
      onEvent("window_close", (name) => {
        if (!this.window) return;
        this.closeWindow(name);
      });
      onEvent("window_close_other", (name) => {
        if (!this.window || this.window === "Deathscreen") return;
        this.closeWindow(name);
      });
      onEvent("window_force", (name) => {
        if (!this.window) return;
        this.forceCloseWindow(name);
      });
      onEvent("hud_show", (name, args) => {
        this.showHud(name, args);
        if (name === "Progressbar") this.progressbar = true;
        if (name === "CivildutyName" || name === "CivildutyLeave") this.window = name;
      });
      onEvent("hud_close", (name) => {
        callComponent("Hud", "remove", [name]);
        if (name === "Progressbar") this.progressbar = false;
        if (name === "CivildutyName" || name === "CivildutyLeave") this.window = "";
        if (name === "Chat") callLocal("chat_value", false);
      });
      onEvent("hud_allow_windows", () => {
        this.progressbar = false;
      });
      onEvent("hud_disallow_windows", () => {
        this.progressbar = true;
      });
      onEvent("mouse_set", (value) => setCursor(!!value));
      onEvent("radar_set", (value) => DisplayRadar(!!value));
    }
    showWindow(name, args) {
      callComponent("Windows", "show", args && args.length > 0 ? [name, args] : [name]);
    }
    closeWindow(name) {
      if (!this.window) return;
      const check = typeof name === "string" ? name : this.window;
      const dismiss = typeof name === "string" && name !== "" ? name : this.window;
      if (this.window === check || this.window.toLowerCase() === check.toLowerCase()) {
        this.window = "";
        callComponent(dismiss, "dismiss", [], true);
      }
    }
    forceCloseWindow(name) {
      if (!this.window) return;
      const matches = typeof name === "string" ? this.window === name || this.window.toLowerCase() === name.toLowerCase() : true;
      if (matches) {
        callComponent(this.window, "dismiss", [], true);
        this.window = "";
      }
    }
    /** Nach Revive: Deathscreen-State sofort leeren. */
    clearDeathscreenSync() {
      if (this.window === "Deathscreen") {
        callComponent("Deathscreen", "dismiss", [], true);
        this.window = "";
      }
    }
    showHud(name, args) {
      callComponent("Hud", "show", args != null && String(args).length > 0 ? [name, String(args)] : [name]);
    }
  };
  var windows = new WindowManager();

  // src/client/main.ts
  windows.init();
  onEvent("iv:core:setHealth", (value) => {
    SetEntityHealth(PlayerPedId(), Math.max(0, Math.min(200, Math.round(Number(value) || 0))));
  });
})();
//# sourceMappingURL=client.js.map
