-- This resource exercises the real MTA client lifecycle. Server startup alone
-- cannot establish that a browser joined, rendered a ped, or executed client Lua.
local sessions = {}

local function log(message)
    outputServerLog("[websa-milestone] " .. message)
end

local function spawnTestPlayer(player)
    local index = 0
    for other in pairs(sessions) do
        if other ~= player then index = index + 1 end
    end
    if not spawnPlayer(player, 2495 + index * 2, -1687, 13.6, 0, 0, 0, 0) then
        log("spawn-failed player=" .. getPlayerName(player))
        return
    end
    fadeCamera(player, true)
    setCameraTarget(player, player)
    sessions[player] = { ready = false, moved = false }
    outputChatBox("MTA test: walk around; use /mta_status for server observations.", player)
    log("spawn player=" .. getPlayerName(player))
end

addEventHandler("onResourceStart", resourceRoot, function()
    local file = fileOpen("client.lua", true)
    if not file then error("Missing client.lua") end
    local code = fileRead(file, fileGetSize(file))
    fileClose(file)
    local compiled, compileError = loadstring(code, "@milestone/client.lua")
    if not compiled then error(compileError) end
    log("client-lua-syntax-ok (not client execution)")
    setTime(12, 0)
    setWeather(0)
    for _, player in ipairs(getElementsByType("player")) do spawnTestPlayer(player) end
    log("server-resource-started version=" .. getVersion().sortable)
end)

addEventHandler("onPlayerJoin", root, function() spawnTestPlayer(source) end)
addEventHandler("onPlayerQuit", root, function() sessions[source] = nil end)
addEventHandler("onPlayerResourceStart", root, function(startedResource)
    if startedResource == getThisResource() then log("client-resource-started player=" .. getPlayerName(source)) end
end)
addEventHandler("onPlayerWasted", root, function()
    local player = source
    setTimer(function() if isElement(player) then spawnTestPlayer(player) end end, 1500, 1)
end)

addEvent("websa:clientReady", true)
addEventHandler("websa:clientReady", resourceRoot, function()
    if not client or source ~= resourceRoot or not sessions[client] then return end
    sessions[client].ready = true
    log("client-lua-ready player=" .. getPlayerName(client))
    triggerClientEvent(client, "websa:serverAck", resourceRoot)
end)

-- Movement is observed through normal player sync, not a client-supplied RPC.
setTimer(function()
    for player, state in pairs(sessions) do
        if isElement(player) and state.ready then
            local x, y, z = getElementPosition(player)
            if state.x and not state.moved and getDistanceBetweenPoints3D(x, y, z, state.x, state.y, state.z) > 1 then
                state.moved = true
                log("server-observed-movement player=" .. getPlayerName(player))
            end
            if not state.x then state.x, state.y, state.z = x, y, z end
        end
    end
end, 500, 0)

addCommandHandler("mta_status", function(player)
    local joined, ready, moved = 0, 0, 0
    for _, state in pairs(sessions) do
        joined = joined + 1
        if state.ready then ready = ready + 1 end
        if state.moved then moved = moved + 1 end
    end
    local message = string.format("players=%d clientLuaReady=%d serverObservedMovement=%d", joined, ready, moved)
    log(message)
    if isElement(player) then outputChatBox(message, player) end
end)
