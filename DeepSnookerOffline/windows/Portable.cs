using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Diagnostics;
using System.Windows.Forms;
[assembly:AssemblyTitle("DeepSnooker")]
[assembly:AssemblyProduct("DeepSnooker 离线版")]
[assembly:AssemblyVersion("0.8.1.1")]
[assembly:AssemblyFileVersion("0.8.1.1")]
static class Portable {
    [STAThread] static int Main(string[] args) {
        bool check=args.Length==1 && (args[0]=="--self-test" || args[0]=="--check-window");
        try{
            string path=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DeepSnookerOffline","packages");
            Directory.CreateDirectory(path);
            var asm=Assembly.GetExecutingAssembly();
            string dest=Path.Combine(path,BuildId.Hash);
            if(!File.Exists(Path.Combine(dest,"complete"))){
                string temp=Path.Combine(path,"stage-"+Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(temp);
                using(var raw=asm.GetManifestResourceStream("game.zip"))
                using(var zip=new ZipArchive(raw,ZipArchiveMode.Read)){
                    zip.ExtractToDirectory(temp);
                }
                File.WriteAllText(Path.Combine(temp,"complete"),BuildId.Hash);
                try{Directory.Move(temp,dest);}
                catch(IOException){if(!File.Exists(Path.Combine(dest,"complete")))throw;}
            }
            var dir=Path.Combine(dest,"DeepSnooker");
            var start=new ProcessStartInfo(Path.Combine(dir,"DeepSnooker.exe"),check?args[0]:"");
            start.WorkingDirectory=dir;start.UseShellExecute=false;
            start.CreateNoWindow=true;start.RedirectStandardError=check;start.RedirectStandardOutput=check;
            using(var game=Process.Start(start)){
                if(!check)return 0;
                var stdout=game.StandardOutput.ReadToEndAsync();
                var stderr=game.StandardError.ReadToEndAsync();
                game.WaitForExit();
                Console.WriteLine(stdout.Result);Console.Error.WriteLine(stderr.Result);
                return game.ExitCode;
            }
        }catch(Exception e) {
            if(check)Console.Error.WriteLine(e);
            else MessageBox.Show("无法准备离线游戏。请检查磁盘空间，或使用 ZIP 版。\n"+e.Message,"DeepSnooker");
            return 1;
        }
    }
}
