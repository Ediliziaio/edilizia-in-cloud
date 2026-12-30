import AVFoundation
import Capacitor
import RoomPlan
import UIKit

@available(iOS 16.0, *)
@objc(RilievoLiDARPlugin)
final class RilievoLiDARPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "RilievoLiDARPlugin"
    let jsName = "RilievoLiDAR"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise)]
    private var busy = false

    @objc func scan(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard RoomCaptureSession.isSupported else { call.reject("Serve un dispositivo con LiDAR."); return }
            guard !self.busy else { call.reject("Rilievo già in corso."); return }
            self.busy = true
            AVCaptureDevice.requestAccess(for: .video) { granted in
                DispatchQueue.main.async {
                    guard granted, let parent = self.bridge?.viewController, parent.presentedViewController == nil else {
                        self.busy = false
                        call.reject(granted ? "Chiudi le altre finestre e riprova." : "Autorizza la fotocamera nelle impostazioni.")
                        return
                    }
                    let controller = RilievoController()
                    controller.modalPresentationStyle = .fullScreen
                    controller.finish = { result in
                        self.busy = false
                        if let result { call.resolve(result) }
                        else { call.reject("Rilievo interrotto. Nessuna modifica salvata.") }
                    }
                    parent.present(controller, animated: true)
                }
            }
        }
    }
}

@available(iOS 16.0, *)
private final class RilievoController: UIViewController, RoomCaptureViewDelegate {
    var finish: (([String: Any]?) -> Void)?
    private let camera = RoomCaptureView(frame: .zero)
    private var rooms = [CapturedRoom]()
    private var another = false
    private var processing = false
    private let nextRoomButton = UIButton(type: .system)
    private let done = UIButton(type: .system)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        camera.delegate = self
        let cancel = UIButton(type: .system)
        cancel.setTitle("Annulla", for: .normal)
        cancel.addTarget(self, action: #selector(abort), for: .touchUpInside)
        done.setTitle("Termina rilievo", for: .normal)
        done.addTarget(self, action: #selector(stop), for: .touchUpInside)
        let bar = UIStackView(arrangedSubviews: [cancel, done])
        if #available(iOS 17.0, *) {
            nextRoomButton.setTitle("Altra stanza", for: .normal)
            nextRoomButton.addTarget(self, action: #selector(addRoom), for: .touchUpInside)
            bar.insertArrangedSubview(nextRoomButton, at: 1)
        }
        bar.distribution = .fillProportionally
        bar.spacing = 6
        for button in [cancel, nextRoomButton, done] {
            button.titleLabel?.adjustsFontSizeToFitWidth = true
            button.titleLabel?.minimumScaleFactor = 0.75
        }
        for item in [camera, bar] {
            item.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(item)
        }
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            bar.topAnchor.constraint(equalTo: safe.topAnchor), bar.heightAnchor.constraint(equalToConstant: 48),
            bar.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 16),
            bar.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -16),
            camera.topAnchor.constraint(equalTo: bar.bottomAnchor), camera.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            camera.leadingAnchor.constraint(equalTo: safe.leadingAnchor), camera.trailingAnchor.constraint(equalTo: safe.trailingAnchor)
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        camera.captureSession.run(configuration: .init())
    }

    @objc private func addRoom() {
        guard !processing else { return }
        another = true
        stop()
    }

    @objc private func stop() {
        guard !processing else { return }
        processing = true
        nextRoomButton.isEnabled = false
        done.isEnabled = false
        done.setTitle("Elaborazione…", for: .normal)
        if #available(iOS 17.0, *) {
            // Le camere condividono il riferimento spaziale finché si resta sullo stesso piano.
            camera.captureSession.stop(pauseARSession: !another)
        } else {
            camera.captureSession.stop()
        }
    }

    @objc private func abort() {
        camera.delegate = nil
        camera.captureSession.stop()
        close(nil)
    }

    private func close(_ result: [String: Any]?) {
        guard let callback = finish else { return }
        finish = nil
        dismiss(animated: true) { callback(result) }
    }

    func captureView(shouldPresent roomDataForProcessing: CapturedRoomData, error: Error?) -> Bool {
        if error != nil { close(nil); return false }
        return true
    }

    func captureView(didPresent room: CapturedRoom, error: Error?) {
        guard finish != nil, processing else { return }
        guard error == nil, !room.walls.isEmpty else { close(nil); return }
        rooms.append(room)
        if #available(iOS 17.0, *) {
            if another {
                another = false
                processing = false
                nextRoomButton.isEnabled = rooms.count < 9
                done.isEnabled = true
                done.setTitle("Termina (\(rooms.count + 1))", for: .normal)
                camera.captureSession.run(configuration: .init())
                return
            }
            if rooms.count > 1 {
                Task { @MainActor in
                    do {
                        let structure = try await StructureBuilder(options: []).capturedStructure(from: rooms)
                        guard Set(structure.rooms.map { $0.story }).count == 1 else {
                            mergeFailed()
                            return
                        }
                        close(payload(structure.walls, structure.doors, structure.windows, structure.openings, structure.floors))
                    } catch { mergeFailed() }
                }
                return
            }
            close(payload(room.walls, room.doors, room.windows, room.openings, room.floors))
        } else {
            close(payload(room.walls, room.doors, room.windows, room.openings, []))
        }
    }

    private func mergeFailed() {
        guard finish != nil else { return }
        let alert = UIAlertController(title: "Stanze non allineate", message: "Scansiona camere comunicanti sullo stesso piano. Puoi recuperare la prima stanza.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Annulla", style: .cancel) { _ in self.close(nil) })
        alert.addAction(UIAlertAction(title: "Usa solo la prima", style: .default) { _ in
            guard let first = self.rooms.first else { self.close(nil); return }
            self.rooms = [first]
            if #available(iOS 17.0, *) {
                self.close(self.payload(first.walls, first.doors, first.windows, first.openings, first.floors))
            }
        })
        present(alert, animated: true)
    }

    private func payload(_ walls: [CapturedRoom.Surface], _ doors: [CapturedRoom.Surface], _ windows: [CapturedRoom.Surface], _ openings: [CapturedRoom.Surface], _ floorsIn: [CapturedRoom.Surface]) -> [String: Any] {
        func surface(_ s: CapturedRoom.Surface) -> [String: Any] {
            let d = s.dimensions
            let matrix = (0..<4).flatMap { column in (0..<4).map { row in s.transform[column][row] } }
            var json: [String: Any] = ["identifier": s.identifier.uuidString, "dimensions": [d.x,d.y,d.z], "transform": matrix]
            json["confidence"] = s.confidence == .high ? "high" : s.confidence == .medium ? "medium" : "low"
            if #available(iOS 17.0, *), let id = s.parentIdentifier { json["parentIdentifier"] = id.uuidString }
            return json
        }
        var floors = [[[Float]]]()
        if #available(iOS 17.0, *) {
            for floor in floorsIn where floor.polygonCorners.count >= 3 {
                floors.append(floor.polygonCorners.map { corner -> [Float] in
                    let point = floor.transform * SIMD4<Float>(corner, 1)
                    return [point.x, point.z]
                })
            }
        }
        return ["stanzeEic": rooms.count, "pavimentiEic": floors, "walls": walls.map(surface),
                "doors": doors.map(surface), "windows": windows.map(surface), "openings": openings.map(surface)]
    }
}
