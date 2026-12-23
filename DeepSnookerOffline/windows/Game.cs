using System;
using System.IO;
using System.Drawing;
using System.Text;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Reflection;
using System.Runtime.InteropServices;
[assembly:AssemblyTitle("DeepSnooker")]
[assembly:AssemblyProduct("DeepSnooker 离线版")]
[assembly:AssemblyVersion("0.8.1.1")]
[assembly:AssemblyFileVersion("0.8.1.1")]

static class Program {
    internal static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    internal static readonly string Data = Path.Combine(Root,"resources");
    internal static readonly string UserData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeepSnookerOffline");
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    internal static Process StartEngine(bool check) {
        var info = new ProcessStartInfo(Path.Combine(Data,"runtime","python.exe"),
            "-I -B -u -X utf8 app/offline.py" + (check?" --self-test":""));
        info.WorkingDirectory = Data;
        info.UseShellExecute=false;
        info.CreateNoWindow=true;
        info.RedirectStandardInput=true;
        info.RedirectStandardOutput=true;
        info.RedirectStandardError=true;
        info.StandardOutputEncoding=Encoding.UTF8;
        info.StandardErrorEncoding=Encoding.UTF8;
        return Process.Start(info);
    }
    [STAThread] static int Main(string[] args) {
        bool test=Array.IndexOf(args,"--self-test")>=0;
        bool view=Array.IndexOf(args,"--check-window")>=0;
        AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs e) {
            var name=new AssemblyName(e.Name).Name;
            if(name!="Microsoft.Web.WebView2.Core" && name!="Microsoft.Web.WebView2.WinForms")return null;
            return Assembly.LoadFrom(Path.Combine(Data,name+".dll"));
        };
        try {
            if(test) {
                using (var p=StartEngine(true)) {
                    Task<string> output=p.StandardOutput.ReadToEndAsync(),err=p.StandardError.ReadToEndAsync();
                    if(!p.WaitForExit(120000)){p.Kill();return 3;}
                    Console.WriteLine(output.Result);Console.Error.WriteLine(err.Result);
                    return p.ExitCode;
                }
            }
            try{ SetProcessDpiAwarenessContext(new IntPtr(-4)); }catch(EntryPointNotFoundException){}
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using(var session=new System.Threading.Mutex(false,@"Local\DeepSnookerOffline-Game")){
                bool owned;
                try{owned=session.WaitOne(0);}catch(System.Threading.AbandonedMutexException){owned=true;}
                if(!owned){
                    if(!view)MessageBox.Show("游戏已经打开，请切换到现有窗口继续。","DeepSnooker");
                    return 4;
                }
                try{return Run(view);}finally{session.ReleaseMutex();}
            }
        } catch(Exception e) {
            if(test||view) Console.Error.WriteLine(e);
            else MessageBox.Show("启动失败，请检查游戏文件是否完整。\n"+e.Message,"DeepSnooker");
            return 1;
        }
    }
    static int Run(bool check) {
        using(var form=new GameWindow(check)){Application.Run(form); return form.Result;}
    }
}

