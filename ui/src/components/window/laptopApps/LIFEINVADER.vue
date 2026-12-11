<template>
    <iframe src="https://lifeinvader.islandv.de/" title="Lifeinvader" target="_parent"></iframe>
</template>

<script>
    import Windows from "../../windows.js"

    export default Windows.register({
        name: 'LIFEINVADER',
        props: {
            data: String
        },
        data() {
            return {
            }
        },
        methods: {
        },
        mounted: function () {
        }
    })
</script>