// SPDX-License-Identifier: AGPL-3.0-only
// Browser socket adapter for the AGPL transport. The host owns one validated
// WebSocket-to-UDP session; the codec retains its own reliability semantics.
#include "MtaUdpSocket.h"
#include <emscripten.h>
#include <array>

EM_JS(int, mta_socket_ready, (), {
    return Module.mtaSocket && Module.mtaSocket.ws && Module.mtaSocket.ws.readyState === 1 ? 1 : 0;
});
EM_JS(int, mta_socket_send, (const unsigned char* data, int length), {
    const socket = Module.mtaSocket;
    if (!socket || socket.ws.readyState !== 1 || socket.ws.bufferedAmount > 2097152) return 0;
    socket.ws.send(HEAPU8.slice(data, data + length));
    return 1;
});
EM_JS(int, mta_socket_receive, (unsigned char* data, int capacity), {
    const socket = Module.mtaSocket;
    if (!socket || socket.ws.readyState > 1) return -1;
    const packet = socket.queue.shift();
    if (!packet) return 0;
    if (packet.length > capacity) return -1;
    HEAPU8.set(packet, data);
    return packet.length;
});
EM_JS(void, mta_socket_close, (), { if (Module.mtaSocket && Module.mtaSocket.ws) Module.mtaSocket.ws.close(); });

namespace WorldRPG::Net::Mta {
UdpSocket::~UdpSocket() { Close(); }
bool UdpSocket::Connect(const std::string& host, std::uint16_t port) {
    if (host != "127.0.0.1" || port != 22003 || !mta_socket_ready()) {
        error_ = "Expected ready loopback-only MTA test relay";
        return false;
    }
    fd_ = 1;
    return true;
}
std::string UdpSocket::Endpoint() const { return fd_ == 1 ? "127.0.0.1:22003" : ""; }
bool UdpSocket::Send(std::span<const std::uint8_t> bytes) {
    if (fd_ != 1 || bytes.empty() || bytes.size() > 65507 || !mta_socket_send(bytes.data(), bytes.size())) {
        error_ = "Browser datagram send failed";
        return false;
    }
    return true;
}
int UdpSocket::Receive(std::vector<std::uint8_t>& bytes, int timeoutMs) {
    bytes.clear();
    if (fd_ != 1 || timeoutMs != 0) { error_ = "Browser socket only supports nonblocking polls"; return -1; }
    std::array<std::uint8_t, 65536> buffer{};
    const int count = mta_socket_receive(buffer.data(), buffer.size());
    if (count < 0) { error_ = "Browser datagram relay closed"; return -1; }
    if (count == 0) return 0;
    bytes.assign(buffer.begin(), buffer.begin() + count);
    return 1;
}
void UdpSocket::Close() { if (fd_ == 1) mta_socket_close(); fd_ = -1; }
}
