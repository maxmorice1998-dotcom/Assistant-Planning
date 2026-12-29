using System;
using System.IO;
using System.Text;
using System.Security.Cryptography;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Reflection;
internal static class Migration {
 static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
 static string Local {get{return Environment.GetEnvironmentVariable("LOCALAPPDATA");}}
 static string Install {get{return Path.Combine(Local,"Assistant Planning");}}
 static string Data {get{return Path.Combine(Local,"SDIS-Bot-Collegues");}}
 static string Journal {get{return Path.Combine(Data,"update-recovery.json");}}
 static string Lock {get{return Path.Combine(Data,"update.lock");}}
 static string Exe {get{return Path.Combine(Install,"SDIS-Collegues.exe");}}
 static bool TestMode;
 static readonly Color Ink=Color.FromArgb(26,39,57),Muted=Color.FromArgb(83,98,118),Accent=Color.FromArgb(25,84,189),Canvas=Color.FromArgb(245,247,250),Surface=Color.White,Error=Color.FromArgb(163,43,43);
 static Dictionary<string,object> Read(string path){return Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(path,Encoding.UTF8));}
 static string Field(Dictionary<string,object> d,string name){return d!=null&&d.ContainsKey(name)?Convert.ToString(d[name]):"";}
 static string Existing(){try{return Field(Read(Path.Combine(Install,"app-version.json")),"version");}catch{return "";}}
 static bool SupportsMigration(string current){Version from,to;if(!Version.TryParse(current,out from)||!Version.TryParse(MigrationRelease.Version,out to)||from.Major!=1||from.Minor!=0||from.Revision!=-1||to.Major!=1||to.Minor!=0)return false;return from.Build>=65&&from.Build<=72&&current==from.ToString(3)&&from<to;}
 static string MigrationRange(){Version target;if(!Version.TryParse(MigrationRelease.Version,out target)||target.Build<=65)return "aucune";return "1.0.65 à 1.0."+Math.Min(72,target.Build-1);}
 static bool Pending(){try{if(!File.Exists(Journal))return false;string stage=Field(Read(Journal),"stage");return stage!="completed"&&stage!="recovered"&&stage!="failed-before-replace";}catch{return true;}}
 static string Q(string value){return "\""+value+"\"";}
 static string Hash(string file){using(var sha=SHA256.Create())using(var stream=File.OpenRead(file))return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();}
 static string NewTemp(string prefix){string basePath=Path.GetTempPath();string p=Path.Combine(basePath,prefix+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(p);return p;}
 static void Resource(string name,string destination){using(Stream source=Assembly.GetExecutingAssembly().GetManifestResourceStream(name)){if(source==null)throw new IOException("Composant de migration absent.");using(FileStream target=new FileStream(destination,FileMode.CreateNew,FileAccess.Write)){source.CopyTo(target);target.Flush(true);}}}
 static void ExtractPinnedZip(string destination){
  using(FileStream source=File.OpenRead(Application.ExecutablePath)){
   if(source.Length<16)throw new IOException("Installateur incomplet.");source.Seek(-16,SeekOrigin.End);byte[] trailer=new byte[16];if(source.Read(trailer,0,16)!=16||Encoding.ASCII.GetString(trailer,0,8)!="SDISMIG1")throw new IOException("Archive de migration absente.");
   long length=BitConverter.ToInt64(trailer,8);if(length!=MigrationRelease.PackageSize||length<=0||length>source.Length-16)throw new IOException("Taille de package incorrecte.");
   source.Position=source.Length-16-length;byte[] buffer=new byte[1024*1024];using(FileStream target=new FileStream(destination,FileMode.CreateNew,FileAccess.Write)){while(length>0){int n=source.Read(buffer,0,(int)Math.Min(buffer.Length,length));if(n<=0)throw new IOException("Package tronqué.");target.Write(buffer,0,n);length-=n;}target.Flush(true);}
  }
  if(!String.Equals(Hash(destination),MigrationRelease.PackageSha256,StringComparison.OrdinalIgnoreCase))throw new IOException("Le package ne correspond pas à son empreinte officielle. Rien n'a été remplacé.");
 }

 static bool WorkerActive(string data){
  string file=Path.Combine(data,"sync-worker.lock");if(!File.Exists(file))return false;
  try{
   var lease=Read(file);int pid;DateTime at;
   if(lease==null||Field(lease,"type")!="sync-worker"||!lease.ContainsKey("pid")||!(lease["pid"] is int||lease["pid"] is long)||
      !Int32.TryParse(Field(lease,"pid"),out pid)||pid<=0||
      !System.Text.RegularExpressions.Regex.IsMatch(Field(lease,"nonce"),@"^[a-f0-9]{48}$")||
      !DateTime.TryParse(Field(lease,"date"),null,System.Globalization.DateTimeStyles.RoundtripKind,out at))return true;
   try{using(var child=Process.GetProcessById(pid)){return !child.HasExited;}}catch(ArgumentException){return false;}catch{return true;}
  }catch{return true;}
 }
 static void ValidateRoot(bool recovery){
  if(String.IsNullOrEmpty(Local)||!Directory.Exists(Local))throw new IOException("Profil Windows indisponible.");
  if(File.Exists(Path.Combine(Install,"DEV_ONLY")))throw new IOException("Installation de développement non prise en charge.");
  if(!recovery){string current=Existing();if(!SupportsMigration(current))throw new IOException("La migration prend en charge les versions "+MigrationRange()+". Version détectée : "+(current.Length==0?"aucune":current));if(!File.Exists(Exe)||FileVersionInfo.GetVersionInfo(Exe).FileVersion!=current+".0")throw new IOException("Version installée incohérente. Aucun changement effectué.");if(Pending())throw new IOException("Une restauration est nécessaire avant une nouvelle migration.");}
  if(File.Exists(Path.Combine(Data,"sync.lock"))||WorkerActive(Data))throw new IOException("Une synchronisation est en cours ou son verrou doit être vérifié. Fermez Assistant Planning et réessayez.");if(!recovery){foreach(Process p in Process.GetProcesses()){try{if(p.Id!=Process.GetCurrentProcess().Id&&p.MainModule.FileName.StartsWith(Install+"\\",StringComparison.OrdinalIgnoreCase))throw new IOException("Fermez Assistant Planning et ses fenêtres de connexion avant la migration.");}catch(IOException){throw;}catch{}finally{p.Dispose();}}}
 }
 static ProcessStartInfo PowerShell(string args,string work){return new ProcessStartInfo(Path.Combine(Environment.GetEnvironmentVariable("SystemRoot"),"System32","WindowsPowerShell","v1.0","powershell.exe"),args){WorkingDirectory=work,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,RedirectStandardOutput=true,RedirectStandardError=true};}
 static void WriteLock(int pid,bool create){
  var value=new Dictionary<string,object>{{"pid",pid},{"type","update"},{"date",DateTime.UtcNow.ToString("o")}};
  byte[] bytes=new UTF8Encoding(false).GetBytes(Json.Serialize(value));using(FileStream stream=new FileStream(Lock,create?FileMode.CreateNew:FileMode.Truncate,FileAccess.Write,FileShare.Read)){stream.Write(bytes,0,bytes.Length);stream.Flush(true);}
 }
 static void ReleaseOwnLock(){try{if(File.Exists(Lock)&&Field(Read(Lock),"pid")==Process.GetCurrentProcess().Id.ToString())File.Delete(Lock);}catch{}}
 static void ClearTemp(string path){try{if(Directory.Exists(path)&&path.StartsWith(Path.GetFullPath(Path.GetTempPath()).TrimEnd('\\')+"\\assistant-planning-",StringComparison.OrdinalIgnoreCase))Directory.Delete(path,true);}catch{}}
 static void RunMigration(){
  ValidateRoot(false);Directory.CreateDirectory(Data);bool own=false,handed=false;string work="",download="";
  try{
   WriteLock(Process.GetCurrentProcess().Id,true);own=true;
   // Recheck after atomic lock acquisition; an existing sync keeps priority.
   ValidateRoot(false);
   work=NewTemp("assistant-planning-updater-");download=NewTemp("assistant-planning-download-");
   string helper=Path.Combine(work,"update-helper.ps1"),recover=Path.Combine(work,"recover-update.ps1"),zip=Path.Combine(download,"AssistantPlanning-app.zip");
   Resource("update-helper.ps1",helper);Resource("recover-update.ps1",recover);ExtractPinnedZip(zip);
   string args="-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "+Q(helper)+" -Package "+Q(zip)+" -InstallRoot "+Q(Install)+" -Exe "+Q(Exe)+" -UpdateLock "+Q(Lock)+" -ExpectedVersion "+MigrationRelease.Version+" -TempRoot "+Q(work)+" -ExpectedSha256 "+MigrationRelease.PackageSha256+" -ExpectedSize "+MigrationRelease.PackageSize;
   using(Process process=Process.Start(PowerShell(args,work))){
    WriteLock(process.Id,false);handed=true;var output=process.StandardOutput.ReadToEndAsync();var errors=process.StandardError.ReadToEndAsync();if(!process.WaitForExit(600000))throw new IOException("La migration continue en arrière-plan. Ne supprimez aucun fichier.");
    if(process.ExitCode!=0)throw new IOException(Pending()?"Restauration manuelle nécessaire. Conservez les sauvegardes.":FailureText()+" Ancienne version conservée.");
   }
   var state=Read(Journal);if(Field(state,"stage")!="completed"||Field(state,"expectedVersion")!=MigrationRelease.Version||Existing()!=MigrationRelease.Version)throw new IOException("Validation finale absente. Ne supprimez aucune sauvegarde.");
  }finally{if(own&&!handed){ReleaseOwnLock();ClearTemp(work);ClearTemp(download);}}
 }
 static void RunRecovery(){
  ValidateRoot(true);if(!Pending())throw new IOException("Aucune restauration interrompue détectée.");
  string work=NewTemp("assistant-planning-updater-"),script=Path.Combine(work,"recover-update.ps1");bool exited=false;try{Resource("recover-update.ps1",script);
   using(Process process=Process.Start(PowerShell("-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "+Q(script)+" -InstallRoot "+Q(Install)+" -Journal "+Q(Journal),work))){var output=process.StandardOutput.ReadToEndAsync();var errors=process.StandardError.ReadToEndAsync();exited=process.WaitForExit(600000);if(!exited||process.ExitCode!=0)throw new IOException("Restauration non confirmée. Ne supprimez aucun dossier. Contactez le support.");}
   if(Field(Read(Journal),"stage")!="recovered")throw new IOException("Validation de la restauration absente.");
  }finally{if(exited)ClearTemp(work);}
 }
 static string FailureText(){try{string code=Field(Read(Path.Combine(Data,"update-progress.json")),"error");switch(code){case "SYNC_ACTIVE":return "Synchronisation active : migration reportée.";case "FILES_BUSY":return "Fermez Assistant Planning et ses fenêtres de connexion, puis réessayez.";case "DISK_SPACE":return "Espace disque insuffisant : libérez de la place.";case "PACKAGE_PATH_TOO_LONG":return "Le chemin du profil Windows est trop long pour extraire le package sans risque.";case "PACKAGE_INTEGRITY":return "Package endommagé ou incomplet.";case "HEALTH_FAILED":case "HEALTH_TIMEOUT":return "Le démarrage local de la nouvelle version a échoué.";case "LEGACY_LOCAL_DATA":return "Des données locales doivent être sauvegardées avant la migration.";case "RECOVERY_REQUIRED":return "Restauration nécessaire : ne supprimez aucun dossier.";default:return "Migration reportée. Consultez le diagnostic." ;}}catch{return "Migration non confirmée. Consultez le diagnostic.";}}
 static string ProgressText(){try{var p=Read(Path.Combine(Data,"update-progress.json"));string stage=Field(p,"stage");return stage.Length>0?stage:"Vérification en cours...";}catch{return "Préparation du package et des sauvegardes...";}}
 static Bitmap FlameBitmap(){try{using(Stream s=Assembly.GetExecutingAssembly().GetManifestResourceStream("assistant-planning-flame.png"))using(Image image=Image.FromStream(s))return new Bitmap(image);}catch{return SystemIcons.Application.ToBitmap();}}
 sealed class MigrationButton:Button {
  bool hover,down;public MigrationButton(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);AccessibleRole=AccessibleRole.PushButton;ResizeRedraw=true;}
  protected override void OnMouseEnter(EventArgs e){hover=true;base.OnMouseEnter(e);Invalidate();}protected override void OnMouseLeave(EventArgs e){hover=false;down=false;base.OnMouseLeave(e);Invalidate();}
  protected override void OnMouseDown(MouseEventArgs e){down=e.Button==MouseButtons.Left;base.OnMouseDown(e);Invalidate();}protected override void OnMouseUp(MouseEventArgs e){down=false;base.OnMouseUp(e);Invalidate();}
  protected override void OnGotFocus(EventArgs e){base.OnGotFocus(e);Invalidate();}protected override void OnLostFocus(EventArgs e){base.OnLostFocus(e);Invalidate();}protected override void OnEnabledChanged(EventArgs e){base.OnEnabledChanged(e);Invalidate();}
  protected override void OnPaint(PaintEventArgs e){if(SystemInformation.HighContrast){base.OnPaint(e);return;}var g=e.Graphics;g.Clear(Parent==null?Surface:Parent.BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;bool primary=ForeColor==Color.White;Color fill=!Enabled?Color.FromArgb(234,238,244):primary?(down?Color.FromArgb(18,65,151):hover?Color.FromArgb(20,73,170):Accent):hover?Color.FromArgb(235,242,253):Surface;Color text=!Enabled?Muted:primary?Color.White:Accent;
   int x=1,y=1,w=Width-3,h=Height-3,r=Math.Min(20,h);if(w<5||h<5)return;using(var path=new GraphicsPath()){path.AddArc(x,y,r,r,180,90);path.AddArc(x+w-r,y,r,r,270,90);path.AddArc(x+w-r,y+h-r,r,r,0,90);path.AddArc(x,y+h-r,r,r,90,90);path.CloseFigure();using(var b=new SolidBrush(fill))g.FillPath(b,path);if(!primary||Focused&&ShowFocusCues)using(var pen=new Pen(Focused&&ShowFocusCues?Accent:Color.FromArgb(220,227,235),Focused&&ShowFocusCues?2:1))g.DrawPath(pen,path);}TextRenderer.DrawText(g,Text,Font,new Rectangle(6,1,Width-12,Height-2),text,TextFormatFlags.VerticalCenter|TextFormatFlags.HorizontalCenter|TextFormatFlags.EndEllipsis);
  }
 }
 static Icon Flame(){try{using(Stream s=Assembly.GetExecutingAssembly().GetManifestResourceStream("assistant-planning.ico"))using(Icon icon=new Icon(s))return (Icon)icon.Clone();}catch{return SystemIcons.Application;}}
 sealed class MigrationWindow:Form {
  readonly Label status=new Label(),description=new Label(),version=new Label();readonly Button migrate=new MigrationButton(),restore=new MigrationButton(),open=new MigrationButton(),close=new MigrationButton();readonly Timer timer=new Timer();bool busy;readonly bool preview;
  public MigrationWindow(bool demo=false){preview=demo;Text="Assistant Planning · Migration sécurisée";Icon=Flame();Font=new Font("Segoe UI",10);ClientSize=new Size(660,400);MinimumSize=new Size(610,420);StartPosition=FormStartPosition.CenterScreen;BackColor=Canvas;
   var top=new Panel{Dock=DockStyle.Top,Height=92,BackColor=Surface};var title=new Label{Text="Migration Assistant Planning",Font=new Font("Segoe UI",20,FontStyle.Bold),ForeColor=Ink,Bounds=new Rectangle(78,17,550,36)};var sub=new Label{Text="Nouvelle version · "+MigrationRelease.Version,ForeColor=Muted,Bounds=new Rectangle(80,57,550,24)};var logo=new PictureBox{Bounds=new Rectangle(22,22,44,44),Image=FlameBitmap(),SizeMode=PictureBoxSizeMode.Zoom};top.Controls.AddRange(new Control[]{logo,title,sub});
   var body=new Panel{Dock=DockStyle.Fill,Padding=new Padding(28),BackColor=Canvas};version.Font=new Font("Segoe UI",14,FontStyle.Bold);version.ForeColor=Ink;version.Dock=DockStyle.Top;version.Height=36;description.Dock=DockStyle.Top;description.Height=104;description.ForeColor=Muted;description.Text="La version fonctionnelle est sauvegardée et vérifiée avant tout remplacement. Vos connexions, horaires et données restent sur ce compte Windows.\r\n\r\nFermez Assistant Planning et attendez la fin de toute synchronisation.";
   status.Dock=DockStyle.Top;status.Height=80;status.ForeColor=Ink;status.Font=new Font("Segoe UI",11);body.Controls.Add(status);body.Controls.Add(description);body.Controls.Add(version);
   var footer=new Panel{Dock=DockStyle.Bottom,Height=76,BackColor=Surface};foreach(Button b in new[]{migrate,restore,open,close}){b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderColor=Color.FromArgb(220,227,235);b.Height=42;b.Font=new Font("Segoe UI",10,FontStyle.Bold);b.ForeColor=Accent;b.Cursor=Cursors.Hand;}
   migrate.Text="Migrer vers "+MigrationRelease.Version;migrate.BackColor=Accent;migrate.ForeColor=Color.White;restore.Text="Restaurer";open.Text="Ouvrir Assistant Planning";close.Text="Fermer";footer.Controls.AddRange(new Control[]{close,restore,migrate,open});footer.Resize+=(a,b)=>{int r=footer.ClientSize.Width-24;migrate.SetBounds(r-190,17,190,42);open.SetBounds(r-200,17,200,42);restore.SetBounds(r-318,17,116,42);close.SetBounds(24,17,108,42);};Controls.Add(body);Controls.Add(footer);Controls.Add(top);
   migrate.Click+=async(a,b)=>await Act(false);restore.Click+=async(a,b)=>await Act(true);open.Click+=(a,b)=>{if(!preview)Process.Start(new ProcessStartInfo(Exe){UseShellExecute=true,WorkingDirectory=Install});Close();};close.Click+=(a,b)=>Close();
   timer.Interval=350;timer.Tick+=(a,b)=>{if(busy)status.Text=ProgressText();};FormClosing+=(a,b)=>{if(busy){b.Cancel=true;status.Text="Migration en cours. Attendez la validation finale.";}};Shown+=(a,b)=>RefreshState();RefreshState();
  }
  void RefreshState(){string installed=preview?"1.0.66":Existing();bool pending=!preview&&Pending();version.Text="Version installée : "+(installed.Length==0?"non détectée":installed);status.Text=pending?"Une opération interrompue doit être restaurée avant de continuer.":SupportsMigration(installed)?"Prêt à vérifier et migrer cette installation.":installed==MigrationRelease.Version?"La version attendue est installée.":"Aucune installation compatible détectée.";migrate.Visible=!pending&&installed!=MigrationRelease.Version;migrate.Enabled=SupportsMigration(installed);restore.Visible=pending;open.Visible=!pending&&installed==MigrationRelease.Version;close.Enabled=true;}
  async Task Act(bool recovery){if(preview||busy)return;busy=true;migrate.Enabled=restore.Enabled=close.Enabled=false;status.ForeColor=Ink;status.Text="Préparation sécurisée...";timer.Start();try{await Task.Run(()=>{if(recovery)RunRecovery();else RunMigration();});RefreshState();status.ForeColor=Color.FromArgb(22,108,67);status.Text=recovery?(Existing()=="1.0.65"||Existing()=="1.0.66"?"Ancienne version restaurée. Appliquez le correctif de confidentialité avant utilisation.":"Ancienne version restaurée et vérifiée."):"Migration validée. Nouvelle version opérationnelle localement.";}catch(Exception e){RefreshState();status.ForeColor=Error;status.Text=e is IOException?e.Message:"Migration non confirmée. Conservez les fichiers et contactez le support.";}finally{busy=false;timer.Stop();close.Enabled=true;}}
 }
 [STAThread]static int Main(string[] args){
  try{
   Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
   if(args.Length==2&&args[0]=="--preview"){using(var f=new MigrationWindow(true)){f.Show();Application.DoEvents();using(Bitmap bmp=new Bitmap(f.Width,f.Height)){f.DrawToBitmap(bmp,new Rectangle(0,0,bmp.Width,bmp.Height));bmp.Save(args[1],System.Drawing.Imaging.ImageFormat.Png);}f.Close();}return 0;}
   if(args.Length==2&&(args[0]=="--test-migration"||args[0]=="--test-recovery")){
    string root=Path.GetFullPath(args[1]);string userRoot=Path.GetFullPath(Local).TrimEnd('\\')+"\\";
    if(!root.StartsWith(userRoot,StringComparison.OrdinalIgnoreCase)||!File.Exists(Path.Combine(root,"DEV_ONLY")))return 4;
    TestMode=true;Environment.SetEnvironmentVariable("LOCALAPPDATA",root);string temp=Path.Combine(root,"temp");Directory.CreateDirectory(temp);Environment.SetEnvironmentVariable("TEMP",temp);Environment.SetEnvironmentVariable("TMP",temp);Environment.SetEnvironmentVariable("SDIS_COLLEAGUES_TEST_DIR",null);
    if(args[0]=="--test-recovery")RunRecovery();else RunMigration();Console.WriteLine("MIGRATION_OK");return 0;
   }
   if(args.Length!=0)return 4;
   if(File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"DEV_ONLY"))){MessageBox.Show("Prototype de recette : utilisez uniquement les aperçus et les tests isolés.","Assistant Planning");return 4;}
   Application.Run(new MigrationWindow());return 0;
  }catch(Exception e){if(TestMode){Console.Error.WriteLine(e is IOException?e.Message:e.GetType().Name);return 1;}MessageBox.Show("Impossible de préparer la migration. Aucune opération ne doit être relancée sans vérifier le journal.","Assistant Planning",MessageBoxButtons.OK,MessageBoxIcon.Error);return 1;}
 }
}
