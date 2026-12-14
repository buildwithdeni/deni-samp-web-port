// DeniSAMP local test gamemode: dice rolls you can force for testing.
//   /dice            roll 1-6 (or the forced value, if one is set)
//   /setdice <1-6>   force every following roll to that value
//   /setdice 0       back to random
#include <open.mp>

new gForcedDice = 0;

main() {}

public OnGameModeInit()
{
    SetGameModeText("DiceTest");
    AddPlayerClass(0, 1958.33, 1343.12, 15.36, 269.15, WEAPON_FIST, 0, WEAPON_FIST, 0, WEAPON_FIST, 0);
    return 1;
}

public OnPlayerRequestClass(playerid, classid)
{
    SetPlayerPos(playerid, 1958.33, 1343.12, 15.36);
    SetPlayerCameraPos(playerid, 1958.33, 1343.12, 15.36);
    SetPlayerCameraLookAt(playerid, 1958.33, 1343.12, 15.36);
    return 1;
}

public OnPlayerCommandText(playerid, cmdtext[])
{
    new msg[96], name[MAX_PLAYER_NAME];

    if (!strcmp(cmdtext, "/dice", true))
    {
        new roll = gForcedDice ? gForcedDice : random(6) + 1;
        GetPlayerName(playerid, name, sizeof name);
        format(msg, sizeof msg, "* %s rolls a dice and gets %d.", name, roll);
        SendClientMessageToAll(0xC2A2DAFF, msg);
        return 1;
    }

    if (!strcmp(cmdtext, "/setdice", true, 8))
    {
        new value = strval(cmdtext[8]);
        if (cmdtext[8] != ' ' || value < 0 || value > 6)
            return SendClientMessage(playerid, 0xFF6347FF, "Usage: /setdice <1-6>, or /setdice 0 for random");
        gForcedDice = value;
        if (value) format(msg, sizeof msg, "Dice forced to %d.", value);
        else msg = "Dice back to random.";
        SendClientMessage(playerid, 0x33CC33FF, msg);
        return 1;
    }
    return 0;
}
