<template>
    <div class="sp_phone_bg_sub">
        <div class="sp_phone_content_head">
            <div class="sp_phone_sub_cat2 flex-fill">Profil</div>
        </div>

        <div v-dragscroll="true" class="sp_phone_content_sub">

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Name</div>
                <div class="sp_phone_sub_line">{{ firstname }} {{ lastname }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Geburtstag</div>
                <div class="sp_phone_sub_line">{{ birthDate }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Level</div>
                <div class="sp_phone_sub_line">{{ level }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Telefonnummer</div>
                <div class="sp_phone_sub_line">{{ phoneNumber }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Fraktion</div>
                <div class="sp_phone_sub_line">{{ fractionName }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Rang</div>
                <div class="sp_phone_sub_line">{{ fracRank }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Dienstnummer</div>
                <div class="sp_phone_sub_line">{{ dienstnummer }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Fraktions Sperre</div>
                <div class="sp_phone_sub_line">{{ frakSperre }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Bankdaten</div>
                <div class="sp_phone_sub_line">{{ bankID }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Business</div>
                <div class="sp_phone_sub_line">{{ businessName }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Ehepartner</div>
                <div class="sp_phone_sub_line">{{ marriedName  }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Lebensversicherung</div>
                <div class="sp_phone_sub_line">{{ healthInsurance }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Traininglevel</div>
                <div class="sp_phone_sub_line">{{ trainingLevel }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Farming-Skill</div>
                <div class="sp_phone_sub_line">{{ farmSkill }}</div>
            </div>

            <div class="d-flex flex-row sp_phone_sub_line_b">
                <div class="sp_phone_sub_line flex-fill">Visa</div>
                <div class="sp_phone_sub_line">{{ createdDate }}</div>
            </div>

        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"

    import {
        dragscroll
    } from 'vue-dragscroll'

    export default Windows.register({
        name: 'profil',
        directives: {
            'dragscroll': dragscroll
        },
        props: {
            data: String
        },
        data() {
            return {
                firstname: "",
                lastname: "",
                birthDate: "",
                phoneNumber: 0,
                fractionName: "",       // ⚠ war fractionID
                fracRank: 0,
                dienstnummer: "",
                frakSperre: "",
                bankID: "",
                businessName: "",       // ⚠ war businessID
                marriedName: "",        // ⚠ war marriedCharacterID
                healthInsurance: "",
                trainingLevel: 0,
                createdDate: "",
                level: 0,
                farmSkill: ""
            }
        },
        methods: {
            setProfil(
                firstname, lastname, birthDate, phoneNumber, fractionName, fracRank,
                dienstnummer, frakSperre, bankID, businessName, marriedName,
                healthInsurance, trainingLevel, createdDate, level, farmSkill
            ) {
                this.firstname = firstname || "";
                this.lastname = lastname || "";
                this.birthDate = birthDate || "-";
                this.phoneNumber = phoneNumber || 0;
                this.fractionName = fractionName || "Keine Fraktion";
                this.fracRank = fracRank || 0;
                this.dienstnummer = dienstnummer || "-";
                this.frakSperre = frakSperre || "-";
                this.bankID = bankID || "-";
                this.businessName = businessName || "Kein Business";
                this.marriedName = marriedName || "-";
                this.healthInsurance = healthInsurance || "Nein";
                this.trainingLevel = trainingLevel || 0;
                this.createdDate = createdDate || "-";
                this.level = level || 0;
                this.farmSkill = farmSkill || "Kein Skill";
            }
        },
        mounted: function () {
            mp.trigger('smartphone_requestProfil');
        },
    })
</script>

<style scoped src="../../../style/smartphone.css"></style>
<style scoped src="../../../style/theme/gen/smartphone.css"></style>
<style scoped src="../../../style/theme/windows/smartphone.css"></style>