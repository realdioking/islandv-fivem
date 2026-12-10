-- IslandV Roleplay – FiveM-Ressource (portiert aus dem RageMP-Projekt)
fx_version 'cerulean'
game 'gta5'

name 'islandv'
author 'Leon Rothe'
description 'IslandV Roleplay'
version '0.1.0'

node_version '22'

server_script 'dist/server.js'
client_script 'dist/client.js'

ui_page 'html/index.html'
files {
  'html/index.html',
  'html/**/*'
}
