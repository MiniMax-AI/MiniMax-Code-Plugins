// MiniSkydive MiniMax Code plugin — native macOS helper (compiled on demand into PLUGIN_DATA/bin).
// Subcommands: info | windows | resize in out maxEdge quality | diff a b gridW gridH | ocr image | input | overlay
// input/overlay read one JSON object from stdin and print one JSON object to stdout.

import Foundation
import CoreGraphics
import ApplicationServices
import AppKit
import Vision
import ImageIO
import UniformTypeIdentifiers

// ---------- JSON / IO ----------
func emit(_ obj: Any) {
    if let data = try? JSONSerialization.data(withJSONObject: obj, options: []),
       let text = String(data: data, encoding: .utf8) {
        FileHandle.standardOutput.write(text.data(using: .utf8)!)
        FileHandle.standardOutput.write("\n".data(using: .utf8)!)
    } else {
        FileHandle.standardOutput.write("{\"ok\":false,\"error\":\"json_encode_failed\"}\n".data(using: .utf8)!)
    }
}

func readStdinJSON() -> [String: Any] {
    let data = FileHandle.standardInput.readDataToEndOfFile()
    guard let obj = try? JSONSerialization.jsonObject(with: data, options: []),
          let dict = obj as? [String: Any] else { return [:] }
    return dict
}

func nowMs() -> Double { return Date().timeIntervalSince1970 * 1000.0 }

// ---------- Displays / info ----------
func activeDisplayIDs() -> [CGDirectDisplayID] {
    var count: UInt32 = 0
    CGGetActiveDisplayList(0, nil, &count)
    if count == 0 { return [CGMainDisplayID()] }
    var ids = [CGDirectDisplayID](repeating: 0, count: Int(count))
    CGGetActiveDisplayList(count, &ids, &count)
    return Array(ids.prefix(Int(count)))
}

func cursorPoint() -> CGPoint {
    return CGEvent(source: nil)?.location ?? .zero
}

func displayContaining(_ pt: CGPoint, ids: [CGDirectDisplayID]) -> CGDirectDisplayID {
    for id in ids {
        let b = CGDisplayBounds(id)
        if pt.x >= b.origin.x && pt.x < b.origin.x + b.size.width && pt.y >= b.origin.y && pt.y < b.origin.y + b.size.height {
            return id
        }
    }
    return CGMainDisplayID()
}

func displaysJSON() -> ([[String: Any]], CGDirectDisplayID) {
    let ids = activeDisplayIDs()
    let mainID = CGMainDisplayID()
    let cur = displayContaining(cursorPoint(), ids: ids)
    var out: [[String: Any]] = []
    for (i, id) in ids.enumerated() {
        let b = CGDisplayBounds(id)
        out.append([
            "slot": i + 1,
            "id": Int(id),
            "main": id == mainID,
            "active": id == cur,
            "x": Double(b.origin.x),
            "y": Double(b.origin.y),
            "width": Double(b.size.width),
            "height": Double(b.size.height)
        ])
    }
    return (out, cur)
}

func frontmostInfo() -> [String: Any] {
    var info: [String: Any] = [:]
    if let app = NSWorkspace.shared.frontmostApplication {
        info["app"] = app.localizedName ?? ""
        info["bundleId"] = app.bundleIdentifier ?? ""
        info["pid"] = Int(app.processIdentifier)
    }
    return info
}

func cmdInfo() {
    let (displays, activeID) = displaysJSON()
    let cur = cursorPoint()
    emit([
        "ok": true,
        "platform": "macos",
        "accessibility": AXIsProcessTrusted(),
        "screenRecording": CGPreflightScreenCaptureAccess(),
        "cursor": ["x": Double(cur.x), "y": Double(cur.y)],
        "activeDisplayId": Int(activeID),
        "mainDisplayId": Int(CGMainDisplayID()),
        "displays": displays,
        "frontmost": frontmostInfo()
    ])
}

