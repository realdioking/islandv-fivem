<template>
    <div class="fluid-container">
        <div class="email_comp_bg">
            <div id="app">
                <div class="email_comp_content_home">
                    <div class="email_comp_top_bar">
                        <div class="email_comp_title">
                            <i class="fas fa-envelope email_comp_logo"></i> E-Mail
                            <span v-if="unreadCount > 0" class="email_badge_top">{{ unreadCount }}</span>
                        </div>
                    </div>

                    <div class="email_comp_sub_bar">
                        <button v-on:click="makeActive('inboxActive')" 
                                :class="['email_comp_nav_item flex-fill', { 'active': isActiveTab('inboxActive') }]">
                            <i class="fas fa-inbox email_comp_nav_item_i"></i> Posteingang
                        </button>
                    </div>

                    <!-- Split View: Links Liste, Rechts Details -->
                    <div class="email_split_container">
                        <!-- Linke Seite: Email-Liste -->
                        <div class="email_list_container">
                            <div class="email_list_header">
                                <span>Posteingang</span>
                                <span v-if="unreadCount > 0" class="email_unread_indicator">{{ unreadCount }} ungelesen</span>
                            </div>
                            
                            <div class="email_list_scroll">
                                <div v-if="emails.length === 0" class="email_empty_state">
                                    <i class="fas fa-inbox email_empty_icon"></i>
                                    <p>Keine E-Mails vorhanden</p>
                                </div>

                                <div v-else class="email_list_items">
                                    <div v-for="email in emails" 
                                         :key="email.id" 
                                         :class="['email_list_item', { 'unread': !email.read, 'selected': selectedEmail && selectedEmail.id === email.id }]"
                                         @click="openEmail(email)">
                                        <div class="email_list_item_content">
                                            <div class="email_list_item_subject">
                                                <i v-if="!email.read" class="fas fa-circle email_unread_dot"></i>
                                                {{ email.subject }}
                                            </div>
                                            <div class="email_list_item_date">{{ formatDate(email.date) }}</div>
                                        </div>
                                        <button class="email_list_item_delete" 
                                                @click.stop.prevent="deleteEmail(email.id, $event)"
                                                title="E-Mail löschen">
                                            <i class="fas fa-trash"></i>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- Rechte Seite: Email-Details -->
                        <div class="email_detail_container">
                            <div v-if="!selectedEmail" class="email_detail_empty">
                                <i class="fas fa-envelope-open email_detail_empty_icon"></i>
                                <p>Wählen Sie eine E-Mail aus</p>
                            </div>

                            <div v-else class="email_detail_content">
                                <div class="email_detail_header">
                                    <h2 class="email_detail_subject">{{ selectedEmail.subject }}</h2>
                                </div>
                                
                                <div class="email_detail_meta">
                                    <div class="email_detail_sender">
                                        <i class="fas fa-user-circle"></i>
                                        <strong>Von:</strong> {{ selectedEmail.sender }}
                                    </div>
                                    <div class="email_detail_date">
                                        <i class="fas fa-clock"></i>
                                        {{ formatDate(selectedEmail.date) }}
                                    </div>
                                </div>
                                
                                <div class="email_detail_body_wrapper">
                                    <div class="email_detail_body" :class="{ 'has_fine': selectedEmail.fine && selectedEmail.fine > 0 && (!selectedEmail.paid || selectedEmail.paid === false) }">
                                        <div class="email_detail_body_content" v-html="selectedEmail.body"></div>
                                        <button v-if="selectedEmail.fine && selectedEmail.fine > 0 && (!selectedEmail.paid || selectedEmail.paid === false)" 
                                                class="email_pay_button_inline" 
                                                @click="payFine(selectedEmail.id)"
                                                :title="'Bußgeld bezahlen: $' + formatMoney(selectedEmail.fine)">
                                            <i class="fas fa-credit-card"></i> Bezahlen
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

<script>
    import Windows from "../../windows.js"

    export default Windows.register({
        name: 'EMAIL',
        props: {
            data: String
        },
        data() {
            return {
                choice: 'inboxActive',
                emails: [],
                selectedEmail: null,
                unreadCount: 0
            }
        },
        methods: {
            isActiveTab: function (val) {
                return this.choice === val;
            },
            makeActive: function (val) {
                this.choice = val;
                mp.trigger("laptop_email_" + val)
            },
            setData: function(window, val) {
                try {
                    if (window == "emails") {
                        if (!val || val === '') {
                            this.emails = [];
                            this.selectedEmail = null;
                            this.updateUnreadCount();
                            return;
                        }
                        const parsed = JSON.parse(val);
                        const newEmails = Array.isArray(parsed) ? parsed : [];
                        
                        // Wenn die aktuell ausgewählte Email nicht mehr in der Liste ist, zurücksetzen
                        if (this.selectedEmail && !newEmails.find(e => e.id === this.selectedEmail.id)) {
                            this.selectedEmail = null;
                        }
                        
                        this.emails = newEmails;
                        this.updateUnreadCount();
                    }
                } catch (e) {
                    this.emails = [];
                    this.selectedEmail = null;
                    this.updateUnreadCount();
                }
            },
            updateUnreadCount: function() {
                this.unreadCount = this.emails.filter(e => !e.read).length;
            },
            openEmail: function(email) {
                this.selectedEmail = email;
                if (!email.read) {
                    mp.trigger("laptop_email_markRead", email.id);
                }
            },
            payFine: function(emailId) {
                mp.trigger("laptop_email_payFine", emailId);
            },
            deleteEmail: function(emailId, event) {
                if (event) {
                    event.stopPropagation();
                    event.preventDefault();
                }
                
                // Finde den Index der zu löschenden Email
                const emailIndex = this.emails.findIndex(e => e.id === emailId);
                
                // Entferne die Email sofort aus der lokalen Liste
                this.emails = this.emails.filter(e => e.id !== emailId);
                this.updateUnreadCount();
                
                // Wenn die gelöschte Email gerade angezeigt wurde, springe zur nächsten
                if (this.selectedEmail && this.selectedEmail.id === emailId) {
                    if (this.emails.length > 0) {
                        // Wenn es noch Emails gibt, wähle die nächste (oder die vorherige, wenn es die letzte war)
                        const nextIndex = emailIndex < this.emails.length ? emailIndex : emailIndex - 1;
                        if (nextIndex >= 0 && nextIndex < this.emails.length) {
                            this.selectedEmail = this.emails[nextIndex];
                            if (!this.emails[nextIndex].read) {
                                mp.trigger("laptop_email_markRead", this.emails[nextIndex].id);
                            }
                        } else {
                            this.selectedEmail = null;
                        }
                    } else {
                        this.selectedEmail = null;
                    }
                }
                
                // Sende den Lösch-Befehl an den Server
                mp.trigger("laptop_email_deleteEmail", emailId);
            },
            formatDate: function(dateString) {
                const date = new Date(dateString);
                return date.toLocaleString("de-DE", {
                    day: "2-digit",
                    month: "2-digit",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit"
                });
            },
            formatMoney: function(amount) {
                return new Intl.NumberFormat('de-DE').format(amount);
            }
        },
        mounted: function () {
            mp.trigger("laptop_email_" + this.choice)
        }
    })
</script>

<style scoped src="../../../style/laptop_email.css"></style>
<style scoped src="../../../style/scrollbar_laptop.css"></style>
