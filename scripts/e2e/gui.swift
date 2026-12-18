import AppKit
import ApplicationServices
import ScreenCaptureKit

struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ message: String) { description = message }
}
func wait(_ seconds: Double) { RunLoop.current.run(until: Date().addingTimeInterval(seconds)) }
func until<T>(_ name: String, _ probe: () -> T?) throws -> T {
    let end = Date().addingTimeInterval(8)
    repeat {
        if let result = probe() { return result }
        wait(0.1)
    } while Date() < end
    throw Failure("Timed out waiting for \(name)")
}
typealias Element = AXUIElement
func attr(_ e: Element, _ key: String) -> CFTypeRef? {
    var v: CFTypeRef?
    AXUIElementCopyAttributeValue(e, key as CFString, &v)
    return v
}
func text(_ e: Element, _ key: String) -> String { attr(e, key) as? String ?? "" }
func children(_ e: Element, _ key: String = "AXChildren") -> [Element] { attr(e, key) as? [Element] ?? [] }
func tree(_ root: Element, _ depth: Int = 0) -> [Element] {
    [root] + (depth > 32 ? [] : children(root).flatMap { tree($0, depth + 1) })
}
func perform(_ node: Element) throws {
    // AppKit may return kAXErrorFailure after dispatching an action that tears down the
    // target (including popover buttons). Never retry a click. Check the resulting UI.
    let result = AXUIElementPerformAction(node, "AXPress" as CFString)
    if result != .success && result != .failure && result != .cannotComplete {
        throw Failure("AXPress failed (\(result.rawValue))")
    }
}

let executable = CommandLine.arguments[1]
let check = CommandLine.arguments[2]
let fixture = URL(fileURLWithPath: CommandLine.arguments[3])
let notes = URL(fileURLWithPath: CommandLine.arguments[4])
func expect(_ condition: Bool, _ reason: String) throws {
    if !condition { throw Failure(reason) }
}
func awaitState(_ name: String, _ probe: () -> Bool) throws {
    _ = try until(name) { probe() ? true : nil }
}

final class App {
    let process = Process()
    let ax: Element
    let pid: pid_t
    init(attaching pid: pid_t) throws {
        guard let app = NSRunningApplication(processIdentifier: pid), app.executableURL?.path == executable else {
            throw Failure("Expected the running test clone")
        }
        self.pid = pid
        ax = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(ax, 1)
    }
    var front: Bool { NSWorkspace.shared.frontmostApplication?.processIdentifier == pid }
    var windows: [Element] { children(ax, "AXWindows") }
    var main: Element? { windows.first { text($0, "AXIdentifier") == "spark.main" } }
    var elements: [Element] { main.map { tree($0) } ?? [] }
    var values: [String] { elements.filter { text($0, "AXRole") == "AXTextArea" }.map { text($0, "AXValue") } }
    func value(_ expected: String) throws {
        try awaitState(expected) { self.values.contains(expected) }
    }
    func activate() throws {
        try awaitState("main window") { self.main != nil }
        NSRunningApplication(processIdentifier: pid)?.activate(options: [])
        try awaitState("foreground") { self.front }
    }
    init(_ route: String, extra: [String] = [], urls: [String]? = nil) throws {
        process.executableURL = URL(fileURLWithPath: executable)
        process.arguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"] + extra
        var env = ProcessInfo.processInfo.environment
        env.removeValue(forKey: "SPARK_TEST_DRIVER_DIR")
        env["SPARK_TEST_OPEN_URLS"] = (urls ?? ["spark-ks://" + route]).joined(separator: "\n")
        env["SPARK_TEST_PICKER_FOLDER"] = fixture.deletingLastPathComponent().path
        process.environment = env
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        try process.run()
        pid = process.processIdentifier
        ax = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(ax, 1)
    }
    func close() {
        if process.isRunning { process.terminate() }
        for _ in 0..<15 where process.isRunning { wait(0.1) }
        if process.isRunning { kill(pid, SIGKILL) }
        process.waitUntilExit()
        wait(0.2)
    }
    func find(_ id: String) throws -> Element {
        try until(id) { self.elements.first { text($0, "AXIdentifier") == id } }
    }
    func frame(_ node: Element) throws -> CGRect {
        var p = CGPoint.zero
        var s = CGSize.zero
        guard let position = attr(node, "AXPosition"), let size = attr(node, "AXSize"),
            AXValueGetValue(position as! AXValue, .cgPoint, &p), AXValueGetValue(size as! AXValue, .cgSize, &s)
        else { throw Failure("Missing frame") }
        return CGRect(origin: p, size: s)
    }
    func press(_ id: String) throws {
        let node = try find(id)
        guard front else { throw Failure("Kitchen Sink lost focus") }
        try perform(node)
        wait(0.25)
    }
    func key(_ code: CGKeyCode, _ flags: CGEventFlags = [], _ string: String? = nil) throws {
        guard front else { throw Failure("Kitchen Sink lost focus") }
        for down in [true, false] {
            let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)!
            event.flags = flags
            if let string {
                let units = Array(string.utf16)
                event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
            }
            event.postToPid(pid)
        }
        wait(0.06)
    }
}

