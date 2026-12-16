import AppKit
import WebKit

/// This receiver validates the message before iOS would open the file picker.
@MainActor
private final class ExportProbe: NSObject, WKScriptMessageHandler {
    var received = false

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        received = message.frameInfo.isMainFrame && LocalWeb.trustedPage(message.frameInfo.request.url)
            && message.body as? String == #"{"items":[]}"#
    }
}

/// Start a new WebKit host process for each step with a throwaway data store.
@main
@MainActor
enum WebProbe {
    static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.prohibited)
        Task {
            do {
                try await run()
                app.terminate(nil)
            } catch {
                print("WebKit test error", (error as NSError).userInfo)
                exit(1)
            }
        }
        app.run()
    }

    static func run() async throws {
        let mode = CommandLine.arguments[1]
        let id = UUID(uuidString: CommandLine.arguments[2])!
        if mode == "cleanup" {
            // Initialize WebKit’s run loop before invoking asynchronous store removal.
            let config = WKWebViewConfiguration()
            config.websiteDataStore = .nonPersistent()
            let bootstrap = WKWebView(frame: .zero, configuration: config)
            defer { withExtendedLifetime(bootstrap) {} }
            try await WKWebsiteDataStore.remove(forIdentifier: id)
            guard await !WKWebsiteDataStore.allDataStoreIdentifiers.contains(id) else { throw URLError(.cannotRemoveFile) }
            print("cleaned")
            return
        }

        let host = LocalWeb(root: URL(fileURLWithPath: CommandLine.arguments[3]))
        for invalid in ["moa://other/index.html", "file:///index.html", "moa://app/%2e%2e/secret.js",
                        "moa://other@app/index.html", "moa://app/x.html", "moa://app:443/index.html"] {
            precondition((try? host.resource(URL(string: invalid)!)) == nil, invalid)
        }
        let config = WKWebViewConfiguration()
        let export = ExportProbe()
        config.userContentController.add(export, name: "moaExport")
        config.websiteDataStore = WKWebsiteDataStore(forIdentifier: id)
        try await host.configure(config)
        let view = WKWebView(frame: NSRect(x: 0, y: 0, width: 390, height: 844), configuration: config)
        view.navigationDelegate = host
        view.load(URLRequest(url: LocalWeb.home))
        for _ in 0 ..< 100 {
            try await Task.sleep(for: .milliseconds(100))
            if view.url == LocalWeb.home && !view.isLoading { break }
        }
        let probe = #"""
        const waitUntil = async (read) => {
          for (let index = 0; index < 60; index++) {
            if (read()) return read();
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          throw Error('UI timeout ' + document.body.innerText.slice(0,250));
        };
        const uuid = crypto.randomUUID();
        if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(uuid))
          throw Error("No UUIDv4");
        const connected = await fetch("data:text/plain,local-probe").then(() => true, () => false);
        if (connected) throw Error("connect-src must be none");
        if (window.moaPhone.model !== '') throw Error("A test host without a native AI must use practice mode");
        const choice = await window.moaPhone.route('train');
        if (choice.provider !== 'talktalk' || choice.alternatives[0] !== 'adot')
          throw Error("Wrong DSH assignment");
        const sample = mode === 'write' ? '여행 계획' : '기차 찾기';
        const provider = mode === 'write' ? '이음큐브' : '톡톡박사';
        const button = await waitUntil(() => [...document.querySelectorAll('.samples button')]
          .find(el => el.textContent.trim() === sample));
        button.click();
        const send = await waitUntil(() => document.querySelector('button.send:enabled'));
        send.click();
        await waitUntil(() => document.querySelector('article .answer')?.innerText.includes('3명'));
        await waitUntil(() => document.querySelector('article .link')?.innerText.includes(provider));
        if (!window.moaPhone.exportVault('{"items":[]}')) throw Error("No export bridge");
        return [location.origin, provider, "3명"].join(" / ");
        """#
        let result = try await view.callAsyncJavaScript(probe, arguments: ["mode": mode], contentWorld: .page)
        guard let result = result as? String, export.received else { throw URLError(.badServerResponse) }
        print(mode, result)
    }
}
