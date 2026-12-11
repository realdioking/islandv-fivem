import Components from "./components"

class Windows extends Components {
  static register(component) {
    component = Components.register(component)
    component.methods.dismiss = function() {
      this.$parent.show(null)
      mp.trigger("window_close", component.name)
      mp.trigger("player_freeze", false);
    }
    return component
  }
}

export default Windows
