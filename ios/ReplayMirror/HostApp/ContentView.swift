import Foundation
import ReplayKit
import SwiftUI
import UIKit

struct ContentView: View {
    @State private var senderURL = MirrorSettings.loadSenderURLString()
    @State private var receiverStatus = "Not checked"
    @State private var checkingReceiver = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Windows receiver") {
                    TextField("ws://<pc-ip>:8787/ws/sender", text: $senderURL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)

                    Button("Save URL") {
                        MirrorSettings.saveSenderURL(senderURL)
                    }

                    Button(checkingReceiver ? "Testing Receiver..." : "Test Receiver") {
                        Task {
                            await testReceiver()
                        }
                    }
                    .disabled(checkingReceiver)

                    Text(receiverStatus)
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }

                Section("Broadcast") {
                    BroadcastPickerView()
                        .frame(height: 48)

                    Text("Start the receiver in mirrorPhone first, then start this broadcast.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            .navigationTitle("ReplayMirror")
        }
        .onDisappear {
            MirrorSettings.saveSenderURL(senderURL)
        }
    }

    @MainActor
    private func testReceiver() async {
        MirrorSettings.saveSenderURL(senderURL)

        guard let healthURL = Self.healthURL(from: senderURL) else {
            receiverStatus = "Invalid sender URL."
            return
        }

        checkingReceiver = true
        defer {
            checkingReceiver = false
        }

        do {
            var request = URLRequest(url: healthURL)
            request.timeoutInterval = 4
            let (_, response) = try await URLSession.shared.data(for: request)

            if let httpResponse = response as? HTTPURLResponse, httpResponse.statusCode == 200 {
                receiverStatus = "Receiver reachable."
            } else {
                receiverStatus = "Receiver responded, but not OK."
            }
        } catch {
            receiverStatus = "Receiver unreachable: \(error.localizedDescription)"
        }
    }

    private static func healthURL(from senderURL: String) -> URL? {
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
}

struct BroadcastPickerView: UIViewRepresentable {
    func makeUIView(context: Context) -> BroadcastPickerContainerView {
        BroadcastPickerContainerView()
    }

    func updateUIView(_ uiView: BroadcastPickerContainerView, context: Context) {}
}

final class BroadcastPickerContainerView: UIView {
    private let picker = RPSystemBroadcastPickerView(frame: .zero)

    override init(frame: CGRect) {
        super.init(frame: frame)
        setup()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        setup()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        picker.frame = bounds
        stylePickerButton()
    }

    private func setup() {
        backgroundColor = .clear
        picker.showsMicrophoneButton = false
        picker.preferredExtension = nil
        picker.translatesAutoresizingMaskIntoConstraints = false
        addSubview(picker)

        NSLayoutConstraint.activate([
            picker.leadingAnchor.constraint(equalTo: leadingAnchor),
            picker.trailingAnchor.constraint(equalTo: trailingAnchor),
            picker.topAnchor.constraint(equalTo: topAnchor),
            picker.bottomAnchor.constraint(equalTo: bottomAnchor),
        ])

        stylePickerButton()
    }

    private func stylePickerButton() {
        for subview in picker.subviews {
            guard let button = subview as? UIButton else {
                continue
            }

            button.frame = picker.bounds
            button.setImage(nil, for: .normal)
            button.setTitle("Open Broadcast List", for: .normal)
            button.setTitleColor(.white, for: .normal)
            button.titleLabel?.font = .systemFont(ofSize: 16, weight: .semibold)
            button.contentHorizontalAlignment = .center
            button.backgroundColor = .systemTeal
            button.layer.cornerRadius = 8
            button.accessibilityLabel = "Open Broadcast List"
        }
    }
}

#Preview {
    ContentView()
}
