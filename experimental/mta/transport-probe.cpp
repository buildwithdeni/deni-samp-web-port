// Local standard-server experiment, not a claim of game admission.
// Transport implementation: AGPL-3.0-only, see vendor/neon-transport/LICENSE.
#include "MtaClientTransport.h"
#include <array>
#include <chrono>
#include <iostream>
#include <thread>

int main() {
    WorldRPG::Net::Mta::ClientTransport client;
    if (!client.startup(1, 1) || !client.connect("127.0.0.1", 22003)) {
        std::cerr << client.lastError() << '\n';
        return 1;
    }
    std::array<unsigned char, 65536> buffer{};
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(12);
    bool accepted = false;
    while (std::chrono::steady_clock::now() < deadline) {
        std::size_t bits = 0;
        const int count = client.receive(buffer.data(), buffer.size(), &bits);
        if (count) {
            std::cout << "packet id=" << unsigned(buffer[0]) << " bytes=" << count << " bits=" << bits << '\n';
            if (buffer[0] == 14) accepted = true;
            if (buffer[0] == 106 && count >= 5) {
                const unsigned length = buffer[3] | (buffer[4] << 8);
                if (length > unsigned(count - 5)) return 1;
                const std::string mod(reinterpret_cast<char*>(buffer.data() + 5), length);
                std::cout << "transportAccepted=" << accepted << " mod=" << mod
                          << " bitstream=" << unsigned(buffer[1] | (buffer[2] << 8))
                          << " gameAdmission=false\n";
                client.shutdown();
                return accepted && mod == "deathmatch" ? 0 : 1;
            }
            if (buffer[0] == 15 || buffer[0] == 20 || buffer[0] == 19) break;
        }
        std::this_thread::sleep_for(std::chrono::milliseconds(5));
    }
    std::cerr << "Transport not verified: " << client.lastError() << '\n';
    return 1;
}