func secondInstance(_ app: App) throws {
    try app.value(#"{"available":true}"#)
    try app.value("Owns the single-instance lock")
    let marker = "--ks-second-launch"
    let link = "spark-ks://app-lifecycle/launch?from=second"
    let before = app.values
    try expect(!before.contains(link) && !before.contains(notes.path), "Unexpected earlier launch")
    guard let owner = NSRunningApplication(processIdentifier: app.pid), let bundle = owner.bundleIdentifier else {
        throw Failure("Missing owner")
    }
    owner.hide()
    try awaitState("hidden owner") { owner.isHidden && !app.front }
    let second = try App("app-lifecycle/launch", extra: [marker], urls: [notes.absoluteString, link])
    defer { second.close() }
    try awaitState("second process exit and primary activation") { !second.process.isRunning && app.front && !owner.isHidden }
    try app.value(link)
    let values = app.values
    try expect(
        second.process.terminationStatus == 0 && app.process.isRunning
            && NSRunningApplication.runningApplications(withBundleIdentifier: bundle).map(\.processIdentifier) == [app.pid],
        "Second launch did not leave the original process alone")
    try expect(
        values.filter { $0 == link }.count == 1 && values.filter { $0 == notes.path }.count == 1
            && values.filter { $0.components(separatedBy: "\n").contains(marker) }.count == 1,
        "Expected one forwarded launch with exact file, URL and argument")
    print("Second process exited successfully. The original owner reactivated with one matching argument, file and URL.")
}

func windowNumber(_ app: App, _ window: Element) throws -> Int {
    let frame = try app.frame(window)
    let list = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]] ?? []
    let matches = list.filter { entry in
        guard entry["kCGWindowOwnerPID"] as? pid_t == app.pid, let bounds = entry["kCGWindowBounds"] as? [String: CGFloat] else {
            return false
        }
        return bounds["Width"] == frame.width && bounds["Height"] == frame.height && bounds["X"] == frame.minX
            && bounds["Y"] == frame.minY
    }
    guard matches.count == 1, let number = matches.first?["kCGWindowNumber"] as? Int else {
        throw Failure("Expected one visible window owned by Kitchen Sink")
    }
    return number
}

