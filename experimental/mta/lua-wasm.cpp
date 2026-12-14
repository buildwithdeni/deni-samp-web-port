// SPDX-License-Identifier: GPL-3.0-only
// Small browser host for MTA's modified Lua 5.1.5. Only the milestone fixture's
// API surface is bound; unsupported APIs fail normally as undefined globals.
extern "C" {
#include "lua.h"
#include "lauxlib.h"
#include "lualib.h"
}
#include <emscripten.h>
#include <cstdlib>
#include <cstdint>
#include <string>
#include <vector>
#include <map>

EM_JS(void, lua_host_log, (const char* text), { Module.luaHost.log(UTF8ToString(text)); });
EM_JS(int, lua_host_event, (const char* name, int source), { return Module.luaHost.sendEvent(UTF8ToString(name), source) ? 1 : 0; });
EM_JS(int, lua_host_player_count, (), { return Module.luaHost.players().length; });
EM_JS(int, lua_host_player_id, (int index), { return Module.luaHost.players()[index]; });
EM_JS(void, lua_host_draw, (const char* text, double x, double y, unsigned color, double scale), {
    Module.luaHost.draw(UTF8ToString(text), x, y, color, scale);
});

static lua_State* state = nullptr;
static std::string error;
static std::size_t used = 0;
static unsigned instructions = 0;
static int rootId = 0;
struct Handler { std::string name; int element; int reference; };
static std::vector<Handler> handlers;
static std::map<std::string, bool> events;
static void* allocate(void*, void* pointer, size_t oldSize, size_t newSize) {
    if (!pointer) oldSize = 0;
    if (!newSize) { std::free(pointer); used -= oldSize; return nullptr; }
    if (newSize > 8 * 1024 * 1024 || used - oldSize + newSize > 8 * 1024 * 1024) return nullptr;
    void* result = std::realloc(pointer, newSize);
    if (result) used = used - oldSize + newSize;
    return result;
}
static void limit(lua_State* L, lua_Debug*) {
    instructions += 10000;
    if (instructions > 1000000) luaL_error(L, "Lua instruction budget exceeded");
}
static int element(lua_State* L, int index) {
    if (!lua_islightuserdata(L, index)) luaL_error(L, "Expected an element");
    return static_cast<int>(reinterpret_cast<uintptr_t>(lua_touserdata(L, index)));
}
static int log(lua_State* L) { lua_host_log(luaL_checkstring(L, 1)); lua_pushboolean(L, true); return 1; }
static int addEvent(lua_State* L) { events[luaL_checkstring(L, 1)] = lua_toboolean(L, 2); lua_pushboolean(L, true); return 1; }
static int addHandler(lua_State* L) {
    const std::string name = luaL_checkstring(L, 1); const int id = element(L, 2); luaL_checktype(L, 3, LUA_TFUNCTION);
    if (handlers.size() >= 128) return luaL_error(L, "Too many event handlers");
    lua_pushvalue(L, 3); handlers.push_back({name, id, luaL_ref(L, LUA_REGISTRYINDEX)});
    lua_pushboolean(L, true); return 1;
}
static int sendEvent(lua_State* L) {
    if (lua_gettop(L) != 2) return luaL_error(L, "Only zero-argument milestone events are implemented");
    const char* name = luaL_checkstring(L, 1); const int id = element(L, 2);
    lua_pushboolean(L, lua_host_event(name, id)); return 1;
}
static int players(lua_State* L) {
    if (std::string(luaL_checkstring(L, 1)) != "player") return luaL_error(L, "Only player enumeration is implemented");
    lua_newtable(L);
    const int count = lua_host_player_count();
    for (int i = 0; i < count; i++) {
        lua_pushlightuserdata(L, reinterpret_cast<void*>(static_cast<uintptr_t>(lua_host_player_id(i))));
        lua_rawseti(L, -2, i + 1);
    }
    return 1;
}
static int color(lua_State* L) {
    uint32_t channels[4];
    for (int i = 0; i < 4; i++) { const int value = luaL_optint(L, i + 1, 255); if (value < 0 || value > 255) return luaL_error(L, "Invalid color"); channels[i] = value; }
    lua_pushnumber(L, (channels[3] << 24) | (channels[0] << 16) | (channels[1] << 8) | channels[2]); return 1;
}
static int draw(lua_State* L) {
    lua_host_draw(luaL_checkstring(L, 1), luaL_checknumber(L, 2), luaL_checknumber(L, 3),
        static_cast<uint32_t>(luaL_optnumber(L, 6, 4294967295.0)), luaL_optnumber(L, 7, 1));
    lua_pushboolean(L, true); return 1;
}
static void globalElement(const char* name, int id) {
    lua_pushlightuserdata(state, reinterpret_cast<void*>(static_cast<uintptr_t>(id))); lua_setglobal(state, name);
}
extern "C" {
EMSCRIPTEN_KEEPALIVE void mta_lua_close() {
    if (state) lua_close(state); state = nullptr; handlers.clear(); events.clear(); used = 0;
}
EMSCRIPTEN_KEEPALIVE int mta_lua_create(int root, int resource, int player) {
    mta_lua_close(); error.clear(); rootId = root;
    state = lua_newstate(allocate, nullptr, nullptr);
    if (!state) { error = "Lua memory initialization failed"; return 0; }
    luaopen_base(state); lua_settop(state, 0); luaopen_table(state); lua_settop(state, 0);
    luaopen_string(state); lua_settop(state, 0); luaopen_math(state); lua_settop(state, 0);
    for (const char* name : {"dofile", "loadfile", "loadstring", "load", "require", "getfenv", "setfenv", "newproxy"}) { lua_pushnil(state); lua_setglobal(state, name); }
    lua_sethook(state, limit, LUA_MASKCOUNT, 10000);
    globalElement("root", root); globalElement("resourceRoot", resource); globalElement("localPlayer", player);
    lua_register(state, "outputChatBox", log); lua_register(state, "outputDebugString", log);
    lua_register(state, "addEvent", addEvent); lua_register(state, "addEventHandler", addHandler);
    lua_register(state, "triggerServerEvent", sendEvent); lua_register(state, "getElementsByType", players);
    lua_register(state, "tocolor", color); lua_register(state, "dxDrawText", draw);
    return 1;
}
EMSCRIPTEN_KEEPALIVE int mta_lua_run(const char* code, int length, const char* filename) {
    error.clear(); instructions = 0;
    if (!state || length < 0 || length > 262144 || (length && code[0] == 27)) { error = "Expected source Lua within the resource limit"; return 0; }
    if (luaL_loadbuffer(state, code, length, filename) || lua_pcall(state, 0, 0, 0)) {
        error = lua_tostring(state, -1); lua_pop(state, 1); return 0;
    }
    return 1;
}
EMSCRIPTEN_KEEPALIVE int mta_lua_emit(const char* name, int source, int remote) {
    if (!state) return 0;
    error.clear(); instructions = 0;
    if (remote && (!events.count(name) || !events[name])) { error = "Remote event was not authorized by the resource"; return 0; }
    globalElement("source", source);
    // Handlers may register other handlers; copy the list for this dispatch.
    const auto current = handlers;
    for (const auto& handler : current) {
        if (handler.name != name || (handler.element != source && handler.element != rootId)) continue;
        lua_rawgeti(state, LUA_REGISTRYINDEX, handler.reference);
        if (lua_pcall(state, 0, 0, 0)) { error = lua_tostring(state, -1); lua_pop(state, 1); return 0; }
    }
    return 1;
}
EMSCRIPTEN_KEEPALIVE const char* mta_lua_error() { return error.c_str(); }
}
