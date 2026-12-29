using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Diagnostics;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Threading;
internal static class AssistantPlanningUpdateLauncher {
 const uint BREAKAWAY=0x01000000,NEW_GROUP=0x00000200,NO_WINDOW=0x08000000,UNICODE_ENV=0x00000400,USE_SHOW=1;
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct STARTUPINFO { public int cb; public string reserved,desktop,title; public int x,y,xSize,ySize,xChars,yChars,fill; public uint flags; public short show,reserved2; public IntPtr reservedPtr; }
 [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr process,thread; public int processId,threadId; }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcess(string app,StringBuilder command,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref STARTUPINFO startup,out PROCESS_INFORMATION process);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool CloseHandle(IntPtr handle);
 [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
 [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
 static readonly JavaScriptSerializer Json=new JavaScriptSerializer{MaxJsonLength=16*1024*1024};
 static string Q(string value){return "\""+value+"\"";}
 static bool TryStart(string command,bool hidden,string cwd,out PROCESS_INFORMATION pi){var si=new STARTUPINFO{cb=Marshal.SizeOf(typeof(STARTUPINFO)),flags=USE_SHOW,show=(short)(hidden?0:1)};return CreateProcess(null,new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,false,BREAKAWAY|NEW_GROUP|UNICODE_ENV|(hidden?NO_WINDOW:0u),IntPtr.Zero,cwd,ref si,out pi);}
 static void CloseHandles(PROCESS_INFORMATION pi){if(pi.thread!=IntPtr.Zero)CloseHandle(pi.thread);if(pi.process!=IntPtr.Zero)CloseHandle(pi.process);}
 static string Field(Dictionary<string,object> d,string key){return d!=null&&d.ContainsKey(key)?Convert.ToString(d[key]):"";}
 static Dictionary<string,object> Read(string file){
  try{using(var stream=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete))using(var reader=new StreamReader(stream,Encoding.UTF8,true)){return Json.Deserialize<Dictionary<string,object>>(reader.ReadToEnd());}}catch{return null;}
 }
 static bool Same(string a,string b){try{return String.Equals(Path.GetFullPath(a).TrimEnd('\\'),Path.GetFullPath(b).TrimEnd('\\'),StringComparison.OrdinalIgnoreCase);}catch{return false;}}
 static void AtomicNew(string path,string content){using(var stream=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.Read)){byte[] bytes=new UTF8Encoding(false).GetBytes(content);stream.Write(bytes,0,bytes.Length);stream.Flush(true);}}
 sealed class Context {
  public string descriptor,token,install,data,version,exe,progress,journal,updateLock;
  public DateTime created; public Process parent;
  public static Context Load(string file,bool checkParent){
   var d=Read(file);if(d==null)throw new IOException("Description de mise à jour absente.");
   var c=new Context{descriptor=Path.GetFullPath(file),token=Field(d,"token"),install=Path.GetFullPath(Field(d,"installRoot")),data=Path.GetFullPath(Field(d,"dataRoot")),version=Field(d,"version")};
   DateTime utc;if(!DateTime.TryParse(Field(d,"createdAt"),null,System.Globalization.DateTimeStyles.RoundtripKind,out utc)||Math.Abs((DateTime.UtcNow-utc.ToUniversalTime()).TotalMinutes)>5||
     !Regex.IsMatch(c.token,@"^[a-f0-9]{32}$")||!Regex.IsMatch(c.version,@"^\d+\.\d+\.\d+$"))throw new IOException("Description de mise à jour invalide.");
   c.created=utc.ToUniversalTime();string temp=Path.GetDirectoryName(c.descriptor);
   if(!Same(temp,AppDomain.CurrentDomain.BaseDirectory)||!Path.GetFileName(temp).StartsWith("assistant-planning-updater-")||!Same(Path.GetDirectoryName(c.install),Path.GetDirectoryName(c.data))||Path.GetFileName(c.install)!="Assistant Planning"||Path.GetFileName(c.data)!="SDIS-Bot-Collegues")throw new IOException("Chemins de mise à jour incorrects.");
   // Canonical data root is inherited from the verified transaction, not arbitrary descriptor paths.
   if(!Same(c.data,Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA"),"SDIS-Bot-Collegues")))throw new IOException("Profil de mise à jour incorrect.");
   c.exe=Path.Combine(c.install,"SDIS-Collegues.exe");c.progress=Path.Combine(c.data,"update-progress.json");c.journal=Path.Combine(c.data,"update-recovery.json");c.updateLock=Path.Combine(c.data,"update.lock");
   int pid;long ticks;if(!Int32.TryParse(Field(d,"parentPid"),out pid)||pid<=0||!Int64.TryParse(Field(d,"parentStartTicks"),out ticks))throw new IOException("Fenêtre d'origine inconnue.");
   try{c.parent=Process.GetProcessById(pid);if(c.parent.StartTime.ToUniversalTime().Ticks!=ticks||!Same(c.parent.MainModule.FileName,c.exe)){c.parent.Dispose();c.parent=null;}}catch{if(c.parent!=null)c.parent.Dispose();c.parent=null;}
   if(checkParent&&c.parent==null)throw new IOException("Fenêtre d'origine non vérifiée.");
   return c;
  }
 }
 static bool CurrentProgress(Context c,Dictionary<string,object> p){DateTime at;return Field(p,"version")==c.version&&DateTime.TryParse(Field(p,"updatedAt"),null,System.Globalization.DateTimeStyles.RoundtripKind,out at)&&at.ToUniversalTime()>=c.created.AddSeconds(-2);}
 static bool MutexFree(string name){try{using(var mutex=new Mutex(false,name)){bool owned=false;try{try{owned=mutex.WaitOne(0);}catch(AbandonedMutexException){owned=true;}return owned;}finally{if(owned)mutex.ReleaseMutex();}}}catch{return false;}}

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
 static string ValidationError(Context c,int helperPid,int exitCode){
  if(exitCode!=0)return "HELPER_EXIT";
  if(File.Exists(c.updateLock)||File.Exists(Path.Combine(c.data,"sync.lock"))||WorkerActive(c.data))return "LOCK_ACTIVE";
  var j=Read(c.journal);var p=Read(c.progress);var info=Read(Path.Combine(c.install,"app-version.json"));
  if(Field(j,"stage")!="completed"||Field(j,"expectedVersion")!=c.version||Field(j,"pid")!=helperPid.ToString()||!Same(Field(j,"install"),c.install))return "JOURNAL_MISMATCH";
  if(!CurrentProgress(c,p)||Field(p,"percent")!="100"||Field(p,"error")!="")return "PROGRESS_MISMATCH";
  if(Field(info,"version")!=c.version||!File.Exists(c.exe))return "VERSION_MISMATCH";
  try{if(FileVersionInfo.GetVersionInfo(c.exe).FileVersion!=c.version+".0")return "VERSION_MISMATCH";if(!MutexFree("Local\\AssistantPlanning.UpdateTransaction"))return "MUTEX_ACTIVE";return "";}catch{return "LOCAL_VALIDATION";}
 }
 static bool Completed(Context c,int helperPid,int exitCode){return ValidationError(c,helperPid,exitCode)=="";}
 static bool ApplicationAlreadyOpen(Context c){foreach(Process p in Process.GetProcessesByName("SDIS-Collegues"))try{if(!p.HasExited&&Same(p.MainModule.FileName,c.exe))return true;}catch{}finally{p.Dispose();}return false;}

 static string FileSha256(string file){using(var sha=System.Security.Cryptography.SHA256.Create())using(var stream=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.Read)){return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","");}}
 static string SafeOldVersion(Context c,int helperPid,int exitCode){
  if(exitCode==0||File.Exists(c.updateLock)||File.Exists(Path.Combine(c.data,"sync.lock"))||WorkerActive(c.data))return "";
  var p=Read(c.progress);var f=Read(Path.Combine(c.data,"update-failed.json"));var journal=Read(c.journal);
  if(!CurrentProgress(c,p)||Field(p,"error")!="FULL_FALLBACK_FAILED"||Field(f,"errorCode")!="FULL_FALLBACK_FAILED"||
     Field(f,"stage")!="failed-before-replace"||Field(f,"expectedVersion")!=c.version||Field(f,"pid")!=helperPid.ToString()||!Same(Field(f,"install"),c.install)||
     !String.Equals(Field(f,"safeToReopen"),"true",StringComparison.OrdinalIgnoreCase)||!String.Equals(Field(f,"oldHealthy"),"true",StringComparison.OrdinalIgnoreCase))return "";
  if(File.Exists(c.journal)&&(journal==null||!(Field(journal,"stage")=="completed"||Field(journal,"stage")=="recovered"||Field(journal,"stage")=="failed-before-replace")))return "";
  string v=Field(f,"oldVersion"),hash=Field(f,"oldExeSha256");DateTime proof;
  if(!Regex.IsMatch(v,@"^\d+\.\d+\.\d+$")||!Regex.IsMatch(hash,@"^[a-fA-F0-9]{64}$")||!Regex.IsMatch(Field(f,"oldManifestSha256"),@"^[a-fA-F0-9]{64}$")||
     !DateTime.TryParse(Field(f,"proofAt"),null,System.Globalization.DateTimeStyles.RoundtripKind,out proof)||
     proof.ToUniversalTime()<c.created.AddSeconds(-2)||DateTime.UtcNow-proof.ToUniversalTime()>TimeSpan.FromMinutes(5)||proof.ToUniversalTime()>DateTime.UtcNow.AddSeconds(5))return "";
  try{
   if(new Version(v).CompareTo(new Version(c.version))>=0||Field(Read(Path.Combine(c.install,"app-version.json")),"version")!=v||
      !File.Exists(c.exe)||FileVersionInfo.GetVersionInfo(c.exe).FileVersion!=v+".0"||!String.Equals(FileSha256(c.exe),hash,StringComparison.OrdinalIgnoreCase)||
      !MutexFree("Local\\AssistantPlanning.UpdateTransaction")||ApplicationAlreadyOpen(c))return "";
   if(File.Exists(c.updateLock)||File.Exists(Path.Combine(c.data,"sync.lock"))||WorkerActive(c.data))return "";
   return v;
  }catch{return "";}
 }
 static string HumanError(Context c){var j=Read(c.journal);var p=Read(c.progress);string error=CurrentProgress(c,p)?Field(p,"error"):"";if(Field(j,"stage")=="manual-required"||error=="RECOVERY_REQUIRED")return "La restauration doit être vérifiée. Ne supprimez aucun fichier de sauvegarde. Contactez le support.";
  if(Field(j,"stage")=="recovered")return "La nouvelle version n’a pas pu démarrer. L’ancienne version a été restaurée et vérifiée. Vous pouvez la rouvrir manuellement.";
  if(CurrentProgress(c,p)&&error!=""){string message=Field(p,"stage");return String.IsNullOrWhiteSpace(message)?"La mise à jour n’a pas été confirmée. Ouvrez Assistant Planning manuellement après vérification.":message;}
  return "Le démarrage de la nouvelle version n’a pas été confirmé. Ne supprimez aucun fichier. Ouvrez Assistant Planning manuellement pour vérifier la restauration.";
 }
 sealed class ProgressWindow:Form {
  public readonly Label title=new Label(),detail=new Label(),percent=new Label(),elapsed=new Label(),foot=new Label();
  public readonly ProgressBar bar=new ProgressBar();public readonly Button close=new Button(),reopenOld=new Button();
  readonly Context c;readonly Process helper;readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer();readonly ApplicationContext application;bool terminal,started,shown;DateTime terminalAt;int helperCode=-1;
  static readonly Color Ink=Color.FromArgb(26,39,57),Muted=Color.FromArgb(83,98,118),Accent=Color.FromArgb(25,84,189),Success=Color.FromArgb(22,108,67),Error=Color.FromArgb(163,43,43);
  public ProgressWindow(Context context,Process proc,ApplicationContext app){c=context;helper=proc;application=app;
   Text="Assistant Planning – Mise à jour";try{Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);}catch{}AutoScaleMode=AutoScaleMode.None;Font=new Font("Segoe UI",10);BackColor=Color.FromArgb(245,247,250);StartPosition=FormStartPosition.CenterScreen;
   ClientSize=new Size(530,250);MinimumSize=new Size(340,245);MaximumSize=new Size(900,600);FormBorderStyle=FormBorderStyle.FixedSingle;MaximizeBox=false;MinimizeBox=true;ControlBox=true;ShowInTaskbar=true;
   var header=new Label{Text="Assistant Planning",Font=new Font("Segoe UI",13,FontStyle.Bold),ForeColor=Ink,Location=new Point(24,18),AutoSize=true};
   title.Text="Installation de la version "+c.version;title.Font=new Font("Segoe UI",17,FontStyle.Bold);title.ForeColor=Ink;title.SetBounds(24,50,482,36);
   detail.Text="Préparation de l’installation…";detail.ForeColor=Muted;detail.SetBounds(24,88,482,46);detail.AccessibleName="Étape de mise à jour";
   bar.Minimum=0;bar.Maximum=100;bar.Value=0;bar.Style=ProgressBarStyle.Marquee;bar.MarqueeAnimationSpeed=28;bar.SetBounds(24,140,432,18);bar.AccessibleName="Progression de l’installation";
   percent.Text="…";percent.ForeColor=Ink;percent.TextAlign=ContentAlignment.MiddleRight;percent.Font=new Font("Segoe UI",10,FontStyle.Bold);percent.SetBounds(462,136,44,26);
   elapsed.Text="";elapsed.ForeColor=Muted;elapsed.SetBounds(24,169,482,24);
   foot.Text="L’application se rouvrira automatiquement après validation.";foot.ForeColor=Muted;foot.SetBounds(24,198,482,37);
   close.Text="Fermer";close.SetBounds(395,198,111,34);close.Visible=false;close.Click+=(s,e)=>Close();
   reopenOld.Text="Rouvrir l'application";reopenOld.AccessibleName="Rouvrir Assistant Planning, version précédente vérifiée";reopenOld.BackColor=Accent;reopenOld.ForeColor=Color.White;reopenOld.FlatStyle=FlatStyle.Flat;reopenOld.Visible=false;reopenOld.Click+=(s,e)=>ReopenPrevious();
   Controls.AddRange(new Control[]{header,title,detail,bar,percent,elapsed,foot,close,reopenOld});FormClosing+=(s,e)=>{if(!terminal&&e.CloseReason!=CloseReason.WindowsShutDown)e.Cancel=true;};FormClosed+=(s,e)=>{timer.Stop();application.ExitThread();};
   timer.Interval=250;timer.Tick+=(s,e)=>Tick();
   // Follow parent monitor/work area without setting global DPI or display settings.
   Rectangle work=Screen.PrimaryScreen.WorkingArea;try{if(c.parent!=null&&c.parent.MainWindowHandle!=IntPtr.Zero)work=Screen.FromHandle(c.parent.MainWindowHandle).WorkingArea;}catch{}
   StartPosition=FormStartPosition.Manual;int w=Math.Min(Width,work.Width),h=Math.Min(Height,work.Height);Bounds=new Rectangle(work.X+(work.Width-w)/2,work.Y+(work.Height-h)/2,w,h);
   Shown+=(s,e)=>LayoutWindow();Resize+=(s,e)=>LayoutWindow();
  }
  bool layingOut;
  int D(float n){return Math.Max(1,(int)Math.Round(n*DeviceDpi/96f));}
  void LayoutWindow(){
   if(layingOut||!IsHandleCreated)return;layingOut=true;
   try{
    Rectangle work=Screen.FromControl(this).WorkingArea;int targetW=Math.Min(D(530),Math.Max(220,work.Width-D(34))),targetH=Math.Min(D(258),Math.Max(200,work.Height-D(65)));
    if(ClientSize.Width!=targetW||ClientSize.Height!=targetH)ClientSize=new Size(targetW,targetH);
    if(Width>work.Width||Height>work.Height||Left<work.X||Top<work.Y||Right>work.Right||Bottom>work.Bottom)Location=new Point(work.X+Math.Max(0,(work.Width-Width)/2),work.Y+Math.Max(0,(work.Height-Height)/2));
    int pad=D(22),width=Math.Max(120,ClientSize.Width-2*pad),bottom=ClientSize.Height-D(14);int footH=D(38),closeW=D(105);
    if(Controls.Count>0)Controls[0].Location=new Point(pad,D(16));
    title.SetBounds(pad,D(48),width,D(37));detail.SetBounds(pad,D(88),width,terminal&&!started?Math.Max(D(52),bottom-footH-D(90)):D(49));
    bar.SetBounds(pad,D(143),Math.Max(60,width-D(86)),D(18));percent.SetBounds(Math.Max(pad,ClientSize.Width-pad-D(80)),D(138),D(80),D(28));
    elapsed.SetBounds(pad,D(173),width,D(23));foot.SetBounds(pad,Math.Max(D(193),bottom-footH),close.Visible?Math.Max(100,width-closeW-D(12)):width,footH);
    close.SetBounds(ClientSize.Width-pad-closeW,bottom-D(32),closeW,D(32));
    if(reopenOld.Visible){
     int actionY=bottom-D(34),reopenW=Math.Min(D(185),Math.Max(D(105),width-closeW-D(12)));
     detail.SetBounds(pad,D(88),width,Math.Max(D(45),actionY-D(99)));close.SetBounds(pad,actionY,closeW,D(34));
     reopenOld.SetBounds(ClientSize.Width-pad-reopenW,actionY,reopenW,D(34));
    }
   }finally{layingOut=false;}
  }
  public void Begin(){CreateControl();var h=Handle;LayoutWindow();AtomicNew(c.descriptor+".ready",c.token);timer.Start();}
  void ShowOnce(){if(shown)return;shown=true;Show();Activate();}
  void Failure(string text){
   terminal=true;ShowOnce();title.Text="Mise à jour non confirmée";title.ForeColor=Error;detail.Text=text;bar.Visible=false;percent.Visible=false;elapsed.Visible=false;foot.Text="Aucun redémarrage automatique.";foot.Visible=true;close.Visible=true;reopenOld.Visible=false;AcceptButton=close;
   var lastProgress=Read(c.progress);if(CurrentProgress(c,lastProgress)&&Field(lastProgress,"error")=="FILES_BUSY"&&Field(lastProgress,"stage").StartsWith("Des fenêtres")){title.Text="Mise à jour reportée";title.ForeColor=Color.FromArgb(153,89,13);foot.Text="La mise à jour n’a pas été installée.";}
   if(helper.HasExited&&!String.IsNullOrEmpty(SafeOldVersion(c,helper.Id,helperCode))){
    title.Text="Mise à jour reportée";detail.Text="Le téléchargement de secours a échoué. L'ancienne version a été vérifiée : vous pouvez rouvrir Assistant Planning sans relancer la mise à jour.";foot.Visible=false;reopenOld.Visible=true;
   }
   LayoutWindow();
  }
  void ReopenPrevious(){
   if(!terminal||!helper.HasExited)return;
   string v=SafeOldVersion(c,helper.Id,helperCode);
   if(String.IsNullOrEmpty(v)){reopenOld.Visible=false;foot.Visible=true;detail.Text="La vérification précédente n'est plus valable. Fermez cette fenêtre et ouvrez Assistant Planning manuellement après vérification.";LayoutWindow();return;}
   try{
    AtomicNew(c.descriptor+".restart-old",c.token);
    if(SafeOldVersion(c,helper.Id,helperCode)!=v)throw new IOException("Vérification expirée.");
    using(var launched=Process.Start(new ProcessStartInfo(c.exe,"--skip-update"){WorkingDirectory=c.install,UseShellExecute=false,CreateNoWindow=false,WindowStyle=ProcessWindowStyle.Normal})){if(launched==null)throw new IOException("Démarrage non confirmé.");}
    Close();
   }catch{reopenOld.Enabled=false;detail.Text="L'ancienne version a été vérifiée, mais la réouverture n'a pas pu être confirmée. Ouvrez Assistant Planning manuellement.";LayoutWindow();}
  }
  void Tick(){
   try{
    if(!shown){bool parentClosed=c.parent==null;try{parentClosed=parentClosed||c.parent.HasExited;}catch{parentClosed=true;}if(parentClosed)ShowOnce();}
    if(terminal){if(started&&(DateTime.UtcNow-terminalAt).TotalMilliseconds>800)Close();return;}
    var progress=Read(c.progress);int n;if(CurrentProgress(c,progress)){if(Int32.TryParse(Field(progress,"percent"),out n)&&n>=0&&n<=100){if(n==0){bar.Style=ProgressBarStyle.Marquee;percent.Text="…";}else{bar.Style=ProgressBarStyle.Continuous;bar.Value=n;percent.Text=n+" %";}}string step=Field(progress,"stage");if(!String.IsNullOrWhiteSpace(step)&&step.Length<300)detail.Text=step;}
    elapsed.Text="Temps écoulé : "+(DateTime.UtcNow-c.created).ToString(@"mm\:ss");
    if(!helper.HasExited)return;
    helperCode=helper.ExitCode;
    string validation=ValidationError(c,helper.Id,helperCode);try{AtomicNew(c.descriptor+".outcome",String.IsNullOrEmpty(validation)?"COMPLETED":validation);}catch{}if(validation!=""){Failure(HumanError(c));return;}
    // Health has succeeded, the exact version is installed, and lock/mutex have been released.
    ShowOnce();terminal=true;terminalAt=DateTime.UtcNow;title.Text="Mise à jour terminée";title.ForeColor=Success;bar.Style=ProgressBarStyle.Continuous;bar.Value=100;percent.Text="100 %";detail.Text="Version "+c.version+" vérifiée. Ouverture d’Assistant Planning…";
    if(ApplicationAlreadyOpen(c)){detail.Text="Assistant Planning est déjà ouvert.";started=true;return;}
    // One restart per observed transaction. CreateNew is fail-closed, and the next startup skips update once.
    try{
     AtomicNew(c.descriptor+".restart",c.token);
     if(!Completed(c,helper.Id,helperCode)){Failure("La mise à jour est validée, mais une autre opération est en cours. Rouvrez l’application manuellement.");return;}
     using(var launched=Process.Start(new ProcessStartInfo(c.exe,"--skip-update"){WorkingDirectory=c.install,UseShellExecute=false,CreateNoWindow=false,WindowStyle=ProcessWindowStyle.Normal})){if(launched==null)throw new IOException("Démarrage non confirmé.");}
     started=true;
    }catch{Failure("La version "+c.version+" est installée et vérifiée. La réouverture n’a pas pu être confirmée ; ouvrez Assistant Planning manuellement.");}
   }catch(Exception){try{AtomicNew(c.descriptor+".outcome","OBSERVER_ERROR");}catch{}Failure("Impossible de confirmer la fin de la mise à jour. Ne supprimez aucun fichier de sauvegarde.");}
  }
 }
 [STAThread] static int Main(string[] args){try{
  if(args.Length==3&&args[0]=="--observe"){
   var c=Context.Load(args[1],true);int helperPid;if(!Int32.TryParse(args[2],out helperPid))return 3;
   using(var helper=Process.GetProcessById(helperPid)){
    // Hold the original process handle before updater is given its lock. PID reuse cannot forge exit code.
    var original=helper.Handle;if(helper.HasExited||Math.Abs((DateTime.UtcNow-helper.StartTime.ToUniversalTime()).TotalSeconds)>30)return 4;
    try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{try{SetProcessDPIAware();}catch{}}
    Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
    var app=new ApplicationContext();using(var form=new ProgressWindow(c,helper,app)){form.Begin();Application.Run(app);}
   }
   if(c.parent!=null)c.parent.Dispose();return 0;
  }
  if(args.Length!=1&&args.Length!=2)return 2;
  string handoff=Path.GetFullPath(args[0]),command=File.ReadAllText(handoff,Encoding.UTF8).Trim();if(String.IsNullOrWhiteSpace(command))return 3;
  Context context=null;if(args.Length==2){context=Context.Load(args[1],true);if(!Same(Path.GetDirectoryName(handoff),Path.GetDirectoryName(context.descriptor)))return 3;}
  PROCESS_INFORMATION process;if(!TryStart(command,true,Path.GetDirectoryName(handoff),out process)){int error=Marshal.GetLastWin32Error();AtomicNew(handoff+".error",error.ToString());return error;}
  try{
   if(context!=null){
    PROCESS_INFORMATION observer;string self=Process.GetCurrentProcess().MainModule.FileName;
    if(!TryStart(Q(self)+" --observe "+Q(context.descriptor)+" "+process.processId,false,Path.GetDirectoryName(handoff),out observer)){AtomicNew(handoff+".error","PRESENTATION");return 5;}
    try{DateTime end=DateTime.UtcNow.AddSeconds(3);bool ready=false;do{try{ready=File.ReadAllText(context.descriptor+".ready",Encoding.UTF8)==context.token;}catch{}if(!ready)Thread.Sleep(50);}while(!ready&&DateTime.UtcNow<end);if(!ready){AtomicNew(handoff+".error","PRESENTATION");return 5;}}finally{CloseHandles(observer);}
   }
   AtomicNew(handoff+".pid",process.processId.ToString());return 0;
  }finally{CloseHandles(process);if(context!=null&&context.parent!=null)context.parent.Dispose();}
 }catch{return 1;}}
}
