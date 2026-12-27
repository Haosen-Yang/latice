import Foundation
import Network

/// The listener and all connection state are confined to the main queue.
/// Only immutable requests and responses cross to the file queue.
final class ReaderServer {
    // App Playgrounds may place copied resources inside a nested Swift package bundle.
    static let resources: Bundle = {
        let app = Bundle.main
        if app.url(forResource: "www", withExtension: nil) != nil { return app }
        for url in app.urls(forResourcesWithExtension: "bundle", subdirectory: nil) ?? [] {
            if let bundle = Bundle(url: url as URL), bundle.url(forResource: "www", withExtension: nil) != nil {
                return bundle
            }
        }
        return app
    }()
    private static let address = IPv4Address.loopback
    private static let port: NWEndpoint.Port = 41739
    private let files = DispatchQueue(label: "latice.bundle-files", qos: .userInitiated)
    private var listener: NWListener?
    private var ready = false
    private var pending: [(Result<URL, Error>) -> Void] = []
    private var clients: [ObjectIdentifier: NWConnection] = [:]

    /// Call on the main queue at launch and when returning to the foreground.
    /// Never change port on failure. The origin owns the existing IndexedDB library.
    func start(_ completion: @escaping (Result<URL, Error>) -> Void) {
        dispatchPrecondition(condition: .onQueue(.main))
        if ready {
            completion(.success(ReaderResource.home))
            return
        }
        pending.append(completion)
        guard listener == nil else { return }
        guard let root = Self.resources.resourceURL?.appendingPathComponent("www", isDirectory: true),
              FileManager.default.isReadableFile(atPath: root.appendingPathComponent("index.html").path) else {
            finish(.failure(CocoaError(.fileReadNoSuchFile)))
            return
        }
        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(Self.address), port: Self.port)
        parameters.requiredInterfaceType = .loopback
        do {
            let server = try NWListener(using: parameters, on: Self.port)
            listener = server
            server.newConnectionHandler = { [weak self, weak server] client in
                guard let self, let server, self.listener === server,
                      self.clients.count < 32,
                      case let .hostPort(.ipv4(peer), _) = client.endpoint,
                      peer.rawValue == Self.address.rawValue else {
                    client.cancel()
                    return
                }
                self.accept(client, root: root)
            }
            server.stateUpdateHandler = { [weak self, weak server] state in
                guard let self, let server, self.listener === server else { return }
                switch state {
                case .ready:
                    guard server.port == Self.port else {
                        self.shutdown(URLError(.cannotConnectToHost))
                        return
                    }
                    self.ready = true
                    self.finish(.success(ReaderResource.home))
                case .waiting(let error), .failed(let error):
                    self.shutdown(error)
                case .cancelled:
                    self.shutdown(URLError(.cancelled))
                default:
                    break
                }
            }
            server.start(queue: .main)
            DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self, weak server] in
                guard let self, let server, self.listener === server, !self.ready else { return }
                self.shutdown(URLError(.timedOut))
            }
        } catch {
            finish(.failure(error))
        }
    }

    /// Stop on entering the background, not on brief interruptions such as the file picker.
    func stop() {
        dispatchPrecondition(condition: .onQueue(.main))
        shutdown(URLError(.cancelled))
    }

    private func finish(_ result: Result<URL, Error>) {
        let callbacks = pending
        pending.removeAll()
        for callback in callbacks { callback(result) }
    }

    private func shutdown(_ error: Error) {
        listener?.cancel()
        listener = nil
        ready = false
        for client in clients.values { client.cancel() }
        clients.removeAll()
        finish(.failure(error))
    }

    private func accept(_ client: NWConnection, root: URL) {
        clients[ObjectIdentifier(client)] = client
        client.start(queue: .main)
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self, weak client] in
            if let client { self?.close(client) }
        }
        receive(client, root: root, buffer: Data())
    }

    private func close(_ client: NWConnection) {
        clients.removeValue(forKey: ObjectIdentifier(client))?.cancel()
    }

    // One request per TCP connection. Bound both fragmented headers and idle clients.
    private func receive(_ client: NWConnection, root: URL, buffer: Data) {
        let limit = 16 * 1024
        client.receive(minimumIncompleteLength: 1, maximumLength: limit - buffer.count) {
            [weak self, weak client] chunk, _, complete, error in
            guard let self, let client, self.clients[ObjectIdentifier(client)] != nil else { return }
            guard error == nil, let chunk, !chunk.isEmpty else {
                self.close(client)
                return
            }
            let data = buffer + chunk
            guard let end = data.range(of: Data("\r\n\r\n".utf8)) else {
                if complete || data.count >= limit {
                    self.close(client)
                } else {
                    self.receive(client, root: root, buffer: data)
                }
                return
            }
            let request = data.prefix(upTo: end.lowerBound)
            self.files.async {
                let response = ReaderResource.reply(to: request, root: root)
                DispatchQueue.main.async { [weak self, weak client] in
                    guard let self, let client, self.clients[ObjectIdentifier(client)] != nil else { return }
                    client.send(content: response, contentContext: .finalMessage, isComplete: true,
                                completion: .contentProcessed { [weak self, weak client] _ in
                        if let client { self?.close(client) }
                    })
                }
            }
        }
    }
}

