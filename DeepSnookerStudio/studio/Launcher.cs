using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

[assembly: AssemblyTitle("DeepSnooker Studio")]
[assembly: AssemblyProduct("DeepSnooker Studio")]
[assembly: AssemblyDescription("DeepSnooker Studio 三维球房")]
[assembly: AssemblyVersion("@VERSION@.0")]

internal static class Launcher
{
    private static string url;
    private static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    private static readonly Color Accent = Color.FromArgb(136,46,41);
    private static readonly Color Paper = Color.FromArgb(247,246,242);

    private static void OpenRoom(string path = "")
    {
        try { Process.Start(new ProcessStartInfo(url + path){ UseShellExecute = true }); }
        catch (Exception) {
            MessageBox.Show("请在浏览器中打开 " + url + path, "DeepSnooker Studio");
        }
    }

    private static void Check()
    {
        using (var client = new WebClient()) {
            client.Proxy = null;
            client.Encoding = Encoding.UTF8;
            if (!client.DownloadString(url).Contains("DeepSnooker Studio")
                || !client.DownloadString(url + "materials.js").Contains("reflectionField")
                || !client.DownloadString(url + "api/table").Contains("backswing")
                || !client.DownloadString(url + "scene.js").Contains("makeStage")
                || !client.DownloadString(url + "capture.js").Contains("VideoEncoder")
                || !client.DownloadString(url + "table.js").Contains("RoomArt")
                || !client.DownloadString(url + "room.js").Contains("tipLimit")
                || !client.DownloadString(url + "room.css").Contains("--paper")
                || !client.DownloadString(url + "api/state").Contains("\"tip_radius_mm\":13"))
                throw new Exception("球房文件缺失或版本不匹配。");
            client.Headers[HttpRequestHeader.ContentType] = "application/json";
            string result = client.UploadString(url + "api/preview",
                "{\"version\":1,\"action\":{\"azimuth_deg\":90,\"drive\":1.25,\"up_mm\":-13}}");
            if (!result.Contains("clearance") || !result.Contains("\"omega\"") || !result.Contains("\"paths\"")) throw new Exception("轨迹自检失败。");
        }
    }

    private static void ShowWindow(Process child, bool open)
    {
        Application.EnableVisualStyles();
        using (var form = new Form())
        using (var timer = new Timer()) {
            form.Text = "DeepSnooker Studio";
            form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            form.Font = new Font("Microsoft YaHei UI", 10);
            form.BackColor = Paper;
            form.ForeColor = Color.FromArgb(39,38,34);
            form.AutoScaleMode = AutoScaleMode.Dpi;
            form.AutoScaleDimensions = new SizeF(96,96);
            form.FormBorderStyle = FormBorderStyle.FixedSingle;
            form.MaximizeBox = false;
            form.StartPosition = FormStartPosition.CenterScreen;
            form.ClientSize = new Size(416,222);
            form.Controls.Add(new Label {Text="DeepSnooker", Location=new Point(24,19),
                Font=new Font("Georgia", 20, FontStyle.Bold), AutoSize=true});
            form.Controls.Add(new Label {Text="Studio   /   @VERSION@", Location=new Point(272,30),
                ForeColor=Accent, AutoSize=true});
            form.Controls.Add(new TextBox {Text=url, Location=new Point(29,74), Size=new Size(350,26),
                ReadOnly=true, BorderStyle=BorderStyle.None, BackColor=Paper, ForeColor=Accent,
                Font=new Font("Consolas",12), TabStop=false});
            form.Controls.Add(new Label {Text="关闭此窗口会结束球局。退出前可在「工具」中保存球形。",
                Location=new Point(25,109), Size=new Size(375,42), Font=new Font(form.Font.FontFamily,9)});
            var enter = new Button {Text="打开球房", Location=new Point(27,157), Size=new Size(136,40),
                FlatStyle=FlatStyle.Flat, BackColor=Accent, ForeColor=Color.White};
            enter.FlatAppearance.BorderSize=0;
            enter.Click += delegate { OpenRoom(); };
            var practice = new Button {Text="离线游戏", Location=new Point(173,157), Size=new Size(126,40),
                FlatStyle=FlatStyle.Flat, BackColor=Paper};
            practice.Click += delegate { OpenRoom("offline"); };
            form.Controls.Add(practice);
            var quit = new Button {Text="退出", Location=new Point(309,157), Size=new Size(80,40),
                FlatStyle=FlatStyle.Flat, BackColor=Paper};
            quit.FlatAppearance.BorderColor = Color.FromArgb(194,190,178);
            quit.Click += delegate { form.Close(); };
            form.Controls.Add(enter);
            form.Controls.Add(quit);
            form.AcceptButton = enter;
            form.Shown += delegate { if (open) OpenRoom(); };
            timer.Interval = 1000;
            timer.Tick += delegate {
                if (!child.HasExited) return;
                timer.Stop();
                MessageBox.Show(form,"本机球房服务已停止，请重新启动。","DeepSnooker Studio");
                form.Close();
            };
            timer.Start();
            Application.Run(form);
        }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        bool check = Array.IndexOf(args,"--check") >= 0;
        try {
            var info = new ProcessStartInfo(Path.Combine(Root, "runtime", "python.exe"),
                "-I -B -X utf8 -u app\\host.py") {
                WorkingDirectory=Root, UseShellExecute=false, CreateNoWindow=true,
                RedirectStandardInput=true, RedirectStandardOutput=true, RedirectStandardError=true,
                StandardErrorEncoding=Encoding.UTF8
            };
            using (Process child = Process.Start(info)) {
                try {
                    var errors = child.StandardError.ReadToEndAsync();
                    var ready = child.StandardOutput.ReadLineAsync();
                    int port;
                    if (!ready.Wait(30000) || !Int32.TryParse(ready.Result, out port) || port < 1 || port > 65535)
                        throw new Exception(errors.IsCompleted ? errors.Result : "等待本机球房启动超时。");
                    url = "http://127.0.0.1:" + port + "/";
                    if (check) Check();
                    else ShowWindow(child, Array.IndexOf(args,"--no-open") < 0);
                }
                finally {
                    child.StandardInput.Close();
                    if (!child.WaitForExit(5000)) child.Kill();
                }
            }
            return 0;
        } catch (Exception error) {
            if (!check) MessageBox.Show("球房启动失败。请先完整解压程序包。\n\n" + error.Message,
                "DeepSnooker Studio", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
