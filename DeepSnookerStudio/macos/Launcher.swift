import AppKit

let resources = Bundle.main.resourceURL!
let mode = CommandLine.arguments.dropFirst().first ?? ""
let title = "DeepSnooker Studio"

// -I ignores the user's Python environment. Load only the packaged room and runtime.
func engine(check: Bool = false) -> Process {
    let task = Process()
    let app = resources.appendingPathComponent("app")
    task.executableURL = resources.appendingPathComponent("python/bin/python3.12")
    task.currentDirectoryURL = app
    let action = check
        ? "import runpy; runpy.run_module('studio.check', run_name='__main__', alter_sys=True)"
        : "from host import serve; serve()"
    task.arguments = ["-I", "-B", "-X", "utf8", "-u", "-c",
                      "import sys; sys.path.insert(0,sys.argv.pop(1)); " + action, app.path]
    return task
}

// The same executable drives tests against the installed bundle without opening a browser.
if mode == "--host" || mode == "--check" {
    let task = engine(check: mode == "--check")
    try task.run()
    task.waitUntilExit()
    exit(task.terminationStatus)
}

final class Studio: NSObject, NSApplicationDelegate {
    let task = engine()
    let input = Pipe()
    let output = Pipe()
    var address: URL?
    var closing = false
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 516, height: 216),
                          styleMask: [.titled, .closable, .miniaturizable],
                          backing: .buffered, defer: false)
    let status = NSTextField(labelWithString: "正在启动本机球房…")
    let buttons = NSStackView()

    func applicationDidFinishLaunching(_ notification: Notification) {
        let main = NSMenu()
        let item = NSMenuItem()
        main.addItem(item)
        let menu = NSMenu()
        menu.addItem(withTitle: "退出 " + title, action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        item.submenu = menu
        NSApp.mainMenu = main
        window.title = title
        window.isReleasedWhenClosed = false
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        let heading = NSTextField(labelWithString: title + "   " + version)
        heading.font = .systemFont(ofSize: 21, weight: .semibold)
        status.font = .monospacedSystemFont(ofSize: 13, weight: .regular)
        status.isSelectable = true
        let footer = NSTextField(labelWithString: "3D 与 2D 共用球局。离线游戏使用独立球桌，含双语新手教程。")
        footer.textColor = .secondaryLabelColor
        footer.font = .systemFont(ofSize: 12)
        buttons.spacing = 10
        for (label, action) in [("打开 3D 球房", #selector(openStudio)),
                                ("同局 2D", #selector(openFlat)), ("离线游戏", #selector(openPractice)), ("复制地址", #selector(copyURL))] {
            let button = NSButton(title: label, target: self, action: action)
            button.isEnabled = false
            button.controlSize = .large
            if buttons.arrangedSubviews.isEmpty { button.keyEquivalent = "\r" }
            buttons.addArrangedSubview(button)
        }
        let stack = NSStackView(views: [heading, status, buttons, footer])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 15
        let content = window.contentView!
        content.addSubview(stack)
        stack.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 28),
            stack.centerYAnchor.constraint(equalTo: content.centerYAnchor)
        ])
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        task.standardInput = input
        task.standardOutput = output
        task.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async {
                guard let self = self, !self.closing else { return }
                self.fail("球房服务已停止，请重新启动应用。")
            }
        }
        do { try task.run() }
        catch { fail("无法启动随附的运行时。请重新完整解压。"); return }

        // The host prints its own bound port, including when 8790 is already occupied.
        let pipe = output.fileHandleForReading
        DispatchQueue.global().async {
            var line = Data()
            while line.count < 6 {
                let one = pipe.readData(ofLength: 1)
                if one.isEmpty || one.first == 10 { break }
                line.append(one)
            }
            let port = UInt16(String(decoding: line, as: UTF8.self))
            DispatchQueue.main.async {
                guard !self.closing else { return }
                guard let port = port, port > 0, self.task.isRunning else {
                    self.fail("未能连接本机球房。"); return
                }
                self.address = URL(string: "http://127.0.0.1:\(port)/")
                self.status.stringValue = self.address!.absoluteString
                for case let button as NSButton in self.buttons.arrangedSubviews { button.isEnabled = true }
                if mode == "--ui-check" {
                    print("AppKit ready " + self.status.stringValue)
                    NSApp.terminate(nil)
                } else { self.openStudio() }
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 45) {
            if self.address == nil && !self.closing { self.fail("球房启动超时，请重新启动。") }
        }
    }

    func fail(_ text: String) {
        closing = true
        if mode == "--ui-check" { fputs(text + "\n", stderr); exit(1) }
        let alert = NSAlert()
        alert.messageText = text
        alert.informativeText = "请核对 Mac 芯片与安装包版本。可在终端运行 --check 查看详情。"
        alert.runModal()
        NSApp.terminate(nil)
    }

    @objc func openStudio() {
        if let url = address { NSWorkspace.shared.open(url) }
    }
    @objc func openFlat() {
        if let url = address { NSWorkspace.shared.open(url.appendingPathComponent("flat")) }
    }
    @objc func openPractice() {
        if let url = address { NSWorkspace.shared.open(url.appendingPathComponent("offline")) }
    }
    @objc func copyURL() {
        guard let url = address else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(url.absoluteString, forType: .string)
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) {
        closing = true
        try? input.fileHandleForWriting.close()
    }
}

let application = NSApplication.shared
let delegate = Studio()
application.setActivationPolicy(.regular)
application.delegate = delegate
application.run()
