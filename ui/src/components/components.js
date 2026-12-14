import global from "./global"

if (global.components == undefined) {
    global.components = {}
}

class Component {

    static register(component) {
        // Eigene Hooks der Komponente laufen mit (wurden bisher überschrieben – Intervalle/Listener blieben liegen)
        const ownBeforeMount = component.beforeMount
        const ownBeforeDestroy = component.beforeDestroy
        const ownBeforeUnmount = component.beforeUnmount
        component.beforeMount = function() {
            global.components[component.name] = this
            if (ownBeforeMount) ownBeforeMount.call(this)
        }
        // Ein neu geöffnetes Fenster gleichen Namens (z. B. Handy direkt wieder heraus) nicht abmelden.
        // Idempotent: ein zweiter Aufruf für dieselbe Instanz findet sie nicht mehr im Register und tut nichts.
        const unregister = function(vm) {
            if (global.components[component.name] === vm) delete global.components[component.name]
        }
        /*
         * Vue-3-Migration Schritt 0 (docs/specs/UI-vue3-migration.md, 14.12.2026): Abmelden in BEIDEN Hooks.
         * Vue 2 ruft nur beforeDestroy (beforeUnmount ist dort eine unbekannte, ignorierte Option), Vue 3 nur
         * beforeUnmount, @vue/compat beide – dann meldet der zweite Hook harmlos nichts mehr ab. Eigene Hooks der
         * Komponente laufen jeweils genau einmal in „ihrem“ Hook mit.
         */
        component.beforeDestroy = function() {
            if (ownBeforeDestroy) ownBeforeDestroy.call(this)
            unregister(this)
        }
        component.beforeUnmount = function() {
            if (ownBeforeUnmount) ownBeforeUnmount.call(this)
            unregister(this)
        }
        if (component.methods == undefined) {
            component.methods = {}
        }
        return component
    }
}

export default Component
