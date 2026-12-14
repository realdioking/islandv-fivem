-- IslandV Roleplay – FiveM-Ressource (portiert aus dem RageMP-Projekt)
fx_version 'cerulean'
game 'gta5'

name 'islandv'
author 'Leon Rothe'
description 'IslandV Roleplay'
version '0.1.0'

node_version '22'

-- VOICE 14.12.2026: Sprache/Funk/Telefon laufen über pma-voice (ADR-005); FiveM startet es so immer vor islandv
dependency 'pma-voice'

server_script 'dist/server.js'
client_script 'dist/client.js'

ui_page 'html/index.html'
files {
  'html/index.html',
  'html/**/*'
}
