import CoreMedia
import Foundation
import OSLog
import WebRTC

final class BroadcastWebRTCClient: NSObject {
    private static let targetWidth: Int32 = 720
    private static let targetHeight: Int32 = 1280
    private static let targetFPS: Int32 = 60
    private static let minBitrateBps = 4_000_000
    private static let maxBitrateBps = 12_000_000

    private let queue = DispatchQueue(label: "mirrorphone.replaykit.webrtc")
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()
    private let logger = Logger(subsystem: "com.pui-core.mirrorphone", category: "ReplayMirrorBroadcast")

    private var factory: RTCPeerConnectionFactory?
    private var peerConnection: RTCPeerConnection?
    private var videoSource: RTCVideoSource?
    private var capturer: RTCVideoCapturer?
    private var urlSession: URLSession?
    private var webSocket: URLSessionWebSocketTask?
    private var pendingRemoteCandidates: [RTCIceCandidate] = []
    private var remoteDescriptionSet = false
    private var offerStarted = false
    private var paused = false
    private var started = false
    private var sentVideoFrameCount = 0

    func start(signalingURL: URL) {
        queue.async {
            guard !self.started else {
                return
            }

            self.started = true
            self.logger.info("Starting WebRTC sender: \(signalingURL.absoluteString, privacy: .public)")
            RTCInitializeSSL()

            let encoderFactory = RTCDefaultVideoEncoderFactory()
            encoderFactory.preferredCodec = RTCVideoCodecInfo(name: kRTCVideoCodecH264Name)
            let decoderFactory = RTCDefaultVideoDecoderFactory()
            let factory = RTCPeerConnectionFactory(encoderFactory: encoderFactory, decoderFactory: decoderFactory)
            let videoSource = factory.videoSource()
            videoSource.adaptOutputFormat(toWidth: Self.targetWidth, height: Self.targetHeight, fps: Self.targetFPS)

            let capturer = RTCVideoCapturer(delegate: videoSource)
            let videoTrack = factory.videoTrack(with: videoSource, trackId: "screen0")
            let configuration = RTCConfiguration()
            configuration.sdpSemantics = .unifiedPlan
            configuration.iceServers = []

            guard let peerConnection = factory.peerConnection(
                with: configuration,
                constraints: RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil),
                delegate: self
            ) else {
                self.started = false
                return
            }

            if let sender = peerConnection.add(videoTrack, streamIds: ["mirrorphone"]) {
                self.configureVideoSender(sender)
            }

            self.factory = factory
            self.videoSource = videoSource
            self.capturer = capturer
            self.peerConnection = peerConnection
            self.pendingRemoteCandidates = []
            self.remoteDescriptionSet = false
            self.offerStarted = false
            self.sentVideoFrameCount = 0

            self.connectSignaling(url: signalingURL)
        }
    }

    func setPaused(_ paused: Bool) {
        queue.async {
            self.paused = paused
        }
    }

    func stop() {
        queue.async {
            self.webSocket?.cancel(with: .goingAway, reason: nil)
            self.webSocket = nil
            self.urlSession?.invalidateAndCancel()
            self.urlSession = nil
            self.peerConnection?.close()
            self.peerConnection = nil
            self.videoSource = nil
            self.capturer = nil
            self.factory = nil
            self.pendingRemoteCandidates = []
            self.remoteDescriptionSet = false
            self.offerStarted = false
            self.sentVideoFrameCount = 0
            self.started = false
            RTCCleanupSSL()
            self.logger.info("Stopped WebRTC sender")
        }
    }

    func sendVideo(_ sampleBuffer: CMSampleBuffer) {
        queue.async {
            guard
                !self.paused,
                let imageBuffer = CMSampleBufferGetImageBuffer(sampleBuffer),
                let videoSource = self.videoSource,
                let capturer = self.capturer
            else {
                return
            }

            let presentationTime = CMSampleBufferGetPresentationTimeStamp(sampleBuffer)
            let timestampNs = Int64(CMTimeGetSeconds(presentationTime) * Double(NSEC_PER_SEC))
            let rtcBuffer = RTCCVPixelBuffer(pixelBuffer: imageBuffer)
            let frame = RTCVideoFrame(buffer: rtcBuffer, rotation: ._0, timeStampNs: timestampNs)
            videoSource.capturer(capturer, didCapture: frame)

            if self.sentVideoFrameCount == 0 {
                self.logger.info("First ReplayKit video frame captured")
            }

            self.sentVideoFrameCount += 1
        }
    }

    private func connectSignaling(url: URL) {
        let session = URLSession(configuration: .default, delegate: self, delegateQueue: nil)
        let task = session.webSocketTask(with: url)
        urlSession = session
        webSocket = task
        task.resume()
        receiveLoop()

        queue.asyncAfter(deadline: .now() + 2.0) {
            guard self.webSocket === task else {
                return
            }

            self.createOfferIfNeeded()
        }
    }

    private func createOfferIfNeeded() {
        guard !offerStarted else {
            return
        }

        offerStarted = true
        createOffer()
    }

    private func createOffer() {
        let constraints = RTCMediaConstraints(
            mandatoryConstraints: [
                "OfferToReceiveAudio": "false",
                "OfferToReceiveVideo": "false",
            ],
            optionalConstraints: nil
        )

        peerConnection?.offer(for: constraints) { [weak self] sdp, error in
            guard let self, let sdp, error == nil else {
                self?.queue.async {
                    self?.offerStarted = false
                }
                return
            }

            self.peerConnection?.setLocalDescription(sdp) { [weak self] error in
                guard let self, error == nil else {
                    return
                }

                self.send(SignalMessage(type: "offer", sdp: sdp.sdp, candidate: nil))
                self.logger.info("Sent WebRTC offer")
            }
        }
    }

    private func receiveLoop() {
        webSocket?.receive { [weak self] result in
            guard let self else {
                return
            }

            switch result {
            case .success(let message):
                self.handleWebSocketMessage(message)
                self.receiveLoop()
            case .failure(let error):
                self.logger.error("WebSocket receive failed: \(error.localizedDescription, privacy: .public)")
                break
            }
        }
    }

    private func handleWebSocketMessage(_ message: URLSessionWebSocketTask.Message) {
        let data: Data?

        switch message {
        case .string(let text):
            data = text.data(using: .utf8)
        case .data(let binary):
            data = binary
        @unknown default:
            data = nil
        }

        guard let data, let signal = try? decoder.decode(SignalMessage.self, from: data) else {
            return
        }

        handleSignal(signal)
    }

    private func handleSignal(_ message: SignalMessage) {
        if message.type == "answer", let sdp = message.sdp {
            let answer = RTCSessionDescription(type: .answer, sdp: sdp)
            peerConnection?.setRemoteDescription(answer, completionHandler: { [weak self] error in
                self?.queue.async {
                    guard let self else {
                        return
                    }

                    if let error {
                        self.logger.error("Failed to set answer: \(error.localizedDescription, privacy: .public)")
                        return
                    }

                    self.remoteDescriptionSet = true
                    self.flushPendingRemoteCandidates()
                    self.logger.info("Received WebRTC answer")
                }
            })
        } else if message.type == "candidate", let candidate = message.candidate {
            let iceCandidate = RTCIceCandidate(
                sdp: candidate.candidate,
                sdpMLineIndex: candidate.sdpMLineIndex ?? 0,
                sdpMid: candidate.sdpMid
            )
            addRemoteCandidate(iceCandidate)
        }
    }

    private func addRemoteCandidate(_ candidate: RTCIceCandidate) {
        guard remoteDescriptionSet else {
            pendingRemoteCandidates.append(candidate)
            pendingRemoteCandidates = Array(pendingRemoteCandidates.suffix(64))
            return
        }

        peerConnection?.add(candidate)
    }

    private func flushPendingRemoteCandidates() {
        guard remoteDescriptionSet else {
            return
        }

        let candidates = pendingRemoteCandidates
        pendingRemoteCandidates = []

        for candidate in candidates {
            peerConnection?.add(candidate)
        }
    }

    private func send(_ message: SignalMessage) {
        guard
            let data = try? encoder.encode(message),
            let text = String(data: data, encoding: .utf8)
        else {
            return
        }

        webSocket?.send(.string(text)) { [weak self] error in
            if let error {
                self?.logger.error("WebSocket send failed: \(error.localizedDescription, privacy: .public)")
            }
        }
    }

    private func configureVideoSender(_ sender: RTCRtpSender) {
        let parameters = sender.parameters
        let encodings = parameters.encodings.isEmpty ? [RTCRtpEncodingParameters()] : parameters.encodings

        for encoding in encodings {
            encoding.isActive = true
            encoding.minBitrateBps = NSNumber(value: Self.minBitrateBps)
            encoding.maxBitrateBps = NSNumber(value: Self.maxBitrateBps)
            encoding.maxFramerate = NSNumber(value: Self.targetFPS)
            encoding.scaleResolutionDownBy = NSNumber(value: 1.0)
        }

        parameters.encodings = encodings
        sender.parameters = parameters
    }
}

