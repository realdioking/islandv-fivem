import { createApp } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import App from './App.vue';
import Home from './views/Home.vue';
import Ucp from './views/Ucp.vue';
import Acp from './views/Acp.vue';
import Regelwerk from './views/Regelwerk.vue';
import Team from './views/Team.vue';
import NotFound from './views/NotFound.vue';
import './theme.css';
import './skin.css';
import { reveal } from './motion';

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: Home, meta: { title: 'IslandV Roleplay' } },
    { path: '/regelwerk', component: Regelwerk, meta: { title: 'Regelwerk · IslandV' } },
    { path: '/team', component: Team, meta: { title: 'Unser Team · IslandV' } },
    { path: '/ucp', component: Ucp, meta: { title: 'UCP · IslandV' } },
    { path: '/acp', component: Acp, meta: { title: 'ACP · IslandV' } },
    { path: '/:pathMatch(.*)*', component: NotFound, meta: { title: 'Nicht gefunden · IslandV' } },
  ],
  scrollBehavior(to, from) {
    // Abschnitte laden ihre Daten nach – beim ersten Aufruf mit #anker kurz warten, damit die Position stimmt
    if (to.hash) return new Promise((r) => setTimeout(() => r({ el: to.hash, behavior: from.matched.length ? 'smooth' : 'auto', top: 66 }), !from.matched.length ? 400 : from.path === to.path ? 0 : 320));
    return { top: 0 };
  },
});
router.afterEach((to) => {
  document.title = to.meta.title || 'IslandV Roleplay';
});

createApp(App).use(router).directive('reveal', reveal).mount('#app');
