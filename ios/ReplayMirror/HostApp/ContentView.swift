import ReplayKit
import SwiftUI

struct ContentView: View {
    @State private var senderURL = MirrorSettings.loadSenderURLString()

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
}

struct BroadcastPickerView: UIViewRepresentable {
    func makeUIView(context: Context) -> RPSystemBroadcastPickerView {
        let picker = RPSystemBroadcastPickerView(frame: .zero)
        picker.preferredExtension = "com.pui-core.mirrorphone.broadcast"
        picker.showsMicrophoneButton = false

        for subview in picker.subviews {
            if let button = subview as? UIButton {
                button.setTitle("Start Broadcast", for: .normal)
                button.setTitleColor(.white, for: .normal)
                button.backgroundColor = .systemTeal
                button.layer.cornerRadius = 8
            }
        }

        return picker
    }

    func updateUIView(_ uiView: RPSystemBroadcastPickerView, context: Context) {}
}

#Preview {
    ContentView()
}
