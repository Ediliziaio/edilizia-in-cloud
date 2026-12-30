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
        bar.distribution = .equalSpacing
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

    @objc private func stop() {
        done.isEnabled = false
        done.setTitle("Elaborazione…", for: .normal)
        camera.captureSession.stop()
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
        guard error == nil, !room.walls.isEmpty else { close(nil); return }
        func surface(_ s: CapturedRoom.Surface) -> [String: Any] {
            let d = s.dimensions
            let matrix = (0..<4).flatMap { column in (0..<4).map { row in s.transform[column][row] } }
            var json: [String: Any] = ["identifier": s.identifier.uuidString, "dimensions": [d.x,d.y,d.z], "transform": matrix]
            if #available(iOS 17.0, *), let id = s.parentIdentifier { json["parentIdentifier"] = id.uuidString }
            return json
        }
        var floors = [[[Float]]]()
        if #available(iOS 17.0, *) {
            for floor in room.floors where floor.polygonCorners.count >= 3 {
                floors.append(floor.polygonCorners.map { corner -> [Float] in
                    let point = floor.transform * SIMD4<Float>(corner, 1)
                    return [point.x, point.z]
                })
            }
        }
        close(["pavimentiEic": floors, "walls": room.walls.map(surface), "doors": room.doors.map(surface),
               "windows": room.windows.map(surface), "openings": room.openings.map(surface)])
    }
}
