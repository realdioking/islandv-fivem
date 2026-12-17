<template>
  <div class="frame">
    <SiteHeader />
    <main class="panel"><RouterView /></main>
    <SiteFooter />
  </div>
</template>

<script setup>
import SiteHeader from './components/SiteHeader.vue';
import SiteFooter from './components/SiteFooter.vue';
</script>
