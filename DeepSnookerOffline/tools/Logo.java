import java.awt.*;
import java.awt.geom.*;
import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.*;
import java.nio.file.*;
import javax.imageio.ImageIO;

// Scale the project's own home/mark.svg geometry for native launcher resources.
public class Logo {
    static byte[] png(int size) throws Exception {
        BufferedImage icon=new BufferedImage(size,size,BufferedImage.TYPE_INT_ARGB);
        Graphics2D g=icon.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING,RenderingHints.VALUE_ANTIALIAS_ON);
        g.scale(size/52.,size/52.);
        g.setPaint(new GradientPaint(0,0,new Color(0x194839),38,47,new Color(0x081712)));
        g.fill(new RoundRectangle2D.Double(0,0,52,52,12,12));
        g.translate(6,6);
        g.setColor(new Color(0xe4b370));
        g.setStroke(new BasicStroke(3,BasicStroke.CAP_BUTT,BasicStroke.JOIN_MITER));
        Path2D.Double p=new Path2D.Double();p.moveTo(5,30);p.lineTo(5,5);p.lineTo(17,5);
        p.append(new Arc2D.Double(2,5,30,30,90,-180,Arc2D.OPEN),true);p.lineTo(9,35);g.draw(p);
        g.setStroke(new BasicStroke(2.6f));g.drawLine(3,37,18,22);
        g.fill(new Ellipse2D.Double(16.5,12.5,11,11));g.setColor(Color.WHITE);
        g.fill(new Ellipse2D.Double(22,15,3,3));g.dispose();
        ByteArrayOutputStream b=new ByteArrayOutputStream();
        ImageIO.write(icon,"png",b);return b.toByteArray();
    }
    public static void main(String[] args) throws Exception {
        Path android=Path.of("android/app/src/main/res/drawable-nodpi/snooker.png");
        Files.createDirectories(android.getParent());Files.createDirectories(Path.of("out"));
        Files.write(android,png(256));
        int[] sizes={16,24,32,48,64,128,256};
        ByteBuffer head=ByteBuffer.allocate(6+sizes.length*16).order(ByteOrder.LITTLE_ENDIAN);
        head.putShort((short)0).putShort((short)1).putShort((short)sizes.length);
        ByteArrayOutputStream data=new ByteArrayOutputStream();
        for(int size:sizes) {
            byte[] b=png(size);
            head.put((byte)size).put((byte)size).putShort((short)0).putShort((short)1)
              .putShort((short)32).putInt(b.length).putInt(head.capacity()+data.size());
            data.write(b);
        }
        try(FileOutputStream f=new FileOutputStream("out/DeepSnooker.ico")){
            f.write(head.array());data.writeTo(f);
        }
    }
}
