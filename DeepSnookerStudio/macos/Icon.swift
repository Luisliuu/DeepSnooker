// The D, cue and ball follow preview/mark.svg, on a dark baize tile.
import AppKit

let folder = URL(fileURLWithPath: CommandLine.arguments[1])
try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
for side in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = side * scale
        let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
            colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        NSGraphicsContext.saveGraphicsState()
        let graphics = NSGraphicsContext(bitmapImageRep: bitmap)!
        NSGraphicsContext.current = graphics
        let ctx = graphics.cgContext
        ctx.scaleBy(x: CGFloat(pixels)/48, y: CGFloat(pixels)/48)
        let tile = NSBezierPath(roundedRect: NSRect(x: 4,y: 4,width: 40,height: 40), xRadius: 9, yRadius: 9)
        NSGradient(starting: NSColor(srgbRed: 0.10, green: 0.33, blue: 0.28, alpha: 1),
                   ending: NSColor(srgbRed: 0.025, green: 0.13, blue: 0.12, alpha: 1))!.draw(in: tile, angle: -65)
        let gold = NSColor(srgbRed: 0.97, green: 0.77, blue: 0.46, alpha: 1)
        gold.setStroke()
        let d = NSBezierPath()
        d.lineWidth = 2.6
        d.move(to: NSPoint(x: 12,y: 17))
        d.line(to: NSPoint(x: 12,y: 36))
        d.appendArc(withCenter: NSPoint(x: 22,y: 24), radius: 12, startAngle: 90, endAngle: -90, clockwise: true)
        d.line(to: NSPoint(x: 16,y: 12))
        d.stroke()
        let cue = NSBezierPath()
        cue.lineWidth = 2
        cue.move(to: NSPoint(x: 10,y: 10))
        cue.line(to: NSPoint(x: 22,y: 22))
        cue.stroke()
        NSColor.white.setFill()
        NSBezierPath(ovalIn: NSRect(x: 21,y: 21,width: 9,height: 9)).fill()
        NSGraphicsContext.restoreGraphicsState()
        let name = "icon_\(side)x\(side)" + (scale == 2 ? "@2x" : "") + ".png"
        try bitmap.representation(using: .png, properties: [:])!.write(to: folder.appendingPathComponent(name))
    }
}
