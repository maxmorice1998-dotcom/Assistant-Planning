using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed class InstallerForm : Form
{
    private readonly Label status = new Label();
    private readonly Label[] stepTitles = new Label[4];
    private readonly Label[] stepMarks = new Label[4];
    private readonly Panel[] segments = new Panel[4];
    private readonly Label footer = new Label();
    private bool installing;
    private static Action<int, string> report;
    private static readonly Color Ink = Color.FromArgb(29, 29, 31);
    private static readonly Color Muted = Color.FromArgb(99, 99, 105);
    private static readonly Color Accent = Color.FromArgb(0, 94, 196);
    private static readonly Color Canvas = Color.FromArgb(242, 242, 247);
    private static readonly string InstallLog = Path.Combine(Path.GetTempPath(), "Assistant-Planning-install-" + Process.GetCurrentProcess().Id + ".log");
    private static void Log(string message) { try { File.AppendAllText(InstallLog, DateTime.UtcNow.ToString("o") + " " + message + Environment.NewLine, new UTF8Encoding(false)); } catch { } }
    private static Icon LoadFlame() { try { using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("assistant-planning.ico")) { if (stream == null) return null; using (Icon icon = new Icon(stream, 64, 64)) return (Icon)icon.Clone(); } } catch { return null; } }
    private static Label Caption(string text, int x, int y, int w, int h, float size, Color color, bool bold = false) {
        return new Label { Text = text, Bounds = new Rectangle(x,y,w,h), Font = new Font("Segoe UI",size,bold ? FontStyle.Bold : FontStyle.Regular), ForeColor=color, BackColor=Color.Transparent, TextAlign=ContentAlignment.MiddleLeft, AutoEllipsis=true };
    }

    public InstallerForm()
    {
        string version = Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
        Text = "Assistant Planning";
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(600, 440);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Canvas;
        Font = new Font("Segoe UI", 10F);
        Icon flame = LoadFlame();
        if (flame != null) Icon = flame;
        Panel header = new Panel { Bounds = new Rectangle(0,0,600,94), BackColor=Color.White };
        Controls.Add(header);
        if (flame != null) header.Controls.Add(new PictureBox { Image=flame.ToBitmap(), Bounds=new Rectangle(25,20,54,54), SizeMode=PictureBoxSizeMode.Zoom, AccessibleName="Flamme UDSP 14" });
        header.Controls.Add(Caption("Assistant Planning", 94,16,480,36,23,Ink,true));
        header.Controls.Add(Caption("UDSP 14  ·  Service formation", 96,53,460,24,10,Muted));
        Panel card = new Panel { Bounds=new Rectangle(24,111,552,269), BackColor=Color.White };
        Controls.Add(card);
        card.Controls.Add(Caption("Installation",22,13,440,30,16,Ink,true));
        card.Controls.Add(Caption("v"+version,434,16,92,24,10,Muted));
        status.SetBounds(23,50,506,30);
        status.Font = new Font("Segoe UI",10.5F);
        status.ForeColor = Muted;
        status.AutoEllipsis = true;
        status.AccessibleName = "État de l'installation";
        card.Controls.Add(status);
        string[] labels = { "Préparer le package", "Installer les fichiers", "Configurer Windows", "Démarrer Assistant Planning" };
        for(int i=0;i<4;i++) {
            segments[i]=new Panel { Bounds=new Rectangle(23+i*128,94,120,5), BackColor=Color.FromArgb(229,229,234) };
            card.Controls.Add(segments[i]);
            stepMarks[i]=Caption("○",24,113+i*31,27,27,13,Muted,true);
            stepTitles[i]=Caption(labels[i],56,113+i*31,460,27,10.5F,Muted);
            card.Controls.Add(stepMarks[i]); card.Controls.Add(stepTitles[i]);
        }
        footer.SetBounds(25,390,550,31);
        footer.Font=new Font("Segoe UI",9F);
        footer.ForeColor=Muted;
        footer.Text="Installation pour ce compte Windows. Vos réglages sont conservés.";
        footer.TextAlign=ContentAlignment.MiddleCenter;
        footer.AutoEllipsis=true;
        Controls.Add(footer);
        SetStage(0,"Préparation des composants…");
        FormClosing += (s,e) => { if(installing && e.CloseReason == CloseReason.UserClosing) e.Cancel=true; };
        Shown += BeginInstall;
    }

    private void SetStage(int stage,string message)
    {
        status.Text=message;
        for(int i=0;i<4;i++){
            bool done=i<stage, active=i==stage;
            stepMarks[i].Text=done?"✓":active?"●":"○";
            stepMarks[i].ForeColor=done?Color.FromArgb(36,133,67):active?Accent:Muted;
            stepTitles[i].ForeColor=active?Ink:Muted;
            segments[i].BackColor=(done||active)?Accent:Color.FromArgb(229,229,234);
        }
    }

    private static void ReportStage(int stage,string message)
    {
        Action<int,string> callback=report;
        if(callback!=null)callback(stage,message);
    }

    private async void BeginInstall(object sender, EventArgs e)
    {
        installing=true;
        report=(step,message)=>{ if(!IsDisposed && IsHandleCreated)try{BeginInvoke((Action)(()=>SetStage(step,message)));}catch(InvalidOperationException){} };
        try
        {
            await Task.Run(new Action(Install));
            SetStage(4,"Installation terminée. Assistant Planning est prêt.");
            footer.Text="Le programme va s'ouvrir automatiquement.";
            installing=false;
            var timer = new Timer { Interval = 1800 };
            timer.Tick += (s,a)=> { timer.Stop(); timer.Dispose(); Close(); };
            timer.Start();
        }
        catch (Exception error)
        {
            installing=false;
            Environment.ExitCode=1;
            Log(error.ToString());
            status.Text="Installation interrompue.";
            status.ForeColor=Color.FromArgb(180,35,42);
            footer.Text="Consultez le message d'erreur pour réessayer.";
            MessageBox.Show(this,"L'installation n'a pas pu être terminée. Fermez Assistant Planning s'il est ouvert, puis réessayez.\n\n"+error.Message+"\n\nJournal : "+InstallLog,"Assistant Planning",MessageBoxButtons.OK,MessageBoxIcon.Error);
        }
        finally { report=null; }
    }


    private static string AppRoot
    {
        get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Assistant Planning"); }
    }

    private static string ReadPayloadToTemp()
    {
        const int footerSize = 16;
        string self = Process.GetCurrentProcess().MainModule.FileName;
        using (FileStream input = File.OpenRead(self))
        {
            if (input.Length < footerSize) throw new InvalidDataException("Package absent.");
            input.Seek(-footerSize, SeekOrigin.End);
            byte[] footer = new byte[footerSize];
            ReadFully(input, footer, 0, footer.Length);
            string magic = Encoding.ASCII.GetString(footer, 0, 8);
            if (magic != "SDISPKG1") throw new InvalidDataException("Package invalide.");
            long length = BitConverter.ToInt64(footer, 8);
            long start = input.Length - footerSize - length;
            if (length <= 0 || start < 0 || start > input.Length) throw new InvalidDataException("Package invalide.");

            string zip = Path.Combine(Path.GetTempPath(), "Assistant-Planning-package-" + Guid.NewGuid().ToString("N") + ".zip");
            input.Seek(start, SeekOrigin.Begin);
            using (FileStream output = File.Create(zip))
            {
                CopyBytes(input, output, length);
            }
            return zip;
        }
    }

    private static void ExtractSafe(string zip, string destination)
    {
        Directory.CreateDirectory(destination);
        string root = Path.GetFullPath(destination).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        using (FileStream file = File.OpenRead(zip))
        using (ZipArchive archive = new ZipArchive(file, ZipArchiveMode.Read))
        {
            foreach (ZipArchiveEntry entry in archive.Entries)
            {
                string target = Path.GetFullPath(Path.Combine(destination, entry.FullName.Replace('/', Path.DirectorySeparatorChar)));
                if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("Package invalide.");
                if (String.IsNullOrEmpty(entry.Name))
                {
                    Directory.CreateDirectory(target);
                    continue;
                }
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                using (Stream source = entry.Open())
                using (FileStream output = File.Create(target))
                {
                    source.CopyTo(output);
                }
            }
        }
    }

    private static void Install()
    {
        Log("START " + Process.GetCurrentProcess().MainModule.FileName);
        ReportStage(0, "Préparation du package…");
        string tempZip = ReadPayloadToTemp();
        try
        {
            InstallPackage(tempZip, AppRoot, ShortcutPaths(), delegate(string app) {
                Process.Start(new ProcessStartInfo(app) { WorkingDirectory = AppRoot, UseShellExecute = true });
            });
            Log("SUCCESS " + AppRoot);
        }
        finally { TryDelete(tempZip); }
    }

    private static void InstallPackage(string zip, string destination, string[] shortcuts, Action<string> launch)
    {
        string tempRoot = destination + ".install-" + Guid.NewGuid().ToString("N");
        string backup = destination + ".backup-" + Guid.NewGuid().ToString("N");
        bool movedOld = false;
        bool installedNew = false;
        int touchedShortcuts = 0;
        byte[][] oldShortcuts = new byte[shortcuts.Length][];
        try
        {
            for (int i = 0; i < shortcuts.Length; i++)
                oldShortcuts[i] = File.Exists(shortcuts[i]) ? File.ReadAllBytes(shortcuts[i]) : null;
            ReportStage(1, "Extraction et vérification des fichiers…");
            ExtractSafe(zip, tempRoot);
            Log("EXTRACTED " + tempRoot);
            string app = Path.Combine(tempRoot, "SDIS-Collegues.exe");
            string node = Path.Combine(tempRoot, "runtime", "node", "node.exe");
            if (!File.Exists(app) || !File.Exists(node) || !Directory.Exists(Path.Combine(tempRoot, "runtime", "browser")))
                throw new InvalidDataException("Package incomplet.");

            if (Directory.Exists(destination))
            {
                StopInstalledProcesses(destination);
                MoveOldInstallation(destination, backup);
                movedOld = true;
            }
            Directory.Move(tempRoot, destination);
            installedNew = true;
            tempRoot = null;
            app = Path.Combine(destination, "SDIS-Collegues.exe");
            ReportStage(2, "Création des raccourcis et de la tâche automatique…");
            for (int i = 0; i < shortcuts.Length; i++)
            {
                touchedShortcuts = i + 1;
                bool isStartup = String.Equals(Path.GetFileName(Path.GetDirectoryName(shortcuts[i])), "Startup", StringComparison.OrdinalIgnoreCase);
                CreateShortcut(shortcuts[i], app);
            }
            ConfigureBackgroundTask(destination);
            RegisterUninstall(destination);
            Log("INSTALLED " + destination);
            ReportStage(3, "Ouverture du programme…");
            launch(app);
            // Keep the previous installation for recovery; user data stays intact.
        }
        catch (Exception installError)
        {
            Exception rollbackError = null;
            try
            {
                if (installedNew && Directory.Exists(destination)) Directory.Delete(destination, true);
                if (movedOld) Directory.Move(backup, destination);
            }
            catch (Exception error) { rollbackError = error; }
            for (int i = 0; i < touchedShortcuts; i++)
            {
                try
                {
                    if (oldShortcuts[i] == null) File.Delete(shortcuts[i]);
                    else File.WriteAllBytes(shortcuts[i], oldShortcuts[i]);
                }
                catch (Exception error) { rollbackError = error; }
            }
            if (rollbackError != null)
                throw new IOException("Restauration incomplète. Sauvegarde conservée si présente : " + backup,
                    new AggregateException(installError, rollbackError));
            throw;
        }
        finally
        {
            TryDelete(tempRoot);
        }
    }

    private static void StopInstalledProcesses(string destination)
    {
        string root = Path.GetFullPath(destination).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        int self = Process.GetCurrentProcess().Id;
        foreach (Process process in Process.GetProcesses())
        {
            using (process)
            {
                try
                {
                    if (process.Id == self) continue;
                    string executable = Path.GetFullPath(process.MainModule.FileName);
                    if (!executable.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;
                    Log("CLOSE " + executable + " PID=" + process.Id);
                    if (process.CloseMainWindow() && process.WaitForExit(2000)) continue;
                    if (!process.HasExited) process.Kill();
                    if (!process.WaitForExit(5000)) throw new IOException("Un processus de l'ancienne installation ne se ferme pas : " + executable);
                }
                catch (System.ComponentModel.Win32Exception) { }
                catch (InvalidOperationException) { }
            }
        }
    }

    private static void MoveOldInstallation(string destination, string backup)
    {
        for (int attempt = 0; ; attempt++)
        {
            try { Directory.Move(destination, backup); return; }
            catch (IOException) { if (attempt >= 9) throw; }
            catch (UnauthorizedAccessException error)
            {
                if (attempt >= 9) throw new IOException("Windows refuse le remplacement du dossier " + destination + ". Les fichiers de l'ancienne installation ont été conservés. Vérifiez les autorisations du dossier ou le blocage par l'antivirus.", error);
            }
            System.Threading.Thread.Sleep(300);
        }
    }


    private static string[] ShortcutPaths()
    {
        string programs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Microsoft", "Windows", "Start Menu", "Programs");
        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        return new string[] { Path.Combine(programs, "Assistant Planning.lnk"),
            Path.Combine(desktop, "Assistant Planning.lnk") };
    }

    private static void CreateShortcut(string path, string target)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path));
        Type shellType = Type.GetTypeFromProgID("WScript.Shell");
        dynamic shell = Activator.CreateInstance(shellType);
        dynamic link = shell.CreateShortcut(path);
        link.TargetPath = target;
        link.WorkingDirectory = Path.GetDirectoryName(target);
        link.IconLocation = target + ",0";
        link.Description = "Assistant Planning";
        link.Save();
    }

    private static void ConfigureBackgroundTask(string destination)
    {
        try
        {
            string script = Path.Combine(destination, "configure-background-task.ps1");
            string windir = Environment.GetEnvironmentVariable("WINDIR") ?? "C:\\Windows";
            string powershell = Path.Combine(windir, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
            if (!File.Exists(script) || !File.Exists(powershell)) throw new IOException("Composant de démarrage automatique absent.");
            using(Process process=Process.Start(new ProcessStartInfo {
                FileName = powershell,
                Arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" + script + "\" -InstallRoot \"" + destination + "\"",
                WorkingDirectory = destination,
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden
            })) { process.WaitForExit(); if(process.ExitCode!=0) throw new IOException("Configuration du démarrage automatique impossible."); }
        }
        catch (Exception error) { throw new IOException("Installation du démarrage automatique impossible.",error); }
    }

    // Windows Installed Apps and the in-app button invoke the same confirmation flow.
    private static void RegisterUninstall(string destination)
    {
        try {
            string script=Path.Combine(destination,"register-uninstall.ps1");
            if(!File.Exists(script))return;
            string ps=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"System32","WindowsPowerShell","v1.0","powershell.exe");
            using(var p=Process.Start(new ProcessStartInfo(ps,"-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File \""+script+"\" -InstallRoot \""+destination+"\""){WorkingDirectory=destination,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden})) {
                if(!p.WaitForExit(20000)||p.ExitCode!=0)Log("UNINSTALL_REGISTRATION_NOT_CONFIRMED; in-app uninstall available.");
            }
        } catch { Log("UNINSTALL_REGISTRATION_NOT_CONFIRMED; in-app uninstall available."); }
    }
    private static void ReadFully(Stream input, byte[] buffer, int offset, int count)
    {
        while (count > 0)
        {
            int read = input.Read(buffer, offset, count);
            if (read <= 0) throw new EndOfStreamException();
            offset += read;
            count -= read;
        }
    }

    private static void CopyBytes(Stream input, Stream output, long count)
    {
        byte[] buffer = new byte[1024 * 1024];
        while (count > 0)
        {
            int wanted = (int)Math.Min(buffer.Length, count);
            int read = input.Read(buffer, 0, wanted);
            if (read <= 0) throw new EndOfStreamException();
            output.Write(buffer, 0, read);
            count -= read;
        }
    }

    private static void TryDelete(string path)
    {
        if (String.IsNullOrEmpty(path)) return;
        try
        {
            if (File.Exists(path)) File.Delete(path);
            else if (Directory.Exists(path)) Directory.Delete(path, true);
        }
        catch { }
    }
}

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new InstallerForm());
    }
}
