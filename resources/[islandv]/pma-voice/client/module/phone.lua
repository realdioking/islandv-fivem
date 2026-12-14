local callChannel = 0

RegisterNetEvent('pma-voice:syncCallData', function(callTable, channel)
	callData = callTable
	handleRadioAndCallInit()
	-- IslandV-Patch VOICESEC (14.12.2026): Telefonpartner sind jetzt Spieler-Ziele (vorher Kanalziele im
	-- 200-ms-Takt, per MumbleAddVoiceChannelListen abhörbar) → Ziel sofort neu setzen
	refreshVoiceTargets()
end)

RegisterNetEvent('pma-voice:addPlayerToCall', function(plySource)
	toggleVoice(plySource, true, 'call')
	callData[plySource] = true
	-- IslandV-Patch VOICESEC: neuer Gesprächsteilnehmer sofort ins Spieler-Ziel
	refreshVoiceTargets()
end)

RegisterNetEvent('pma-voice:removePlayerFromCall', function(plySource)
	if plySource == playerServerId then
		for tgt, _ in pairs(callData) do
			if tgt ~= playerServerId then
				toggleVoice(tgt, false, 'call')
			end
		end
		callData = {}
		-- IslandV-Patch VOICESEC: statt Leeren + Teil-Neuaufbau (Nähe-Ziele fehlten bis zum nächsten Takt) das
		-- vollständige Spieler-Ziel neu bilden
		refreshVoiceTargets()
	else
		callData[plySource] = nil
		toggleVoice(plySource, radioData[plySource], 'call')
		-- IslandV-Patch VOICESEC: ausgeschiedenen Teilnehmer sofort aus dem Ziel nehmen (Original nur beim Sprechen)
		refreshVoiceTargets()
	end
end)

function setCallChannel(channel)
	if GetConvarInt('voice_enableCalls', 1) ~= 1 then return end
	-- IslandV-Patch VOICESEC (14.12.2026): Call-Channels setzt allein der IslandV-Server (Export setPlayerCall).
	-- Kein pma-voice:setPlayerCall mehr an den Server (der gepatchte Server lehnt es ab, IslandV meldet es dem
	-- Anti-Cheat). Lokaler Merker/UI bleiben unverändert, da der Kanal nicht gesetzt wird (Original: callChannel = channel
	-- und sendUIMessage({ callInfo = channel })).
	logger.warn('setCallChannel(%s) vom Client ignoriert – Call-Channels setzt der Server', tostring(channel))
end

exports('setCallChannel', setCallChannel)
exports('SetCallChannel', setCallChannel)

exports('addPlayerToCall', function(_call)
	local call = tonumber(_call)
	if call then
		setCallChannel(call)
	end
end)
exports('removePlayerFromCall', function()
	setCallChannel(0)
end)

RegisterNetEvent('pma-voice:clSetPlayerCall', function(_callChannel)
	if GetConvarInt('voice_enableCalls', 1) ~= 1 then return end
	callChannel = _callChannel
end)
