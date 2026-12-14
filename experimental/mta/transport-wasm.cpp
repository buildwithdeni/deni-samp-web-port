// SPDX-License-Identifier: AGPL-3.0-only
#include "MtaClientTransport.h"
#include <array>
#include <memory>
#include <emscripten.h>

static std::unique_ptr<WorldRPG::Net::Mta::ClientTransport> transport;
static std::array<unsigned char, 1024 * 1024> packet{};
static std::size_t packetBits = 0;

extern "C" {
EMSCRIPTEN_KEEPALIVE int mta_connect() {
    if (transport) return 0;
    transport = std::make_unique<WorldRPG::Net::Mta::ClientTransport>();
    return transport->startup(1, 1) && transport->connect("127.0.0.1", 22003);
}
EMSCRIPTEN_KEEPALIVE int mta_poll() {
    return transport ? transport->receive(packet.data(), packet.size(), &packetBits) : 0;
}
EMSCRIPTEN_KEEPALIVE const unsigned char* mta_packet_data() { return packet.data(); }
EMSCRIPTEN_KEEPALIVE int mta_packet_bits() { return packetBits; }
EMSCRIPTEN_KEEPALIVE int mta_connected() { return transport && transport->isConnected(); }
EMSCRIPTEN_KEEPALIVE int mta_pending() { return transport ? transport->frameCounters().messagesInResendBuffer : 0; }
EMSCRIPTEN_KEEPALIVE const char* mta_error() { return transport ? transport->lastError() : "No transport"; }
EMSCRIPTEN_KEEPALIVE int mta_send(const unsigned char* data, int length, int priority, int reliability, int channel, int bits) {
    return transport && transport->send(data, length, priority, reliability, channel, bits);
}
EMSCRIPTEN_KEEPALIVE void mta_close() { if (transport) transport->shutdown(); transport.reset(); }
}
