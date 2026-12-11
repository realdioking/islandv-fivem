<template>
    <div class="blackout">
        
    </div>
</template>

<script>
    import Windows from "../windows.js"

    export default Windows.register({
        name: "Blackout",
        props: {
            data: String
        },
        data() {
            return {
            }
        },
        methods: {
            close: function () {
                this.dismiss()
            },
        },
    })
</script>

<style scoped src="../../style/blackout.css"></style>