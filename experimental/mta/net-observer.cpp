// Diagnostic-only observer for the owned local ARM64 MTA 1.6 server.
// ABI: release/1.6.0 a5cc07d71da0, Server/sdk/net/CNetServer.h (37 slots).
// No packet bytes, identities, checks or callback return values are changed.
#include <dlfcn.h>
#include <cstdio>
#include <cstring>
#include <array>

using Handler = bool (*)(unsigned char, const void*, void*, void*);
using Register = void (*)(void*, Handler);
using Initialize = void* (*)();
static Initialize originalInit = nullptr;
static Register originalRegister = nullptr;
static Handler originalHandler = nullptr;
static std::array<void*, 39> observerTable{};

static bool observePacket(unsigned char id, const void* player, void* stream, void* extra) {
    std::fprintf(stderr, "[mta-net-observer] dispatch logical-id=%u\n", unsigned(id));
    return originalHandler(id, player, stream, extra);
}
static void observeRegister(void* instance, Handler handler) {
    originalHandler = handler;
    std::fprintf(stderr, "[mta-net-observer] registered game packet callback\n");
    originalRegister(instance, observePacket);
}
static void* observeInit() {
    void* instance = originalInit();
    if (!instance) return instance;
    auto table = *reinterpret_cast<void***>(instance);
    // Itanium ABI has offset-to-top and RTTI entries preceding the methods.
    std::memcpy(observerTable.data(), table - 2, observerTable.size() * sizeof(void*));
    originalRegister = reinterpret_cast<Register>(table[3]);
    observerTable[5] = reinterpret_cast<void*>(observeRegister);
    *reinterpret_cast<void***>(instance) = observerTable.data() + 2;
    std::fprintf(stderr, "[mta-net-observer] installed forwarding observer (module unchanged)\n");
    return instance;
}
extern "C" void* dlsym(void* handle, const char* name) {
    using Lookup = void* (*)(void*, const char*);
    static Lookup lookup = reinterpret_cast<Lookup>(dlvsym(RTLD_NEXT, "dlsym", "GLIBC_2.34"));
    if (!lookup) lookup = reinterpret_cast<Lookup>(dlvsym(RTLD_NEXT, "dlsym", "GLIBC_2.17"));
    if (!lookup) return nullptr;
    void* result = lookup(handle, name);
    if (result && std::strcmp(name, "InitNetServerInterface") == 0) {
        originalInit = reinterpret_cast<Initialize>(result);
        return reinterpret_cast<void*>(observeInit);
    }
    return result;
}
