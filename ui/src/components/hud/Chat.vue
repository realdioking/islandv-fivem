<template>
    <div class="fluid-container">
        <div class="chat_pos">
            <input
                class="chat_input"
                id="normal"
                ref="chat"
                v-model="text"
                type="text"
                @keydown="onKeyDown"
            >
        </div>
    </div>
</template>

<script>
import Components from "../components"

export default Components.register({
    name: "Chat",
    props: {
        data: String
    },
    data() {
        return {
            // CMDSUI 14.12.2026: vorausgefüllt, wenn der Chat aus dem /befehle-Fenster geöffnet wird (hud_show „Chat“, Text)
            text: typeof this.data === "string" ? this.data.slice(0, 120) : ""
        }
    },
    methods: {
        close() {
            mp.trigger("mouse_set", false)
            mp.trigger("hud_close", "Chat")
        },
        sendText() {
            const trimmed = this.text.trim()
            if (trimmed !== "") {
                mp.trigger("chat_sendText", trimmed)
                this.text = ""
            }
            this.close()
        },
        onKeyDown(event) {
            const key = event.key || event.keyCode

            if (key === 'Enter' || key === 13) {
                event.preventDefault()
                this.sendText()
                return
            }

            if (key === 'Escape' || key === 'Esc' || key === 27) {
                event.preventDefault()
                this.close()
                return
            }

            if (key === 'ArrowUp' || key === 38) {
                event.preventDefault()
                mp.trigger("chat_historyPrev")
                return
            }

            if (key === 'ArrowDown' || key === 40) {
                event.preventDefault()
                mp.trigger("chat_historyNext")
                return
            }
        }
    },
    mounted() {
        const vm = this
        window.setChatInput = vm._chatInput = function(text) {
            vm.text = text || ""
            vm.$nextTick(() => {
                const input = vm.$refs.chat
                if (input) {
                    input.selectionStart = input.selectionEnd = (vm.text || "").length
                    input.focus()
                }
            })
        }
        mp.trigger("mouse_set", true)
        this.$nextTick(() => {
            const input = this.$refs.chat
            input.focus()
            input.selectionStart = input.selectionEnd = this.text.length
        })
    },
    beforeDestroy() {
        if (window.setChatInput === this._chatInput) window.setChatInput = undefined
    }
})
</script>

<style scoped src="../../style/chat.css"></style>
<style scoped src="../../style/theme/gen/chat.css"></style>
