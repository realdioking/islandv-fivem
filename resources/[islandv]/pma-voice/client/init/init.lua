AddEventHandler('onClientResourceStart', function(resource)
	if resource ~= GetCurrentResourceName() then
		return
	end
	print('Starting script initialization')

	-- Some people modify pma-voice and mess up the resource Kvp, which means that if someone
	-- joins another server that has pma-voice, it will error out, this will catch and fix the kvp.
	local success = pcall(function()
		local micClicksKvp = GetResourceKvpString('pma-voice_enableMicClicks')
		if not micClicksKvp then
			SetResourceKvp('pma-voice_enableMicClicks', "true")
			micClicks = true
		else
			if micClicksKvp ~= 'true' and micClicksKvp ~= 'false' then
				error('Invalid Kvp, throwing error for automatic fix')
			end
			micClicks = micClicksKvp == "true"
		end
	end)

	if not success then
		logger.warn(
			'Failed to load resource Kvp, likely was inappropriately modified by another server, resetting the Kvp.')
		SetResourceKvp('pma-voice_enableMicClicks', "true")
		micClicks = true
	end
	sendUIMessage({
		uiEnabled = GetConvarInt("voice_enableUi", 1) == 1,
		voiceModes = json.encode(Cfg.voiceModes),
		voiceMode = mode - 1
	})

	local radioChannel = LocalPlayer.state.radioChannel or 0

	-- IslandV-Patch VOICESEC (14.12.2026): Kanäle setzt allein der IslandV-Server (Server-Exporte setPlayerRadio/
	-- setPlayerCall). Der gepatchte pma-Server lehnt pma-voice:setPlayerRadio/setPlayerCall vom Client ab, IslandV
	-- meldet sie dem Anti-Cheat. Original sendete hier nach einem Neustart den alten Kanal per Net-Event neu – das
	-- übernimmt jetzt der IslandV-Server (src/server/voice/pma.ts, resyncAfterPmaStart). Hier nur den lokalen
	-- Funkkanal-Merker übernehmen (ohne Server-Event), damit die Funktaste sofort wieder geht.
	if radioChannel ~= 0 then
		syncRadio(radioChannel)
	end
	if not LocalPlayer.state.disableRadio then
		LocalPlayer.state:set("disableRadio", 0, true)
	end

	print('Script initialization finished.')
end)
