<template>
  <footer class="footer">
    <div class="container row">
      <div>
        <strong>IslandV Roleplay</strong>
        <div class="muted small">GTA-5-Roleplay auf FiveM. Kein offizielles Angebot von Rockstar Games oder Take-Two.</div>
      </div>
      <nav class="links">
        <RouterLink to="/#regelwerk">Regelwerk</RouterLink>
        <RouterLink to="/#team">Team</RouterLink>
        <RouterLink to="/ucp">UCP</RouterLink>
      </nav>
    </div>
  </footer>
</template>

<style scoped>
.footer { border-top: 1px solid var(--border); padding: 2rem 0; background: var(--bg); }
.row { display: flex; justify-content: space-between; gap: 1.5rem; flex-wrap: wrap; align-items: center; }
.small { font-size: 0.85rem; }
.links { display: flex; gap: 1.2rem; }
.links a { color: var(--text-2); }
</style>
