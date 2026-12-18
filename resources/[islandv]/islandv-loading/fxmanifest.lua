-- IslandV – Ladebildschirm (eigene kleine Ressource: wird vor allem anderen geladen und angezeigt)
-- LOADING2 18.12.2026: IslandV-Design mit Foto, Logo und Musik (music/loading.mp3, falls vorhanden)
fx_version 'cerulean'
game 'gta5'

name 'islandv-loading'
description 'IslandV Ladebildschirm'
version '2.0.0'

loadscreen 'index.html'
-- Mauszeiger auf dem Ladebildschirm (Musik pausieren, Lautstärke)
loadscreen_cursor 'yes'
files {
  'index.html',
  'img/*.webp',
  'music/*.mp3'
}
