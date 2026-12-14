import { createHash } from 'node:crypto';

// Generated in ignored cache, never inserted into production or a remote
// server. Deterministic high-entropy source compresses to >64 KiB.
export function stressResource() {
  let payload = '';
  for (let i = 0; payload.length < 200000; i++) payload += createHash('sha256').update('websa-mta-transfer-fixture-' + i).digest('hex');
  payload = payload.slice(0, 200000);
  return {
    'meta.xml': `<meta><info name="Browser resource transfer stress" type="script" />
<min_mta_version server="1.6.0" client="1.6.0-1.00000.0" />
<script src="server.lua" type="server" />
<script src="payload.lua" type="client" cache="false" />
<script src="verify.lua" type="client" cache="false" /></meta>`,
    'payload.lua': 'stressPayload = "' + payload + '"\n',
    'verify.lua': `assert(type(stressPayload) == "string" and #stressPayload == 200000, "Large script or shared VM state is corrupt")
addEvent("websa:stressAck", true)
addEventHandler("websa:stressAck", resourceRoot, function()
    outputDebugString("[websa-resource-stress] server-acknowledged bytes=" .. #stressPayload)
end)
addEventHandler("onClientResourceStart", resourceRoot, function()
    outputDebugString("[websa-resource-stress] scripts-in-order bytes=" .. #stressPayload)
    triggerServerEvent("websa:stressReady", resourceRoot)
end)
`,
    'server.lua': `addEvent("websa:stressReady", true)
addEventHandler("websa:stressReady", resourceRoot, function()
    if not client or source ~= resourceRoot then return end
    outputServerLog("[websa-resource-stress] client-lua-ready player=" .. getPlayerName(client))
    triggerClientEvent(client, "websa:stressAck", resourceRoot)
end)
`,
  };
}
