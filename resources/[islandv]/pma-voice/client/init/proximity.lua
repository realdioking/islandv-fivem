-- used when muted
local disableUpdates = false
local isListenerEnabled = false
local plyCoords = GetEntityCoords(PlayerPedId())
proximity = MumbleGetTalkerProximity()
currentTargets = {}

-- a list of all the players the current client us listening to
-- the value will be set to false if we didn't actually start listening to them (in situations where their channel didn't exist)
-- TODO: PR a native to let us get if we're listening to a certain channel.
local listeners = {}

function orig_addProximityCheck(ply)
	local tgtPed = GetPlayerPed(ply)
	local voiceRange = GetConvar('voice_useNativeAudio', 'false') == 'true' and proximity * 3 or proximity
	local distance = #(plyCoords - GetEntityCoords(tgtPed))
	return distance < voiceRange, distance
end

local addProximityCheck = orig_addProximityCheck

exports("overrideProximityCheck", function(fn)
	addProximityCheck = fn
end)

exports("resetProximityCheck", function()
	addProximityCheck = orig_addProximityCheck
end)

--[[
	IslandV-Patch VOICESEC (14.12.2026): Sprachziele nur noch SPIELER, keine Mumble-Kanäle.

	Original: Der Sprecher sendete per Kanalziel in seinen eigenen Kanal (assignedChannel), in die Kanäle aller
	Spieler in Reichweite und in die Kanäle seiner Telefonpartner. Kanal-Audio erhält in Mumble auch jeder, der den
	Kanal per MumbleAddVoiceChannelListen „mithört“ – ein manipulierter Client konnte so mit
	MumbleAddVoiceChannelListen(MumbleGetVoiceChannelFromServerId(id)) jeden Spieler kartenweit abhören (Nähe,
	Funk-PTT, Telefon), ohne dass der Server davon erfuhr.

	Jetzt: Gesendet wird ausschließlich an Spieler (MumbleAddVoiceTargetPlayerByServerId). Ein Spieler-Ziel erreicht
	nur genau diesen Spieler; Kanal-Zuhörer bekommen davon nichts. Die Empfänger sind dieselben wie vorher (der
	pma-Kanal eines Spielers enthält nur ihn selbst), nur heimliche Kanal-Zuhörer fallen weg:
	  - Nähe: Spieler, die addProximityCheck bestätigt (unverändert),
	  - Telefon: Mitglieder des Call-Channels (callData, vom Server gesetzt),
	  - Funk-PTT: Kanalmitglieder (radioData, vom Server gesetzt), solange die Funktaste gedrückt ist,
	  - IslandV-Zusätze (Dauerfunk, Lautsprecher) über den Export setExtraVoiceTargets.
	Das komplette Ziel wird nur bei einer Änderung neu gesetzt (statt bisher alle 200 ms alle Kanalziele).
]]
local nearbyTargets = {}
local islandvExtraTargets = {}
local appliedTargets = {}
local appliedCount = 0

--- IslandV-Patch VOICESEC: Ziel-Merker verwerfen (nach MumbleClearVoiceTarget beim (Wieder-)Verbinden)
function resetAppliedVoiceTargets()
	appliedTargets = {}
	appliedCount = -1
end

--- IslandV-Patch VOICESEC: Spieler-Sprachziel aus Nähe, Telefon, Funk-PTT und IslandV-Zusätzen setzen
---@param force boolean|nil immer neu setzen, auch ohne Änderung
function refreshVoiceTargets(force)
	local wanted = {}
	for id, _ in pairs(nearbyTargets) do wanted[id] = true end
	for id, _ in pairs(callData) do wanted[id] = true end
	if radioPressed and isRadioEnabled and isRadioEnabled() then
		for id, _ in pairs(radioData) do wanted[id] = true end
	end
	for id, _ in pairs(islandvExtraTargets) do wanted[id] = true end
	wanted[playerServerId] = nil

	local count = 0
	local same = not force
	for id, _ in pairs(wanted) do
		count = count + 1
		if same and not appliedTargets[id] then same = false end
	end
	if same and count == appliedCount then return end

	MumbleClearVoiceTargetPlayers(voiceTarget)
	for id, _ in pairs(wanted) do
		MumbleAddVoiceTargetPlayerByServerId(voiceTarget, id)
	end
	appliedTargets = wanted
	appliedCount = count
	logger.verbose('[islandv] voice target set to %s players', count)
