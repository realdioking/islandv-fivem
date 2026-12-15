<template>
    <!-- VOICEREQ 15.12.2026 (Betreiberwunsch): Voice-Chat darf nicht abschaltbar sein. Das FiveM-Einstellungsmenü lässt sich
         nicht sperren – solange „Voice-Chat aktiviert“ oder „Mikrofon aktiviert“ aus ist, liegt dieser Hinweis über dem
         Spiel und die Steuerung ist gesperrt (src/client/modules/voice-required.ts). Verschwindet von selbst. -->
    <div class="vreq_bg">
        <div class="vreq_box">
            <div class="vreq_icon"><i class="fas fa-microphone-slash"></i></div>
            <div class="vreq_title">Voice-Chat erforderlich</div>
            <div class="vreq_text">{{ text }}</div>
            <div class="vreq_path">ESC → Einstellungen → Voice-Chat</div>
            <ul class="vreq_list">
                <li :class="{ vreq_off: !state.voice }"><i class="fas" :class="state.voice ? 'fa-check' : 'fa-times'"></i> Voice-Chat aktiviert: <b>Ein</b></li>
                <li :class="{ vreq_off: !state.mic }"><i class="fas" :class="state.mic ? 'fa-check' : 'fa-times'"></i> Mikrofon aktiviert: <b>Ein</b></li>
            </ul>
            <div class="vreq_hint">Dieser Hinweis verschwindet automatisch, sobald beides eingeschaltet ist.</div>
        </div>
    </div>
</template>

<script>
    import Components from "../components"

    export default Components.register({
        name: "VoiceRequired",
        props: { data: String },
        data() {
            let state = { voice: false, mic: false }
            try {
                const d = this.data ? JSON.parse(this.data) : null
                if (d && typeof d === "object") state = { voice: !!d.voice, mic: !!d.mic }
            } catch (e) {}
            return { state }
        },
        computed: {
            text() {
                return "Auf IslandV ist der Voice-Chat Pflicht. Bitte schalte ihn in den FiveM-Einstellungen wieder ein."
            },
        },
        methods: {
            /** Client meldet neuen Stand, ohne das Overlay neu aufzubauen */
            setState(voice, mic) { this.state = { voice: !!voice, mic: !!mic } },
        },
    })
</script>

<style scoped>
    /* Design „Alt“ (Standard): Bestandsfarben der alten Fenster */
    .vreq_bg {
        position: fixed;
        inset: 0;
        z-index: 9999;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(0, 0, 0, 0.72);
        pointer-events: auto;
    }
    .vreq_box {
        width: 46vh;
        padding: 2.4vh 2.6vh;
        background: rgba(26, 27, 31, 0.97);
        border: 0.1vh solid rgba(0, 0, 0, 0.4);
        border-radius: 0.4vh;
        color: #afc2d0;
        text-align: center;
        font-size: 1.4vh;
    }
    .vreq_icon { font-size: 4vh; color: #bd7171; margin-bottom: 1vh; }
    .vreq_title { font-size: 2vh; font-weight: bold; color: #fff; margin-bottom: 1vh; text-transform: uppercase; letter-spacing: 0.1vh; }
    .vreq_text { margin-bottom: 1.4vh; line-height: 1.4; }
    .vreq_path { display: inline-block; padding: 0.6vh 1.2vh; margin-bottom: 1.4vh; background: rgba(0, 0, 0, 0.35); border-radius: 0.3vh; color: #fff; font-weight: bold; }
    .vreq_list { list-style: none; padding: 0; margin: 0 0 1.4vh; text-align: left; display: inline-block; }
    .vreq_list li { margin: 0.4vh 0; color: #8cc5b0; }
    .vreq_list li.vreq_off { color: #bd7171; }
    .vreq_list i { width: 2vh; }
    .vreq_hint { font-size: 1.15vh; color: rgba(175, 194, 208, 0.7); }

    /* Design „Neu“ */
    body.theme-new .vreq_bg { background: rgba(8, 10, 14, 0.7); backdrop-filter: blur(0.6vh); }
    body.theme-new .vreq_box { background: rgba(22, 24, 30, 0.92); border: 0.1vh solid rgba(255, 255, 255, 0.08); border-radius: 1.6vh; color: rgba(255, 255, 255, 0.8); box-shadow: 0 1.6vh 4vh rgba(0, 0, 0, 0.5); }
    body.theme-new .vreq_icon { color: #ff6b6b; }
    body.theme-new .vreq_title { text-transform: none; letter-spacing: 0; }
    body.theme-new .vreq_path { background: rgba(255, 255, 255, 0.08); border-radius: 0.8vh; }
    body.theme-new .vreq_list li { color: #3ddc84; }
    body.theme-new .vreq_list li.vreq_off { color: #ff6b6b; }
    body.theme-new .vreq_hint { color: rgba(255, 255, 255, 0.5); }
</style>