sealed class GameWindow:Form {
    private readonly bool check;
    private Process engine;
    private WebView2 game;
    private bool closing,fullscreen;
    private FormWindowState oldState;
    private Rectangle oldBounds;
    private string origin;
    internal int Result;
    private readonly Label splash = new Label();
    public GameWindow(bool verify) {
        check=verify;Result=check?2:0;
        Text="DeepSnooker  ·  离线版";
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor=Color.FromArgb(8,22,18);
        StartPosition=FormStartPosition.CenterScreen;
        Rectangle screen=Screen.PrimaryScreen.WorkingArea;
        ClientSize=new Size(Math.Min(1440,(int)(screen.Width*.88)),Math.Min(900,(int)(screen.Height*.85)));
        MinimumSize=new Size(720,480);
        if(check){ShowInTaskbar=false;Opacity=0;}
        splash.Dock=DockStyle.Fill;
        splash.TextAlign=ContentAlignment.MiddleCenter;
        splash.Font=new Font("Microsoft YaHei UI",15);
        splash.ForeColor=Color.FromArgb(236,203,148);
        splash.Text="DeepSnooker\n正在准备离线球桌…";
        Controls.Add(splash);
        Shown+=Launch;
    }
    async void Launch(object sender,EventArgs e) {
        try {
            CoreWebView2Environment.SetLoaderDllFolderPath(Program.Data);
            engine=Program.StartEngine(false);
            var log=engine.StandardError.ReadToEndAsync();
            var ready=engine.StandardOutput.ReadLineAsync();
            if(await Task.WhenAny(ready,Task.Delay(90000))!=ready) throw new TimeoutException("游戏引擎没有及时响应。");
            string line=await ready;
            if(closing)return;
            if(line==null){var detail=await log;throw new Exception(check?detail:"引擎启动失败，请重新解压完整游戏包。");}
            var split=line.Split(' ');
            if(split.Length!=2||!split[0].StartsWith("http://127.0.0.1:"))throw new Exception("无效的引擎启动响应。");
            origin=split[0]+"/";
            engine.Exited+=delegate {
                if(!closing && IsHandleCreated) BeginInvoke((Action)(()=>{if(!closing)Error("本机游戏进程已结束，请重新启动游戏。");}));
            };
            engine.EnableRaisingEvents=true;
            var opt=new CoreWebView2EnvironmentOptions();
            opt.AdditionalBrowserArguments="--disable-background-networking --disable-sync --disable-component-update --no-first-run";
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Program.UserData,"WebView"),opt);
            if(closing)return;
            game=new WebView2{Dock=DockStyle.Fill,DefaultBackgroundColor=BackColor};
            Controls.Add(game);splash.BringToFront();
            await game.EnsureCoreWebView2Async(env);
            if(closing)return;
            var core=game.CoreWebView2;
            core.Settings.AreDevToolsEnabled=false;
            core.Settings.IsStatusBarEnabled=false;
            core.Settings.IsZoomControlEnabled=false;
            core.Settings.AreDefaultContextMenusEnabled=false;
            core.Settings.AreBrowserAcceleratorKeysEnabled=false;
            core.Settings.IsPasswordAutosaveEnabled=false;
            core.Settings.IsGeneralAutofillEnabled=false;
            core.Settings.IsWebMessageEnabled=false;
            core.Settings.AreHostObjectsAllowed=false;
            core.NewWindowRequested+=(s,a)=>{a.Handled=true;if(a.Uri.StartsWith(origin))core.Navigate(a.Uri);};
            core.NavigationStarting+=(s,a)=>{if(!a.Uri.StartsWith(origin))a.Cancel=true;};
            core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
            core.WebResourceRequested+=(s,a)=>{
                string u=a.Request.Uri;
                if(!u.StartsWith(origin)&&!u.StartsWith("blob:"+origin)&&!u.StartsWith("data:"))
                    a.Response=env.CreateWebResourceResponse(Stream.Null,403,"Offline","");
            };
            core.PermissionRequested+=(s,a)=>a.State=CoreWebView2PermissionState.Deny;
            core.ContainsFullScreenElementChanged+=(s,a)=>Full(core.ContainsFullScreenElement);
            core.NavigationCompleted+=(s,a)=>{
                if(closing)return;
                if(a.IsSuccess){splash.Hide();game.Focus();}
                else if(a.WebErrorStatus!=CoreWebView2WebErrorStatus.OperationCanceled)Error("本机球桌加载失败。"+a.WebErrorStatus);
            };
            var manager=core.CookieManager;
            var cookie=manager.CreateCookie("DSOffline",split[1],"127.0.0.1","/");
            cookie.IsHttpOnly=true;
            cookie.SameSite=CoreWebView2CookieSameSiteKind.Strict;
            manager.AddOrUpdateCookie(cookie);
            core.Navigate(origin);
            if(check)await CheckWindow(core);
        } catch(WebView2RuntimeNotFoundException){Error("此电脑缺少 Microsoft Edge WebView2 运行时，请安装后再打开游戏。");}
          catch(Exception ex){if(!closing)Error(check?ex.ToString():ex.Message);}
    }
    async Task WaitFor(CoreWebView2 core,string expression) {
        for(int i=0;i<240 && !closing;i++){
            await Task.Delay(200);
            if(await core.ExecuteScriptAsync("!!("+expression+")")=="true")return;
        }
        throw new Exception("Window test timeout: "+expression);
    }
    async Task CheckWindow(CoreWebView2 core){
        await WaitFor(core,"document.querySelector('#home .primary')");
        await core.ExecuteScriptAsync("document.querySelector('#home .primary').click()");
        await WaitFor(core,"location.pathname==='/match'&&document.querySelector('#start:enabled')");
        await core.ExecuteScriptAsync("document.querySelector('#start').click()");
        await WaitFor(core,"location.pathname==='/game' && document.querySelector('canvas') && Array.from(document.querySelectorAll('canvas')).some(c=>c.width>500 && c.height>200 && c.getContext('webgl2'))");
        await Task.Delay(800);
        Console.WriteLine("WebView2 OK / home / match / game / WebGL2");
        Result=0; Close();
    }
    void Full(bool on) {
        if(on==fullscreen)return;
        fullscreen=on;
        if(on) {
            oldState=WindowState;
            oldBounds=oldState==FormWindowState.Normal?Bounds:RestoreBounds;
            var display=Screen.FromControl(this);
            WindowState=FormWindowState.Normal;FormBorderStyle=FormBorderStyle.None;Bounds=display.Bounds;
        }else {
            FormBorderStyle=FormBorderStyle.Sizable;Bounds=oldBounds;WindowState=oldState;
        }
    }
    void Error(string message){
        if(closing)return;
        if(check)Console.Error.WriteLine(message);
        else MessageBox.Show(this,message,"DeepSnooker",MessageBoxButtons.OK,MessageBoxIcon.Warning);
        Result=1; Close();
    }
    protected override void OnFormClosing(FormClosingEventArgs e){
        if(!check && Result==0 && e.CloseReason==CloseReason.UserClosing && game!=null &&
           game.Source!=null && Array.IndexOf(new[]{"/game","/studio","/flat","/en/game","/en/studio","/en/flat"},game.Source.AbsolutePath)>=0){
            if(MessageBox.Show(this,"退出后当前球局将结束。确定退出？","DeepSnooker",
                MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes){e.Cancel=true;return;}
        }
        closing=true;
        if(engine!=null){
            try{engine.StandardInput.Close();if(!engine.WaitForExit(1800))engine.Kill();}catch(InvalidOperationException){}
            engine.Dispose();
        }
        base.OnFormClosing(e);
    }
}