func popover(_ app: App) throws {
    let open = "native-controls-popover-open"
    func form() -> Element? { app.elements.first { text($0, "AXRole") == "AXPopover" } }
    try app.value("Closed")
    let anchor = try app.frame(app.find(open))
    try app.press(open)
    try app.value("Open")
    let panel = try app.frame(until("anchored comment form", form))
    try expect(
        panel.width >= 248 && panel.height > 0 && panel.minX < anchor.midX && panel.maxX > anchor.midX
            && min(abs(panel.minY - anchor.maxY), abs(panel.maxY - anchor.minY)) < 12, "Form is not attached to its button")
    _ = try app.find("native-controls-popover-text")
    for c in "review" { try app.key(0, [], String(c)) }
    try app.press("native-controls-popover-add")
    try app.value("Added: review")
    try awaitState("submitted form to close") { form() == nil }
    try app.press(open)
    try app.value("Open")
    let reopened = try app.frame(until("reopened form", form))
    let main = try until("main window") { app.main }
    let frame = try app.frame(main)
    let number = try windowNumber(app, main)
    let point = CGPoint(x: frame.maxX - 46, y: frame.maxY - 50)
    try expect(!reopened.contains(point) && frame.contains(point), "No outside click target")
    for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
        guard app.front,
            let event = NSEvent.mouseEvent(
                with: type, location: NSPoint(x: point.x - frame.minX, y: frame.maxY - point.y),
                modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: number, context: nil,
                eventNumber: 1, clickCount: 1, pressure: 1)?.cgEvent
        else { throw Failure("Cannot click inside the test window") }
        event.location = point
        event.postToPid(app.pid)
        wait(0.08)
    }
    try app.value("Closed by AppKit (click outside or Escape)")
    try awaitState("outside dismissal") { form() == nil }
    print("Anchored form accepted review, dismissed on submit, then closed via an outside click.")
}

func safeMode() throws {
    let route = "app-lifecycle/launch"
    func frame(_ app: App, _ size: CGSize) throws {
        try awaitState("main window size \(size)") {
            guard let window = app.main else { return false }
            return (try? app.frame(window).size) == size
        }
    }
    func quit(_ app: App) throws {
        try app.key(12, .maskCommand)
        // Kitchen Sink starts with an unsaved sample. Only this clone's own prompt is eligible.
        let discard = try until("sample document prompt") { () -> Element? in
            let nodes = app.windows.flatMap { tree($0) }
            guard nodes.contains(where: { text($0, "AXValue") == "Unsaved document" || text($0, "AXTitle") == "Unsaved document" })
            else { return nil }
            return nodes.first { text($0, "AXRole") == "AXButton" && text($0, "AXTitle") == "Discard" }
        }
        try perform(discard)
        try awaitState("normal quit") { !app.process.isRunning }
        try expect(app.process.terminationStatus == 0, "Abnormal exit")
    }
    var resized = CGSize(width: 820, height: 560)
    do {
        let app = try App(route)
        defer { app.close() }
        try app.activate()
        try app.value("Off")
        let window = try until("main window") { app.main }
        try expect(
            AXUIElementSetAttributeValue(window, "AXSize" as CFString, AXValueCreate(.cgSize, &resized)!) == .success,
            "Cannot resize the window")
        try frame(app, resized)
        wait(0.4)
        try quit(app)
    }
    do {
        let app = try App(route, extra: ["--spark-safe-mode"])
        defer { app.close() }
        try app.activate()
        try app.value("On: launched with --spark-safe-mode")
        try frame(app, CGSize(width: 1000, height: 700))
        try quit(app)
    }
    let app = try App(route)
    defer { app.close() }
    try app.activate()
    try app.value("Off")
    try frame(app, resized)
    print("Normal 820×560 → flag 1000×700 → restored 820×560.")
}

func focus(_ app: App) throws {
    let prefix = "Main window focus events: "
    func count() -> Int? {
        guard let value = app.values.first(where: { $0.hasPrefix(prefix) }) else { return nil }
        return Int(value.dropFirst(prefix.count))
    }
    guard let owner = NSRunningApplication(processIdentifier: app.pid) else { throw Failure("No window owner") }
    _ = try until("focus count", count)
    wait(0.5)
    let before = try until("initial focus count", count)
    let start = ProcessInfo.processInfo.systemUptime
    try app.press("infra-desktop-checks-hide")
    try awaitState("application to hide") { owner.isHidden && !app.front }
    try awaitState("application to return") { !owner.isHidden && app.front }
    let elapsed = ProcessInfo.processInfo.systemUptime - start
    try expect((1.8...4.0).contains(elapsed), "Unexpected hide time \(elapsed)")
    try awaitState("one focus event") { count() == before + 1 }
    wait(0.3)
    try expect(count() == before + 1, "More than one focus event")
    print("Hid and returned in \(Int(elapsed * 1000)) ms with one focus event.")
}

