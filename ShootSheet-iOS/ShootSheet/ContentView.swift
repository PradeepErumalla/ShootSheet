import SwiftUI
import UIKit
import WebKit

struct SharedFile: Identifiable {
    let id = UUID()
    let url: URL
}

struct ContentView: View {
    @State private var sharedFile: SharedFile?

    var body: some View {
        ShootSheetWebView { url in
            sharedFile = SharedFile(url: url)
        }
        .ignoresSafeArea()
        .sheet(item: $sharedFile) { file in
            ActivityShareSheet(fileURL: file.url)
        }
    }
}

struct ShootSheetWebView: UIViewRepresentable {
    let onFileReady: (URL) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onFileReady: onFileReady)
    }

    func makeUIView(context: Context) -> WKWebView {
        let contentController = WKUserContentController()
        contentController.add(context.coordinator, name: "fileSave")

        let configuration = WKWebViewConfiguration()
        configuration.userContentController = contentController

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground

        if let pageURL = Bundle.main.url(forResource: "ShootSheet", withExtension: "html") {
            webView.loadFileURL(pageURL, allowingReadAccessTo: pageURL.deletingLastPathComponent())
        }

        return webView
    }

    static func dismantleUIView(_ webView: WKWebView, coordinator: Coordinator) {
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "fileSave")
    }

    final class Coordinator: NSObject, WKScriptMessageHandler {
        private let onFileReady: (URL) -> Void

        init(onFileReady: @escaping (URL) -> Void) {
            self.onFileReady = onFileReady
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.name == "fileSave",
                  message.frameInfo.isMainFrame,
                  let body = message.body as? [String: String],
                  let filename = body["filename"],
                  let encodedData = body["data"],
                  let data = Data(base64Encoded: encodedData) else {
                print("ShootSheet received an invalid file export request.")
                return
            }

            let safeFilename = URL(fileURLWithPath: filename).lastPathComponent
            guard !safeFilename.isEmpty else {
                print("ShootSheet received an empty export filename.")
                return
            }

            let fileURL = FileManager.default.temporaryDirectory.appendingPathComponent(safeFilename)
            do {
                try data.write(to: fileURL, options: .atomic)
                DispatchQueue.main.async {
                    self.onFileReady(fileURL)
                }
            } catch {
                print("ShootSheet could not prepare the exported file: \(error)")
            }
        }
    }
}

struct ActivityShareSheet: UIViewControllerRepresentable {
    let fileURL: URL

    func makeUIViewController(context: Context) -> UIActivityViewController {
        let controller = UIActivityViewController(activityItems: [fileURL], applicationActivities: nil)
        controller.completionWithItemsHandler = { _, _, _, _ in
            try? FileManager.default.removeItem(at: fileURL)
        }
        return controller
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