extension BroadcastWebRTCClient: RTCPeerConnectionDelegate {
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange stateChanged: RTCSignalingState) {}

    func peerConnection(_ peerConnection: RTCPeerConnection, didAdd stream: RTCMediaStream) {}

    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove stream: RTCMediaStream) {}

    func peerConnectionShouldNegotiate(_ peerConnection: RTCPeerConnection) {}

    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceConnectionState) {}

    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceGatheringState) {}

    func peerConnection(_ peerConnection: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) {
        let payload = SignalIceCandidate(
            candidate: candidate.sdp,
            sdpMid: candidate.sdpMid,
            sdpMLineIndex: candidate.sdpMLineIndex
        )
        send(SignalMessage(type: "candidate", sdp: nil, candidate: payload))
    }

    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove candidates: [RTCIceCandidate]) {}

    func peerConnection(_ peerConnection: RTCPeerConnection, didOpen dataChannel: RTCDataChannel) {}
}

extension BroadcastWebRTCClient: URLSessionWebSocketDelegate {
    func urlSession(
        _ session: URLSession,
        webSocketTask: URLSessionWebSocketTask,
        didOpenWithProtocol protocol: String?
    ) {
        queue.async {
            guard self.webSocket === webSocketTask else {
                return
            }

            self.logger.info("WebSocket opened")
            self.createOfferIfNeeded()
        }
    }

    func urlSession(
        _ session: URLSession,
        webSocketTask: URLSessionWebSocketTask,
        didCloseWith closeCode: URLSessionWebSocketTask.CloseCode,
        reason: Data?
    ) {
        queue.async {
            guard self.webSocket === webSocketTask else {
                return
            }

            self.logger.info("WebSocket closed: \(closeCode.rawValue, privacy: .public)")
        }
    }
}

private struct SignalMessage: Codable {
    let type: String
    let sdp: String?
    let candidate: SignalIceCandidate?
}

private struct SignalIceCandidate: Codable {
    let candidate: String
    let sdpMid: String?
    let sdpMLineIndex: Int32?
}
