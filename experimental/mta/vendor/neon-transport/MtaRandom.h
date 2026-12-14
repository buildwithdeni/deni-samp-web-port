#pragma once
#include <cerrno>
#include <cstdint>
#include <span>
#if !defined(__APPLE__) && !defined(__EMSCRIPTEN__)
#include <sys/syscall.h>
#endif
#if defined(__EMSCRIPTEN__)
#include <emscripten.h>
EM_JS(int, websa_mta_secure_random, (unsigned char* destination, int length), {
    if (!globalThis.crypto || !globalThis.crypto.getRandomValues || length < 0 || length > 65536) return 0;
    globalThis.crypto.getRandomValues(HEAPU8.subarray(destination, destination + length));
    return 1;
});
#endif
#include <unistd.h>
#if defined(__APPLE__)
#include <stdlib.h>
#endif
namespace WorldRPG::Net::Mta {
// The syscall is available on Android's supported kernels without requiring
// the getrandom libc symbol introduced after this APK's minimum SDK.
inline bool RandomBytes(std::span<std::uint8_t> bytes) {
#if defined(__EMSCRIPTEN__)
    return websa_mta_secure_random(bytes.data(), bytes.size()) == 1;
#elif defined(__APPLE__)
    // macOS host probe: arc4random_buf uses the OS CSPRNG.
    ::arc4random_buf(bytes.data(), bytes.size());
    return true;
#else
    std::size_t offset = 0;
    while (offset < bytes.size()) {
        const auto count = ::syscall(SYS_getrandom,bytes.data()+offset,bytes.size()-offset,0);
        if (count < 0 && errno == EINTR) continue;
        if (count <= 0) return false;
        offset += count;
    }
    return true;
#endif
}
} // namespace WorldRPG::Net::Mta