func cmdWindows() {
    var wins: [[String: Any]] = []
    if let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] {
        for w in list {
            let layer = (w[kCGWindowLayer as String] as? Int) ?? -1
            if layer != 0 { continue }
            guard let boundsDict = w[kCGWindowBounds as String] as? [String: Any],
                  let rect = CGRect(dictionaryRepresentation: boundsDict as CFDictionary) else { continue }
            if rect.width < 40 || rect.height < 30 { continue }
            let owner = (w[kCGWindowOwnerName as String] as? String) ?? ""
            let title = (w[kCGWindowName as String] as? String) ?? ""
            let pid = (w[kCGWindowOwnerPID as String] as? Int) ?? -1
            wins.append([
                "app": owner, "title": title, "pid": pid, "layer": layer,
                "x": Double(rect.origin.x), "y": Double(rect.origin.y),
                "width": Double(rect.width), "height": Double(rect.height)
            ])
            if wins.count >= 40 { break }
        }
    }
    emit(["ok": true, "frontmost": frontmostInfo(), "windows": wins])
}

// ---------- Image helpers ----------
func loadCGImage(_ path: String) -> CGImage? {
    let url = URL(fileURLWithPath: path) as CFURL
    guard let src = CGImageSourceCreateWithURL(url, nil) else { return nil }
    return CGImageSourceCreateImageAtIndex(src, 0, nil)
}

func cmdResize(_ args: [String]) {
    guard args.count >= 4 else { emit(["ok": false, "error": "usage: resize in out maxEdge quality"]); return }
    let inPath = args[0], outPath = args[1]
    let maxEdge = max(64, Int(args[2]) ?? 1470)
    let quality = min(100, max(1, Int(args[3]) ?? 65))
    guard let img = loadCGImage(inPath) else { emit(["ok": false, "error": "cannot_read_image"]); return }
    let w = img.width, h = img.height
    let scale = min(1.0, Double(maxEdge) / Double(max(w, h)))
    let nw = max(1, Int((Double(w) * scale).rounded()))
    let nh = max(1, Int((Double(h) * scale).rounded()))
    let cs = CGColorSpace(name: CGColorSpace.sRGB)!
    guard let ctx = CGContext(data: nil, width: nw, height: nh, bitsPerComponent: 8, bytesPerRow: 0, space: cs,
                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else {
        emit(["ok": false, "error": "context_failed"]); return
    }
    ctx.interpolationQuality = .high
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: nw, height: nh))
    guard let outImg = ctx.makeImage() else { emit(["ok": false, "error": "render_failed"]); return }
    let outURL = URL(fileURLWithPath: outPath) as CFURL
    guard let dest = CGImageDestinationCreateWithURL(outURL, UTType.jpeg.identifier as CFString, 1, nil) else {
        emit(["ok": false, "error": "cannot_write_output"]); return
    }
    let props: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: Double(quality) / 100.0]
    CGImageDestinationAddImage(dest, outImg, props as CFDictionary)
    let done = CGImageDestinationFinalize(dest)
    emit(["ok": done, "width": nw, "height": nh, "sourceWidth": w, "sourceHeight": h])
}

