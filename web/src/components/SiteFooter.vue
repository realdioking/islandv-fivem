<template>
  <footer class="footer">
    <div class="bar">
      <span>© IslandV Roleplay</span>
      <nav class="links">
        <RouterLink to="/#regelwerk">Regelwerk</RouterLink>
        <RouterLink to="/#team">Team</RouterLink>
        <RouterLink to="/ucp">UCP</RouterLink>
      </nav>
    </div>
    <p class="note">GTA-V-Roleplay auf FiveM. Kein offizielles Angebot von Rockstar Games oder Take-Two Interactive.</p>
  </footer>
</template>

<style scoped>
.footer { margin-top: 10px; }
.bar { border-radius: 0 0 var(--radius) var(--radius); font-size: 0.9rem; }
.links { display: flex; gap: 1.2rem; }
.links a { color: rgba(255, 255, 255, 0.85); }
.links a:hover { color: #fff; }
.note { text-align: center; color: var(--text-3); font-size: 0.8rem; margin: 0.8rem 0 0; }
</style>
