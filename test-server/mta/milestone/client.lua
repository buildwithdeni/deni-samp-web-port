local acknowledged = false

addEvent("websa:serverAck", true)
addEventHandler("websa:serverAck", resourceRoot, function()
    acknowledged = true
    outputChatBox("Client Lua and bidirectional resource events are working.", 80, 255, 80)
    outputDebugString("[websa-milestone] client-resource-acknowledged")
end)

addEventHandler("onClientResourceStart", resourceRoot, function()
    triggerServerEvent("websa:clientReady", resourceRoot)
end)

-- Rendering this overlay is a separate observation from server-side startup.
addEventHandler("onClientRender", root, function()
    local peers = #getElementsByType("player") - 1
    local text = string.format("MTA milestone | Lua ACK: %s | remote players: %d", tostring(acknowledged), peers)
    dxDrawText(text, 20, 20, 900, 60, tocolor(255, 255, 255), 1.2, "default-bold")
end)
