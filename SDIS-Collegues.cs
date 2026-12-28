using System;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Security.Cryptography;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Collections;
using System.Web.Script.Serialization;
using System.Threading.Tasks;

internal static class Program {
 static System.Threading.Mutex singleInstance;
 [STAThread] static int Main(string[] args) {
  try {
   string root=AppDomain.CurrentDomain.BaseDirectory; if(File.Exists(Path.Combine(root,"DEV_ONLY"))&&Array.IndexOf(args,"--preview")<0&&Array.IndexOf(args,"--preview-calendar")<0&&Array.IndexOf(args,"--preview-settings")<0&&Array.IndexOf(args,"--preview-google")<0&&Array.IndexOf(args,"--preview-dendreo")<0){if(Array.IndexOf(args,"--background-sync")<0)MessageBox.Show("Version de test : aucune synchronisation réelle autorisée.","Assistant Planning");return 3;}
   if(args.Length==1 && args[0]=="--background-sync"){
    var info=new ProcessStartInfo(Path.Combine(root,"runtime","node","node.exe"),"\""+Path.Combine(root,"background-sync.js")+"\""){
     WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden
    };
    info.EnvironmentVariables["SDIS_ASSISTANT_EXE"]=Path.Combine(root,"SDIS-Collegues.exe");
    using(var process=Process.Start(info)){process.WaitForExit();return process.ExitCode;}
   }
   bool preview=Array.IndexOf(args,"--preview")>=0||Array.IndexOf(args,"--preview-calendar")>=0||Array.IndexOf(args,"--preview-settings")>=0||Array.IndexOf(args,"--preview-google")>=0||Array.IndexOf(args,"--preview-dendreo")>=0; bool created;
   singleInstance=new System.Threading.Mutex(true,preview?"Local\\AssistantPlanning.Preview":"Local\\AssistantPlanning.UI",out created);
   if(!created)return 0;
   if(args.Length==1 && (args[0]=="--protect" || args[0]=="--unprotect")){
    Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
    string input=Console.In.ReadToEnd();
    if(args[0]=="--protect"){
     byte[] plain=Encoding.UTF8.GetBytes(input);
     try{Console.Write(Convert.ToBase64String(ProtectedData.Protect(plain,null,DataProtectionScope.CurrentUser)));}
     finally{Array.Clear(plain,0,plain.Length);}
    } else {
     byte[] plain=ProtectedData.Unprotect(Convert.FromBase64String(input),null,DataProtectionScope.CurrentUser);
     try{Console.Write(Encoding.UTF8.GetString(plain));}finally{Array.Clear(plain,0,plain.Length);}
    }
    return 0;
   }
   Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
   bool skipUpdate=Array.IndexOf(args,"--skip-update")>=0 || Array.IndexOf(args,"--preview")>=0 || Array.IndexOf(args,"--preview-calendar")>=0;
   using(MainForm form=new MainForm(skipUpdate,preview)){
    if(args.Length==2&&args[0]=="--calendar")form.PreviewCalendar(args[1]);
    if(args.Length==2&&args[0]=="--preview-settings"){form.PreviewSettings(args[1]);return 0;} if((args.Length==2 && (args[0]=="--preview"||args[0]=="--preview-google"||args[0]=="--preview-dendreo"))||(args.Length==3 && args[0]=="--preview-calendar")){
     form.ApplyDemo(args[0]=="--preview-google"?"google-only":args[0]=="--preview-dendreo"?"dendreo-only":"google-dendreo");if(args[0]=="--preview-calendar")form.PreviewCalendar(args[2]);
     form.Show();Application.DoEvents();
     using(Bitmap bitmap=new Bitmap(form.Width,form.Height)){
      form.DrawToBitmap(bitmap,new Rectangle(0,0,form.Width,form.Height));
      bitmap.Save(args[1],System.Drawing.Imaging.ImageFormat.Png);
     }
     form.Close();return 0;
    }
   Application.Run(form);
   }
   return 0;
  } catch {
   if(args.Length==1 && args[0]=="--background-sync"){
    try{string dir=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SDIS-Bot-Collegues");Directory.CreateDirectory(dir);File.AppendAllText(Path.Combine(dir,"assistant-planning.log"),DateTime.UtcNow.ToString("o")+" [AUTO] ERREUR : moteur indisponible.\n");}catch{}
    return 1;
   }
   if(args.Length>0 && (args[0]=="--protect"||args[0]=="--unprotect"))return 2;
   MessageBox.Show("Impossible de démarrer SDIS. Demandez une copie complète du programme.","SDIS",MessageBoxButtons.OK,MessageBoxIcon.Error);
   return 1;
  }
 }
}
internal static class VisualShape {
 public static GraphicsPath Round(RectangleF r,float radius){var p=new GraphicsPath();float d=Math.Min(Math.Min(r.Width,r.Height),radius*2);if(d<=0){p.AddRectangle(r);return p;}p.AddArc(r.X,r.Y,d,d,180,90);p.AddArc(r.Right-d,r.Y,d,d,270,90);p.AddArc(r.Right-d,r.Bottom-d,d,d,0,90);p.AddArc(r.X,r.Bottom-d,d,d,90,90);p.CloseFigure();return p;}
}
internal sealed class RoundedPanel:Panel {
 public RoundedPanel(){DoubleBuffered=true;ResizeRedraw=true;}
 protected override void OnPaintBackground(PaintEventArgs e){
  if(SystemInformation.HighContrast){base.OnPaintBackground(e);return;}
  e.Graphics.Clear(Parent==null?Color.FromArgb(242,243,247):Parent.BackColor);e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
  if(Width<3||Height<3)return;
  using(var shadow=VisualShape.Round(new RectangleF(1,2,Width-2,Height-3),15))using(var b=new SolidBrush(Color.FromArgb(16,44,55,80)))e.Graphics.FillPath(b,shadow);
  using(var card=VisualShape.Round(new RectangleF(0.5f,0.5f,Width-1.5f,Height-3.5f),15))using(var b=new SolidBrush(BackColor))using(var p=new Pen(Color.FromArgb(224,227,234))) {e.Graphics.FillPath(b,card);e.Graphics.DrawPath(p,card);}
 }
}
internal sealed class PillButton:Button {
 public bool Primary;bool over,down;
 public PillButton(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);Cursor=Cursors.Hand;ResizeRedraw=true;}
 protected override void OnMouseEnter(EventArgs e){over=true;base.OnMouseEnter(e);Invalidate();}
 protected override void OnMouseLeave(EventArgs e){over=false;down=false;base.OnMouseLeave(e);Invalidate();}
 protected override void OnMouseDown(MouseEventArgs e){down=true;base.OnMouseDown(e);Invalidate();}
 protected override void OnMouseUp(MouseEventArgs e){down=false;base.OnMouseUp(e);Invalidate();}
 protected override void OnGotFocus(EventArgs e){base.OnGotFocus(e);Invalidate();}
 protected override void OnLostFocus(EventArgs e){base.OnLostFocus(e);Invalidate();}
 protected override void OnEnabledChanged(EventArgs e){base.OnEnabledChanged(e);Invalidate();}
 protected override void OnTextChanged(EventArgs e){base.OnTextChanged(e);Invalidate();}
 protected override void OnPaint(PaintEventArgs e){
  if(SystemInformation.HighContrast){base.OnPaint(e);return;}
  var g=e.Graphics;g.Clear(Parent==null?Color.White:Parent.BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;
  if(Width<6||Height<6)return;
  Color fill=!Enabled?Color.FromArgb(231,233,238):Primary?(down?Color.FromArgb(0,81,184):over?Color.FromArgb(0,94,196):Color.FromArgb(0,100,216)):(down?Color.FromArgb(222,225,232):over?Color.FromArgb(231,235,242):Color.FromArgb(240,242,247));
  Color fg=!Enabled?Color.FromArgb(119,123,131):Primary?Color.White:Color.FromArgb(0,82,177);
  var r=new RectangleF(1,1,Width-3,Height-3);
  using(var path=VisualShape.Round(r,Math.Min(13,Height/2f)))using(var b=new SolidBrush(fill)){g.FillPath(b,path);}
  if(Focused&&ShowFocusCues)using(var path=VisualShape.Round(r,12))using(var p=new Pen(Color.FromArgb(0,91,210),2))g.DrawPath(p,path);
  TextRenderer.DrawText(g,Text,Font,new Rectangle(4,2,Width-8,Height-4),fg,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix);
 }
}
internal sealed class ServiceTile:Control {
 readonly string mark;readonly Color accent;
 public ServiceTile(string value,Color color){mark=value;accent=color;SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);TabStop=false;AccessibleRole=AccessibleRole.Graphic;}
 protected override void OnPaint(PaintEventArgs e){
  var g=e.Graphics;g.Clear(Parent==null?Color.White:Parent.BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;
  Color bg=SystemInformation.HighContrast?SystemColors.Highlight:Color.FromArgb(235+(accent.R/14),235+(accent.G/14),235+(accent.B/14));
  using(var p=VisualShape.Round(new RectangleF(0,0,Width-1,Height-1),12))using(var b=new SolidBrush(bg))g.FillPath(b,p);
  Color fg=SystemInformation.HighContrast?SystemColors.HighlightText:accent;
  if(mark=="G"||mark=="A"){
   using(var pen=new Pen(fg,1.8f)){using(var path=VisualShape.Round(new RectangleF(12,13,Width-25,Height-24),4))g.DrawPath(pen,path);g.DrawLine(pen,12,22,Width-13,22);g.DrawLine(pen,18,10,18,18);g.DrawLine(pen,Width-19,10,Width-19,18);}
   using(var font=new Font("Segoe UI",8,FontStyle.Bold))TextRenderer.DrawText(g,mark=="G"?"31":"A",font,new Rectangle(0,23,Width,Height-23),fg,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
  }else using(var font=new Font("Segoe UI",21,FontStyle.Bold))TextRenderer.DrawText(g,"D",font,new Rectangle(0,0,Width,Height),fg,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter);
 }
}
internal sealed class MainForm:Form {
 readonly Label status=new Label(),summary=new Label(),lastCheck=new Label(),buildInfo=new Label(),lastRun=new Label(),upcoming=new Label(); readonly ListBox historyList=new ListBox();
 readonly Label googleBadge=new Label(),agattBadge=new Label(),dendreoBadge=new Label();
 readonly List<Button> buttons=new List<Button>();
 readonly CheckBox reposCheck=new CheckBox();
 readonly Panel reposCard=new RoundedPanel(); Panel googleCard,agattCard,dendreoCard; Button syncButton; string syncMode="google-dendreo",agattUrl="https://agatt-prod.sdis14.fr/register/index.php?a=gardeExercice",dendreoBaseUrl="https://formation.pompiers-14.org/"; bool profileCompatible=true,setupPrompted,setupPending; string autoSyncMode="daily",autoSyncTime="07:00";
 bool updatingRepos;
 readonly JavaScriptSerializer json=new JavaScriptSerializer();
 readonly Panel busyPanel=new Panel();
 readonly Label busySpinner=new Label(),busyText=new Label(),progressDetail=new Label(),progressCounters=new Label(),progressDuration=new Label();
 readonly ProgressBar syncProgress=new ProgressBar();
 readonly Panel calendarPreview=new RoundedPanel();



 readonly Timer busyTimer=new Timer();
 readonly Timer progressTimer=new Timer();
 DateTime syncStartedAt;
 bool busy;
 Process activeRequest;
 bool syncProgressMode;
 bool updateProgressMode;
 int displayedSyncProgress;
 int targetSyncProgress;
 static readonly Color Ink=Color.FromArgb(29,29,31),Muted=Color.FromArgb(82,82,89),Canvas=Color.FromArgb(242,243,247),SurfaceColor=Color.White,Line=Color.FromArgb(218,218,222),Accent=Color.FromArgb(0,94,196);
 Panel header,reportCard; Button settingsButton,historyButton; Label modeCaption,sectionTitle,reportTitle,reportSubtitle; readonly ToolTip help=new ToolTip();
 static Font Ui(float size,FontStyle style=FontStyle.Regular){return new Font("Segoe UI",size,style);}
 static Color UiInk{get{return SystemInformation.HighContrast?SystemColors.WindowText:Ink;}}
 static Color UiMuted{get{return SystemInformation.HighContrast?SystemColors.WindowText:Muted;}}
 static Color UiCanvas{get{return SystemInformation.HighContrast?SystemColors.Window:Canvas;}}
 static Color UiSurface{get{return SystemInformation.HighContrast?SystemColors.Window:SurfaceColor;}}
 static void StyleButton(Button b,bool primary=false){
  b.Font=Ui(10,primary?FontStyle.Bold:FontStyle.Regular);var pill=b as PillButton;if(pill!=null)pill.Primary=primary;b.UseVisualStyleBackColor=SystemInformation.HighContrast;
  b.FlatStyle=SystemInformation.HighContrast?FlatStyle.System:FlatStyle.Flat;
  b.BackColor=primary?Accent:UiSurface;b.ForeColor=primary?Color.White:UiInk;
  b.FlatAppearance.BorderSize=1;b.FlatAppearance.BorderColor=primary?Accent:Line;
  b.FlatAppearance.MouseOverBackColor=primary?Color.FromArgb(0,77,164):Color.FromArgb(239,239,244);
  b.FlatAppearance.MouseDownBackColor=primary?Color.FromArgb(0,66,143):Color.FromArgb(227,227,233);
  b.TextAlign=ContentAlignment.MiddleCenter;b.AccessibleName=b.Text;
 }
 static Label TextLabel(string text,float size,FontStyle style=FontStyle.Regular,bool secondary=false){
  return new Label{Text=text,Font=Ui(size,style),ForeColor=secondary?UiMuted:UiInk,AutoSize=false,AutoEllipsis=true,TextAlign=ContentAlignment.MiddleLeft};
 }
 public MainForm(bool skipUpdate=false,bool previewOnly=false){
  int availableHeight=Math.Max(540,Screen.PrimaryScreen.WorkingArea.Height-45),targetHeight=Math.Min(700,availableHeight);
  Text="Assistant Planning";ClientSize=new Size(840,targetHeight);MinimumSize=new Size(650,625);AutoScaleMode=AutoScaleMode.Dpi;AutoScroll=false;
  try{string iconPath=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"assets","assistant-planning.ico");if(File.Exists(iconPath))Icon=new Icon(iconPath);}catch{}
  StartPosition=FormStartPosition.CenterScreen;Font=Ui(11);BackColor=UiCanvas;ForeColor=UiInk;
  header=new Panel{Bounds=new Rectangle(0,0,840,91),Anchor=AnchorStyles.Top|AnchorStyles.Left|AnchorStyles.Right,BackColor=UiSurface};Controls.Add(header);
  PictureBox logo=new PictureBox{Bounds=new Rectangle(24,22,51,49),SizeMode=PictureBoxSizeMode.Zoom,BackColor=Color.Transparent,AccessibleName="Flamme UDSP 14 Formation"};
  try{logo.Image=Image.FromFile(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"assets","assistant-planning-flame.png"));}catch{}header.Controls.Add(logo);
  var title=TextLabel("Assistant Planning",23,FontStyle.Bold);title.SetBounds(93,12,370,42);header.Controls.Add(title);
  modeCaption=TextLabel("UDSP 14 · Service formation",10,FontStyle.Regular,true);modeCaption.SetBounds(95,54,390,23);header.Controls.Add(modeCaption);
  settingsButton=new PillButton{Text="Paramètres",Bounds=new Rectangle(684,28,132,36),Anchor=AnchorStyles.Top|AnchorStyles.Right};StyleButton(settingsButton);settingsButton.Click+=(o,e)=>ShowSettings(false);settingsButton.AccessibleDescription="Modifier les services et adresses enregistrés";help.SetToolTip(settingsButton,"Paramètres (Ctrl+,)");buttons.Add(settingsButton);header.Controls.Add(settingsButton);
    sectionTitle=TextLabel("Connexions",19,FontStyle.Bold);Controls.Add(sectionTitle);
  summary.Text="Vérification des services";summary.Font=Ui(10);summary.ForeColor=UiMuted;summary.AutoEllipsis=true;Controls.Add(summary);
  AddService("AGATT",agattBadge,"Connecter","open-agatt","A",Color.FromArgb(55,64,78),0);
  AddService("Google Agenda",googleBadge,"Connecter","google","G",Color.FromArgb(0,94,196),0);
  AddService("Dendreo",dendreoBadge,"Connecter","open-dendreo","D",Color.FromArgb(171,81,0),0);
  reposCard.BackColor=UiSurface;Controls.Add(reposCard);
  reposCheck.Text="Bloquer le repos après une garde dans Dendreo";reposCheck.Font=Ui(10);reposCheck.AutoEllipsis=true;reposCheck.ForeColor=UiInk;reposCheck.AccessibleName=reposCheck.Text;reposCheck.CheckedChanged+=(s,e)=>{if(!updatingRepos)SaveRepos(reposCheck.Checked);};reposCard.Controls.Add(reposCheck);
  syncButton=new PillButton{Text="Synchroniser maintenant"};StyleButton(syncButton,true);syncButton.Click+=(s,e)=>Call("synchronize");syncButton.AccessibleDescription="Synchronise les services sélectionnés";buttons.Add(syncButton);Controls.Add(syncButton);
  historyButton=new PillButton{Text="Historique"};StyleButton(historyButton);historyButton.Click+=(o,e)=>ShowHistory();buttons.Add(historyButton);Controls.Add(historyButton);
  reportCard=new RoundedPanel{BackColor=UiSurface};Controls.Add(reportCard);  reportTitle=TextLabel("Activité récente",16,FontStyle.Bold);reportCard.Controls.Add(reportTitle);
  reportSubtitle=TextLabel("SYNCHRONISATION",9,FontStyle.Bold,true);reportCard.Controls.Add(reportSubtitle);
  lastRun.Text="Dernière synchronisation : non vérifiée";lastRun.Font=Ui(12,FontStyle.Bold);lastRun.ForeColor=UiInk;lastRun.AutoEllipsis=true;reportCard.Controls.Add(lastRun);
  upcoming.Text="Prochaines gardes : en attente du premier rapport.";upcoming.Font=Ui(10);upcoming.ForeColor=UiMuted;upcoming.AutoEllipsis=true;reportCard.Controls.Add(upcoming);
  lastCheck.Text="Dernière vérification : pas encore effectuée";lastCheck.Font=Ui(9);lastCheck.ForeColor=UiMuted;lastCheck.AutoEllipsis=true;reportCard.Controls.Add(lastCheck);
  status.Font=Ui(10);status.AutoSize=false;status.ForeColor=UiInk;status.AutoEllipsis=false;status.Text="";reportCard.Controls.Add(status);status.AccessibleName="Résultat de la dernière opération";
  buildInfo.Text=BuildLabel();buildInfo.ForeColor=UiMuted;buildInfo.Font=Ui(9);buildInfo.AutoEllipsis=true;Controls.Add(buildInfo);
  calendarPreview.BackColor=UiSurface;calendarPreview.Visible=false;Controls.Add(calendarPreview);
  busyPanel.BackColor=UiSurface;busyPanel.Visible=false;busyPanel.AccessibleName="Progression";
  busySpinner.Font=Ui(24);busySpinner.ForeColor=Accent;busySpinner.TextAlign=ContentAlignment.MiddleCenter;
  busyText.Font=Ui(15,FontStyle.Bold);busyText.ForeColor=UiInk;busyText.TextAlign=ContentAlignment.MiddleCenter;
  syncProgress.Minimum=0;syncProgress.Maximum=100;syncProgress.Style=ProgressBarStyle.Continuous;syncProgress.AccessibleName="Progression de la synchronisation";
  progressDetail.Font=Ui(11);progressDetail.ForeColor=UiInk;progressDetail.TextAlign=ContentAlignment.MiddleCenter;
  progressCounters.Font=Ui(10);progressCounters.ForeColor=UiMuted;progressCounters.TextAlign=ContentAlignment.MiddleCenter;
  progressDuration.Font=Ui(10);progressDuration.ForeColor=UiMuted;progressDuration.TextAlign=ContentAlignment.MiddleCenter;
  busyPanel.Controls.AddRange(new Control[]{busySpinner,busyText,syncProgress,progressDetail,progressCounters,progressDuration});Controls.Add(busyPanel);busyPanel.BringToFront();
  Resize+=(s,e)=>LayoutDashboard();
  KeyPreview=true;KeyDown+=(s,e)=>{if(e.Control&&e.KeyCode==Keys.Oemcomma&&!busy){e.SuppressKeyPress=true;ShowSettings(false);}};
  LayoutDashboard();  busyTimer.Interval=120;busyTimer.Tick+=(s,e)=>{string[] frames={"|","/","-","\\"};int n=busyTimer.Tag==null?0:(int)busyTimer.Tag;n=(n+1)%frames.Length;busyTimer.Tag=n;busySpinner.Text="";};
   progressTimer.Interval=150;progressTimer.Tick+=(s,e)=>PollProgress();
  // Vérification native au démarrage (aucune action en aperçu).
  Shown+=(s,e)=>{WindowState=FormWindowState.Normal;Show();Activate();BringToFront();if(!previewOnly){if(skipUpdate)RefreshStatusInBackground();else Call("startup");}};
  FormClosing+=(s,e)=>{busy=false;busyTimer.Stop();progressTimer.Stop();try{if(activeRequest!=null&&!activeRequest.HasExited)activeRequest.Kill();}catch{}};
 }
 void UpdateConnectionAction(Label badge,bool connected){
  foreach(Button b in buttons)if(Object.ReferenceEquals(b.Tag,badge)){
   b.Text=connected?"Reconnecter":"Connecter";b.AccessibleName=b.Text+" "+(badge==agattBadge?"AGATT":badge==googleBadge?"Google Agenda":"Dendreo");break;
  }
 }
 public void ApplyDemo(string mode){
  ApplyDeployment(new Dictionary<string,object>{{"syncMode",mode},{"agattUrl",agattUrl},{"dendreoBaseUrl",dendreoBaseUrl},{"compatible",true}});
  modeCaption.Text="Aperçu · données fictives";
  summary.Text="Une connexion reste à vérifier";
  googleBadge.Text="Connecté";googleBadge.ForeColor=Color.ForestGreen;
  agattBadge.Text="Connecté";agattBadge.ForeColor=Color.ForestGreen;
  dendreoBadge.Text="Connexion à vérifier";dendreoBadge.ForeColor=UiMuted;
  if(mode=="google-only")summary.Text="Toutes les connexions sont vérifiées";UpdateConnectionAction(googleBadge,true);UpdateConnectionAction(agattBadge,true);UpdateConnectionAction(dendreoBadge,false);
  lastRun.Text="Dernière synchronisation : réussie · 07:00";lastRun.ForeColor=Color.ForestGreen;
  upcoming.Text="Prochaines gardes : 12/01 à 08:00 · 16/01 à 08:00";
  lastCheck.Text="Prochaine ex\u00e9cution : "+ScheduleSummary();
  status.Text="18 gardes analysées · 1 ajout · 1 retrait";
  LayoutDashboard();
 }
 string BuildLabel(){
  string version="1.0.0",stamp="";
  try{
   string file=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app-version.json");
   Dictionary<string,object> data=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file,Encoding.UTF8));
   if(data!=null&&data.ContainsKey("version"))version=Convert.ToString(data["version"]);
   if(data!=null&&data.ContainsKey("build"))stamp=Convert.ToString(data["build"]);
  }catch{}
  DateTimeOffset parsed;
  string formatted=DateTimeOffset.TryParse(stamp,out parsed)?parsed.ToLocalTime().ToString("dd/MM/yyyy HH:mm"):"inconnue";
  return "Assistant Planning - v"+version+" - build "+formatted;
 }
 void AddService(string name,Label badge,string caption,string action,string mark,Color accent,int y){
  Panel card=new RoundedPanel{BackColor=UiSurface,AccessibleName=name};Controls.Add(card);
  if(action=="google")googleCard=card;else if(action=="open-agatt")agattCard=card;else if(action=="open-dendreo")dendreoCard=card;
  var icon=new ServiceTile(mark,accent){Bounds=new Rectangle(15,13,48,48)};card.Controls.Add(icon);
  var nameLabel=TextLabel(name,11,FontStyle.Bold);nameLabel.SetBounds(76,11,330,25);card.Controls.Add(nameLabel);
  badge.Text="À connecter";badge.SetBounds(76,37,330,24);badge.Font=Ui(10);badge.ForeColor=UiMuted;badge.AutoEllipsis=true;badge.AccessibleName=name+" : état de connexion";card.Controls.Add(badge);
  Button button=new PillButton{Text=caption,Bounds=new Rectangle(0,18,124,36),Anchor=AnchorStyles.Top|AnchorStyles.Right};StyleButton(button);button.AccessibleName="Connecter "+name;button.Tag=badge;button.Click+=(s,e)=>Call(action);buttons.Add(button);card.Controls.Add(button);
  if(action=="open-dendreo"){
   button.SetBounds(0,7,124,29);
   var settings=new PillButton{Text="Identifiants",Bounds=new Rectangle(0,39,124,27),Anchor=AnchorStyles.Top|AnchorStyles.Right};StyleButton(settings);settings.Font=Ui(9);settings.AccessibleName="Identifiants Dendreo";
   settings.Click+=(s,e)=>ConfigureDendreo();buttons.Add(settings);card.Controls.Add(settings);
  }
  card.Resize+=(s,e)=>{foreach(Control c in card.Controls){if(c is Button)c.Left=card.ClientSize.Width-c.Width-12;}nameLabel.Width=Math.Max(90,card.Width-225);badge.Width=Math.Max(90,card.Width-225);};
 }
 void LayoutDashboard(){
  if(header==null||syncButton==null||reportCard==null)return;
  SuspendLayout();
  int w=ClientSize.Width,h=ClientSize.Height,m=24,cw=Math.Max(440,w-m*2);bool wide=w>=760;
  header.Width=w;modeCaption.Width=Math.Max(180,w-320);
  int left=wide?(int)((cw-18)*0.58):cw,right=wide?cw-left-18:0,rx=m+left+18;
  int y=103;sectionTitle.SetBounds(m,y,left,32);summary.SetBounds(m,y+33,left,23);y+=64;
  int top=y;
  foreach(Panel card in new Panel[]{agattCard,googleCard,dendreoCard}){
   if(card==null)continue;bool active=card==agattCard||(card==googleCard&&syncMode!="dendreo-only")||(card==dendreoCard&&syncMode!="google-only");
   if(active){card.SetBounds(m,y,left,74);y+=82;}
   if(!calendarPreview.Visible)card.Visible=active;
  }
  if(syncMode!="google-only"){reposCard.SetBounds(m,y,left,40);reposCheck.SetBounds(15,6,left-30,28);y+=48;}
  if(!calendarPreview.Visible)reposCard.Visible=!busy&&syncMode!="google-only";
  int reportBottom;
  if(wide){
   int bottom=Math.Max(y+50,top+350),rheight=Math.Max(300,bottom-top);
   reportCard.SetBounds(rx,top,right,rheight);
   reportTitle.SetBounds(18,14,right-36,30);reportSubtitle.SetBounds(19,54,right-38,19);
   lastRun.SetBounds(18,77,right-36,53);upcoming.SetBounds(18,143,right-36,53);lastCheck.SetBounds(18,201,right-36,40);status.SetBounds(18,244,right-36,Math.Max(42,rheight-305));
   syncButton.SetBounds(m,bottom-45,left,44);if(historyButton.Parent!=reportCard)reportCard.Controls.Add(historyButton);historyButton.SetBounds(18,rheight-51,right-36,35);historyButton.BringToFront();
   reportBottom=bottom;
  }else{
   syncButton.SetBounds(m,y,left-146,42);if(historyButton.Parent!=this)Controls.Add(historyButton);historyButton.SetBounds(w-m-134,y,134,42);historyButton.BringToFront();y+=51;
   int reportHeight=168;reportCard.SetBounds(m,y,left,reportHeight);
   reportTitle.SetBounds(16,8,left-32,29);reportSubtitle.SetBounds(16,39,left-32,18);
   lastRun.SetBounds(16,60,left-32,25);upcoming.SetBounds(16,88,left-32,24);lastCheck.SetBounds(16,114,left-32,20);status.SetBounds(16,135,left-32,27);
   reportBottom=y+reportHeight;
  }
  buildInfo.SetBounds(m,Math.Max(reportBottom+8,h-26),cw,22);
  AutoScrollMinSize=new Size(0,reportBottom+34);AutoScroll=!calendarPreview.Visible&&(reportBottom+34>h);
  int bw=cw-12;busyPanel.SetBounds(m+6,150,bw,Math.Min(310,Math.Max(240,h-165)));
  busySpinner.SetBounds((bw-60)/2,14,60,45);busyText.SetBounds(16,66,bw-32,44);syncProgress.SetBounds(32,122,bw-64,16);progressDetail.SetBounds(16,150,bw-32,52);progressCounters.SetBounds(16,208,bw-32,36);progressDuration.SetBounds(16,248,bw-32,34);
  ResumeLayout(false);
 }
 void ConfigureDendreo(){
  if(busy)return;
  using(var form=new Form{Text="Assistant Planning - Dendreo UDSP14",ClientSize=new Size(400,200),StartPosition=FormStartPosition.CenterParent,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,ShowInTaskbar=false,Font=new Font("Segoe UI",10)}){
   var user=new TextBox{Bounds=new Rectangle(16,54,368,27),AccessibleName="Adresse e-mail Dendreo"};
   var pass=new TextBox{Bounds=new Rectangle(16,111,368,27),UseSystemPasswordChar=true,MaxLength=2048,AccessibleName="Mot de passe Dendreo"};
   var save=new Button{Text="Enregistrer",Bounds=new Rectangle(185,153,95,31)};
   var cancel=new Button{Text="Annuler",Bounds=new Rectangle(288,153,95,31),DialogResult=DialogResult.Cancel};
   form.Controls.AddRange(new Control[]{new Label{Text="Adresse e-mail de l'extranet formateur UDSP14",Bounds=new Rectangle(16,24,368,24)},user,new Label{Text="Mot de passe",Bounds=new Rectangle(16,85,368,23)},pass,save,cancel});
   form.AcceptButton=save;form.CancelButton=cancel;
   save.Click+=(s,e)=>{if(!Regex.IsMatch(user.Text.Trim(),@"^[^\s@]+@[^\s@]+$")||pass.Text.Length==0){MessageBox.Show(form,"Saisissez une adresse e-mail et un mot de passe.","Dendreo UDSP14");return;}form.DialogResult=DialogResult.OK;};
   if(form.ShowDialog(this)!=DialogResult.OK)return;
   try{
    var response=Request(new Dictionary<string,object>{{"action","save-dendreo-login"},{"username",user.Text.Trim()},{"password",pass.Text}});
    MessageBox.Show(this,Flag(response,"ok")?"Identifiants conserves et chiffres sur ce compte Windows.":"Les identifiants n'ont pas ete enregistres.","Dendreo UDSP14");
   }catch{MessageBox.Show(this,"Les identifiants n'ont pas ete enregistres.","Dendreo UDSP14");}
   finally{pass.Clear();}
  }
 }

 Dictionary<string,object> Request(Dictionary<string,object> request){
  string root=AppDomain.CurrentDomain.BaseDirectory;
  ProcessStartInfo info=new ProcessStartInfo{
   FileName=Path.Combine(root,"runtime","node","node.exe"),
   Arguments="\""+Path.Combine(root,"ui-backend.js")+"\"",
   WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,
   RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
   StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
  };
  info.EnvironmentVariables["SDIS_ASSISTANT_EXE"]=Process.GetCurrentProcess().MainModule.FileName;
  using(Process process=Process.Start(info)){
   activeRequest=process;
   try{
   Task<string> output=process.StandardOutput.ReadToEndAsync();
   Task<string> errors=process.StandardError.ReadToEndAsync();
   using(StreamWriter input=new StreamWriter(process.StandardInput.BaseStream,new UTF8Encoding(false))){
    input.Write(json.Serialize(request));
   }
   if(!process.WaitForExit(1800000)){process.Kill();throw new Exception("Delai depasse.");}
   Task.WaitAll(output,errors);
   if(process.ExitCode!=0)throw new Exception("Le programme est incomplet ou indisponible.");
   return json.Deserialize<Dictionary<string,object>>(output.Result);
   } finally {if(Object.ReferenceEquals(activeRequest,process))activeRequest=null;}
  }
 }
 static void ScaleVertical(Control.ControlCollection controls,float factor){
  foreach(Control control in controls){
   Rectangle bounds=control.Bounds;
   control.SetBounds(bounds.X,(int)Math.Round(bounds.Y*factor),bounds.Width,Math.Max(1,(int)Math.Round(bounds.Height*factor)));
   if(control.HasChildren)ScaleVertical(control.Controls,factor);
  }
 }
 void ReportClientException(string action,string message){
  try{
   string root=AppDomain.CurrentDomain.BaseDirectory; 
   string node=Path.Combine(root,"runtime","node","node.exe");
   string script=Path.Combine(root,"diagnostic-report.js");
   string payload=Convert.ToBase64String(Encoding.UTF8.GetBytes(json.Serialize(new Dictionary<string,object>{{"module","csharp"},{"phase",action},{"action",action},{"error",message},{"type","CSharpException"}})));
   Process.Start(new ProcessStartInfo{FileName=node,Arguments="\""+script+"\" --csharp-error "+payload,WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden});
  }catch{}
 }

 async void Call(string action){
  if(busy)return;SetBusy(true,action=="startup"||action=="update-check"?"Recherche de mise \u00e0 jour...":BusyMessage(action),action=="synchronize",action=="startup"||action=="update-check"||action=="update-install");
  status.ForeColor=UiInk;
  status.Text=action=="startup"?"Recherche de mise a jour...":(action=="google"?"Ouverture de Google... Terminez la connexion dans votre navigateur.":(action=="synchronize"?"Synchronisation en cours...":"Verification en cours..."));
  try{
   var request=new Dictionary<string,object>{{"action",action}};
   if(action=="google"||action=="open-agatt"||action=="open-dendreo")request["windowBounds"]=new Dictionary<string,object>{{"x",Left},{"y",Top},{"width",Width},{"height",Height}};
   var response=await Task.Run(()=>Request(request));
    if(!Flag(response,"ok")){
    if(action=="simulate"){
     var current=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","status"}}));
     if(Flag(current,"ok"))ApplyStatus(current);
    }
    if(action=="synchronize"){
     string detail=FormatSyncResult(response);
     status.Text=detail;status.ForeColor=response.ContainsKey("status")&&Convert.ToString(response["status"])=="partial"?Color.DarkOrange:Color.Firebrick;
     MessageBox.Show(this,detail,"Assistant Planning",MessageBoxButtons.OK,MessageBoxIcon.Warning);
     RefreshStatusInBackground();return;
    }
    ShowError(Convert.ToString(response["message"]));
    return;
   }
   if(action=="startup"){
   if(Flag(response,"updated")){status.Text="Mise a jour d'Assistant Planning...";Application.Exit();return;}
    RefreshStatusInBackground();
    if(Flag(response,"warning"))ShowError("Mise \u00e0 jour impossible. La version actuelle reste utilisable. Consultez le journal pour conna\u00eetre la cause.");
    else status.Text="";
   }else if(action=="status")ApplyStatus(response);
   else if(action=="update-check"){
    if(Flag(response,"available")){status.Text="Nouvelle version détectée : téléchargement du package complet...";var installed=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","update-install"}}));if(Flag(installed,"ok")){status.Text="Mise à jour en cours. Assistant Planning va redémarrer.";Application.Exit();}else ShowError(Convert.ToString(installed["message"]));}
    else status.Text=Convert.ToString(response["message"]);
   }
   else if(action=="google"||action=="simulate"||action=="synchronize"||action=="open-agatt"||action=="open-dendreo"){
    if(action=="google"){googleBadge.Text="\u2705 Google connect\u00E9";googleBadge.ForeColor=Color.ForestGreen;status.Text="\u2705 Google connect\u00E9";}
    if(action=="open-agatt"){agattBadge.Text="\u2705 AGATT connect\u00E9";agattBadge.ForeColor=Color.ForestGreen;}
    if(action=="open-dendreo"){dendreoBadge.Text="\u2705 Dendreo connect\u00E9";dendreoBadge.ForeColor=Color.ForestGreen;status.Text="\u2705 Dendreo connect\u00E9";}
    if(action=="google"||action=="open-agatt"||action=="open-dendreo"){
     // La connexion vient d'être vérifiée par l'action elle-même. Un nouveau
     // contrôle global rétrograderait inutilement l'autre session sauvegardée.
     summary.Text=(syncMode=="dendreo-only"||googleBadge.ForeColor==Color.ForestGreen)&&agattBadge.ForeColor==Color.ForestGreen&&(syncMode=="google-only"||dendreoBadge.ForeColor==Color.ForestGreen)?"Connexions nécessaires vérifiées":"Une connexion reste à vérifier";
     UpdateConnectionAction(action=="open-agatt"?agattBadge:action=="google"?googleBadge:dendreoBadge,true);SetBusy(false,"",false);return;
    }
    if(action=="synchronize")RefreshStatusInBackground();
    else{
    var refreshed=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","status"}}));
    if(Flag(refreshed,"ok"))ApplyStatus(refreshed);
    else ShowError(Convert.ToString(refreshed["message"]));
    }
    if(action=="simulate")status.Text=Convert.ToString(response["message"]);
    if(action=="synchronize"){
     status.Text=FormatSyncResult(response);
     if(syncMode!="google-only")try{
      var calendar=response.ContainsKey("calendar")?response["calendar"] as Dictionary<string,object>:null;
      if(!Flag(calendar,"ok"))calendar=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","dendreo-calendar"}}));
      if(Flag(calendar,"ok"))ShowDendreoCalendarScreen(calendar);
      else status.Text+="\nCalendrier Dendreo indisponible.";
     }catch{ShowError("Calendrier Dendreo indisponible. Reessayez la synchronisation.");}
    }
   }else status.Text="Terminez la connexion dans votre navigateur.";
 }catch(Exception error){ReportClientException(action,error.Message);ShowError(action=="google"?"Connexion impossible : verifiez votre connexion Internet puis reessayez.":((action=="open-agatt"||action=="open-dendreo")?"Connexion impossible : la fenetre de connexion n'a pas pu etre verifiee. Reessayez.":"La verification est indisponible. Relancez Assistant Planning puis reessayez."));}
  finally{SetBusy(false,"",false);}
 }
void RefreshStatusInBackground(){
   Task.Run(()=>Request(new Dictionary<string,object>{{"action","status"}})).ContinueWith(t=>{
    if(t.Status!=TaskStatus.RanToCompletion||IsDisposed||!IsHandleCreated)return;
    try{BeginInvoke((Action)(()=>{if(Flag(t.Result,"ok"))ApplyStatus(t.Result);}));}catch{}
   },TaskScheduler.Default);
   }
   void SaveRepos(bool value){
   if(busy)return;
   SetBusy(true,"Enregistrement du repo compensatoire...",false);
   status.ForeColor=UiInk;
   status.Text=value?"Activation du repos compensatoire...":"Desactivation du repos compensatoire...";
   Task.Run(()=>Request(new Dictionary<string,object>{{"action","set-repos"},{"value",value}})).ContinueWith(t=>{
    try{BeginInvoke((Action)(()=>{
     if(IsDisposed)return;
     SetBusy(false,"",false);
     if(t.Status==TaskStatus.RanToCompletion&&Flag(t.Result,"ok")){
      status.Text=Convert.ToString(t.Result["message"])+(value?" Les repos seront créés à la prochaine synchronisation.":" Les repos bot seront retirés à la prochaine synchronisation.");
     }else{
      updatingRepos=true;reposCheck.Checked=!value;updatingRepos=false;
      ShowError(t.Status==TaskStatus.RanToCompletion?Convert.ToString(t.Result["message"]):"Repos compensatoire : enregistrement impossible.");
     }
    }));}catch{}
   },TaskScheduler.Default);
 }
 void ShowDendreoCalendarScreen(Dictionary<string,object> response){
  calendarPreview.SuspendLayout();
  if(!calendarPreview.Visible){foreach(Control control in Controls){if(control!=calendarPreview&&control.Top!=0)control.Visible=false;}}
  while(calendarPreview.Controls.Count>0)calendarPreview.Controls[0].Dispose();
  AutoScroll=false;calendarPreview.Bounds=new Rectangle(24,101,ClientSize.Width-48,ClientSize.Height-119);
  calendarPreview.Anchor=AnchorStyles.Top|AnchorStyles.Bottom|AnchorStyles.Left|AnchorStyles.Right;
  calendarPreview.Padding=new Padding(12);
  Panel heading=new Panel{Dock=DockStyle.Top,Height=94};
  var backButton=new PillButton{Text="Retour",Bounds=new Rectangle(0,0,100,30),FlatStyle=FlatStyle.Flat};StyleButton(backButton);backButton.AccessibleName="Retour au tableau de bord";backButton.Click+=(o,e)=>BackToDashboard();heading.Controls.Add(backButton); heading.Resize+=(o,e)=>{backButton.Left=Math.Max(0,heading.ClientSize.Width-backButton.Width-8);}; heading.Controls.Add(new Label{Text="Dendreo • 28 prochains jours",AutoSize=true,Font=new Font("Segoe UI",14,FontStyle.Bold),ForeColor=UiInk,Location=new Point(0,0)});
  DateTime first=DateTime.ParseExact(Convert.ToString(response["from"]),"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture);
  DateTime last=DateTime.ParseExact(Convert.ToString(response["to"]),"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture);
  heading.Controls.Add(new Label{Text=first.ToString("dd/MM/yyyy")+" au "+last.ToString("dd/MM/yyyy"),AutoSize=true,Location=new Point(0,34),Font=new Font("Segoe UI",10),ForeColor=Color.DimGray});
  heading.Controls.Add(new Label{Text="Cliquez sur une date ou utilisez les flèches du clavier pour les détails.",AutoSize=true,Location=new Point(0,61),Font=new Font("Segoe UI",9),ForeColor=Color.DimGray});
  Planning28Agenda agenda=new Planning28Agenda(response);
  agenda.Dock=DockStyle.Fill;
  heading.Height=78;
  calendarPreview.Controls.Add(agenda);
  calendarPreview.Controls.Add(heading);
  calendarPreview.Visible=true;settingsButton.Visible=false;calendarPreview.BringToFront();
  calendarPreview.ResumeLayout(true);
 }
 void BackToDashboard(){calendarPreview.Visible=false;foreach(Control c in Controls)if(c!=calendarPreview&&c!=busyPanel)c.Visible=true;ApplyDeployment(new Dictionary<string,object>{{"syncMode",syncMode},{"agattUrl",agattUrl},{"dendreoBaseUrl",dendreoBaseUrl},{"compatible",profileCompatible}});SetBusy(false,"",false);} public void PreviewCalendar(string file){ShowDendreoCalendarScreen(json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file,Encoding.UTF8)));}
 string CalendarValue(Dictionary<string,object> ev,string key){return Convert.ToString(ev.ContainsKey(key)?ev[key]:"");}
 IEnumerable Values(object value){
  var list=new List<object>();var items=value as IEnumerable;
  if(items!=null&&!(value is string))foreach(object item in items)list.Add(item);
  return list;
 }
 string CalendarEventType(string text,bool indispo){
  if(indispo)return "Indisponibilité";string s=(text??"").ToLowerInvariant();
  if(s.Contains("garde"))return "Garde";if(s.Contains("psc"))return "PSC";if(s.Contains("mac"))return "MAC";if(s.Contains("sst"))return "SST";if(s.Contains("réunion")||s.Contains("reunion"))return "Réunion";if(s.Contains("formation"))return "Formation";return "Autre";
 }
 Color CalendarEventColor(string type){
   switch(type){case "Garde":return Color.MistyRose;case "Repos compensatoire":return Color.Moccasin;case "PSC":return Color.LightBlue;case "MAC":return Color.LemonChiffon;case "SST":return Color.Honeydew;case "Réunion":return Color.Lavender;case "Formation":return Color.LavenderBlush;case "Indisponibilité":return Color.Moccasin;default:return Color.WhiteSmoke;}
 }
 static string Metric(Dictionary<string,object> summary,string key){return summary!=null&&summary.ContainsKey(key)?Convert.ToString(summary[key]):"0";}
 string ServiceName(string key){switch(key){case "agatt":return "AGATT";case "google":return "Google Agenda";case "dendreo":return "Dendreo";case "mail":return "Courriel";case "local":return "Enregistrement local";default:return key;}}
 string ServiceState(string key){switch(key){case "ok":return "OK";case "partial":return "Partiel";case "error":return "Erreur";case "blocked":return "Non ex\u00e9cut\u00e9";case "skipped":return "Ignor\u00e9";default:return key;}}
 string FormatSyncResult(Dictionary<string,object> response){
  string text=Convert.ToString(response.ContainsKey("message")?response["message"]:"");
  // A partial result still has confirmed counts and must display them.
  var m=response.ContainsKey("summary")?response["summary"] as Dictionary<string,object>:null;
  if(m==null)return text;
  var lines=new List<string>();lines.Add(Metric(m,"guardsAnalyzed")+" gardes analysées");
  if(syncMode!="dendreo-only")lines.Add("Google : "+Metric(m,"googleAdded")+" créées, "+Metric(m,"googleUpdated")+" modifiées, "+Metric(m,"googleRemoved")+" retirées");
  if(syncMode!="google-only")lines.Add("Dendreo : "+Metric(m,"added")+" ajoutées, "+Metric(m,"removed")+" retirées, "+Metric(m,"alreadyUpToDate")+" à jour");
  if(response.ContainsKey("durationMs")&&response["durationMs"]!=null)lines.Add("Durée : "+(Convert.ToDouble(response["durationMs"])/1000.0).ToString("0.0")+" s");
  return text+"\n"+String.Join(" • ",lines.ToArray());
 }
 string BusyMessage(string action){if(action=="startup")return "Recherche de mise a jour...";if(action=="google")return "Connexion a Google...";if(action=="open-agatt")return "Connexion a AGATT...";if(action=="open-dendreo")return "Connexion a Dendreo...";if(action=="synchronize")return "Synchronisation en cours...";return "Verification en cours...";}
 void PollUpdateProgress(){try{string file=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SDIS-Bot-Collegues","update-progress.json");if(!File.Exists(file))return;var p=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file,Encoding.UTF8));DateTime updated;if(p==null||!p.ContainsKey("updatedAt")||!DateTime.TryParse(Convert.ToString(p["updatedAt"]),out updated)||updated.ToUniversalTime()<syncStartedAt.ToUniversalTime().AddSeconds(-1))return;busyText.Text="Mise \u00e0 jour en cours"+(p.ContainsKey("version")?" \u2014 v"+Convert.ToString(p["version"]):"");if(p.ContainsKey("stage"))progressDetail.Text=Convert.ToString(p["stage"]);double downloaded=p.ContainsKey("downloaded")&&p["downloaded"]!=null?Convert.ToDouble(p["downloaded"]):0,total=p.ContainsKey("total")&&p["total"]!=null?Convert.ToDouble(p["total"]):0;if(total>0){syncProgress.Style=ProgressBarStyle.Continuous;syncProgress.Value=(int)Math.Max(0,Math.Min(100,downloaded*100/total));progressCounters.Text=(downloaded/1048576).ToString("0.0")+" Mo / "+(total/1048576).ToString("0.0")+" Mo \u2014 "+syncProgress.Value+" %";}else{syncProgress.Style=ProgressBarStyle.Marquee;progressCounters.Text=downloaded>0?(downloaded/1048576).ToString("0.0")+" Mo t\u00e9l\u00e9charg\u00e9s":"";}progressDuration.Text="Merci de patienter. Ne fermez pas Assistant Planning.";}catch{}}
 void PollProgress(){if(updateProgressMode){PollUpdateProgress();return;}if(!syncProgressMode)return;try{string file=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SDIS-Bot-Collegues","sync-progress.json");if(File.Exists(file)){var p=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file,Encoding.UTF8));DateTime written;if(p!=null&&String.Equals(Convert.ToString(p.ContainsKey("mode")?p["mode"]:""),"sync",StringComparison.OrdinalIgnoreCase)&&p.ContainsKey("at")&&DateTime.TryParse(Convert.ToString(p["at"]),out written)&&written.ToUniversalTime()>=syncStartedAt.ToUniversalTime().AddSeconds(-1)){if(p.ContainsKey("percent")){int n=Math.Max(0,Math.Min(100,Convert.ToInt32(p["percent"])));targetSyncProgress=Math.Max(targetSyncProgress,n);}if(p.ContainsKey("message")&&!String.IsNullOrWhiteSpace(Convert.ToString(p["message"])))progressDetail.Text=Convert.ToString(p["message"]);if(p.ContainsKey("detail"))progressCounters.Text=Convert.ToString(p["detail"]);}}if(displayedSyncProgress<targetSyncProgress)displayedSyncProgress++;syncProgress.Value=displayedSyncProgress;busyText.Text="Synchronisation en cours — "+displayedSyncProgress+" %";if(syncStartedAt!=DateTime.MinValue)progressDuration.Text="Durée : "+(DateTime.Now-syncStartedAt).TotalSeconds.ToString("0.0")+" secondes";}catch{}}
 void SetBusy(bool value,string message,bool showProgress,bool update=false){busy=value;updateProgressMode=value&&update;syncProgressMode=value&&(showProgress||update);syncProgress.Style=update?ProgressBarStyle.Marquee:ProgressBarStyle.Continuous;busyText.Text=message;busyPanel.Visible=syncProgressMode;syncProgress.Visible=syncProgressMode;progressDetail.Visible=syncProgressMode;progressCounters.Visible=syncProgressMode;progressDuration.Visible=syncProgressMode;if(value){syncStartedAt=DateTime.Now;displayedSyncProgress=0;targetSyncProgress=0;syncProgress.Value=0;progressDetail.Text="";progressCounters.Text="";progressDuration.Text="";busyTimer.Tag=0;busySpinner.Text="";busyTimer.Start();if(syncProgressMode){progressTimer.Start();busyPanel.BringToFront();}}else{busyTimer.Stop();progressTimer.Stop();busyPanel.Visible=false;}foreach(Button b in buttons){b.Visible=!calendarPreview.Visible;b.Enabled=!value;}reposCard.Visible=!value&&!calendarPreview.Visible&&syncMode!="google-only";reposCheck.Visible=!calendarPreview.Visible&&syncMode!="google-only";reposCheck.Enabled=!value; if(syncButton!=null)syncButton.Enabled=!value&&profileCompatible;if(!value){LayoutDashboard();MaybeShowSetup();}}
 static string OperationLabel(string op){return op=="added"?"Ajout":op=="updated"?"Modification":op=="removed"?"Retrait":op=="conflict"?"Conflit":op;}
 string ScheduleSummary(){if(autoSyncMode=="manual")return "Manuelle";if(autoSyncMode=="startup")return "Ouverture de session";if(autoSyncMode=="both")return autoSyncTime+" + ouverture de session";return autoSyncTime+" chaque jour";} void ApplyDeployment(Dictionary<string,object> data){
  if(data==null)return;
  syncMode=Convert.ToString(data["syncMode"]);agattUrl=Convert.ToString(data["agattUrl"]);dendreoBaseUrl=Convert.ToString(data["dendreoBaseUrl"]);profileCompatible=Flag(data,"compatible"); if(data.ContainsKey("autoSyncMode"))autoSyncMode=Convert.ToString(data["autoSyncMode"]);if(data.ContainsKey("autoSyncTime"))autoSyncTime=Convert.ToString(data["autoSyncTime"]);
  if(!calendarPreview.Visible){
   googleCard.Visible=syncMode!="dendreo-only";dendreoCard.Visible=syncMode!="google-only";reposCard.Visible=syncMode!="google-only";
   LayoutDashboard();
  }
  googleCard.Enabled=profileCompatible;agattCard.Enabled=profileCompatible;dendreoCard.Enabled=profileCompatible;
  if(syncButton!=null)syncButton.Enabled=!busy&&profileCompatible;
 }
 public void PreviewSettings(string output){ShowSettings(true,output);} async void ShowSettings(bool first,string previewPath=null){
  if(busy)return;
  using(Form dialog=new Form{Text=first?"Configuration initiale":"Param\u00e8tres Assistant Planning",StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(650,594),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,BackColor=UiCanvas,Font=Ui(10)}){
   dialog.Icon=Icon;
   var title=new Label{Text="Choisissez les services \u00e0 synchroniser",Font=Ui(15,FontStyle.Bold),Location=new Point(24,18),AutoSize=true,ForeColor=UiInk};dialog.Controls.Add(title);
   var googleMode=new RadioButton{Text="AGATT \u2192 Google Agenda uniquement",Bounds=new Rectangle(15,6,570,27),Font=Ui(11)};
   var dendreoMode=new RadioButton{Text="AGATT \u2192 Dendreo uniquement (sans Gmail)",Bounds=new Rectangle(15,37,570,27),Font=Ui(11)};
   var bothMode=new RadioButton{Text="AGATT \u2192 Google Agenda + Dendreo",Bounds=new Rectangle(15,68,570,27),Font=Ui(11)};
   var modeGroup=new RoundedPanel{Bounds=new Rectangle(20,54,610,108),BackColor=UiSurface};dialog.Controls.Add(modeGroup);
   foreach(var rb in new RadioButton[]{googleMode,dendreoMode,bothMode})modeGroup.Controls.Add(rb);
   googleMode.Checked=syncMode=="google-only";dendreoMode.Checked=syncMode=="dendreo-only";bothMode.Checked=!googleMode.Checked&&!dendreoMode.Checked;
   dialog.Controls.Add(new Label{Text="Adresse AGATT du SDIS (SDIS14 par d\u00e9faut)",Location=new Point(26,171),AutoSize=true,Font=Ui(10,FontStyle.Bold)});
   var ag=new TextBox{AccessibleName="Adresse AGATT du SDIS",Text=agattUrl,Bounds=new Rectangle(26,194,584,28),Font=Ui(10)};dialog.Controls.Add(ag);
   dialog.Controls.Add(new Label{Text="Adresse Dendreo (UDSP14 par d\u00e9faut)",Location=new Point(26,231),AutoSize=true,Font=Ui(10,FontStyle.Bold)});
   var de=new TextBox{AccessibleName="Adresse Dendreo",Text=dendreoBaseUrl,Bounds=new Rectangle(26,254,584,28),Font=Ui(10)};de.Enabled=!googleMode.Checked;dialog.Controls.Add(de);
   googleMode.CheckedChanged+=(a,b)=>{de.Enabled=!googleMode.Checked;};
   var note=new Label{Text="Les autres portails doivent \u00eatre valid\u00e9s avant leur premi\u00e8re connexion.",Bounds=new Rectangle(26,291,584,35),ForeColor=UiMuted,Font=Ui(10)};dialog.Controls.Add(note);
   var scheduleTitle=TextLabel("Synchronisation automatique",14,FontStyle.Bold);scheduleTitle.SetBounds(24,332,602,28);dialog.Controls.Add(scheduleTitle);
   var schedulePanel=new RoundedPanel{Bounds=new Rectangle(20,364,610,155),BackColor=UiSurface};dialog.Controls.Add(schedulePanel);
   var daily=new RadioButton{Text="Tous les jours \u00e0",AccessibleName="Tous les jours \u00e0 une heure pr\u00e9cise",Font=Ui(11),Bounds=new Rectangle(15,9,175,29)};
   var startup=new RadioButton{Text="Au d\u00e9marrage de Windows",AccessibleName="Au d\u00e9marrage de Windows, ouverture de session",Font=Ui(11),Bounds=new Rectangle(15,41,300,29)};
   var both=new RadioButton{Text="D\u00e9marrage + heure choisie",AccessibleName="Au d\u00e9marrage et \u00e0 une heure pr\u00e9cise",Font=Ui(11),Bounds=new Rectangle(321,9,275,29)};
   var manual=new RadioButton{Text="Manuellement uniquement",Font=Ui(11),Bounds=new Rectangle(321,41,275,29)};
   foreach(var rb in new RadioButton[]{daily,startup,both,manual})schedulePanel.Controls.Add(rb);
   var hour=new DateTimePicker{Format=DateTimePickerFormat.Custom,CustomFormat="HH:mm",ShowUpDown=true,Font=Ui(11),Bounds=new Rectangle(191,10,109,31),AccessibleName="Heure locale de synchronisation automatique"};
   DateTime parsed;hour.Value=DateTime.Today.Add(DateTime.TryParseExact(autoSyncTime,"HH:mm",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out parsed)?parsed.TimeOfDay:TimeSpan.FromHours(7));schedulePanel.Controls.Add(hour);
   var scheduleNote=TextLabel("",10,FontStyle.Regular,true);scheduleNote.AutoEllipsis=false;scheduleNote.SetBounds(15,74,566,63);schedulePanel.Controls.Add(scheduleNote);
   Action updateSchedule=()=>{hour.Enabled=daily.Checked||both.Checked;if(startup.Checked){
     scheduleNote.Text="Une synchronisation en arri\u00e8re-plan \u00e0 chaque ouverture de session Windows, pas au d\u00e9verrouillage.";
    }else if(both.Checked){
     scheduleNote.Text="Au d\u00e9marrage de Windows (ouverture de session) et une fois par jour. Les d\u00e9clenchements rapproch\u00e9s sont regroup\u00e9s.";
    }else if(manual.Checked){
     scheduleNote.Text="Aucun d\u00e9clenchement automatique. Lancez la synchronisation quand vous le souhaitez depuis l'accueil.";
    }else{
     scheduleNote.Text="Une synchronisation quotidienne en arri\u00e8re-plan. Si le PC est indisponible, elle pourra d\u00e9marrer \u00e0 son retour.";
   }};
   foreach(var rb in new RadioButton[]{daily,startup,both,manual})rb.CheckedChanged+=(a,b)=>{if(((RadioButton)a).Checked)updateSchedule();};
   daily.Checked=autoSyncMode=="daily";startup.Checked=autoSyncMode=="startup";both.Checked=autoSyncMode=="both";manual.Checked=autoSyncMode=="manual";if(!startup.Checked&&!both.Checked&&!manual.Checked)daily.Checked=true;updateSchedule();
   dialog.Controls.Add(new Label{Text="Vos choix sont m\u00e9moris\u00e9s pour ce compte Windows.",Bounds=new Rectangle(26,527,584,23),ForeColor=UiMuted,Font=Ui(10)});
   var defaults=new PillButton{Text="Liens SDIS14 / UDSP14",Bounds=new Rectangle(26,552,220,36),FlatStyle=FlatStyle.Flat};defaults.Click+=(a,b)=>{ag.Text="https://agatt-prod.sdis14.fr/register/index.php?a=gardeExercice";de.Text="https://formation.pompiers-14.org/";};StyleButton(defaults);dialog.Controls.Add(defaults);
   var cancel=new PillButton{Text="Annuler",DialogResult=DialogResult.Cancel,Bounds=new Rectangle(268,552,140,36)};StyleButton(cancel);dialog.Controls.Add(cancel);
   var save=new PillButton{Text="Enregistrer",Bounds=new Rectangle(426,552,184,36),DialogResult=DialogResult.OK,FlatStyle=FlatStyle.Flat};StyleButton(save,true);dialog.Controls.Add(save);dialog.AcceptButton=save;dialog.CancelButton=cancel;
   if(previewPath!=null){dialog.Show();Application.DoEvents();using(Bitmap preview=new Bitmap(dialog.Width,dialog.Height)){dialog.DrawToBitmap(preview,new Rectangle(0,0,dialog.Width,dialog.Height));preview.Save(previewPath,System.Drawing.Imaging.ImageFormat.Png);}dialog.Close();return;} if(dialog.ShowDialog(this)!=DialogResult.OK)return;
   string selected=googleMode.Checked?"google-only":dendreoMode.Checked?"dendreo-only":"google-dendreo";
   string selectedSchedule=startup.Checked?"startup":both.Checked?"both":manual.Checked?"manual":"daily";
   string selectedTime=hour.Value.ToString("HH:mm",System.Globalization.CultureInfo.InvariantCulture);
   SetBusy(true,"Enregistrement des param\u00e8tres...",false);
   try{var result=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","save-profile"},{"syncMode",selected},{"agattUrl",ag.Text.Trim()},{"dendreoBaseUrl",de.Text.Trim()},{"autoSyncMode",selectedSchedule},{"autoSyncTime",selectedTime}}));if(!Flag(result,"ok")){ShowError(Convert.ToString(result["message"]));return;}if(result.ContainsKey("profile"))ApplyDeployment(result["profile"] as Dictionary<string,object>);status.Text=Convert.ToString(result["message"]);setupPrompted=true;RefreshStatusInBackground();}catch(Exception){ShowError("Impossible d'enregistrer les param\u00e8tres.");}finally{SetBusy(false,"",false);}
  }
 }
 void MaybeShowSetup(){if(setupPending&&!setupPrompted&&!busy&&!IsDisposed){setupPending=false;setupPrompted=true;BeginInvoke((Action)(()=>ShowSettings(true)));}} void ShowHistory(){
  using(Form dialog=new Form{Text="Historique des synchronisations",StartPosition=FormStartPosition.CenterParent,Size=new Size(650,480),MinimumSize=new Size(480,350),BackColor=UiSurface}){
   var list=new ListBox{Dock=DockStyle.Fill,Font=Ui(11),IntegralHeight=false,BorderStyle=BorderStyle.None,ForeColor=UiInk,BackColor=UiSurface};
   foreach(var row in historyList.Items)list.Items.Add(row);
   if(list.Items.Count==0)list.Items.Add("Aucune synchronisation enregistrée dans cette version.");
   dialog.Controls.Add(list);dialog.ShowDialog(this);
  }
 }
 void ShowError(string message){
  status.ForeColor=Color.Firebrick;status.Text=message;
  MessageBox.Show(this,message,"Assistant Planning",MessageBoxButtons.OK,MessageBoxIcon.Warning);
 }
 static bool Flag(Dictionary<string,object> value,string key){return value!=null&&value.ContainsKey(key)&&Convert.ToBoolean(value[key]);}
 bool Badge(Label label,string name,Dictionary<string,object> state){
  bool connected=Flag(state,"connected")&&!Flag(state,"temporary");
  label.Text=connected?"\u2705 "+name+" connect\u00E9":(Flag(state,"temporary")?name+" : connexion a verifier":(Flag(state,"reconnect")?name+" : reconnexion necessaire":name+" : a connecter"));
  bool gmailMissing=state!=null&&state.ContainsKey("reason")&&Convert.ToString(state["reason"])=="gmail_scope_required";if(gmailMissing)label.Text="Google Agenda OK - Gmail a reconnecter";label.ForeColor=SystemInformation.HighContrast?SystemColors.WindowText:(gmailMissing?Color.DarkOrange:(connected?Color.ForestGreen:UiMuted));label.AccessibleDescription=label.Text;UpdateConnectionAction(label,connected);return connected;
 }
 void ApplyStatus(Dictionary<string,object> response){
  if(response.ContainsKey("profile"))ApplyDeployment(response["profile"] as Dictionary<string,object>); bool google=syncMode=="dendreo-only"||Badge(googleBadge,"Google",response["googleStatus"] as Dictionary<string,object>);
  bool agatt=Badge(agattBadge,"AGATT",response["agattStatus"] as Dictionary<string,object>);
  bool dendreo=syncMode=="google-only"||Badge(dendreoBadge,"Dendreo",response["dendreoStatus"] as Dictionary<string,object>);
  summary.Text=!profileCompatible?"Adresse à valider avant connexion":google&&agatt&&dendreo?"Connexions nécessaires vérifiées":"Une connexion reste à vérifier";
  lastCheck.Text="V\u00e9rification : "+DateTime.Now.ToString("dd/MM HH:mm")+"  |  Auto : "+ScheduleSummary();
  status.Text="";
  var last=response.ContainsKey("lastRun")?response["lastRun"] as Dictionary<string,object>:null;
  if(last!=null){
   DateTimeOffset dt;string when=DateTimeOffset.TryParse(Convert.ToString(last["time"]),out dt)?dt.ToLocalTime().ToString("dd/MM HH:mm"):"inconnue";
   bool partial=last.ContainsKey("status")&&Convert.ToString(last["status"])=="partial";
   lastRun.Text="Derni\u00e8re synchronisation : "+(Flag(last,"ok")?"r\u00e9ussie":partial?"partielle":"interrompue")+" \u2022 "+when;
   lastRun.ForeColor=Flag(last,"ok")?Color.ForestGreen:partial?Color.DarkOrange:Color.Firebrick;
   if(last.ContainsKey("message")&&!String.IsNullOrWhiteSpace(Convert.ToString(last["message"])))status.Text=Convert.ToString(last["message"]);
   else if(!Flag(last,"ok")&&last.ContainsKey("error"))status.Text="Blocage : "+Convert.ToString(last["error"]);
   else if(last.ContainsKey("summary")){var m=last["summary"] as Dictionary<string,object>;if(m!=null&&m.ContainsKey("guardsAnalyzed"))status.Text=Convert.ToString(m["guardsAnalyzed"])+" gardes analys\u00e9es";}
   status.ForeColor=lastRun.ForeColor;
  }
  var dashboard=response.ContainsKey("dashboard")?response["dashboard"] as Dictionary<string,object>:null;
  if(dashboard!=null&&dashboard.ContainsKey("upcoming")){var rows=dashboard["upcoming"] as IEnumerable; var lines=new List<string>(); if(rows!=null)foreach(var row in rows){var d=row as Dictionary<string,object>;if(d==null)continue;DateTime day;if(!DateTime.TryParse(Convert.ToString(d["date"]),out day)||day.Date<DateTime.Today)continue;lines.Add(day.ToString("dd/MM")+" "+Convert.ToString(d["code"])+" "+Convert.ToString(d["start"]));if(lines.Count==3)break;}upcoming.Text=lines.Count>0?"Prochaines occupations : "+String.Join("  •  ",lines.ToArray()):"Aucune prochaine occupation dans le dernier rapport.";}
  historyList.Items.Clear(); if(dashboard!=null&&dashboard.ContainsKey("monthly")){var rows=dashboard["monthly"] as IEnumerable; if(rows!=null){historyList.Items.Add("BILAN DES GARDES PLANIFIÉES (période synchronisée)");foreach(var m in rows){var d=m as Dictionary<string,object>;if(d!=null)historyList.Items.Add("   "+Convert.ToString(d["month"])+" : "+Convert.ToString(d["guards"])+" gardes • "+(Convert.ToDouble(d["plannedMinutes"])/60).ToString("0.#")+" h prévues");}}} if(dashboard!=null&&dashboard.ContainsKey("uncertainDates")){var uncertain=dashboard["uncertainDates"] as IEnumerable;if(uncertain!=null){int count=0;foreach(var x in uncertain){if(count==0)historyList.Items.Add("OCCUPATIONS NON IMPORTÉES (codes ou horaires non confirmés)");historyList.Items.Add("   "+Convert.ToString(x));count++;}}} historyList.Items.Add("HISTORIQUE");var records=response.ContainsKey("history")?response["history"] as IEnumerable:null;
  if(records!=null)foreach(var row in records){var h=row as Dictionary<string,object>;if(h==null)continue;DateTimeOffset dt;var when=DateTimeOffset.TryParse(Convert.ToString(h["time"]),out dt)?dt.ToLocalTime().ToString("dd/MM HH:mm"):"Date inconnue";historyList.Items.Add(when+" \u2022 "+(Flag(h,"ok")?"R\u00e9ussie":h.ContainsKey("status")&&Convert.ToString(h["status"])=="partial"?"Partielle":"Interrompue"));var serviceRows=h.ContainsKey("services")?h["services"] as Dictionary<string,object>:null;if(serviceRows!=null)foreach(var pair in serviceRows){var val=pair.Value as Dictionary<string,object>;if(val!=null&&val.ContainsKey("status")&&Convert.ToString(val["status"])!="disabled"){historyList.Items.Add("   "+ServiceName(pair.Key)+" : "+ServiceState(Convert.ToString(val["status"]))+(val.ContainsKey("message")?" - "+Convert.ToString(val["message"]):""));if(val.ContainsKey("action"))historyList.Items.Add("       "+Convert.ToString(val["action"]));}}var changes=h.ContainsKey("changes")?h["changes"] as IEnumerable:null;if(changes!=null)foreach(var change in changes){var c=change as Dictionary<string,object>;if(c!=null)historyList.Items.Add("   "+Convert.ToString(c["service"])+" : "+OperationLabel(Convert.ToString(c["operation"]))+" • "+Convert.ToString(c["date"]));}}
  updatingRepos=true;reposCheck.Checked=Flag(response,"reposCompensatoire");updatingRepos=false; if(Flag(response,"setupRequired")&&!setupPrompted)setupPending=true; MaybeShowSetup();
 }
}

internal sealed class Planning28Agenda:UserControl {
 sealed class Entry {public DateTime Day;public string Title,Hours,Start;public bool Unavailable;public Rectangle Bounds;}
  sealed class Surface:Panel {
  public Surface(){DoubleBuffered=true;ResizeRedraw=true;SetStyle(ControlStyles.Selectable,true);TabStop=true;AccessibleName="Calendrier des 28 prochains jours";AccessibleDescription="Utilisez les flèches pour parcourir les jours et lire les événements.";}
  protected override bool IsInputKey(Keys keyData){Keys k=keyData&Keys.KeyCode;return k==Keys.Left||k==Keys.Right||k==Keys.Up||k==Keys.Down||k==Keys.Home||k==Keys.End||base.IsInputKey(keyData);}
 }
 readonly Surface canvas=new Surface();
 readonly TextBox detail=new TextBox();
 readonly ToolTip tooltip=new ToolTip();
 readonly List<Entry> entries=new List<Entry>();
 readonly Rectangle[] days=new Rectangle[28];
 readonly System.Globalization.CultureInfo french=System.Globalization.CultureInfo.GetCultureInfo("fr-FR");
 readonly DateTime first;
 Entry selected;DateTime selectedDay=DateTime.MinValue;
 public Planning28Agenda(Dictionary<string,object> response){
  Font=new Font("Segoe UI",10);BackColor=Color.White;
  first=DateTime.ParseExact(Value(response,"from"),"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture);
  foreach(object item in Items(response.ContainsKey("events")?response["events"]:null)){
   var ev=item as Dictionary<string,object>;if(ev==null)continue;
   string start=Value(ev,"startTime"),end=Value(ev,"endTime"),title=Value(ev,"text");
   foreach(object raw in Items(ev.ContainsKey("dates")?ev["dates"]:null)){
    DateTime day;if(!DateTime.TryParseExact(Convert.ToString(raw),"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out day))continue;
    if(day<first||day>=first.AddDays(28))continue;
    entries.Add(new Entry{Day=day,Title=String.IsNullOrWhiteSpace(title)?"Événement sans intitulé":title,Start=start,Hours=start=="00:00"&&end=="00:00"?"Toute la journée":start+" – "+end,Unavailable=ev.ContainsKey("indispo")&&Convert.ToBoolean(ev["indispo"])});
   }
  }
  entries.Sort((a,b)=>{int day=a.Day.CompareTo(b.Day);return day!=0?day:String.CompareOrdinal(a.Start,b.Start);});
  detail.Dock=DockStyle.Bottom;detail.Height=86;detail.Multiline=true;detail.ReadOnly=true;detail.ScrollBars=ScrollBars.Vertical;detail.BackColor=Color.FromArgb(248,249,252);detail.BorderStyle=BorderStyle.FixedSingle;detail.Font=new Font("Segoe UI",10);
  detail.Text="Cliquez sur un événement pour lire son intitulé complet, ou sur une date pour voir tout ce qui est prévu ce jour-là.";
  canvas.Dock=DockStyle.Fill;canvas.BackColor=Color.White;canvas.Paint+=PaintPlanning;canvas.MouseClick+=SelectEntry;canvas.MouseMove+=HoverEntry;
  Controls.Add(canvas);Controls.Add(detail);
    canvas.Resize+=(s,e)=>LayoutPlanning();
  canvas.Enter+=(s,e)=>{if(selectedDay==DateTime.MinValue)SelectDay(first);canvas.Invalidate();};
  canvas.Leave+=(s,e)=>canvas.Invalidate();
  canvas.KeyDown+=(s,e)=>{
   int n=selectedDay==DateTime.MinValue?0:(int)(selectedDay-first).TotalDays;
   if(e.KeyCode==Keys.Left)n--;else if(e.KeyCode==Keys.Right)n++;else if(e.KeyCode==Keys.Up)n-=7;else if(e.KeyCode==Keys.Down)n+=7;else if(e.KeyCode==Keys.Home)n=0;else if(e.KeyCode==Keys.End)n=27;else return;
   e.Handled=true;e.SuppressKeyPress=true;SelectDay(first.AddDays(Math.Max(0,Math.Min(27,n))));
  };
  LayoutPlanning();
 }
 static string Value(Dictionary<string,object> data,string key){return data.ContainsKey(key)?Convert.ToString(data[key]):"";}
 static IEnumerable Items(object value){return value as IEnumerable??new object[0];}
 List<Entry> ForDay(DateTime day){return entries.FindAll(entry=>entry.Day==day);}
 bool HasConflict(DateTime day){var events=ForDay(day);return events.Exists(entry=>entry.Unavailable)&&events.Exists(entry=>!entry.Unavailable);}
 string ConflictText(DateTime day){return HasConflict(day)?"CONFLIT : indisponibilité (rouge) et événement prévu (bleu) sur cette journée."+Environment.NewLine:"";}
 void LayoutPlanning(){
  foreach(var entry in entries)entry.Bounds=Rectangle.Empty;
  for(int index=0;index<28;index++){
   int col=index%7,row=index/7;
   int x=col*canvas.ClientSize.Width/7,y=row*canvas.ClientSize.Height/4;
   int right=(col+1)*canvas.ClientSize.Width/7,bottom=(row+1)*canvas.ClientSize.Height/4;
   Rectangle cell=new Rectangle(x+2,y+2,Math.Max(1,right-x-4),Math.Max(1,bottom-y-4));days[index]=cell;
   var events=ForDay(first.AddDays(index));
   int contentTop=HasConflict(first.AddDays(index))?48:32;
   int available=Math.Max(0,cell.Height-contentTop-3),count=Math.Min(events.Count,available/36);
   int reserved=count<events.Count?20:0;
   int cardHeight=count>0?Math.Min(100,(available-reserved)/count):0;
   for(int i=0;i<count;i++)events[i].Bounds=new Rectangle(cell.X+4,cell.Y+contentTop+i*cardHeight,Math.Max(1,cell.Width-8),Math.Max(1,cardHeight-3));
  }
  canvas.Invalidate();
 }
 void PaintPlanning(object sender,PaintEventArgs args){
  Graphics g=args.Graphics;g.Clear(Color.White);
  using(Font dayFont=new Font("Segoe UI",9,FontStyle.Bold))using(Font eventFont=new Font("Segoe UI",9)){
   for(int index=0;index<28;index++){
    Rectangle cell=days[index];DateTime date=first.AddDays(index);bool conflict=HasConflict(date);
    bool weekend=date.DayOfWeek==DayOfWeek.Saturday||date.DayOfWeek==DayOfWeek.Sunday;
    using(var brush=new SolidBrush(conflict?Color.FromArgb(255,248,235):(weekend?Color.FromArgb(248,249,250):Color.White)))g.FillRectangle(brush,cell);
    using(var outline=VisualShape.Round(new RectangleF(cell.X,cell.Y,cell.Width,cell.Height),6))using(var border=new Pen(Color.FromArgb(224,227,234)))g.DrawPath(border,outline);
    Rectangle heading=new Rectangle(cell.X+1,cell.Y+1,cell.Width-2,27);
    using(var brush=new SolidBrush(date==DateTime.Today?Color.FromArgb(232,240,254):Color.FromArgb(245,247,249)))g.FillRectangle(brush,heading);
    TextRenderer.DrawText(g,date.ToString("ddd dd/MM",french),dayFont,new Rectangle(heading.X+5,heading.Y+3,heading.Width-8,24),date==DateTime.Today?Color.FromArgb(26,115,232):Color.FromArgb(60,64,67),TextFormatFlags.NoPrefix);
    if(conflict){
     using(Font badge=new Font("Segoe UI",8,FontStyle.Bold))TextRenderer.DrawText(g,"! CONFLIT",badge,new Rectangle(cell.X+3,cell.Y+28,cell.Width-6,18),Color.FromArgb(164,71,0),TextFormatFlags.NoPrefix|TextFormatFlags.HorizontalCenter);
    }
    if(date==selectedDay)using(Pen pen=new Pen(Color.FromArgb(0,94,196),canvas.Focused?2:1)){Rectangle outline=cell;outline.Inflate(-3,-3);g.DrawRectangle(pen,outline);}
    var events=ForDay(date);int visible=0;
    foreach(var entry in events){
     if(entry.Bounds.IsEmpty)continue;visible++;
     Color color=entry.Unavailable?Color.FromArgb(252,232,230):Color.FromArgb(210,227,252);
     using(var brush=new SolidBrush(color))using(var shape=VisualShape.Round(entry.Bounds,5))g.FillPath(brush,shape);
     using(var brush=new SolidBrush(entry.Unavailable?Color.FromArgb(217,48,37):Color.FromArgb(26,115,232)))g.FillRectangle(brush,entry.Bounds.X,entry.Bounds.Y,3,entry.Bounds.Height);
     if(entry==selected)using(Pen pen=new Pen(Color.FromArgb(26,115,232),2))g.DrawRectangle(pen,entry.Bounds);
     Rectangle text=new Rectangle(entry.Bounds.X+6,entry.Bounds.Y+3,Math.Max(1,entry.Bounds.Width-10),Math.Max(1,entry.Bounds.Height-6));
          using(Font hoursFont=new Font("Segoe UI",8))TextRenderer.DrawText(g,entry.Hours.Replace(" – ","–"),hoursFont,new Rectangle(text.X,text.Y,text.Width,16),Color.FromArgb(32,33,36),TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix);
     string visual=Regex.Replace(entry.Title.Replace("[SDIS-BOT]","").Replace("📅","").Replace("❌",""),@"\s+"," ").Trim();
     TextRenderer.DrawText(g,visual,eventFont,new Rectangle(text.X,text.Y+16,text.Width,Math.Max(1,text.Height-16)),Color.FromArgb(32,33,36),TextFormatFlags.WordBreak|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix);
    }
    if(events.Count==0)TextRenderer.DrawText(g,"Libre",eventFont,new Rectangle(cell.X+6,cell.Y+37,cell.Width-10,22),Color.FromArgb(82,82,89),TextFormatFlags.NoPrefix);
    if(conflict)using(Pen pen=new Pen(Color.FromArgb(234,134,0),2))g.DrawRectangle(pen,cell);
    if(visible<events.Count)TextRenderer.DrawText(g,"+ "+(events.Count-visible)+" événement(s) • cliquer",eventFont,new Rectangle(cell.X+5,cell.Bottom-22,cell.Width-8,20),Color.FromArgb(26,115,232),TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix);
   }
  }
 }
 void SelectEntry(object sender,MouseEventArgs args){canvas.Focus();
  foreach(var entry in entries)if(!entry.Bounds.IsEmpty&&entry.Bounds.Contains(args.Location)){
   selected=entry;selectedDay=entry.Day;detail.Text=ConflictText(entry.Day)+entry.Day.ToString("dddd dd MMMM yyyy",french)+"  •  "+entry.Hours+Environment.NewLine+entry.Title;canvas.Invalidate();return;
  }
  for(int index=0;index<28;index++)if(days[index].Contains(args.Location)){SelectDay(first.AddDays(index));return;}
 }
 void SelectDay(DateTime day){
  selected=null;selectedDay=day;
  var text=new StringBuilder(ConflictText(selectedDay)+selectedDay.ToString("dddd dd MMMM yyyy",french));
  var events=ForDay(selectedDay);
  if(events.Count==0)text.Append(Environment.NewLine+"Aucun événement prévu.");
  foreach(var entry in events)text.Append(Environment.NewLine+Environment.NewLine+entry.Hours+Environment.NewLine+entry.Title);
  detail.Text=text.ToString();canvas.AccessibleDescription=text.ToString();canvas.Invalidate();
 }
 string hovered="";
 void HoverEntry(object sender,MouseEventArgs args){
  string text="";
  foreach(var entry in entries)if(!entry.Bounds.IsEmpty&&entry.Bounds.Contains(args.Location)){text=ConflictText(entry.Day)+entry.Hours+Environment.NewLine+entry.Title;break;}
  if(String.IsNullOrEmpty(text))for(int index=0;index<28;index++)if(days[index].Contains(args.Location)&&HasConflict(first.AddDays(index))){text=ConflictText(first.AddDays(index))+"Cliquez sur la date pour voir tous les événements.";break;}
  if(text!=hovered){hovered=text;tooltip.SetToolTip(canvas,text);canvas.Cursor=String.IsNullOrEmpty(text)?Cursors.Default:Cursors.Hand;}
 }
 protected override void Dispose(bool disposing){if(disposing)tooltip.Dispose();base.Dispose(disposing);}
}
