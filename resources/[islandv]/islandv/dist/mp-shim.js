(() => {
  // src/shared/nui-protocol.ts
  var NUI_TRIGGER_CALLBACK = "mp_trigger";
  function dispatchNuiMessage(msg, components, globals, setVisible) {
    var _a;
    if (msg.type === "visibility") {
      setVisible(msg.visible);
      return true;
    }
    const target = (_a = components[msg.target]) != null ? _a : globals[msg.target];
    const fn = target == null ? void 0 : target[msg.method];
    if (typeof fn !== "function") {
      if (!msg.optional) console.warn(`[NUI] Ziel nicht gefunden: ${msg.target}.${msg.method}`);
      return false;
    }
    fn.apply(target, msg.args);
    return true;
  }

  // src/ui-bridge/mp-shim.ts
  var w = globalThis;
  function resourceName() {
    return typeof GetParentResourceName === "function" ? GetParentResourceName() : "islandv";
  }
  w.mp = {
    trigger(name, ...args) {
      void fetch(`https://${resourceName()}/${NUI_TRIGGER_CALLBACK}`, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=UTF-8" },
        body: JSON.stringify({ name, args })
      }).catch(() => void 0);
    }
  };
  w.addEventListener("message", (event) => {
    var _a;
    const msg = event.data;
    if (!msg || typeof msg !== "object" || !("type" in msg)) return;
    dispatchNuiMessage(msg, (_a = w.components) != null ? _a : {}, w, (v) => {
      if (w.document) w.document.body.style.display = v ? "" : "none";
    });
  });
})();
//# sourceMappingURL=mp-shim.js.map
