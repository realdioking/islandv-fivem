<template>
  <div class="circular-menu-container" :class="'menu-count-' + menus.length">
    <ul class="circular-menu">
      <li v-for="menu in menus" :key="menu.id">
        <div class="center-section" :class="'section-' + menu.id"></div>
        <div class="bg" @mousemove="sendCMD(menu.command)"></div>
        <div class="label">
          <img class="m6" @mouseover="sendCMD(menu.command)" :src="'icons/menu/' + menu.image" alt="">
          <div class="circular-menu-label" @mouseover="sendCMD(menu.command)">{{ menu.title }}</div>
        </div>
      </li>
      <div class="center-section section-intro"></div>
    </ul>
  </div>
</template>

<script>
import Windows from "../windows.js";

const DEFAULT_MENU = [
  { id: 1, title: "Schließen", command: "", image: "close.png" },
  { id: 2, title: "Personalausweis", command: "menu_ped_showPersonalID", image: "give_id.png" },
  { id: 3, title: "Führerschein", command: "menu_ped_showLicense", image: "give_id.png" },
  { id: 4, title: "Geld geben", command: "menu_ped_giveMoney", image: "give_money.png" },
  { id: 5, title: "Festnehmen", command: "menu_ped_cuff", image: "cuff.png" },
  { id: 6, title: "Durchsuchen", command: "menu_ped_searchPerson", image: "search.png" },
  { id: 7, title: "Stabilisieren", command: "menu_ped_stabilisate", image: "revive.png" },
  { id: 8, title: "Gegenstand geben", command: "menu_ped_giveItem", image: "add.png" },
  { id: 9, title: "Schlüssel geben", command: "menu_ped_giveKey", image: "give_key.png" },
  { id: 10, title: "Tragen", command: "menu_ped_carry", image: "revive.png" }
];

/* Fahrzeug-Menü (menu_requestMenu_veh / MenuVehicleEvent) */
const MENU_VEHICLE = [
  { id: 1, title: "Schließen", command: "", image: "close.png" },
  { id: 2, title: "Info", command: "menu_veh_information", image: "info.png" },
  { id: 3, title: "Schließen/Öffnen", command: "menu_veh_openCar", image: "lock.png" },
  { id: 4, title: "Kofferraum", command: "menu_veh_openTrunk", image: "trunk.png" },
  { id: 5, title: "Tanken", command: "menu_veh_fillFuel", image: "fuelstation.png" }
];

/* Im Fahrzeug-Menü (menu_requestMenu_in_veh / MenuInVehicleEvent) */
const MENU_IN_VEHICLE = [
  { id: 1, title: "Schließen", command: "", image: "close.png" },
  { id: 2, title: "Schließen/Öffnen", command: "menu_in_veh_openCar", image: "lock.png" },
  { id: 3, title: "Motor An/Aus", command: "menu_in_veh_engineCar", image: "engine.png" },
  { id: 4, title: "Rauswerfen", command: "menu_in_veh_eject", image: "eject.png" },
  { id: 5, title: "Ausladen", command: "menu_ped_putInHospital", image: "ambulance.png" }
];

/* Ped-Menü mit Einladen (11 Segmente) */
const MENU_PED_11 = [
  ...DEFAULT_MENU.slice(0, 9),
  { id: 10, title: "Tragen", command: "menu_ped_carry", image: "revive.png" },
  { id: 11, title: "Einladen", command: "menu_ped_put_in_vehicle", image: "door.png" }
];

const PREVIEW_VARIANTS = {
  vehicle: MENU_VEHICLE,
  invehicle: MENU_IN_VEHICLE,
  ped: DEFAULT_MENU,
  "11": MENU_PED_11
};

function parseMenuData(data) {
  if (!data || typeof data !== "string") return DEFAULT_MENU;
  try {
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? parsed : DEFAULT_MENU;
  } catch (_) {
    return DEFAULT_MENU;
  }
}

function getPreviewMenu() {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const variant = params.get("xmenu") || "invehicle";
  return PREVIEW_VARIANTS[variant] || MENU_VEHICLE;
}

export default Windows.register({
  name: "XMenu",
  props: {
    data: {
      type: String,
      default: null
    }
  },
  computed: {
    menus() {
      if (this.data) return parseMenuData(this.data);
      const preview = getPreviewMenu();
      return preview || DEFAULT_MENU;
    }
  },
  methods: {
    sendCMD(cmd) {
      if (typeof mp !== "undefined" && mp.trigger) {
        mp.trigger("menu_sendCMD", cmd || "");
      }
    }
  }
});
</script>

<style scoped src="../../style/xmenu.css"></style>
<style scoped src="../../style/theme/gen/xmenu.css"></style>