func grayBuffer(_ img: CGImage, _ gw: Int, _ gh: Int) -> [UInt8]? {
    var buf = [UInt8](repeating: 0, count: gw * gh)
    let ok: Bool = buf.withUnsafeMutableBytes { raw -> Bool in
        guard let ctx = CGContext(data: raw.baseAddress, width: gw, height: gh, bitsPerComponent: 8, bytesPerRow: gw,
                                  space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
        ctx.interpolationQuality = .low
        ctx.draw(img, in: CGRect(x: 0, y: 0, width: gw, height: gh))
        return true
    }
    return ok ? buf : nil
}

func cmdDiff(_ args: [String]) {
    guard args.count >= 4 else { emit(["ok": false, "error": "usage: diff a b gridW gridH"]); return }
    let gw = max(8, Int(args[2]) ?? 64), gh = max(8, Int(args[3]) ?? 36)
    guard let a = loadCGImage(args[0]), let b = loadCGImage(args[1]),
          let ga = grayBuffer(a, gw, gh), let gb = grayBuffer(b, gw, gh) else {
        emit(["ok": false, "error": "cannot_read_images"]); return
    }
    var changed = 0
    var total = 0.0
    for i in 0..<ga.count {
        let d = abs(Int(ga[i]) - Int(gb[i]))
        total += Double(d)
        if d > 24 { changed += 1 }
    }
    let n = max(1, ga.count)
    emit(["ok": true, "changedRatio": Double(changed) / Double(n), "meanDiff": total / Double(n), "gridW": gw, "gridH": gh])
}

func cmdOCR(_ args: [String]) {
    guard let path = args.first else { emit(["ok": false, "error": "usage: ocr image"]); return }
    guard let img = loadCGImage(path) else { emit(["ok": false, "error": "cannot_read_image"]); return }
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = true
    req.recognitionLanguages = ["zh-Hans", "en-US"]
    req.minimumTextHeight = 0.006
    let handler = VNImageRequestHandler(cgImage: img, options: [:])
    do { try handler.perform([req]) } catch {
        emit(["ok": false, "error": "vision_failed: \(error.localizedDescription)"]); return
    }
    let W = Double(img.width), H = Double(img.height)
    var lines: [[String: Any]] = []
    for obs in (req.results ?? []) {
        guard let cand = obs.topCandidates(1).first else { continue }
        let bb = obs.boundingBox
        let x = Double(bb.minX) * W
        let y = (1.0 - Double(bb.maxY)) * H
        lines.append([
            "text": cand.string,
            "confidence": Double(cand.confidence),
            "x": x.rounded(), "y": y.rounded(),
            "w": (Double(bb.width) * W).rounded(), "h": (Double(bb.height) * H).rounded()
        ])
    }
    lines.sort { (l, r) in
        let ly = (l["y"] as? Double) ?? 0, ry = (r["y"] as? Double) ?? 0
        if abs(ly - ry) > 10 { return ly < ry }
        return ((l["x"] as? Double) ?? 0) < ((r["x"] as? Double) ?? 0)
    }
    let text = lines.compactMap { $0["text"] as? String }.joined(separator: "\n")
    emit(["ok": true, "width": Int(W), "height": Int(H), "text": text, "lines": lines])
}

// ---------- Input injection ----------
let KEYCODES: [String: CGKeyCode] = [
    "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9,
    "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17,
    "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26,
    "-": 27, "8": 28, "0": 29, "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35,
    "return": 36, "enter": 36, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41, "\\": 42,
    ",": 43, "/": 44, "n": 45, "m": 46, ".": 47, "tab": 48, "space": 49, "\u{60}": 50,
    "delete": 51, "backspace": 51, "escape": 53, "esc": 53,
    "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97,
    "f7": 98, "f8": 100, "f9": 101, "f10": 109, "f11": 103, "f12": 111,
    "home": 115, "pageup": 116, "page_up": 116, "forwarddelete": 117, "del": 117,
    "end": 119, "pagedown": 121, "page_down": 121,
    "left": 123, "right": 124, "down": 125, "up": 126
]

func sleepMs(_ ms: Double) { usleep(useconds_t(max(0.0, ms) * 1000.0)) }

func postMouse(_ type: CGEventType, _ pt: CGPoint, _ button: CGMouseButton, clickState: Int64 = 1) {
    guard let ev = CGEvent(mouseEventSource: CGEventSource(stateID: .hidSystemState), mouseType: type,
                           mouseCursorPosition: pt, mouseButton: button) else { return }
    if clickState > 1 { ev.setIntegerValueField(.mouseEventClickState, value: clickState) }
    ev.post(tap: .cghidEventTap)
}

func postKey(_ code: CGKeyCode, down: Bool, flags: CGEventFlags) {
    guard let ev = CGEvent(keyboardEventSource: CGEventSource(stateID: .hidSystemState), virtualKey: code, keyDown: down) else { return }
    ev.flags = flags
    ev.post(tap: .cghidEventTap)
}

func pressKeys(_ keys: [String]) throws {
    var flags: CGEventFlags = []
    var mainKey: String? = nil
    for raw in keys {
        let k = raw.lowercased()
        switch k {
        case "cmd", "command", "meta", "super": flags.insert(.maskCommand)
        case "ctrl", "control": flags.insert(.maskControl)
        case "alt", "opt", "option": flags.insert(.maskAlternate)
        case "shift": flags.insert(.maskShift)
        default: mainKey = k
        }
    }
    guard let key = mainKey else { return }
    guard let code = KEYCODES[key] else { throw HelperError.message("unsupported key name: \(key)") }
    postKey(code, down: true, flags: flags)
    sleepMs(20)
    postKey(code, down: false, flags: flags)
}

enum HelperError: Error { case message(String) }

func charKey(_ ch: Character) -> (String, Bool)? {
    if let s = ch.asciiValue {
        if s >= 97 && s <= 122 { return (String(ch), false) }
        if s >= 65 && s <= 90 { return (String(UnicodeScalar(s + 32)), true) }
        if s >= 48 && s <= 57 { return (String(ch), false) }
    }
    switch ch {
    case " ": return ("space", false)
    case "-": return ("-", false)
    case "=": return ("=", false)
    case "[": return ("[", false)
    case "]": return ("]", false)
    case ";": return (";", false)
    case "'": return ("'", false)
    case ",": return (",", false)
    case ".": return (".", false)
    case "/": return ("/", false)
    case "!": return ("1", true)
    case "@": return ("2", true)
    case "#": return ("3", true)
    case "$": return ("4", true)
    case "%": return ("5", true)
    case "^": return ("6", true)
    case "&": return ("7", true)
    case "*": return ("8", true)
    case "(": return ("9", true)
    case ")": return ("0", true)
    case "_": return ("-", true)
    case "+": return ("=", true)
    case "{": return ("[", true)
    case "}": return ("]", true)
    case ":": return (";", true)
    case "<": return (",", true)
    case ">": return (".", true)
    case "?": return ("/", true)
    default: break
    }
    let u = ch.unicodeScalars.first!.value
    if u == 92 { return (String(UnicodeScalar(92)!), false) }
    if u == 96 { return (String(UnicodeScalar(96)!), false) }
    if u == 34 { return ("'", true) }
    if u == 124 { return (String(UnicodeScalar(92)!), true) }
    if u == 126 { return (String(UnicodeScalar(96)!), true) }
    return nil
}

func postUnicodeChar(_ ch: Character) {
    let units = Array(String(ch).utf16)
    guard let down = CGEvent(keyboardEventSource: CGEventSource(stateID: .hidSystemState), virtualKey: 0, keyDown: true),
          let up = CGEvent(keyboardEventSource: CGEventSource(stateID: .hidSystemState), virtualKey: 0, keyDown: false) else { return }
    units.withUnsafeBufferPointer { buf in
        down.keyboardSetUnicodeString(stringLength: units.count, unicodeString: buf.baseAddress!)
        up.keyboardSetUnicodeString(stringLength: units.count, unicodeString: buf.baseAddress!)
    }
    down.post(tap: .cghidEventTap)
    up.post(tap: .cghidEventTap)
    sleepMs(8)
}

func pasteText(_ text: String) -> Bool {
    let pb = NSPasteboard.general
    let saved = pb.string(forType: .string)
    pb.clearContents()
    guard pb.setString(text, forType: .string) else { return false }
    sleepMs(35)
    postKey(KEYCODES["v"]!, down: true, flags: .maskCommand)
    sleepMs(15)
    postKey(KEYCODES["v"]!, down: false, flags: .maskCommand)
    sleepMs(140)
    pb.clearContents()
    if let old = saved { pb.setString(old, forType: .string) }
    return true
}

func typeText(_ text: String) throws {
    if text.isEmpty { return }
    let chars = Array(text)
    if chars.count <= 64 && chars.allSatisfy({ charKey($0) != nil }) {
        for ch in chars {
            guard let (name, shift) = charKey(ch), let code = KEYCODES[name] else { continue }
            let flags: CGEventFlags = shift ? .maskShift : []
            postKey(code, down: true, flags: flags)
            sleepMs(8)
            postKey(code, down: false, flags: flags)
            sleepMs(4)
        }
        return
    }
    if pasteText(text) { return }
    for ch in chars { postUnicodeChar(ch) }
}

func num(_ v: Any?, _ d: Double = 0) -> Double {
    if let n = v as? NSNumber { return n.doubleValue }
    if let s = v as? String, let n = Double(s) { return n }
    return d
}

func runInputAction(_ a: [String: Any]) throws {
    let op = (a["op"] as? String) ?? ""
    switch op {
    case "move":
        postMouse(.mouseMoved, CGPoint(x: num(a["x"]), y: num(a["y"])), .left)
    case "click", "double_click", "right_click":
        let pt = CGPoint(x: num(a["x"]), y: num(a["y"]))
        postMouse(.mouseMoved, pt, .left)
        sleepMs(15)
        if op == "right_click" || (op == "click" && ((a["button"] as? String) ?? "left").lowercased() == "right") {
            postMouse(.rightMouseDown, pt, .right); sleepMs(25); postMouse(.rightMouseUp, pt, .right)
        } else if op == "click" && ((a["button"] as? String) ?? "left").lowercased() == "middle" {
            postMouse(.otherMouseDown, pt, .center); sleepMs(25); postMouse(.otherMouseUp, pt, .center)
        } else if op == "double_click" || op == "click" {
            postMouse(.leftMouseDown, pt, .left, clickState: 1)
            postMouse(.leftMouseUp, pt, .left, clickState: 1)
            if op == "double_click" {
                sleepMs(45)
                postMouse(.leftMouseDown, pt, .left, clickState: 2)
                postMouse(.leftMouseUp, pt, .left, clickState: 2)
            } else {
                sleepMs(25)
            }
        }
    case "drag":
        let p1 = CGPoint(x: num(a["x1"]), y: num(a["y1"]))
        let p2 = CGPoint(x: num(a["x2"]), y: num(a["y2"]))
        postMouse(.mouseMoved, p1, .left); sleepMs(20)
        postMouse(.leftMouseDown, p1, .left)
        let steps = 12
        for i in 1...steps {
            let t = Double(i) / Double(steps)
            let p = CGPoint(x: p1.x + (p2.x - p1.x) * t, y: p1.y + (p2.y - p1.y) * t)
            postMouse(.leftMouseDragged, p, .left)
            sleepMs(12)
        }
        postMouse(.leftMouseUp, p2, .left)
    case "stroke":
        let rawPts = (a["points"] as? [[Any]]) ?? []
        let pts: [CGPoint] = rawPts.compactMap { p in
            guard p.count >= 2 else { return nil }
            return CGPoint(x: num(p[0]), y: num(p[1]))
        }
        guard pts.count >= 2 else { throw HelperError.message("stroke needs at least 2 points") }
        postMouse(.mouseMoved, pts[0], .left); sleepMs(15)
        postMouse(.leftMouseDown, pts[0], .left); sleepMs(10)
        for p in pts.dropFirst() {
            postMouse(.leftMouseDragged, p, .left)
            sleepMs(3)
        }
        postMouse(.leftMouseUp, pts[pts.count - 1], .left)
    case "mouse_down":
        let pt = CGPoint(x: num(a["x"]), y: num(a["y"]))
        postMouse(.mouseMoved, pt, .left); sleepMs(10)
        postMouse(.leftMouseDown, pt, .left)
    case "mouse_up":
        postMouse(.leftMouseUp, CGPoint(x: num(a["x"]), y: num(a["y"])), .left)
    case "scroll":
        let pt = CGPoint(x: num(a["x"]), y: num(a["y"]))
        postMouse(.mouseMoved, pt, .left); sleepMs(15)
        let dx = Int32(num(a["dx"])), dy = Int32(num(a["dy"]))
        if let ev = CGEvent(scrollWheelEvent2Source: CGEventSource(stateID: .hidSystemState), units: .pixel, wheelCount: 2,
                            wheel1: -dy, wheel2: -dx, wheel3: 0) {
            ev.post(tap: .cghidEventTap)
        }
    case "type":
        try typeText((a["text"] as? String) ?? "")
    case "key":
        let keys = (a["keys"] as? [Any])?.map { String(describing: $0) } ?? []
        try pressKeys(keys)
    default:
        throw HelperError.message("unsupported input op: \(op)")
    }
}

func cmdInput() {
    let req = readStdinJSON()
    if !AXIsProcessTrusted() {
        emit(["ok": false, "error": "accessibility_not_granted", "results": []]); return
    }
    let actions = (req["actions"] as? [[String: Any]]) ?? []
    var results: [[String: Any]] = []
    for a in actions {
        let t0 = nowMs()
        do {
            try runInputAction(a)
            results.append(["op": (a["op"] as? String) ?? "", "ok": true, "ms": Int(nowMs() - t0)])
        } catch {
            results.append(["op": (a["op"] as? String) ?? "", "ok": false, "error": "\(error)", "ms": Int(nowMs() - t0)])
        }
    }
    emit(["ok": true, "results": results])
}

// ---------- Overlay HUD (pen / marker / label / caption) ----------
func colorFromHex(_ hex: String, alpha: Double) -> NSColor {
    var h = hex.trimmingCharacters(in: .whitespacesAndNewlines)
    if h.hasPrefix("#") { h.removeFirst() }
    var a = alpha
    if h.count == 8 {
        if let av = UInt8(h.suffix(2), radix: 16) { a = Double(av) / 255.0 }
        h = String(h.prefix(6))
    }
    guard h.count == 6, let v = UInt32(h, radix: 16) else { return NSColor(deviceRed: 0.95, green: 0.35, blue: 0.35, alpha: a) }
    return NSColor(deviceRed: CGFloat((v >> 16) & 0xFF) / 255.0,
                   green: CGFloat((v >> 8) & 0xFF) / 255.0,
                   blue: CGFloat(v & 0xFF) / 255.0, alpha: a)
}

final class OverlayView: NSView {
    var ops: [[String: Any]] = []
    override var isFlipped: Bool { true }
    override var isOpaque: Bool { false }
    override func hitTest(_ point: NSPoint) -> NSView? { return nil }

    override func draw(_ dirtyRect: NSRect) {
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }
        for op in ops {
            let kind = (op["kind"] as? String) ?? "pen"
            let colorHex = (op["color"] as? String) ?? "#ff5a5f"
            let width = CGFloat(num(op["width"], 4))
            if kind == "pen" || kind == "marker" {
                let pts: [CGPoint] = ((op["points"] as? [[Any]]) ?? []).compactMap { p in
                    guard p.count >= 2 else { return nil }
                    return CGPoint(x: num(p[0]), y: num(p[1]))
                }
                guard pts.count >= 2 else { continue }
                let alpha = kind == "marker" ? 0.38 : 0.95
                ctx.saveGState()
                ctx.setStrokeColor(colorFromHex(colorHex, alpha: alpha).cgColor)
                ctx.setLineWidth(kind == "marker" ? max(width, 14) : width)
                ctx.setLineCap(.round)
                ctx.setLineJoin(.round)
                ctx.beginPath()
                ctx.move(to: pts[0])
                for p in pts.dropFirst() { ctx.addLine(to: p) }
                ctx.strokePath()
                ctx.restoreGState()
            } else if kind == "label" {
                let text = (op["text"] as? String) ?? ""
                let x = CGFloat(num(op["x"])), y = CGFloat(num(op["y"]))
                let font = NSFont.systemFont(ofSize: 15, weight: .semibold)
                let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: colorFromHex(colorHex, alpha: 1.0)]
                let attr = NSAttributedString(string: text, attributes: attrs)
                let size = attr.size()
                let bg = (op["bg"] as? Bool) ?? true
                if bg {
                    let rect = NSRect(x: x - 6, y: y - 4, width: size.width + 12, height: size.height + 8)
                    let path = NSBezierPath(roundedRect: rect, xRadius: 6, yRadius: 6)
                    NSColor(deviceWhite: 0.08, alpha: 0.82).setFill()
                    path.fill()
                }
                attr.draw(at: NSPoint(x: x, y: y))
            } else if kind == "caption" {
                let text = (op["text"] as? String) ?? ""
                let font = NSFont.systemFont(ofSize: 20, weight: .medium)
                let para = NSMutableParagraphStyle()
                para.alignment = .center
                let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: NSColor.white, .paragraphStyle: para]
                let attr = NSAttributedString(string: text, attributes: attrs)
                let maxTextW = max(120, bounds.width * 0.74)
                let textRect = attr.boundingRect(with: NSSize(width: maxTextW, height: 200), options: [.usesLineFragmentOrigin, .usesFontLeading])
                let bw = min(bounds.width * 0.86, textRect.width + 44)
                let bh = textRect.height + 22
                let rect = NSRect(x: (bounds.width - bw) / 2, y: bounds.height - bh - 96, width: bw, height: bh)
                let path = NSBezierPath(roundedRect: rect, xRadius: bh / 2, yRadius: bh / 2)
                NSColor(deviceWhite: 0.05, alpha: 0.74).setFill()
                path.fill()
                attr.draw(with: NSRect(x: rect.minX + 22, y: rect.minY + 11, width: bw - 44, height: textRect.height),
                          options: [.usesLineFragmentOrigin, .usesFontLeading])
            }
        }
    }
}