end

--- IslandV-Patch VOICESEC: zusätzliche Spieler-Ziele (Dauerfunk-Kanalmitglieder, Lautsprecher) aus IslandV.
--- Ersetzt die bisherigen direkten MumbleAddVoiceTargetPlayerByServerId-Aufrufe von IslandV, die pma sonst beim
--- nächsten Neuaufbau überschreiben würde.
---@param ids table Liste von Server-IDs
exports('setExtraVoiceTargets', function(ids)
	type_check({ ids, "table" })
	local t = {}
	for _, id in pairs(ids) do
		local n = tonumber(id)
		if n and n >= 0 and n == math.floor(n) and n ~= playerServerId then
			t[n] = true
		end
	end
	islandvExtraTargets = t
	refreshVoiceTargets()
end)

--- IslandV-Patch 10 (15.12.2026, VOICEDIAG): Zustand für /voicediag (nur lesen). JSON-Text statt Tabelle, damit die
--- Übergabe an den JS-Client keine Schlüssel umdeutet.
exports('islandvDiag', function()
	local function keys(t)
		local r = {}
		for k, v in pairs(t or {}) do
			if v then r[#r + 1] = k end
		end
		return r
	end
	return json.encode({
		call = keys(callData),
		radio = keys(radioData),
		targets = keys(appliedTargets),
		nearby = keys(nearbyTargets),
		extra = keys(islandvExtraTargets),
		radioPressed = radioPressed == true,
	})
end)

function addNearbyPlayers()
	if disableUpdates then return end
	-- update here so we don't have to update every call of addProximityCheck
	plyCoords = GetEntityCoords(PlayerPedId())
	proximity = MumbleGetTalkerProximity()
	currentTargets = {}
	-- IslandV-Patch VOICESEC: Kanalziele leeren wie im Original (wird nur im Zustand „proximity“ aufgerufen); Nähe läuft
	-- über Spieler-Ziele. Kein MumbleAddVoiceChannelListen/MumbleAddVoiceTargetChannel auf assignedChannel mehr.
	MumbleClearVoiceTargetChannels(voiceTarget)
	local nearby = {}
	if not LocalPlayer.state.disableProximity then
		local players = GetActivePlayers()
		for i = 1, #players do
			local ply = players[i]
			local serverId = GetPlayerServerId(ply)
			if serverId ~= playerServerId then
				local shouldAdd, distance = addProximityCheck(ply)
				if shouldAdd then
					-- if distance then
					-- 	currentTargets[serverId] = distance
					-- else
					-- 	-- backwards compat, maybe remove in v7
					-- 	currentTargets[serverId] = 15.0
					-- end
					-- logger.verbose('Added %s as a voice target', serverId)
					nearby[serverId] = true
				end
			end
		end
	end
	nearbyTargets = nearby
	refreshVoiceTargets()
end

function addChannelListener(serverId)
	-- not in the documentation, but this will return -1 whenever the client isn't in a channel
	local channel = MumbleGetVoiceChannelFromServerId(serverId)
	if channel ~= -1 then
		MumbleAddVoiceChannelListen(channel)
		logger.verbose("Adding %s to listen table", serverId)
	end
	listeners[serverId] = channel ~= -1
end

function removeChannelListener(serverId)
	if listeners[serverId] then
		local channel = MumbleGetVoiceChannelFromServerId(serverId)
		if channel ~= -1 then
			MumbleRemoveVoiceChannelListen(channel)
		end
		logger.verbose("Removing %s from listen table", serverId)
	end
	-- remove the listener if they exist
	listeners[serverId] = nil
end

function setSpectatorMode(enabled)
	logger.info('Setting spectate mode to %s', enabled)
	isListenerEnabled = enabled
	local players = GetActivePlayers()
	if isListenerEnabled then
		for i = 1, #players do
			local ply = players[i]
			local serverId = GetPlayerServerId(ply)
			if serverId == playerServerId then goto skip_loop end
			addChannelListener(serverId)
			::skip_loop::
		end
	else
		for i = 1, #players do
			local ply = players[i]
			local serverId = GetPlayerServerId(ply)
			if serverId == playerServerId then goto skip_loop end
			removeChannelListener(serverId)
			::skip_loop::
		end

		-- cleanup table if we stop listening
		listeners = {}
	end
end

function tryListeningToFailedListeners()
	for src, isListening in pairs(listeners) do
		-- if we failed to listen before we'll be set to false
		if not isListening then
			addChannelListener(src)
		end
	end
end

RegisterNetEvent('onPlayerJoining', function(serverId)
	if isListenerEnabled then
		addChannelListener(serverId)
	end
end)

RegisterNetEvent('onPlayerDropped', function(serverId)
	if isListenerEnabled then
		removeChannelListener(serverId)
	end
end)

local listenerOverride = false
exports("setListenerOverride", function(enabled)
	type_check({ enabled, "boolean" })
	listenerOverride = enabled
end)

-- cache talking status so we only send a nui message when its not the same as what it was before
local lastTalkingStatus = false
local lastRadioStatus = false
local voiceState = "proximity"
CreateThread(function()
	TriggerEvent('chat:addSuggestion', '/muteply', 'Mutes the player with the specified id', {
		{ name = "player id", help = "the player to toggle mute" },
		{ name = "duration",  help = "(opt) the duration the mute in seconds (default: 900)" }
	})
	while true do
		-- wait for mumble to reconnect
		while not MumbleIsConnected() or not isInitialized do
			Wait(100)
		end
		-- Leave the check here as we don't want to do any of this logic
		if GetConvarInt('voice_enableUi', 1) == 1 then
			local curTalkingStatus = MumbleIsPlayerTalking(PlayerId()) == 1
			if lastRadioStatus ~= radioPressed or lastTalkingStatus ~= curTalkingStatus then
				lastRadioStatus = radioPressed
				lastTalkingStatus = curTalkingStatus
				sendUIMessage({
					usingRadio = lastRadioStatus,
					talking = lastTalkingStatus
				})
			end
		end

		if voiceState == "proximity" then
			addNearbyPlayers()
			-- What a name, wowza
			local cam = GetConvarInt("voice_disableAutomaticListenerOnCamera", 0) ~= 1 and GetRenderingCam() or -1
			local isSpectating = NetworkIsInSpectatorMode() or cam ~= -1
			if not isListenerEnabled and (isSpectating or listenerOverride) then
				setSpectatorMode(true)
			elseif isListenerEnabled and not isSpectating and not listenerOverride then
				setSpectatorMode(false)
			end
			tryListeningToFailedListeners()
		end

		Wait(GetConvarInt('voice_refreshRate', 200))
	end
end)

exports("setVoiceState", function(_voiceState, channel)
	if _voiceState ~= "proximity" and _voiceState ~= "channel" then
		logger.error("Didn't get a proper voice state, expected proximity or channel, got %s", _voiceState)
	end
	voiceState = _voiceState
	if voiceState == "channel" then
		type_check({ channel, "number" })
		-- 65535 is the highest a client id can go, so we add that to the base channel so we don't manage to get onto a players channel
		channel = channel + 65535
		MumbleSetVoiceChannel(channel)
		while MumbleGetVoiceChannelFromServerId(playerServerId) ~= channel do
			Wait(250)
		end
		MumbleAddVoiceTargetChannel(voiceTarget, channel)
	elseif voiceState == "proximity" then
		handleInitialState()
	end
end)


AddEventHandler("onClientResourceStop", function(resource)
	if type(addProximityCheck) == "table" then
		local proximityCheckRef = addProximityCheck.__cfx_functionReference
		if proximityCheckRef then
			local isResource = string.match(proximityCheckRef, resource)
			if isResource then
				addProximityCheck = orig_addProximityCheck
				logger.warn(
					'Reset proximity check to default, the original resource [%s] which provided the function restarted',
					resource)
			end
		end
	end
end)

exports("addVoiceMode", function(distance, name)
	for i = 1, #Cfg.voiceModes do
		local voiceMode = Cfg.voiceModes[i]
		if voiceMode[2] == name then
			logger.verbose("Already had %s, overwritting instead", name)
			voiceMode[1] = distance
			return
		end
	end
	Cfg.voiceModes[#Cfg.voiceModes + 1] = { distance, name }
end)

exports("removeVoiceMode", function(name)
	for i = 1, #Cfg.voiceModes do
		local voiceMode = Cfg.voiceModes[i]
		if voiceMode[2] == name then
			table.remove(Cfg.voiceModes, i)
			-- Reset our current range if we had it
			if mode == i then
				local newMode = Cfg.voiceModes[1]
				mode = 1
				setProximityState(newMode[mode], false)
			end
			return true
		end
	end

	return false
end)
