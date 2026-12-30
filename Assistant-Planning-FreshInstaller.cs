
using System;
using System.IO;
using System.Net;
using System.Text;
using System.Security.Cryptography;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Threading.Tasks;
using System.Reflection;
using System.Collections.Generic;

internal sealed class InstallFailure:IOException {public readonly bool Retryable;public InstallFailure(string message,bool retryable=false):base(message){Retryable=retryable;}}
internal static class FreshInstaller
{
    static readonly Color Ink=Color.FromArgb(26,39,57), Muted=Color.FromArgb(83,98,118), Accent=Color.FromArgb(25,84,189), Canvas=Color.FromArgb(245,247,250);
    static string App { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Assistant Planning"); } }
    static bool HasLocalLock(){string data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SDIS-Bot-Collegues");foreach(string name in new[]{"sync.lock","sync-worker.lock","update.lock","support-send.lock","support-data.lock","diagnostic-send.lock","sync-error-mail.lock",".dendreo-write.lock"})if(File.Exists(Path.Combine(data,name))||Directory.Exists(Path.Combine(data,name)))return true;return false;}
    static string Q(string value){return "\""+value+"\"";}
    static string Hash(string file){using(var sha=SHA256.Create())using(var stream=File.OpenRead(file))return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();}
    static bool Trusted(Uri uri,bool first)
    {
        if(uri==null||!uri.IsAbsoluteUri||uri.Scheme!="https"||!uri.IsDefaultPort||!String.IsNullOrEmpty(uri.UserInfo)||!String.IsNullOrEmpty(uri.Fragment))return false;
        string host=uri.Host.ToLowerInvariant();
        if(first)return uri.AbsoluteUri==FreshInstallerRelease.PackageUrl;
        return host=="objects.githubusercontent.com"||host=="release-assets.githubusercontent.com"||host=="github-releases.githubusercontent.com"||
            (host=="github.com"&&uri.AbsolutePath==new Uri(FreshInstallerRelease.PackageUrl).AbsolutePath);
    }
    static void Download(string destination,Action<int,string> progress)
    {
        Uri address=new Uri(FreshInstallerRelease.PackageUrl);if(!Trusted(address,true))throw new InstallFailure("Canal de téléchargement non reconnu.");
        var deadline=DateTime.UtcNow.AddMinutes(15);
        for(int hops=0;hops<6;hops++)
        {
            if(!Trusted(address,hops==0))throw new InstallFailure("Redirection hors du canal officiel.");
            var request=(HttpWebRequest)WebRequest.Create(address);
            request.AllowAutoRedirect=false;request.Timeout=60000;request.ReadWriteTimeout=60000;request.UserAgent="AssistantPlanningInstaller/"+FreshInstallerRelease.Version;
            request.AutomaticDecompression=DecompressionMethods.None;
            using(var response=(HttpWebResponse)request.GetResponse())
            {
                int status=(int)response.StatusCode;
                if(status>=300&&status<400)
                {
                    Uri next;string location=response.Headers["Location"];
                    if(String.IsNullOrEmpty(location)||!Uri.TryCreate(address,location,out next)||!Trusted(next,false))throw new InstallFailure("Redirection non autorisée.");
                    address=next;continue;
                }
                if(status!=200||(response.ContentLength>=0&&response.ContentLength!=FreshInstallerRelease.PackageSize))throw new InstallFailure("Taille de téléchargement incorrecte.");
                using(var input=response.GetResponseStream())using(var output=new FileStream(destination,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                {
                    long count=0;var buffer=new byte[1024*1024];int n;var last=DateTime.MinValue;
                    while((n=input.Read(buffer,0,buffer.Length))>0)
                    {
                        if(DateTime.UtcNow>deadline||count+n>FreshInstallerRelease.PackageSize)throw new InstallFailure("Téléchargement interrompu ou trop volumineux.");
                        output.Write(buffer,0,n);count+=n;
                        if((DateTime.UtcNow-last).TotalMilliseconds>150){progress((int)Math.Min(64,count*64/FreshInstallerRelease.PackageSize),"Téléchargement du paquet officiel");last=DateTime.UtcNow;}
                    }
                    output.Flush(true);
                    if(count!=FreshInstallerRelease.PackageSize)throw new InstallFailure("Téléchargement incomplet. Réessayez.",true);
                }
                if(!String.Equals(Hash(destination),FreshInstallerRelease.PackageSha256,StringComparison.OrdinalIgnoreCase))throw new InstallFailure("Empreinte du paquet incorrecte. Aucun fichier installé.");
                return;
            }
        }
        throw new InstallFailure("Trop de redirections.");
    }
    static void Resource(string name,string destination)
    {
        using(Stream src=Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        {if(src==null)throw new InstallFailure("Composant d'installation manquant.");using(var dst=new FileStream(destination,FileMode.CreateNew,FileAccess.Write)){src.CopyTo(dst);dst.Flush(true);}}
    }
    static string Failure(string code)
    {
        switch(code)
        {
            case "INSTALL_EXISTS":return "Assistant Planning est déjà présent. S’il fonctionne, utilisez sa mise à jour intégrée ou la migration. Après une installation interrompue, ne supprimez rien et demandez une assistance.";
            case "OPERATION_ACTIVE":return "Une opération est en cours ou interrompue. Attendez sa fin. Si le blocage persiste, ne supprimez ni données ni sauvegardes ; contactez le distributeur.";
            case "TASK_EXISTS":case "REGISTRY_EXISTS":case "SHORTCUT_EXISTS":return "Des éléments d'une installation précédente existent. Ils sont conservés. Une vérification est nécessaire.";
            case "RECOVERY_REQUIRED":return "Une vérification manuelle est nécessaire. Ne supprimez aucun fichier, verrou ou sauvegarde. Contactez le distributeur avec le code affiché, sans identifiants.";
            case "DATA_UNVERIFIED":return "Les réglages locaux n'ont pas pu être vérifiés. Ils sont conservés.";
            case "DISK_SPACE":return "Espace disque insuffisant.";
            case "PACKAGE_PATH_TOO_LONG":return "Le chemin du dossier Windows est trop long. Aucun remplacement n'a été effectué. Contactez le distributeur sans déplacer ni supprimer vos fichiers.";
            case "PATH_INVALID":case "REPARSE_POINT":case "PACKAGE_PATH":return "Chemin d'installation non compatible ou non vérifié.";
            case "PACKAGE_PRIVATE_PATH":case "PACKAGE_INTEGRITY":case "PACKAGE_INCOMPLETE":case "VERSION_MISMATCH":case "MANIFEST_INVALID":return "Le paquet ne peut pas être validé. Aucun remplacement n'est autorisé.";
            case "HEALTH_FAILED":case "HEALTH_TIMEOUT":return "Le logiciel n'a pas passé le contrôle de démarrage. L'installation est annulée.";
            case "INTEGRATION_FAILED":case "TASK_UNVERIFIED":case "REGISTRY_UNVERIFIED":return "Une étape Windows n'a pas pu être validée. Les réglages sont conservés.";
            default:return "Installation non confirmée. Réessayez ou contactez le distributeur.";
        }
    }
    static void RunEngine(string script,string package,string work,string fixtureRoot,Action<int,string> progress,out bool engineExited)
    {
        engineExited=false;
            string powershell=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"System32","WindowsPowerShell","v1.0","powershell.exe");
            string args="-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "+Q(script)+" -Package "+Q(package)+" -ExpectedVersion "+FreshInstallerRelease.Version+" -ExpectedSha256 "+FreshInstallerRelease.PackageSha256+" -ExpectedSize "+FreshInstallerRelease.PackageSize;
            if(!String.IsNullOrEmpty(fixtureRoot)){if(!FreshInstallerRelease.FixtureOnly)throw new InstallFailure("Mode test interdit.");args+=" -FixtureRoot "+Q(fixtureRoot);}
            var psi=new ProcessStartInfo(powershell,args){WorkingDirectory=work,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8};
            using(var process=new Process{StartInfo=psi})
            {
                string result=null;var stage=65;var guard=new object();
                process.OutputDataReceived+=(s,e)=>{if(e.Data==null)return;if(e.Data.StartsWith("AP_STAGE|",StringComparison.Ordinal)){stage=Math.Min(97,stage+5);progress(stage,e.Data.Substring(9));}else if(e.Data.StartsWith("{",StringComparison.Ordinal))lock(guard){result=e.Data;}};
                process.ErrorDataReceived+=(s,e)=>{}; // Never pass paths or raw exception text to the UI.
                if(!process.Start())throw new InstallFailure("Le moteur d'installation ne peut pas démarrer.");
                process.BeginOutputReadLine();process.BeginErrorReadLine();
                if(!process.WaitForExit(900000))throw new InstallFailure("Le moteur continue peut-être en arrière-plan. Ne relancez pas l'installation et contactez le distributeur.");
                process.WaitForExit();engineExited=true;
                Dictionary<string,object> parsed=null;try{lock(guard){if(result!=null)parsed=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(result);}}catch{}
                if(process.ExitCode!=0||parsed==null||!parsed.ContainsKey("ok")||!(parsed["ok"] is bool)||(bool)parsed["ok"]!=true)
                    {string code=parsed!=null&&parsed.ContainsKey("code")?Convert.ToString(parsed["code"]):"";if(!System.Text.RegularExpressions.Regex.IsMatch(code,@"^[A-Z_]{3,48}$"))code="INSTALL_FAILED";throw new InstallFailure(Failure(code)+" Code : "+code+".");}
            }
    }

    static int RunFixture(string requested)
    {
        if(!FreshInstallerRelease.FixtureOnly)return 3;
        string root;
        try{root=Path.GetFullPath(requested).TrimEnd(Path.DirectorySeparatorChar);}catch{return 3;}
        if(!String.Equals(root,Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory).TrimEnd(Path.DirectorySeparatorChar),StringComparison.OrdinalIgnoreCase))return 3;
        string parent=Path.GetDirectoryName(root);
        if(String.IsNullOrEmpty(parent)||!System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(root),@"^\.(?:fresh-install-fixture|uninstall-fixture)-[0-9a-f]{32}$")||
            !File.Exists(Path.Combine(root,"FIXTURE_ONLY"))||!File.Exists(Path.Combine(parent,"DEV_ONLY")))return 3;
        if((File.GetAttributes(root)&FileAttributes.ReparsePoint)!=0||(File.GetAttributes(parent)&FileAttributes.ReparsePoint)!=0)return 3;
        string package=Path.Combine(root,"AssistantPlanning-app.zip"),script=Path.Combine(parent,".bootstrap-fixture-"+Guid.NewGuid().ToString("N")+".ps1"),proof=Path.Combine(root,"bootstrap-fixture-proof.json");
        bool engineExited=false;int stages=0;
        try
        {
            if(File.Exists(proof)||!File.Exists(package)||new FileInfo(package).Length!=FreshInstallerRelease.PackageSize||!String.Equals(Hash(package),FreshInstallerRelease.PackageSha256,StringComparison.OrdinalIgnoreCase))return 4;
            Resource("fresh-install.ps1",script);
            RunEngine(script,package,root,root,(value,message)=>System.Threading.Interlocked.Increment(ref stages),out engineExited);
            if(stages<6||!File.Exists(Path.Combine(root,"Assistant Planning","SDIS-Collegues.exe")))return 4;
            string result=new JavaScriptSerializer().Serialize(new Dictionary<string,object>{{"ok",true},{"stages",stages},{"hidden",true}});
            using(var output=new FileStream(proof,FileMode.CreateNew,FileAccess.Write)){byte[] bytes=Encoding.UTF8.GetBytes(result);output.Write(bytes,0,bytes.Length);}
            return 0;
        }catch{return 4;}
        finally{if(engineExited){try{if(File.Exists(script))File.Delete(script);}catch{}}}
    }
    static void Install(Action<int,string> progress)
    {
        if(!Environment.Is64BitOperatingSystem||!Environment.Is64BitProcess)throw new InstallFailure("Cette version nécessite Windows x64.");
        if(HasLocalLock())throw new InstallFailure(Failure("OPERATION_ACTIVE"));
        if(Directory.Exists(App)||File.Exists(App))throw new InstallFailure(Failure("INSTALL_EXISTS"));
        if(!String.IsNullOrEmpty(Environment.GetEnvironmentVariable("SDIS_COLLEAGUES_TEST_DIR")))throw new InstallFailure("Mode test : installation réelle interdite.");
        string work=Path.Combine(Path.GetTempPath(),"assistant-planning-fresh-"+Guid.NewGuid().ToString("N"));
        if(Directory.Exists(work)||File.Exists(work))throw new InstallFailure("Dossier d'installation indisponible.");
        Directory.CreateDirectory(work);
        string package=Path.Combine(work,"AssistantPlanning-app.zip"),script=Path.Combine(work,"fresh-install.ps1");
        bool engineExited=false;
        try
        {
            ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
            progress(1,"Téléchargement sécurisé");
            Download(package,progress);
            Resource("fresh-install.ps1",script);
            RunEngine(script,package,work,null,progress,out engineExited);
            if(!File.Exists(Path.Combine(App,"SDIS-Collegues.exe"))||FileVersionInfo.GetVersionInfo(Path.Combine(App,"SDIS-Collegues.exe")).FileVersion!=FreshInstallerRelease.Version+".0")throw new InstallFailure("Installation non confirmée.");
            progress(100,"Installation terminée");
        }
        catch(WebException){throw new InstallFailure("Téléchargement impossible. Vérifiez la connexion et réessayez.",true);}
        finally
        {
            // On uncertain engine timeout keep its work files. On known completion, remove only our two exact files.
            if(engineExited||!File.Exists(script))
            {
                try{if(File.Exists(package))File.Delete(package);if(File.Exists(script))File.Delete(script);if(Directory.Exists(work)&&Directory.GetFileSystemEntries(work).Length==0)Directory.Delete(work,false);}catch{}
            }
        }
    }
    static Icon Flame(){try{using(Stream stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("assistant-planning.ico"))using(Icon icon=new Icon(stream))return (Icon)icon.Clone();}catch{return SystemIcons.Application;}}
    static Bitmap FlameBitmap(){try{using(Stream stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("assistant-planning-flame.png"))using(Image image=Image.FromStream(stream))return new Bitmap(image);}catch{return SystemIcons.Application.ToBitmap();}}
    static GraphicsPath RoundRect(Rectangle rect,int radius){int r=Math.Min(radius,Math.Min(rect.Width,rect.Height));var p=new GraphicsPath();if(r<=1){p.AddRectangle(rect);return p;}p.AddArc(rect.X,rect.Y,r,r,180,90);p.AddArc(rect.Right-r,rect.Y,r,r,270,90);p.AddArc(rect.Right-r,rect.Bottom-r,r,r,0,90);p.AddArc(rect.X,rect.Bottom-r,r,r,90,90);p.CloseFigure();return p;}
    sealed class ActionButton:Button{
        bool over,down;public ActionButton(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);AccessibleRole=AccessibleRole.PushButton;ResizeRedraw=true;}
        protected override void OnMouseEnter(EventArgs e){over=true;base.OnMouseEnter(e);Invalidate();}protected override void OnMouseLeave(EventArgs e){over=false;down=false;base.OnMouseLeave(e);Invalidate();}protected override void OnMouseDown(MouseEventArgs e){down=e.Button==MouseButtons.Left;base.OnMouseDown(e);Invalidate();}protected override void OnMouseUp(MouseEventArgs e){down=false;base.OnMouseUp(e);Invalidate();}
        protected override void OnGotFocus(EventArgs e){base.OnGotFocus(e);Invalidate();}protected override void OnLostFocus(EventArgs e){base.OnLostFocus(e);Invalidate();}protected override void OnEnabledChanged(EventArgs e){base.OnEnabledChanged(e);Invalidate();}
        protected override void OnPaint(PaintEventArgs e){if(SystemInformation.HighContrast){base.OnPaint(e);return;}var g=e.Graphics;g.Clear(Parent==null?Color.White:Parent.BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;bool primary=ForeColor==Color.White;Color fill=!Enabled?Color.FromArgb(235,240,247):primary?(down?Color.FromArgb(18,65,151):over?Color.FromArgb(20,73,170):Accent):over?Color.FromArgb(237,244,253):Color.White;Color text=!Enabled?Muted:primary?Color.White:Accent;var bounds=new Rectangle(1,1,Width-3,Height-3);if(bounds.Width<=1||bounds.Height<=1)return;using(var path=RoundRect(bounds,16)){using(var brush=new SolidBrush(fill))g.FillPath(brush,path);if(!primary||Focused&&ShowFocusCues)using(var pen=new Pen(Focused&&ShowFocusCues?Accent:Color.FromArgb(220,227,235),Focused&&ShowFocusCues?2:1))g.DrawPath(pen,path);}TextRenderer.DrawText(g,Text,Font,new Rectangle(4,0,Width-8,Height),text,TextFormatFlags.VerticalCenter|TextFormatFlags.HorizontalCenter|TextFormatFlags.EndEllipsis);}
    }
    sealed class ProgressTrack:Control{
        int value;public int Value{get{return value;}set{this.value=Math.Max(0,Math.Min(100,value));AccessibleDescription="Progression "+this.value+" %";Invalidate();}}
        public ProgressTrack(){AccessibleRole=AccessibleRole.ProgressBar;AccessibleName="Progression de l’installation";SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);ResizeRedraw=true;TabStop=false;}
        protected override void OnPaint(PaintEventArgs e){var g=e.Graphics;g.Clear(Parent==null?Canvas:Parent.BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;var b=new Rectangle(0,3,Width-1,Height-6);if(b.Width<2||b.Height<2)return;using(var p=RoundRect(b,b.Height)){using(var brush=new SolidBrush(SystemInformation.HighContrast?SystemColors.ControlDark:Color.FromArgb(222,230,240)))g.FillPath(brush,p);if(value>0){g.SetClip(p);using(var brush=new SolidBrush(SystemInformation.HighContrast?SystemColors.Highlight:Accent))g.FillRectangle(brush,b.X,b.Y,Math.Max(1,b.Width*value/100),b.Height);g.ResetClip();}}}
    }
    sealed class InstallWindow:Form
    {
        readonly Label status=new Label(), detail=new Label();
        readonly Button install=new ActionButton(),close=new ActionButton();
        readonly ProgressTrack progress=new ProgressTrack();
        bool busy,done;readonly bool preview;
        public InstallWindow(bool demo=false,string previewMode="ready")
        {
            preview=demo;Text="Assistant Planning · Installation";Icon=Flame();Font=new Font("Segoe UI",10);AutoScaleMode=AutoScaleMode.Dpi;ClientSize=new Size(660,470);MinimumSize=new Size(620,470);BackColor=Canvas;StartPosition=FormStartPosition.CenterScreen;
            var header=new Panel{Dock=DockStyle.Top,Height=88,BackColor=Color.White};
            var logo=new PictureBox{Bounds=new Rectangle(22,20,45,45),Image=FlameBitmap(),SizeMode=PictureBoxSizeMode.Zoom};
            var title=new Label{Text="Installer Assistant Planning",Font=new Font("Segoe UI",21,FontStyle.Bold),ForeColor=Ink,Bounds=new Rectangle(78,15,520,36)};
            var sub=new Label{Text="Windows x64 · Version "+FreshInstallerRelease.Version,ForeColor=Muted,Bounds=new Rectangle(80,54,500,24)};
            header.Controls.AddRange(new Control[]{logo,title,sub});
            var panel=new Panel{Dock=DockStyle.Fill,Padding=new Padding(28),BackColor=Canvas};
            var description=new Label{Text="Synchronisez votre planning AGATT, Google Agenda et Dendreo selon vos réglages. Le paquet officiel sera téléchargé et vérifié avant l'installation. Vos anciennes données locales, si elles existent, seront conservées.",Dock=DockStyle.Top,Height=86,ForeColor=Muted};
            status.Text="Prêt à installer.";status.Font=new Font("Segoe UI",14,FontStyle.Bold);status.ForeColor=Ink;status.Dock=DockStyle.Top;status.Height=48;
            progress.Dock=DockStyle.Top;progress.Height=18;
            detail.Text="Une connexion Internet est nécessaire. Aucun agenda ne sera modifié pendant l'installation.";detail.Dock=DockStyle.Top;detail.Height=90;detail.ForeColor=Muted;
            panel.Controls.AddRange(new Control[]{detail,progress,status,description});
            var footer=new Panel{Dock=DockStyle.Bottom,Height=74,BackColor=Color.White};
            install.Text="Installer";install.ForeColor=Color.White;install.BackColor=Accent;install.FlatStyle=FlatStyle.Flat;install.FlatAppearance.BorderSize=0;install.Font=new Font("Segoe UI",10,FontStyle.Bold);install.Anchor=AnchorStyles.Bottom|AnchorStyles.Right;
            close.Text="Fermer";close.ForeColor=Accent;close.BackColor=Color.White;close.FlatStyle=FlatStyle.Flat;close.FlatAppearance.BorderColor=Color.FromArgb(220,227,235);close.Anchor=AnchorStyles.Bottom|AnchorStyles.Left;
            install.SetBounds(footer.Width-190,17,166,40);close.SetBounds(24,17,116,40);footer.Controls.AddRange(new Control[]{close,install});
            footer.Resize+=(s,e)=>install.SetBounds(footer.ClientSize.Width-190,17,166,40);
            Controls.Add(panel);Controls.Add(footer);Controls.Add(header);if(preview&&previewMode=="blocked"){status.Text="Installation ou opération à vérifier.";detail.Text=Failure("OPERATION_ACTIVE")+" Code : OPERATION_ACTIVE.";install.Enabled=false;}else if(preview&&previewMode=="loading"){status.Text="Téléchargement du paquet officiel";detail.Text="Installation en cours : aucun agenda modifié.";progress.Value=42;install.Text="Installation…";install.Enabled=false;close.Enabled=false;}else if(preview&&previewMode=="success"){status.Text="Installation vérifiée.";detail.Text="Vos réglages sont conservés. Vous pouvez maintenant ouvrir Assistant Planning.";progress.Value=100;install.Text="Ouvrir";}
            if(!preview&&HasLocalLock()){status.Text="Installation ou opération à vérifier.";detail.Text=Failure("OPERATION_ACTIVE");install.Enabled=false;}
            else if(!preview&&(Directory.Exists(App)||File.Exists(App))){status.Text="Assistant Planning est déjà présent.";detail.Text=Failure("INSTALL_EXISTS");install.Enabled=false;}
            install.Click+=async(s,e)=>{
                if(preview)return;
                if(done){try{Process.Start(new ProcessStartInfo(Path.Combine(App,"SDIS-Collegues.exe")){WorkingDirectory=App,UseShellExecute=true});Close();}catch{detail.Text="Ouvrez Assistant Planning depuis le menu Démarrer.";}return;}
                if(busy)return;busy=true;bool retry=false;progress.Value=0;install.Text="Installation…";install.Enabled=false;close.Enabled=false;
                try{await Task.Run(()=>Install((value,message)=>{if(!IsDisposed)BeginInvoke((Action)(()=>{progress.Value=value;status.Text=message;}));}));done=true;status.Text="Installation vérifiée.";detail.Text="Vos réglages sont conservés. Vous pouvez maintenant ouvrir Assistant Planning.";progress.Value=100;install.Text="Ouvrir";}
                catch(Exception error){status.Text="Installation non confirmée.";detail.Text=error is InstallFailure?error.Message:"Installation non confirmée. Contactez le distributeur.";retry=error is InstallFailure&&((InstallFailure)error).Retryable&&!Directory.Exists(App);install.Text=retry?"Réessayer":"Installer";}
                finally{busy=false;close.Enabled=true;install.Enabled=done||retry;}
            };
            close.Click+=(s,e)=>Close();FormClosing+=(s,e)=>{if(busy)e.Cancel=true;};
        }
    }
    [STAThread] static int Main(string[] args)
    {
        if(args.Length==2&&args[0]=="--fixture-run")return RunFixture(args[1]);
        Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
        bool preview=args.Length==2&&(args[0]=="--preview"||args[0]=="--preview-blocked"||args[0]=="--preview-loading"||args[0]=="--preview-success");
        if(preview){string target=Path.GetFullPath(args[1]),root=Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory).TrimEnd(Path.DirectorySeparatorChar)+Path.DirectorySeparatorChar;if(!FreshInstallerRelease.FixtureOnly||!String.Equals(Path.GetDirectoryName(target).TrimEnd(Path.DirectorySeparatorChar)+Path.DirectorySeparatorChar,root,StringComparison.OrdinalIgnoreCase)||!String.Equals(Path.GetExtension(target),".png",StringComparison.OrdinalIgnoreCase)||File.Exists(target)||Directory.Exists(target))return 3;}
        if(!preview && (FreshInstallerRelease.FixtureOnly||args.Length!=0||File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"DEV_ONLY"))||!String.IsNullOrEmpty(Environment.GetEnvironmentVariable("SDIS_COLLEAGUES_TEST_DIR"))))return 3;
        using(var form=new InstallWindow(preview,preview?args[0].Replace("--preview-",""):"ready"))
        {
            if(preview){form.ShowInTaskbar=false;form.Opacity=0;form.StartPosition=FormStartPosition.Manual;form.Location=new Point(-20000,-20000);form.Show();form.PerformLayout();Application.DoEvents();using(var image=new Bitmap(form.Width,form.Height)){form.DrawToBitmap(image,new Rectangle(0,0,image.Width,image.Height));image.Save(args[1],System.Drawing.Imaging.ImageFormat.Png);}form.Close();return 0;}
            Application.Run(form);return 0;
        }
    }
}