var overlayWindow: NSWindow?
var overlayView: OverlayView?

func cmdOverlay() {
    let req = readStdinJSON()
    let screen = (req["screen"] as? [String: Any]) ?? [:]
    let rect = NSRect(x: num(screen["x"]), y: num(screen["y"]), width: num(screen["width"], 1440), height: num(screen["height"], 900))
    let ops = (req["ops"] as? [[String: Any]]) ?? []
    let ttlMs = max(300.0, num(req["ttlMs"], 10000))

    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)

    let w = NSWindow(contentRect: rect, styleMask: [.borderless], backing: .buffered, defer: false)
    w.isOpaque = false
    w.backgroundColor = .clear
    w.hasShadow = false
    w.ignoresMouseEvents = true
    w.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.screenSaverWindow)))
    w.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
    w.setFrame(rect, display: true)
    let v = OverlayView(frame: NSRect(x: 0, y: 0, width: rect.width, height: rect.height))
    v.ops = ops
    v.wantsLayer = true
    v.layer?.backgroundColor = NSColor.clear.cgColor
    w.contentView = v
    w.orderFrontRegardless()
    overlayWindow = w
    overlayView = v

    Timer.scheduledTimer(withTimeInterval: ttlMs / 1000.0, repeats: false) { _ in
        exit(0)
    }
    app.run()
}

// ---------- main ----------
let argv = CommandLine.arguments
let cmd = argv.count > 1 ? argv[1] : "info"
let rest = argv.count > 2 ? Array(argv[2...]) : []

switch cmd {
case "info": cmdInfo()
case "windows": cmdWindows()
case "resize": cmdResize(rest)
case "diff": cmdDiff(rest)
case "ocr": cmdOCR(rest)
case "input": cmdInput()
case "overlay": cmdOverlay()
default:
    emit(["ok": false, "error": "unknown subcommand: \(cmd)"])
}