/// Pure file lookup. No user documents, local paths, proxying or writes.
private enum ReaderResource {
    static let host = "127.0.0.1:41739"
    static let origin = "http://" + host
    static let home = URL(string: origin + "/")!

    static func reply(to request: Data, root: URL) -> Data {
        let lines = String(decoding: request, as: UTF8.self).components(separatedBy: "\r\n")
        let line = lines[0].split(separator: " ", omittingEmptySubsequences: false)
        guard line.count == 3, line[2] == "HTTP/1.1" || line[2] == "HTTP/1.0" else {
            return response("400 Bad Request")
        }
        guard line[0] == "GET" || line[0] == "HEAD" else {
            return response("405 Method Not Allowed")
        }
        var hasHost = false
        for header in lines.dropFirst() {
            guard let separator = header.firstIndex(of: ":") else { return response("400 Bad Request") }
            let key = header[..<separator].lowercased()
            let value = header[header.index(after: separator)...].trimmingCharacters(in: .whitespaces)
            switch key {
            case "host":
                guard !hasHost, value == host else { return response("403 Forbidden") }
                hasHost = true
            case "origin":
                guard value == origin else { return response("403 Forbidden") }
            case "sec-fetch-site":
                guard value == "same-origin" || value == "none" else { return response("403 Forbidden") }
            case "transfer-encoding":
                return response("400 Bad Request")
            case "content-length":
                guard value == "0" else { return response("400 Bad Request") }
            default:
                break
            }
        }
        guard hasHost, line[1].hasPrefix("/"),
              let path = line[1].prefix(while: { $0 != "?" }).removingPercentEncoding,
              !path.contains("\\"), !path.contains("\0") else { return response("400 Bad Request") }

        let head = line[0] == "HEAD"
        if path == "/api/network" {
            let json = Data(#"{"localOnly":true,"urls":[]}"#.utf8)
            return response("200 OK", type: "application/json", body: json, head: head)
        }
        let relative = path == "/" ? "index.html" : String(path.dropFirst())
        let parts = relative.split(separator: "/", omittingEmptySubsequences: false)
        guard parts.first?.lowercased() != "api",
              parts.allSatisfy({ !$0.isEmpty && !$0.hasPrefix(".") }) else {
            return response("404 Not Found")
        }
        let base = root.resolvingSymlinksInPath()
        let file = base.appendingPathComponent(relative).resolvingSymlinksInPath()
        guard file.path.hasPrefix(base.path + "/"),
              let body = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            return response("404 Not Found")
        }
        return response("200 OK", type: mediaType(file.pathExtension.lowercased()), body: body, head: head)
    }

    private static func response(_ status: String, type: String = "text/plain", body: Data = Data(),
                                 head: Bool = false) -> Data {
        var headers = [
            "HTTP/1.1 \(status)", "Content-Type: \(type)", "Content-Length: \(body.count)",
            "Connection: close", "Cache-Control: no-store", "X-Content-Type-Options: nosniff",
            "Cross-Origin-Resource-Policy: same-origin", "X-Frame-Options: DENY", "Referrer-Policy: no-referrer"
        ]
        if status == "405 Method Not Allowed" { headers.append("Allow: GET, HEAD") }
        var data = Data((headers.joined(separator: "\r\n") + "\r\n\r\n").utf8)
        if !head { data.append(body) }
        return data
    }

    private static func mediaType(_ ext: String) -> String {
        switch ext {
        case "html": return "text/html; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "json", "map": return "application/json"
        case "webmanifest": return "application/manifest+json"
        case "wasm": return "application/wasm"
        case "txt", "md": return "text/plain; charset=utf-8"
        case "pdf": return "application/pdf"
        case "epub": return "application/epub+zip"
        case "woff", "woff2", "ttf", "otf": return "font/" + ext
        case "jpg", "jpeg": return "image/jpeg"
        case "svg": return "image/svg+xml"
        case "png", "gif", "webp", "avif": return "image/" + ext
        case "ico": return "image/x-icon"
        default: return "application/octet-stream"
        }
    }
}
