import Foundation
import ReplayKit
import SwiftUI
import UIKit

struct ContentView: View {
    @State private var senderURL = MirrorSettings.loadSenderURLString()
    @State private var discoveryStatus = "Start mirrorPhone on Windows, then search this LAN."
    @State private var isDiscovering = false

    var body: some View {
        NavigationStack {
            Form {
                Section("LAN receiver") {
                    Button(isDiscovering ? "Searching LAN..." : "Find Receiver on LAN") {
                        Task {
                            await discoverReceiver()
                        }
                    }
                    .disabled(isDiscovering)

                    Text(discoveryStatus)
                        .font(.footnote)
                        .foregroundStyle(.secondary)

                    LabeledContent("Saved sender", value: senderURL)
                        .font(.footnote)
                }

                Section("Manual fallback") {
                    TextField("ws://<pc-ip>:8787/ws/sender", text: $senderURL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)

                    Button("Save Manual URL") {
                        MirrorSettings.saveSenderURL(senderURL)
                        discoveryStatus = "Manual sender URL saved."
                    }
                }

                Section("Broadcast") {
                    BroadcastPickerView()
                        .frame(height: 48)

                    Text("Start the receiver in mirrorPhone first. This app saves the LAN receiver URL before broadcast.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            .navigationTitle("ReplayMirror")
        }
        .task {
            await discoverReceiver()
        }
        .onDisappear {
            MirrorSettings.saveSenderURL(senderURL)
        }
    }

    @MainActor
    private func discoverReceiver() async {
        guard !isDiscovering else {
            return
        }

        isDiscovering = true
        discoveryStatus = "Searching for mirrorPhone on this LAN..."
        defer {
            isDiscovering = false
        }

        if let receiver = await LanReceiverDiscovery.discover() {
            senderURL = receiver.senderURL.absoluteString
            MirrorSettings.saveSenderURL(senderURL)
            discoveryStatus = "Receiver found: \(receiver.name) (\(receiver.host))"
            return
        }

        if await LanReceiverDiscovery.checkSenderURL(senderURL) {
            MirrorSettings.saveSenderURL(senderURL)
            discoveryStatus = "Saved receiver is reachable."
            return
        }

        discoveryStatus = "No receiver found. Check Windows firewall and that both devices are on the same Wi-Fi/LAN."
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
