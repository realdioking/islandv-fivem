import global from "./global"

if (global.components == undefined) {
    global.components = {}
}

class Component {

    static register(component) {
        // Eigene Hooks der Komponente laufen mit (wurden bisher überschrieben – Intervalle/Listener blieben liegen)
        const ownBeforeMount = component.beforeMount
        const ownBeforeDestroy = component.beforeDestroy
        component.beforeMount = function() {
            global.components[component.name] = this
            if (ownBeforeMount) ownBeforeMount.call(this)
        }
        component.beforeDestroy = function() {
            if (ownBeforeDestroy) ownBeforeDestroy.call(this)
            // Ein neu geöffnetes Fenster gleichen Namens (z. B. Handy direkt wieder heraus) nicht abmelden
            if (global.components[component.name] === this) delete global.components[component.name]
        }
        if (component.methods == undefined) {
            component.methods = {}
        }
        return component
    }
}

export default Component
