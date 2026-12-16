import Foundation
import WebKit

/// A stable origin keeps data addressable even when iOS moves the installed app.
@MainActor
final class LocalWeb: NSObject, WKURLSchemeHandler, WKNavigationDelegate {
    static let home = URL(string: "moa://app/index.html")!
    private let root: URL
    private static let contentTypes = [
        "html": "text/html", "js": "text/javascript", "mjs": "text/javascript",
        "css": "text/css", "svg": "image/svg+xml", "png": "image/png",
        "woff2": "font/woff2", "woff": "font/woff", "webp": "image/webp",
        "json": "application/json", "ico": "image/x-icon",
    ]

    init(root: URL) {
        self.root = root.standardizedFileURL.resolvingSymlinksInPath()
    }

    func configure(_ config: WKWebViewConfiguration) async throws {
        config.setURLSchemeHandler(self, forURLScheme: "moa")
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        let rules = #"[{"trigger":{"url-filter":"^https?:"},"action":{"type":"block"}},{"trigger":{"url-filter":"^wss?:"},"action":{"type":"block"}},{"trigger":{"url-filter":"^ftp:"},"action":{"type":"block"}}]"#
        let blockList = try await WKContentRuleListStore.default().compileContentRuleList(
            forIdentifier: "moa-offline-v1", encodedContentRuleList: rules)
        guard let blockList else { throw URLError(.cannotLoadFromNetwork) }
        config.userContentController.add(blockList)
    }

    static func trustedPage(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.absoluteString.split(separator: "#").first == Substring(home.absoluteString)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard action.targetFrame?.isMainFrame == true, Self.trustedPage(action.request.url) else { return .cancel }
        return .allow
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.load(URLRequest(url: Self.home))
    }

    func resource(_ url: URL) throws -> (URL, String) {
        guard url.scheme == "moa", url.host == "app", url.user == nil, url.password == nil, url.port == nil,
              let relative = url.path(percentEncoded: true).removingPercentEncoding,
              !relative.contains("\u{0}"), !relative.contains("\\"),
              !relative.split(separator: "/").contains("..") else { throw URLError(.badURL) }
        let file = root.appendingPathComponent(relative).standardizedFileURL.resolvingSymlinksInPath()
        guard file.path.hasPrefix(root.path + "/"), let type = Self.contentTypes[file.pathExtension.lowercased()],
              type != "text/html" || Self.trustedPage(url) else { throw URLError(.noPermissionsToReadFile) }
        return (file, type)
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        do {
            guard let url = task.request.url, task.request.httpMethod == "GET" else { throw URLError(.badURL) }
            let (file, type) = try resource(url)
            var data = try Data(contentsOf: file, options: .mappedIfSafe)
            if type == "text/html" {
                // Place CSP before the first script or stylesheet, including on custom schemes.
                let policy = #"<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; script-src moa://app; style-src moa://app 'unsafe-inline'; font-src moa://app; img-src moa://app data:">"#
                var page = String(decoding: data, as: UTF8.self)
                guard let head = page.range(of: "<head>", options: .caseInsensitive) else {
                    throw URLError(.cannotDecodeContentData)
                }
                page.insert(contentsOf: policy, at: head.upperBound)
                data = Data(page.utf8)
            }
            task.didReceive(URLResponse(url: url, mimeType: type, expectedContentLength: data.count,
                                       textEncodingName: type.hasPrefix("text/") ? "utf-8" : nil))
            task.didReceive(data)
            task.didFinish()
        } catch {
            task.didFailWithError(error)
        }
    }

    // Tasks are serviced synchronously from the small, read-only app bundle.
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
