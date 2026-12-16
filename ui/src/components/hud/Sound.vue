<template>
    <div class="container" id="sound">
    </div>
</template>

<script>
    import Components from "../components"
    import "../../externalJS/howler.min.js"

    export default Components.register({
        name: "Sound",
        data() {
            return {
                snd: null
            }
        },
        methods: {
            playsound: function (soundname, vol, loopState) {
                if(this.snd != null)
                    this.snd.stop();
                this.snd = null;
                this.snd = new Howl({
                    // PHONE2 16.12.2026: Namen mit Endung (z. B. tones/ring_classic.wav) unverändert, sonst .mp3 wie bisher
                    src: ['sounds/' + soundname + (/\.(mp3|wav|ogg)$/.test(soundname) ? '' : '.mp3')],
                    volume: vol / 100,
                    loop: loopState,
                    autoplay: true
                });
            },
            stopSound: function (soundname, vol) {
                this.snd.stop();
            },
        },
        mounted: function () {}
    });
</script>

<style scoped>
</style>