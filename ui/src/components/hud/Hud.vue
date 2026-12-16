<template>
    <div>
        <div v-for="hud in huds" :key="hud.name">
            <component :is="hud.name" :data="hud.data"></component>
        </div>
    </div>
</template>

<script>
import Components from "../components"
import Announce from "./Announce"
import Gangwar from "./Gangwar"
import Chat from "./Chat"
import GiveMoney from "./GiveMoney"
import Progressbar from "./Progressbar"
import Stats from "./Stats"
import VehicleGui from "./VehicleGui"
import Licenses from "./Licenses"
import Notification from "./Notification"
import PersonalID from "./PersonalID"
import Sound from "./Sound"
import BoomboxAudio from "./BoomboxAudio"
import YesNo from "./YesNo"
import CivildutyName from "./CivildutyName"
import CivildutyLeave from "./CivildutyLeave"
import Blackout from "./Blackout"
import Paintball from "./Paintball"
import DutyID from "./DutyID"
import Smartphone from "./Smartphone"
import Laptop from "./Laptop"
import SzenarioCap from "./SzenarioCap"
import FunkHud from "./FunkHud"
import PhoneIsland from "./PhoneIsland"
import Tutorial from "./Tutorial"
import Taximeter from "./Taximeter"
import RaceHud from "./RaceHud"
import VoiceRequired from "./VoiceRequired" // VOICEREQ 15.12.2026: Voice-Chat Pflicht (modules/voice-required.ts)
import ChecklistPins from "./ChecklistPins" // CHECKAUTO 14.12.2026: angepinnte Testcheckliste-Punkte (nur Testserver)
import UpdateNotice from "./UpdateNotice" // UPDATEHUD 16.12.2026: Update-Hinweis (nur Testserver)
    
export default Components.register({
    name: "Hud",
    components: {
        Announce,
        Chat,
        Gangwar,
        GiveMoney,
        Progressbar,
        Paintball,
        Stats,
        VehicleGui,
        Laptop,
        Licenses,
        PersonalID,
        Notification,
        Sound,
        BoomboxAudio,
        YesNo,
        CivildutyName,
        CivildutyLeave,
        VoiceRequired,
        Blackout,
        DutyID,
        Smartphone,
        SzenarioCap,
        FunkHud,
        PhoneIsland,
        Tutorial,
        Taximeter,
        RaceHud,
        ChecklistPins,
        UpdateNotice
    },
    data() {
        return {
            visible: true,
            huds: [
                Progressbar,
                Notification,
                Sound,
                BoomboxAudio,
                Gangwar,
                SzenarioCap,
                FunkHud,
                PhoneIsland,
                Tutorial,
                Taximeter,
                RaceHud,
                ChecklistPins,
                UpdateNotice,
                Announce,
            ]
        }
    },
    methods: {
        show: function(window, data = null) {
            for (var i = this.huds.length - 1; i >= 0; i--) {
                if (this.huds[i].name === window) {
                    return
                }
            }
            if(window == "Chat")
                mp.trigger("chat_value", true);
            this.huds.push({ name: window, data: data })
        },
        remove: function(window) {
            for (var i = this.huds.length - 1; i >= 0; i--) {
                if (this.huds[i].name === window) {
                    if(window == "Chat")
                        mp.trigger("chat_value", false);
                    this.huds.splice(i, 1)
                    return
                }
            }
        }
    }
})
</script>

<style scoped>
</style>