import FoundationModels
import UIKit
import WebKit

@main
final class Moa: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: nil, sessionRole: session.role)
        config.delegateClass = MoaScene.self
        return config
    }
}

final class MoaScene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = MoaController()
        window.makeKeyAndVisible()
        self.window = window
    }
}

final class MoaController: UIViewController {
    private let host = LocalWeb(root: Bundle.main.bundleURL.appendingPathComponent("phone"))

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        Task { [weak self] in
            guard let self else { return }
            do {
                let config = WKWebViewConfiguration()
                config.websiteDataStore = .default()
                try await host.configure(config)
                let scripts = config.userContentController
                scripts.add(ExportHandler(controller: self), name: "moaExport")
                if #available(iOS 26.0, *), SystemLanguageModel.default.isAvailable {
                    scripts.addScriptMessageHandler(OnDeviceAI(), contentWorld: .page, name: "moaAi")
                }
                let web = WKWebView(frame: .zero, configuration: config)
                web.navigationDelegate = host
                web.scrollView.contentInsetAdjustmentBehavior = .never
                web.translatesAutoresizingMaskIntoConstraints = false
                view.addSubview(web)
                let safe = view.safeAreaLayoutGuide
                NSLayoutConstraint.activate([
                    web.topAnchor.constraint(equalTo: safe.topAnchor),
                    web.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
                    web.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
                    web.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
                ])
                web.load(URLRequest(url: LocalWeb.home))
            } catch {
                let label = UILabel()
                label.text = "모아를 열 수 없어요. 앱을 다시 시작해 주세요."
                label.numberOfLines = 0
                label.textAlignment = .center
                label.frame = view.bounds.insetBy(dx: 20, dy: 0)
                label.autoresizingMask = [.flexibleWidth, .flexibleHeight]
                view.addSubview(label)
            }
        }
    }
}

@MainActor
private final class ExportHandler: NSObject, WKScriptMessageHandler, UIDocumentPickerDelegate {
    private weak var controller: UIViewController?
    private var pending: URL?

    init(controller: UIViewController) {
        self.controller = controller
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, LocalWeb.trustedPage(message.frameInfo.request.url),
              let json = message.body as? String,
              let presenter = self.controller, presenter.presentedViewController == nil else { return }
        cleanup()
        do {
            let data = Data(json.utf8)
            _ = try JSONSerialization.jsonObject(with: data)
            let file = FileManager.default.temporaryDirectory
                .appendingPathComponent("moa-\(UUID().uuidString).json")
            try data.write(to: file, options: [.atomic, .completeFileProtection])
            pending = file
            let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
            picker.delegate = self
            presenter.present(picker, animated: true)
        } catch {
            let alert = UIAlertController(title: "내보내지 못했어요", message: "저장 공간을 확인해 주세요.", preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "확인", style: .default))
            presenter.present(alert, animated: true)
        }
    }

    private func cleanup() {
        guard let pending else { return }
        try? FileManager.default.removeItem(at: pending)
        self.pending = nil
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { cleanup() }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { cleanup() }
}

@available(iOS 26.0, *)
@MainActor
private final class OnDeviceAI: NSObject, WKScriptMessageHandlerWithReply {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        guard message.frameInfo.isMainFrame, LocalWeb.trustedPage(message.frameInfo.request.url),
              let prompt = message.body as? String, !prompt.isEmpty, SystemLanguageModel.default.isAvailable
        else { return (nil, "지금은 이 기기의 AI를 사용할 수 없어요.") }
        do {
            // One session per request so unrelated history never carries over.
            let session = LanguageModelSession(model: SystemLanguageModel.default,
                instructions: "한국어로 간결하게 답하세요. 실시간 조회나 예약을 했다고 주장하지 마세요.")
            let answer = try await session.respond(to: prompt)
            return (answer.content, nil)
        } catch {
            return (nil, "기기 AI가 답변하지 못했어요. 질문을 줄이거나 다시 시도해 주세요.")
        }
    }
}
