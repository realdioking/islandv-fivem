--- removes a player from the call for everyone in the call.
---@param source number the player to remove from the call
---@param callChannel number the call channel to remove them from
function removePlayerFromCall(source, callChannel)
	logger.verbose('[call] Removed %s from call %s', source, callChannel)

	callData[callChannel] = callData[callChannel] or {}
	for player, _ in pairs(callData[callChannel]) do
		TriggerClientEvent('pma-voice:removePlayerFromCall', player, source)
	end
	callData[callChannel][source] = nil
	voiceData[source] = voiceData[source] or defaultTable(source)
	voiceData[source].call = 0
end

--- adds a player to a call
---@param source number the player to add to the call
---@param callChannel number the call channel to add them to
function addPlayerToCall(source, callChannel)
	logger.verbose('[call] Added %s to call %s', source, callChannel)
	-- check if the channel exists, if it does set the varaible to it
	-- if not create it (basically if not callData make callData)
	callData[callChannel] = callData[callChannel] or {}
	for player, _ in pairs(callData[callChannel]) do
		-- don't need to send to the source because they're about to get sync'd!
		if player ~= source then
			TriggerClientEvent('pma-voice:addPlayerToCall', player, source)
		end
	end
	callData[callChannel][source] = true
	voiceData[source] = voiceData[source] or defaultTable(source)
	voiceData[source].call = callChannel
	TriggerClientEvent('pma-voice:syncCallData', source, callData[callChannel])
end

--- set the players call channel
---@param source number the player to set the call off
---@param _callChannel number the channel to set the player to (or 0 to remove them from any call channel)
function setPlayerCall(source, _callChannel)
	if GetConvarInt('voice_enableCalls', 1) ~= 1 then return end
	voiceData[source] = voiceData[source] or defaultTable(source)
	local isResource = GetInvokingResource()
	local plyVoice = voiceData[source]
	local callChannel = tonumber(_callChannel)
	if not callChannel then
		-- only full error if its sent from another server-side resource
		if isResource then
			error(("'callChannel' expected 'number', got: %s"):format(type(_callChannel)))
		else
			return logger.warn("%s sent a invalid call, 'callChannel' expected 'number', got: %s", source,
				type(_callChannel))
		end
	end
	if isResource then
		-- got set in a export, need to update the client to tell them that their call
		-- changed
		TriggerClientEvent('pma-voice:clSetPlayerCall', source, callChannel)
	end

	Player(source).state.callChannel = callChannel

	if callChannel ~= 0 and plyVoice.call == 0 then
		addPlayerToCall(source, callChannel)
	elseif callChannel == 0 then
		removePlayerFromCall(source, plyVoice.call)
	elseif plyVoice.call > 0 then
		removePlayerFromCall(source, plyVoice.call)
		addPlayerToCall(source, callChannel)
	end
end

exports('setPlayerCall', setPlayerCall)

-- IslandV-Patch VOICESEC (14.12.2026): Call-Channels setzt allein der IslandV-Server über den Export setPlayerCall.
-- Original nahm pma-voice:setPlayerCall von jedem Client an (ohne jede Prüfung – Beitritt in fremde Gespräche).
-- Das Net-Event bleibt registriert, wird aber abgelehnt; IslandV (src/server/voice/pma.ts) meldet es dem Anti-Cheat.
RegisterNetEvent('pma-voice:setPlayerCall', function(callChannel)
	logger.info('[islandv] pma-voice:setPlayerCall von Client %s abgelehnt (Kanal %s)', source, tostring(callChannel))
end)

-- IslandV-Patch (14.12.2026, Diagnose): Ladebestätigung im Startlog (siehe radio.lua)
print(("[islandv] pma-voice server/module/phone.lua geladen – Export setPlayerCall registriert (%s)"):format(GetCurrentResourceName()))

-- IslandV-Patch 8 (15.12.2026): Brücke über lokale Server-Events statt Export (Begründung siehe radio.lua).
-- IslandV-Patch 11 (15.12.2026, VOICEBRIDGE): /voicediag auf dem VPS zeigte „Telefon Soll ja / pma nein“ – IslandV setzt
-- den Call-Channel im Sekundentakt, pma übernahm ihn nie (Event kam nicht an oder wurde verworfen). Zweiter Weg über den
-- serverseitigen GlobalState (Schlüssel islandv:call:<Spieler>, Wert "<Kanal>:<Zähler>", NICHT an Clients repliziert –
-- Clients können GlobalState nicht schreiben). Beide Wege führen in islandvApplyCall; doppelt Ankommendes ändert nichts.
-- Zähler je Weg und Verwerfungen stehen in GlobalState islandv:pmaBridge (für /voicediag).
IslandvBridge = IslandvBridge or { event = 0, bag = 0, rejected = 0, lastReject = '' }

function IslandvBridgePublish()
	GlobalState:set('islandv:pmaBridge', ('event=%d bag=%d rejected=%d %s'):format(IslandvBridge.event, IslandvBridge.bag, IslandvBridge.rejected, IslandvBridge.lastReject), false)
end

local function islandvApplyCall(src, ch, via)
	if not src or not ch or src <= 0 or ch < 0 then return end
	IslandvBridge[via] = IslandvBridge[via] + 1
	IslandvBridgePublish()
	local cur = voiceData[src] and voiceData[src].call or 0
	if cur == ch and (Player(src).state.callChannel or 0) == ch then return end
	TriggerClientEvent('pma-voice:clSetPlayerCall', src, ch)
	setPlayerCall(src, ch)
end

AddEventHandler('islandv:pma:setPlayerCall', function(target, channel)
	local inv = GetInvokingResource()
	if inv ~= nil and inv ~= 'islandv' then
		IslandvBridge.rejected = IslandvBridge.rejected + 1
		IslandvBridge.lastReject = 'call von ' .. tostring(inv)
		IslandvBridgePublish()
		return
	end
	islandvApplyCall(tonumber(target), tonumber(channel), 'event')
end)

AddStateBagChangeHandler(nil, 'global', function(_bag, key, value)
	if type(key) ~= 'string' then return end
	local src = key:match('^islandv:call:(%d+)$')
	if not src or value == nil then return end
	local ch = tonumber(tostring(value):match('^(%d+)'))
	islandvApplyCall(tonumber(src), ch, 'bag')
end)

print(("[islandv] pma-voice Brücke aktiv: Event islandv:pma:setPlayerCall (%s)"):format(GetCurrentResourceName()))
