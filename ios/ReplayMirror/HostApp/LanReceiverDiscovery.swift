import Darwin
import Foundation

struct LanReceiver: Equatable {
    let host: String
    let name: String

    var healthURL: URL {
        URL(string: "http://\(host):\(LanReceiverDiscovery.port)/health")!
    }

    var senderURL: URL {
        URL(string: "ws://\(host):\(LanReceiverDiscovery.port)/ws/sender")!
    }
}

private struct ReceiverHealth: Decodable {
    let receiverName: String?
    let receiverProfile: ReceiverProfile?
}

private struct ReceiverProfile: Decodable {
    let name: String?
    let kind: String?
    let transport: String?
}

enum LanReceiverDiscovery {
    static let port = 8787

    static func discover(timeout: TimeInterval = 0.55) async -> LanReceiver? {
        let hosts = candidateHosts()

        for batch in hosts.chunked(into: 32) {
            if let receiver = await scan(batch, timeout: timeout) {
                return receiver
            }
        }

        return nil
    }

    static func candidateHosts() -> [String] {
        let addresses = localIPv4Addresses().filter { !$0.hasPrefix("127.") }
        var seen = Set<String>()
        var hosts: [String] = []

        for address in addresses {
            for host in hostsToScan(near: address) where seen.insert(host).inserted {
                hosts.append(host)
            }
        }

        return hosts
    }

    static func localIPv4Addresses() -> [String] {
        var interfacePointer: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&interfacePointer) == 0, let firstInterface = interfacePointer else {
            return []
        }
        defer {
            freeifaddrs(interfacePointer)
        }

        var addresses: [(name: String, address: String)] = []

        for pointer in sequence(first: firstInterface, next: { $0.pointee.ifa_next }) {
            let interface = pointer.pointee
            let flags = Int32(interface.ifa_flags)
            guard (flags & IFF_UP) != 0, (flags & IFF_LOOPBACK) == 0 else {
                continue
            }

            guard let addressPointer = interface.ifa_addr,
                  addressPointer.pointee.sa_family == UInt8(AF_INET) else {
                continue
            }

            var hostname = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            let result = getnameinfo(
                addressPointer,
                socklen_t(addressPointer.pointee.sa_len),
                &hostname,
                socklen_t(hostname.count),
                nil,
                0,
                NI_NUMERICHOST
            )

            guard result == 0 else {
                continue
            }

            let name = String(cString: interface.ifa_name)
            let address = String(cString: hostname)
            addresses.append((name: name, address: address))
        }

        return addresses
            .sorted { lhs, rhs in
                if lhs.name == "en0", rhs.name != "en0" {
                    return true
                }
                if lhs.name != "en0", rhs.name == "en0" {
                    return false
                }
                return lhs.name < rhs.name
            }
            .map(\.address)
    }

    static func hostsToScan(near address: String) -> [String] {
        let octets = address.split(separator: ".").compactMap { Int($0) }
        guard octets.count == 4 else {
            return []
        }

        let prefix = "\(octets[0]).\(octets[1]).\(octets[2])"
        let ownHost = octets[3]
        let priorityHosts = [
            1,
            2,
            3,
            10,
            11,
            20,
            100,
            101,
            200,
            254,
            ownHost - 2,
            ownHost - 1,
            ownHost + 1,
            ownHost + 2,
        ]

        var ordered = priorityHosts.filter { (1...254).contains($0) && $0 != ownHost }
        ordered.append(contentsOf: (1...254).filter { $0 != ownHost })

        var seen = Set<Int>()
        return ordered
            .filter { seen.insert($0).inserted }
            .map { "\(prefix).\($0)" }
    }

    static func healthURL(from senderURL: String) -> URL? {
        let trimmedURL = senderURL.trimmingCharacters(in: .whitespacesAndNewlines)
        guard var components = URLComponents(string: trimmedURL) else {
            return nil
        }

        switch components.scheme?.lowercased() {
        case "ws":
            components.scheme = "http"
        case "wss":
            components.scheme = "https"
        default:
            return nil
        }

        components.path = "/health"
        components.query = nil
        components.fragment = nil
        return components.url
    }

    static func checkSenderURL(_ senderURL: String, timeout: TimeInterval = 2) async -> Bool {
        guard let healthURL = healthURL(from: senderURL) else {
            return false
        }

        return await fetchReceiver(healthURL: healthURL, host: healthURL.host ?? "", timeout: timeout) != nil
    }

    private static func scan(_ hosts: [String], timeout: TimeInterval) async -> LanReceiver? {
        await withTaskGroup(of: LanReceiver?.self) { group in
            for host in hosts {
                group.addTask {
                    await check(host: host, timeout: timeout)
                }
            }

            for await receiver in group {
                if let receiver {
                    group.cancelAll()
                    return receiver
                }
            }

            return nil
        }
    }

    private static func check(host: String, timeout: TimeInterval) async -> LanReceiver? {
        await fetchReceiver(
            healthURL: URL(string: "http://\(host):\(LanReceiverDiscovery.port)/health")!,
            host: host,
            timeout: timeout
        )
    }

    private static func fetchReceiver(healthURL: URL, host: String, timeout: TimeInterval) async -> LanReceiver? {
        var request = URLRequest(url: healthURL)
        request.timeoutInterval = timeout
        request.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData

        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else {
                return nil
            }

            if let health = try? JSONDecoder().decode(ReceiverHealth.self, from: data) {
                let profile = health.receiverProfile
                let isMirrorPhone =
                    profile?.kind == "mirrorphone-replaykit" ||
                    profile?.transport == "lan-webrtc" ||
                    health.receiverName != nil
                let name = profile?.name ?? health.receiverName ?? "mirrorPhone"

                if isMirrorPhone {
                    return LanReceiver(host: host, name: name)
                }
            }

            return LanReceiver(host: host, name: "mirrorPhone")
        } catch {
            return nil
        }
    }
}

private extension Array {
    func chunked(into size: Int) -> [[Element]] {
        guard size > 0 else {
            return [self]
        }

        return stride(from: 0, to: count, by: size).map { start in
            Array(self[start..<Swift.min(start + size, count)])
        }
    }
}
