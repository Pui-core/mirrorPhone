import CoreMedia
import ReplayKit

final class SampleHandler: RPBroadcastSampleHandler {
    private let client = BroadcastWebRTCClient()

    override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        guard let signalingURL = MirrorSettings.loadSenderURL() else {
            finishBroadcastWithError(NSError(
                domain: "mirrorPhone.ReplayMirror",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "Invalid WebRTC sender URL."]
            ))
            return
        }

        client.start(signalingURL: signalingURL)
    }

    override func broadcastPaused() {
        client.setPaused(true)
    }

    override func broadcastResumed() {
        client.setPaused(false)
    }

    override func broadcastFinished() {
        client.stop()
    }

    override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType) {
        switch sampleBufferType {
        case .video:
            client.sendVideo(sampleBuffer)
        case .audioApp, .audioMic:
            break
        @unknown default:
            break
        }
    }
}
