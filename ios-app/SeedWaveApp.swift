import SwiftUI
import WebKit
import AVFoundation

@main
struct SeedWaveApp: App {
    init() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [.allowBluetooth, .allowAirPlay])
        try? session.setActive(true)
    }

    var body: some Scene {
        WindowGroup {
            SeedWaveWebContainer()
                .ignoresSafeArea()
                .preferredColorScheme(.dark)
        }
    }
}

struct SeedWaveWebContainer: UIViewRepresentable {
    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(context.coordinator, name: "shareText")

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 9/255, green: 9/255, blue: 11/255, alpha: 1)
        webView.scrollView.bounces = false
        webView.allowsBackForwardNavigationGestures = true
        webView.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 SeedWaveiOSApp/2.4"

        let saved = UserDefaults.standard.string(forKey: "seedwave_server_url") ?? "http://100.104.180.73:3001"
        if let url = URL(string: saved) {
            webView.load(URLRequest(url: url))
        }
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    class Coordinator: NSObject, WKScriptMessageHandler {
        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            if message.name == "shareText", let text = message.body as? String {
                DispatchQueue.main.async {
                    let av = UIActivityViewController(activityItems: [text], applicationActivities: nil)
                    UIApplication.shared.connectedScenes
                        .compactMap { ($0 as? UIWindowScene)?.keyWindow?.rootViewController }
                        .first?
                        .present(av, animated: true)
                }
            }
        }
    }
}