func picker(_ app: App, expo: Bool) throws {
    let button = expo ? "dialogs-expo-document-picker-pick" : "infra-desktop-checks-select"
    func panel() -> Element? { app.windows.first { text($0, "AXIdentifier") == "open-panel" } }
    try app.press(button)
    let first = try until("file picker", panel)
    let cancel = try until("Cancel button") { tree(first).first { text($0, "AXIdentifier") == "CancelButton" } }
    try perform(cancel)
    try awaitState("cancelled panel") { panel() == nil }
    try app.value(expo ? #"{"canceled":true,"assets":null}"# : "No result.")
    try awaitState("main window focus after cancellation") { app.front }
    try app.press(button)
    let second = try until("reopened panel", panel)
    try selectFixture(app, second)
    try awaitState("selected panel to close") { panel() == nil }
    if expo {
        let result = try until("Expo asset") { app.values.first { $0.hasPrefix(#"{"canceled":false,"#) } }
        struct Result: Decodable {
            struct Asset: Decodable { let name: String, uri: URL, size: Int }
            let assets: [Asset]
        }
        let assets = try JSONDecoder().decode(Result.self, from: Data(result.utf8)).assets
        let original = try Data(contentsOf: fixture)
        guard assets.count == 1, let asset = assets.first, asset.name == fixture.lastPathComponent, asset.size == original.count,
            asset.uri.isFileURL, let bundle = NSRunningApplication(processIdentifier: app.pid)?.bundleIdentifier,
            asset.uri.deletingLastPathComponent().resolvingSymlinksInPath().path
                == FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(
                    "Library/Caches/\(bundle)/Spark/DocumentPicker"
                ).resolvingSymlinksInPath().path,
            try Data(contentsOf: asset.uri) == original
        else { throw Failure("Unexpected Expo asset or cached bytes") }
        print("Cancelled, then selected the fixture and verified its cached name, size and content.")
    } else {
        try awaitState("exact selection without opening") {
            app.values.contains {
                $0.hasSuffix("/" + fixture.lastPathComponent)
                    && URL(fileURLWithPath: $0).resolvingSymlinksInPath().path == fixture.resolvingSymlinksInPath().path
            }
        }
        try expect(app.values.contains("Hello from a native desktop app.\n"), "Document contents changed")
        print("Cancelled, then returned the exact fixture path and kept the open document.")
    }
}

func selectFixture(_ app: App, _ panel: Element, _ fixture: URL = fixture) throws {
    let row = try until("private fixture row") {
        tree(panel).first { node in
            text(node, "AXRole") == "AXRow"
                && tree(node).contains {
                    [fixture.lastPathComponent, fixture.deletingPathExtension().lastPathComponent].contains(text($0, "AXValue"))
                }
        }
    }
    try expect(
        AXUIElementSetAttributeValue(row, "AXSelected" as CFString, kCFBooleanTrue) == AXError.success, "Cannot select fixture row")
    try awaitState("selected fixture") { attr(row, "AXSelected") as? Bool == true }
    let open = try until("enabled Open button") {
        tree(panel).first {
            text($0, "AXRole") == "AXButton" && text($0, "AXTitle") == "Open" && attr($0, "AXEnabled") as? Bool == true
        }
    }
    try expect(app.front, "Panel lost focus")
    try perform(open)
}

// Measure just the app-owned popup surface. Do not read the desktop or write out pixel buffers.
final class MenuProbe: NSObject, SCStreamOutput {
    var measured: [Row]?
    struct Row {
        let background: Int
        let ink: [[Bool]]

        // Isolate the leading mark by the gap before the title. Reject missing marks, checks
        // in place of a dash and an outline or a letter in place of a filled star.
        func verify(star: Bool, dark: Bool) throws -> String {
            try expect(
                dark ? background < 112 : background > 143, "Menu background does not match the requested appearance (\(background))")
            let columns = ink[0].indices.map { x in ink.filter { $0[x] }.count }
            guard let start = columns.firstIndex(where: { $0 > 0 }), start + 5 < columns.count,
                let end = (start..<columns.count - 5).first(where: { !columns[$0..<$0 + 5].contains { $0 > 0 } }),
                end < 52, columns[(end + 5)...].filter({ $0 > 0 }).count >= 35
            else { throw Failure("Missing menu mark or unreadable title") }
            let glyph = ink.map { Array($0[start..<end]) }.filter { $0.contains(true) }
            let width = end - start
            let height = glyph.count
            if star {
                let profile = columns[start..<end]
                let area = profile.reduce(0, +)
                try expect(
                    (9...20).contains(width) && (8...19).contains(height) && area * 10 > width * height * 4
                        && area * 10 < width * height * 8 && profile.first! < height / 2 && profile.last! < height / 2
                        && profile[start + width / 2] >= height - 2 && glyph[0].filter({ $0 }).count < width / 2
                        && glyph[0..<(height / 2)].contains(where: { $0.filter({ $0 }).count >= width - 2 }),
                    "Expected a filled star, saw \(width)×\(height) with \(area) foreground pixels")
            } else {
                try expect(width >= 6 && height <= 3 && width >= 3 * height, "Mixed selection is missing its dash")
            }
            return "\(star ? "star" : "dash") \(width)×\(height), background \(background)"
        }
    }

    let rows: [CGRect]
    init(_ rows: [CGRect]) { self.rows = rows }
    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard measured == nil, let buffer = CMSampleBufferGetImageBuffer(sample) else { return }
        CVPixelBufferLockBaseAddress(buffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard let bytes = CVPixelBufferGetBaseAddress(buffer)?.assumingMemoryBound(to: UInt8.self) else { return }
        let stride = CVPixelBufferGetBytesPerRow(buffer)
        guard
            rows.allSatisfy({
                CGRect(x: 0, y: 0, width: CVPixelBufferGetWidth(buffer), height: CVPixelBufferGetHeight(buffer)).contains($0)
            })
        else { return }
        measured = rows.map { row in
            let samples = (0..<Int(row.height)).map { y in
                (0..<Int(row.width)).map { x -> Int in
                    let p = bytes.advanced(by: (Int(row.minY) + y) * stride + (Int(row.minX) + x) * 4)
                    return (Int(p[2]) + 2 * Int(p[1]) + Int(p[0])) / 4
                }
            }
            let flat = samples.flatMap { $0 }.sorted()
            let bg = flat[flat.count / 2]
            return Row(background: bg, ink: samples.map { $0.map { bg < 128 ? $0 > bg + 60 : $0 < bg - 60 } })
        }
    }
}

func menu(_ app: App) throws {
    try app.value("Menu ready")
    try expect(CGPreflightScreenCaptureAccess(), "The menu contrast check requires Screen Recording")
    guard let value = attr(app.ax, "AXMenuBar") else { throw Failure("Menu bar unavailable") }
    let bar = value as! Element
    let item = try until("Menu Audit") { children(bar).first { text($0, "AXTitle") == "Menu Audit" } }
    try perform(item)
    defer { try? app.key(53) }
    wait(0.55)
    let mixed = try until("Mixed selection") { tree(item).first { text($0, "AXTitle") == "Mixed selection" } }
    let star = try until("Starred sample") { tree(item).first { text($0, "AXTitle") == "Starred sample" } }
    try expect(
        text(mixed, "AXMenuItemMarkChar") == "-" && !tree(item).contains { text($0, "AXTitle") == "Hidden sample" },
        "Incorrect menu entries")
    let frames = try [mixed, star].map { try app.frame($0) }
    var candidates: [SCWindow]?
    SCShareableContent.getExcludingDesktopWindows(true, onScreenWindowsOnly: true) { content, _ in
        DispatchQueue.main.async {
            candidates = content?.windows.filter { $0.owningApplication?.processID == app.pid && $0.windowLayer > 0 }
        }
    }
    let windows = try until("app-owned menu surface") { candidates }
    let popup = try until("popup") { windows.first { w in frames.allSatisfy { w.frame.contains($0) } } }
    let config = SCStreamConfiguration()
    config.width = Int(popup.frame.width)
    config.height = Int(popup.frame.height)
    config.showsCursor = false
    config.pixelFormat = kCVPixelFormatType_32BGRA
    let stream = SCStream(filter: SCContentFilter(desktopIndependentWindow: popup), configuration: config, delegate: nil)
    let probe = MenuProbe(frames.map { $0.offsetBy(dx: -popup.frame.minX, dy: -popup.frame.minY) })
    try stream.addStreamOutput(probe, type: .screen, sampleHandlerQueue: .main)
    stream.startCapture { _ in }
    defer { stream.stopCapture { _ in } }
    let result = try until("menu pixel measurements") { probe.measured }
    let dark = check == "menu-dark"
    try expect(app.front && result.count == 2, "Lost menu rows")
    print(try result[0].verify(star: false, dark: dark), try result[1].verify(star: true, dark: dark), "Hidden sample absent.")
}

// The driver owns this clone's lifetime. AppKit can run a nested modal loop while
// its main queue is blocked, so operate the actual panel from outside the app.
final class Dialogs {
    let app: App
    var targets: [String: Element] = [:]
    init(_ app: App) { self.app = app }

    var panel: Element? {
        app.windows.first {
            ["open-panel", "save-panel"].contains(text($0, "AXIdentifier")) || text($0, "AXSubrole") == "AXDialog"
        }
    }

    func kind(_ window: Element) -> String {
        switch text(window, "AXIdentifier") {
        case "open-panel": return "open"
        case "save-panel": return "save"
        default: return attr(window, "AXCloseButton") == nil ? "alert" : "about"
        }
    }

    func snapshot() throws -> [String: Any] {
        targets.removeAll()
        guard let window = panel else { return [:] }
        let type = kind(window)
        var buttons: [String] = []
        var elements: [[String: Any]] = []
        let roles = [
            "AXStaticText": "text", "AXTextArea": "text", "AXTextField": "textField", "AXButton": "button",
            "AXCheckBox": "checkbox", "AXPopUpButton": "popup", "AXMenuItem": "menuItem",
        ]
        for node in tree(window) {
            let id = text(node, "AXIdentifier")
            let role = text(node, "AXRole")
            guard let roleName = roles[role] else { continue }
            let name = text(node, "AXSubrole") == "AXSecureTextField" ? "secureTextField" : roleName
            if type == "open" || type == "save" {
                guard id.hasPrefix("dialogs-") || role == "AXMenuItem" else { continue }
            }
            let title = text(node, "AXTitle")
            if type == "alert" && role == "AXButton" && !title.isEmpty { buttons.append(title) }
            let value = ["AXStaticText", "AXTextArea", "AXTextField", "AXPopUpButton"].contains(role) ? text(node, "AXValue") : title
            let key = "dialog-\(elements.count)"
            targets[key] = node
            let frame = try app.frame(node)
            elements.append([
                "window": "dialog", "key": key, "role": name, "id": id, "text": value,
                "frame": ["x": frame.minX, "y": frame.minY, "width": frame.width, "height": frame.height],
            ])
        }
        let frame = try app.frame(window)
        var result: [String: Any] = [
            "kind": type, "title": text(window, "AXTitle"), "buttons": buttons, "elements": elements,
            "frame": ["x": frame.minX, "y": frame.minY, "width": frame.width, "height": frame.height],
        ]
        if let button = attr(window, "AXDefaultButton") { result["default"] = text(button as! Element, "AXTitle") }
        return result
    }

    func handle(_ window: Element, _ args: [String: Any]) throws {
        let type = kind(window)
        try expect(args["kind"] as? String == type && ["open", "save"].contains(type), "Unexpected file panel")
        func control(_ id: String) throws -> Element {
            try until(id) { tree(window).first { text($0, "AXIdentifier") == id } }
        }
        if args["cancel"] as? Bool == true {
            try perform(control("CancelButton"))
        } else {
            guard let name = args["name"] as? String, !name.isEmpty, !name.contains("/"), ![".", ".."].contains(name)
            else { throw Failure("Expected a private file name") }
            let url = fixture.appendingPathComponent(name)
            if type == "open" {
                try selectFixture(app, window, url)
            } else {
                let folder = try control("where popup")
                try expect(text(folder, "AXValue") == fixture.lastPathComponent, "Save panel outside fixture directory")
                try expect(!FileManager.default.fileExists(atPath: url.path), "Refusing to overwrite a fixture")
                let field = try control("saveAsNameTextField")
                try expect(
                    AXUIElementSetAttributeValue(field, "AXValue" as CFString, name as CFString) == .success, "Cannot set save name")
                try perform(control("OKButton"))
            }
        }
        try awaitState("dismissed file panel") { self.panel == nil }
    }

    func request(_ args: [String: Any]) throws -> [String: Any] {
        try expect(app.front, "Kitchen Sink lost focus")
        let action = args["action"] as? String
        if action == "ready" { return [:] }
        if action == "snapshot" { return try snapshot() }
        if action == "main", let id = args["id"] as? String {
            try expect(panel == nil, "A dialog is still open")
            try app.press(id)
            return [:]
        }
        let window = try until("dialog") { self.panel }
        switch action {
        case "close":
            guard kind(window) == "about", let button = attr(window, "AXCloseButton") else { throw Failure("Expected About panel") }
            try perform(button as! Element)
            try awaitState("closed About panel") { self.panel == nil }
        case "key":
            let codes: [String: CGKeyCode] = ["Enter": 36, "Escape": 53, "Delete": 51]
            guard kind(window) == "alert", let code = codes[args["key"] as? String ?? ""] else {
                throw Failure("Expected an alert key")
            }
            try app.key(code)
            if code != 51 { try awaitState("dismissed alert") { self.panel == nil } }
        case "type":
            guard kind(window) == "alert", let value = args["text"] as? String else { throw Failure("Expected prompt text") }
            try app.key(0, [], value)
        case "press":
            guard let target = targets[args["key"] as? String ?? ""] else { throw Failure("Missing dialog control") }
            try perform(target)
            wait(0.15)
        case "handle": try handle(window, args)
        default: throw Failure("Unknown dialog action")
        }
        return [:]
    }

    func serve() throws {
        while let line = readLine() {
            var response: [String: Any]
            do {
                let args = try JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any] ?? [:]
                response = try request(args)
            } catch { response = ["error": String(describing: error)] }
            let data = try JSONSerialization.data(withJSONObject: response)
            FileHandle.standardOutput.write(data + Data([10]))
        }
    }
}

func run() throws {
    guard AXIsProcessTrusted(), CGPreflightPostEventAccess() else { throw Failure("This runner needs Accessibility permission") }
    guard
        let bundle = Bundle(
            url: URL(fileURLWithPath: executable).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()),
        bundle.bundleIdentifier?.hasPrefix("so.legend.spark.driver.") == true
    else { throw Failure("Expected a private test clone") }
    if check == "dialogs", let pid = pid_t(CommandLine.arguments[4]) {
        try Dialogs(App(attaching: pid)).serve()
        return
    }
    if check == "safe-flag" {
        try safeMode()
        return
    }
    let route: String
    switch check {
    case "second-instance": route = "app-lifecycle/launch"
    case "popover": route = "native-controls/popover"
    case "menu-light", "menu-dark": route = "menus/audit"
    case "picker": route = "dialogs/expo-document-picker"
    case "focus": route = "infra/desktop-checks"
    default: throw Failure("Unknown GUI check")
    }
    let app = try App(route)
    defer { app.close() }
    try app.activate()
    if check == "second-instance" {
        try secondInstance(app)
    } else if check == "popover" {
        try popover(app)
    } else if check.hasPrefix("menu-") {
        try menu(app)
    } else if check == "picker" {
        try picker(app, expo: true)
    } else {
        try focus(app)
        try picker(app, expo: false)
    }
}
do { try run() } catch {
    FileHandle.standardError.write(Data("\(error)\n".utf8))
    exit(1)
}
