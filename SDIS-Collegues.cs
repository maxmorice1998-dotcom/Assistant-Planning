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
using System.Threading.Tasks; using System.Runtime.InteropServices;

internal static class Program {
  static System.Threading.Mutex singleInstance;
 [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
 [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
 // Old transactional helpers cannot register the new uninstall route. Retry, only on ordinary launches, after recovery has finished.
 static void RegisterUninstallIfCanonical(string root){
  try{string canonical=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Assistant Planning");root=root.TrimEnd(Path.DirectorySeparatorChar);if(!String.Equals(root,canonical,StringComparison.OrdinalIgnoreCase)||File.Exists(Path.Combine(root,"DEV_ONLY"))||!String.IsNullOrEmpty(Environment.GetEnvironmentVariable("SDIS_COLLEAGUES_TEST_DIR")))return;
   string script=Path.Combine(root,"register-uninstall.ps1");if(!File.Exists(script))return;string ps=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"System32","WindowsPowerShell","v1.0","powershell.exe");using(var p=Process.Start(new ProcessStartInfo(ps,"-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File \""+script+"\" -InstallRoot \""+root+"\""){WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden})){if(!p.WaitForExit(10000)){p.Kill();return;}}
  }catch{}
 }
 [STAThread] static int Main(string[] args) {
  try {
   string root=AppDomain.CurrentDomain.BaseDirectory; if(File.Exists(Path.Combine(root,"DEV_ONLY"))&&Array.IndexOf(args,"--preview")<0&&Array.IndexOf(args,"--preview-calendar")<0&&Array.IndexOf(args,"--preview-settings")<0&&Array.IndexOf(args,"--preview-google")<0&&Array.IndexOf(args,"--preview-dendreo")<0&&Array.IndexOf(args,"--preview-ui")<0&&Array.IndexOf(args,"--update-health")<0){if(Array.IndexOf(args,"--background-sync")<0)MessageBox.Show("Version de test : aucune synchronisation réelle autorisée.","Assistant Planning");return 3;}
   if(args.Length==3&&args[0]=="--update-health"){if(!Environment.Is64BitProcess)return 4;Console.Error.WriteLine("HEALTH: metadata");
    if(!Regex.IsMatch(args[1],@"^\d+\.\d+\.\d+$")||!Regex.IsMatch(args[2],@"^[a-f0-9]{32}$"))return 4;
    var serializer=new JavaScriptSerializer();var metadata=serializer.Deserialize<Dictionary<string,object>>(File.ReadAllText(Path.Combine(root,"app-version.json"),Encoding.UTF8));if(Convert.ToString(metadata["version"])!=args[1])return 4;
    Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
    using(var healthForm=new MainForm(true,true)){healthForm.ShowInTaskbar=false;healthForm.ClientSize=new Size(1040,710);healthForm.CreateControl();var healthHandle=healthForm.Handle;healthForm.PerformLayout();Application.DoEvents();using(var bmp=new Bitmap(healthForm.Width,healthForm.Height)){healthForm.DrawToBitmap(bmp,new Rectangle(0,0,bmp.Width,bmp.Height));}if(!healthForm.IsHandleCreated)return 4;}
    Console.Error.WriteLine("HEALTH: runtime");var h=new ProcessStartInfo(Path.Combine(root,"runtime","node","node.exe"),"-e \"const fs=require('fs');for(const m of ['googleapis','puppeteer','nodemailer','./deployment-profile','./planning-model','./operation-lock'])require(m);const engine=require('./colleague-runner'),backend=require('./ui-backend');if(typeof engine.run!=='function'||typeof backend.handle!=='function')process.exit(4);const v=JSON.parse(fs.readFileSync('app-version.json','utf8')).version;if(v!==process.argv[1])process.exit(4);console.log('AP_NODE_OK')\" "+args[1]){WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,RedirectStandardOutput=true,RedirectStandardError=true};
    h.EnvironmentVariables["SDIS_COLLEAGUES_TEST_DIR"]=Path.Combine(root,".health-probe-readonly");using(var hp=Process.Start(h)){var output=hp.StandardOutput.ReadToEndAsync();var errors=hp.StandardError.ReadToEndAsync();if(!hp.WaitForExit(25000)){try{hp.Kill();}catch{}return 4;}if(hp.ExitCode!=0||!output.Result.Contains("AP_NODE_OK")){Console.Error.WriteLine("HEALTH: runtime rejected "+hp.ExitCode);return 4;}}
    Console.WriteLine("AP_HEALTH_OK "+args[1]+" "+args[2]);return 0;
   }
   if(args.Length==1 && args[0]=="--background-sync"){
    RegisterUninstallIfCanonical(root);
    var info=new ProcessStartInfo(Path.Combine(root,"runtime","node","node.exe"),"\""+Path.Combine(root,"background-sync.js")+"\""){
     WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden
    };
    info.EnvironmentVariables["SDIS_ASSISTANT_EXE"]=Path.Combine(root,"SDIS-Collegues.exe");
    using(var process=Process.Start(info)){process.WaitForExit();return process.ExitCode;}
   }
   bool preview=Array.IndexOf(args,"--preview")>=0||Array.IndexOf(args,"--preview-calendar")>=0||Array.IndexOf(args,"--preview-settings")>=0||Array.IndexOf(args,"--preview-google")>=0||Array.IndexOf(args,"--preview-dendreo")>=0||Array.IndexOf(args,"--preview-ui")>=0; bool created;
   singleInstance=new System.Threading.Mutex(true,preview?"Local\\AssistantPlanning.Preview":"Local\\AssistantPlanning.UI",out created);
   if(!created){if(args.Length==1&&args[0]=="--uninstall")MessageBox.Show("Assistant Planning est déjà ouvert. Utilisez Paramètres > Avancé > Désinstaller, ou fermez le logiciel et réessayez.","Assistant Planning",MessageBoxButtons.OK,MessageBoxIcon.Information);return 0;}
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
      try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{try{SetProcessDPIAware();}catch{}}
   Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
   if(args.Length==6&&args[0]=="--preview-ui"){MainForm.SyntheticDpi=true;MainForm.PreviewScale=Math.Max(1f,Math.Min(2f,float.Parse(args[5],System.Globalization.CultureInfo.InvariantCulture)));}
   if(args.Length==1&&args[0]=="--uninstall"){using(var uninstallForm=new MainForm(true,true)){uninstallForm.ShowUninstallDialog();}return 0;}
   if(!preview)RegisterUninstallIfCanonical(root);
   bool skipUpdate=Array.IndexOf(args,"--skip-update")>=0 || Array.IndexOf(args,"--preview")>=0 || Array.IndexOf(args,"--preview-calendar")>=0;
      using(MainForm form=new MainForm(skipUpdate,preview)){
    if(args.Length==6&&args[0]=="--preview-ui"){
     form.ClientSize=new Size(Int32.Parse(args[3]),Int32.Parse(args[4]));if(args[2]=="settings"){form.PreviewSettings(args[1]);return 0;}if(args[2]=="uninstall"){form.ShowUninstallDialog(args[1]);return 0;}if(args[2]=="history"||args[2].StartsWith("notice",StringComparison.Ordinal)||args[2]=="credentials"){form.PreviewSecondary(args[2],args[1]);return 0;}
     form.PreviewDesign(args[2]);form.Show();form.PerformLayout();Application.DoEvents();
     var sw=Stopwatch.StartNew();
     using(Bitmap bitmap=new Bitmap(form.Width,form.Height)){
      form.DrawToBitmap(bitmap,new Rectangle(0,0,form.Width,form.Height));
      bitmap.Save(args[1],System.Drawing.Imaging.ImageFormat.Png);
     }
     sw.Stop();File.WriteAllText(args[1]+".metrics.txt","capture_ms="+sw.ElapsedMilliseconds+";width="+form.ClientSize.Width+";height="+form.ClientSize.Height+";scale="+MainForm.PreviewScale.ToString(System.Globalization.CultureInfo.InvariantCulture));
     form.Close();return 0;
    }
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
  } catch(Exception failure) {
   if(args.Length>0&&args[0]=="--update-health"){Console.Error.WriteLine("HEALTH: exception "+failure.GetType().Name);return 4;}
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
internal static class PremiumTheme {
 public static readonly Color Ink=Color.FromArgb(26,39,57),Muted=Color.FromArgb(83,98,118),Canvas=Color.FromArgb(242,244,248),Surface=Color.White,Line=Color.FromArgb(220,227,235),Accent=Color.FromArgb(25,84,189),AccentDeep=Color.FromArgb(18,65,151),Soft=Color.FromArgb(235,242,253),Success=Color.FromArgb(22,108,67),Warning=Color.FromArgb(149,85,0),Error=Color.FromArgb(163,43,43);
 [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint action,uint param,out int result,uint flags);
 public static bool AnimationsEnabled{get{if(SystemInformation.HighContrast)return false;try{int value;return !SystemParametersInfo(0x1042,0,out value,0)||value!=0;}catch{return true;}}}
 public static readonly Color Hero=Color.FromArgb(23,39,66),HeroText=Color.FromArgb(249,251,255),HeroMuted=Color.FromArgb(192,207,229),HeroGreen=Color.FromArgb(143,231,185),HeroAmber=Color.FromArgb(255,215,140),HeroError=Color.FromArgb(255,181,181); public static Color Text(Color normal){return SystemInformation.HighContrast?SystemColors.WindowText:normal;}
 public static Color Background(Color normal){return SystemInformation.HighContrast?SystemColors.Window:normal;}
}
internal static class NativeMotion {
 public const int InteractionMs=125,ScreenMs=155;
 public static float Ease(float t){t=Math.Max(0,Math.Min(1,t));float inv=1-t;return 1-inv*inv*inv;}
 public static float Mix(float a,float b,float t){return a+(b-a)*t;}
 public static Color Mix(Color a,Color b,float t){t=Math.Max(0,Math.Min(1,t));return Color.FromArgb((int)Math.Round(Mix(a.R,b.R,t)),(int)Math.Round(Mix(a.G,b.G,t)),(int)Math.Round(Mix(a.B,b.B,t)));}
}
internal class RoundedPanel:Panel {
 public RoundedPanel(){DoubleBuffered=true;ResizeRedraw=true;Margin=Padding.Empty;}
 Timer pulse;Stopwatch pulseClock;Color pulseBase,pulseTint;
 public void Reveal(){if(!Visible||!PremiumTheme.AnimationsEnabled||IsDisposed)return;StopReveal();pulseBase=BackColor;pulseTint=NativeMotion.Mix(pulseBase,PremiumTheme.Soft,.65f);BackColor=pulseTint;pulseClock=Stopwatch.StartNew();if(pulse==null){pulse=new Timer{Interval=16};pulse.Tick+=(a,b)=>{if(!Visible||!PremiumTheme.AnimationsEnabled||pulseClock.ElapsedMilliseconds>=NativeMotion.ScreenMs){StopReveal();return;}BackColor=NativeMotion.Mix(pulseTint,pulseBase,NativeMotion.Ease(pulseClock.ElapsedMilliseconds/(float)NativeMotion.ScreenMs));};}pulse.Start();}
 void StopReveal(){if(pulse!=null&&pulse.Enabled){pulse.Stop();BackColor=pulseBase;}}
 protected override void OnVisibleChanged(EventArgs e){base.OnVisibleChanged(e);if(!Visible)StopReveal();}
 protected override void Dispose(bool disposing){if(disposing&&pulse!=null){pulse.Stop();pulse.Dispose();pulse=null;}base.Dispose(disposing);}
 protected override void OnPaintBackground(PaintEventArgs e){
  if(SystemInformation.HighContrast){base.OnPaintBackground(e);return;}
  e.Graphics.Clear(Parent==null?PremiumTheme.Canvas:Parent.BackColor);e.Graphics.SmoothingMode=SmoothingMode.AntiAlias;
  if(Width<3||Height<3)return;
  float scale=e.Graphics.DpiX/96f;
  using(var card=VisualShape.Round(new RectangleF(0.7f,0.7f,Width-2,Height-2),18*scale))
  using(var b=new SolidBrush(BackColor))using(var p=new Pen(BackColor==PremiumTheme.Hero?BackColor:PremiumTheme.Line,Math.Max(1,scale))){e.Graphics.FillPath(b,card);e.Graphics.DrawPath(p,card);}
 }
}
internal sealed class PillButton:Button {
 public bool Primary,Chevron,Inverse,Subtle;public string Glyph="";bool over,down;float hoverAmount,pressAmount,startHover,startPress,targetHover,targetPress;Timer motionTimer;Stopwatch motionClock;
 static Color HeroDisabledText(){return Color.FromArgb(209,219,232);} public PillButton(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);Cursor=Cursors.Hand;ResizeRedraw=true;AccessibleRole=AccessibleRole.PushButton;}
 void AnimateState(){
  targetHover=Enabled&&over?1:0;targetPress=Enabled&&down?1:0;
  if(!Visible||!Enabled||!PremiumTheme.AnimationsEnabled||IsDisposed){if(motionTimer!=null)motionTimer.Stop();hoverAmount=targetHover;pressAmount=targetPress;Invalidate();return;}
  if(Math.Abs(hoverAmount-targetHover)<.001f&&Math.Abs(pressAmount-targetPress)<.001f){Invalidate();return;}
  startHover=hoverAmount;startPress=pressAmount;motionClock=Stopwatch.StartNew();
  if(motionTimer==null){motionTimer=new Timer{Interval=16};motionTimer.Tick+=(a,b)=>{float t=motionClock.ElapsedMilliseconds/(float)NativeMotion.InteractionMs;if(t>=1||!Visible||!PremiumTheme.AnimationsEnabled){hoverAmount=targetHover;pressAmount=targetPress;motionTimer.Stop();}else{float k=NativeMotion.Ease(t);hoverAmount=NativeMotion.Mix(startHover,targetHover,k);pressAmount=NativeMotion.Mix(startPress,targetPress,k);}Invalidate();};}
  motionTimer.Start();Invalidate();
 }
 Color Fill(bool hot,bool pressed){
  if(Inverse)return !Enabled?Color.FromArgb(63,79,102):pressed?Color.FromArgb(213,226,250):hot?Color.FromArgb(232,240,255):Color.White;
  if(Subtle&&Enabled&&!Primary)return pressed?Color.FromArgb(222,229,240):hot?PremiumTheme.Soft:PremiumTheme.Canvas;
  if(!Enabled)return Color.FromArgb(234,238,244);
  if(Chevron&&!hot&&!pressed)return Parent==null?PremiumTheme.Canvas:Parent.BackColor;
  return Primary?(pressed?PremiumTheme.AccentDeep:hot?Color.FromArgb(20,73,170):PremiumTheme.Accent):(pressed?Color.FromArgb(220,231,247):hot?PremiumTheme.Soft:Color.White);
 }
 protected override void OnVisibleChanged(EventArgs e){base.OnVisibleChanged(e);if(!Visible){over=false;down=false;AnimateState();}}
 protected override void Dispose(bool disposing){if(disposing&&motionTimer!=null){motionTimer.Stop();motionTimer.Dispose();motionTimer=null;}base.Dispose(disposing);}
 protected override void OnMouseEnter(EventArgs e){over=true;base.OnMouseEnter(e);AnimateState();}
 protected override void OnMouseLeave(EventArgs e){over=false;down=false;base.OnMouseLeave(e);AnimateState();}
 protected override void OnMouseDown(MouseEventArgs e){if(e.Button==MouseButtons.Left)down=true;base.OnMouseDown(e);AnimateState();}
 protected override void OnMouseUp(MouseEventArgs e){down=false;base.OnMouseUp(e);AnimateState();}
 protected override void OnKeyDown(KeyEventArgs e){if(e.KeyCode==Keys.Space){down=true;AnimateState();}base.OnKeyDown(e);}
 protected override void OnKeyUp(KeyEventArgs e){down=false;AnimateState();base.OnKeyUp(e);}
 protected override void OnGotFocus(EventArgs e){base.OnGotFocus(e);Invalidate();}
 protected override void OnLostFocus(EventArgs e){down=false;base.OnLostFocus(e);AnimateState();}
 protected override void OnEnabledChanged(EventArgs e){base.OnEnabledChanged(e);Cursor=Enabled?Cursors.Hand:Cursors.Default;AnimateState();}
 protected override void OnTextChanged(EventArgs e){base.OnTextChanged(e);Invalidate();}
 protected override void OnPaint(PaintEventArgs e){
  if(SystemInformation.HighContrast){base.OnPaint(e);return;}
  var g=e.Graphics;g.Clear(Parent==null?PremiumTheme.Surface:Parent.BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;
  if(Width<6||Height<6)return;
  float scale=g.DpiX/96f;
  float h=PremiumTheme.AnimationsEnabled?hoverAmount:(over?1:0),pAmount=PremiumTheme.AnimationsEnabled?pressAmount:(down?1:0);
  Color fill=NativeMotion.Mix(NativeMotion.Mix(Fill(false,false),Fill(true,false),h),Fill(true,true),pAmount);
  Color fg=!Enabled?Color.FromArgb(106,119,135):Primary?Color.White:ForeColor==PremiumTheme.Error?PremiumTheme.Error:PremiumTheme.AccentDeep;
  if(Inverse)fg=Enabled?PremiumTheme.Hero:HeroDisabledText();else if(Subtle&&Enabled&&!Primary)fg=PremiumTheme.Ink;
  float insetMotion=Enabled?Math.Min(scale,pAmount*scale):0;
  var r=new RectangleF(2+insetMotion,2+insetMotion,Math.Max(1,Width-5-2*insetMotion),Math.Max(1,Height-5-2*insetMotion));
  using(var path=VisualShape.Round(r,Math.Min(10*scale,Height/2f)))using(var b=new SolidBrush(fill)){
   g.FillPath(b,path);if(!Primary&&Enabled&&(!Chevron||h>.01f||pAmount>.01f))using(var p=new Pen(PremiumTheme.Line,Math.Max(1,scale)))g.DrawPath(p,path);
  }
  if(Focused&&ShowFocusCues)using(var path=VisualShape.Round(new RectangleF(0.8f,0.8f,Width-2,Height-2),11*scale))using(var p=new Pen(Inverse?Color.FromArgb(139,197,255):PremiumTheme.Accent,Math.Max(2,2*scale)))g.DrawPath(p,path);
  if(Chevron){float x=Width/2f,y=Height/2f,span=Math.Min(7*scale,Height/5f);using(var p=new Pen(fg,Math.Max(1.6f,1.8f*scale))){p.StartCap=LineCap.Round;p.EndCap=LineCap.Round;p.LineJoin=LineJoin.Round;g.DrawLines(p,new[]{new PointF(x-span,y-span/2),new PointF(x,y+span/2),new PointF(x+span,y-span/2)});}} else{
   int inset=7;
   if(Glyph.Length>0){int icon=(int)Math.Round(16*scale),gap=(int)Math.Round(7*scale);int textW=TextRenderer.MeasureText(Text,Font,Size.Empty,TextFormatFlags.NoPadding|TextFormatFlags.NoPrefix).Width;
     int gx=Math.Max(8,(Width-textW-icon-gap)/2),gy=(Height-icon)/2;
     using(var pen=new Pen(fg,Math.Max(1.4f,1.65f*scale))){pen.StartCap=LineCap.Round;pen.EndCap=LineCap.Round;pen.LineJoin=LineJoin.Round;var saved=g.Save();g.TranslateTransform(gx,gy);g.ScaleTransform(icon/16f,icon/16f);
       if(Glyph=="sync"){g.DrawArc(pen,2,2,12,12,205,158);g.DrawLines(pen,new[]{new PointF(10,1),new PointF(14,3),new PointF(14,7)});g.DrawArc(pen,2,2,12,12,25,158);g.DrawLines(pen,new[]{new PointF(6,15),new PointF(2,13),new PointF(2,9)});}
       else if(Glyph=="settings"){g.DrawEllipse(pen,5,5,6,6);for(int i=0;i<8;i++){double a=i*Math.PI/4;g.DrawLine(pen,8+(float)Math.Cos(a)*5.5f,8+(float)Math.Sin(a)*5.5f,8+(float)Math.Cos(a)*7,8+(float)Math.Sin(a)*7);}}
       else if(Glyph=="calendar"){g.DrawRectangle(pen,2,4,12,10);g.DrawLine(pen,2,7,14,7);g.DrawLine(pen,5,2,5,5);g.DrawLine(pen,11,2,11,5);}else if(Glyph=="history"){g.DrawEllipse(pen,2,2,12,12);g.DrawLine(pen,8,4,8,8);g.DrawLine(pen,8,8,11,10);}
       else{g.DrawLine(pen,4,4,12,4);g.DrawLine(pen,4,8,12,8);g.DrawLine(pen,4,12,10,12);}g.Restore(saved);}
     inset=gx+icon+gap;TextRenderer.DrawText(g,Text,Font,new Rectangle(inset,2,Math.Max(1,Width-inset-8),Height-4),fg,TextFormatFlags.Left|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix);
   }else TextRenderer.DrawText(g,Text,Font,new Rectangle(7,2,Width-14,Height-4),fg,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix);
 }
 }
}
internal static class ChoiceAppearance {
 public static void Draw(ButtonBase control,PaintEventArgs e,bool isRadio,bool selected,bool hot,bool down,bool focus){
  Graphics g=e.Graphics;g.Clear(control.Parent==null?PremiumTheme.Surface:control.Parent.BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;
  float k=Math.Max(1f,control.Font.Height/18f);float size=Math.Max(14,Math.Min(20*k,control.Height-8));float left=6*k,top=(control.Height-size)/2;
  Color ink=PremiumTheme.Text(control.Enabled?PremiumTheme.Ink:Color.FromArgb(106,119,135));Color accent=PremiumTheme.Text(control.Enabled?PremiumTheme.Accent:Color.FromArgb(155,164,177));
  if(control.Width>6&&control.Height>6&&(hot||down||focus)){using(var path=VisualShape.Round(new RectangleF(1,1,control.Width-3,control.Height-3),6*k))using(var b=new SolidBrush(down?Color.FromArgb(220,231,247):PremiumTheme.Soft)){g.FillPath(b,path);if(focus)using(var pen=new Pen(PremiumTheme.Accent,Math.Max(1,1.5f*k)))g.DrawPath(pen,path);}}
  RectangleF glyph=new RectangleF(left,top,size,size);
  using(var fill=new SolidBrush(selected?accent:PremiumTheme.Surface))using(var border=new Pen(selected?accent:Color.FromArgb(104,121,145),Math.Max(1,1.2f*k))){
   if(isRadio){g.FillEllipse(fill,glyph);g.DrawEllipse(border,glyph);}else using(var path=VisualShape.Round(glyph,4*k)){g.FillPath(fill,path);g.DrawPath(border,path);}
  }
  if(selected){if(isRadio){using(var b=new SolidBrush(Color.White))g.FillEllipse(b,left+size*.33f,top+size*.33f,size*.34f,size*.34f);}
   else using(var p=new Pen(Color.White,Math.Max(1.7f,2*k))){p.StartCap=LineCap.Round;p.EndCap=LineCap.Round;p.LineJoin=LineJoin.Round;g.DrawLines(p,new PointF[]{new PointF(left+size*.24f,top+size*.52f),new PointF(left+size*.43f,top+size*.7f),new PointF(left+size*.76f,top+size*.31f)});}
  }
  int x=(int)Math.Ceiling(left+size+11*k);TextRenderer.DrawText(g,control.Text,control.Font,new Rectangle(x,0,Math.Max(1,control.Width-x-5),control.Height),ink,TextFormatFlags.VerticalCenter|TextFormatFlags.Left|TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix);
 }
}
internal sealed class PremiumRadioButton:RadioButton {
 bool hot,down;public PremiumRadioButton(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);AccessibleRole=AccessibleRole.RadioButton;Cursor=Cursors.Hand;ResizeRedraw=true;}
 protected override void OnPaint(PaintEventArgs e){if(SystemInformation.HighContrast)base.OnPaint(e);else ChoiceAppearance.Draw(this,e,true,Checked,hot,down,Focused&&ShowFocusCues);}
 protected override void OnMouseEnter(EventArgs e){hot=true;base.OnMouseEnter(e);Invalidate();}protected override void OnMouseLeave(EventArgs e){hot=false;down=false;base.OnMouseLeave(e);Invalidate();}
 protected override void OnMouseDown(MouseEventArgs e){down=e.Button==MouseButtons.Left;base.OnMouseDown(e);Invalidate();}protected override void OnMouseUp(MouseEventArgs e){down=false;base.OnMouseUp(e);Invalidate();}
 protected override void OnCheckedChanged(EventArgs e){base.OnCheckedChanged(e);Invalidate();}protected override void OnGotFocus(EventArgs e){base.OnGotFocus(e);Invalidate();}protected override void OnLostFocus(EventArgs e){base.OnLostFocus(e);Invalidate();}protected override void OnEnabledChanged(EventArgs e){base.OnEnabledChanged(e);Cursor=Enabled?Cursors.Hand:Cursors.Default;Invalidate();}
}
internal sealed class PremiumCheckBox:CheckBox {
 bool hot,down;public PremiumCheckBox(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);AccessibleRole=AccessibleRole.CheckButton;Cursor=Cursors.Hand;ResizeRedraw=true;}
 protected override void OnPaint(PaintEventArgs e){if(SystemInformation.HighContrast)base.OnPaint(e);else ChoiceAppearance.Draw(this,e,false,Checked,hot,down,Focused&&ShowFocusCues);}
 protected override void OnMouseEnter(EventArgs e){hot=true;base.OnMouseEnter(e);Invalidate();}protected override void OnMouseLeave(EventArgs e){hot=false;down=false;base.OnMouseLeave(e);Invalidate();}
 protected override void OnMouseDown(MouseEventArgs e){down=e.Button==MouseButtons.Left;base.OnMouseDown(e);Invalidate();}protected override void OnMouseUp(MouseEventArgs e){down=false;base.OnMouseUp(e);Invalidate();}
 protected override void OnCheckedChanged(EventArgs e){base.OnCheckedChanged(e);Invalidate();}protected override void OnGotFocus(EventArgs e){base.OnGotFocus(e);Invalidate();}protected override void OnLostFocus(EventArgs e){base.OnLostFocus(e);Invalidate();}protected override void OnEnabledChanged(EventArgs e){base.OnEnabledChanged(e);Cursor=Enabled?Cursors.Hand:Cursors.Default;Invalidate();}
}
internal sealed class SettingsSegment:RadioButton {
 bool hover;public SettingsSegment(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);AccessibleRole=AccessibleRole.RadioButton;Cursor=Cursors.Hand;ResizeRedraw=true;}
 protected override void OnPaint(PaintEventArgs e){if(SystemInformation.HighContrast){base.OnPaint(e);return;}var g=e.Graphics;g.Clear(Parent==null?PremiumTheme.Canvas:Parent.BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;float k=g.DpiX/96f;var rect=new RectangleF(2,2,Math.Max(1,Width-5),Math.Max(1,Height-5));using(var path=VisualShape.Round(rect,8*k)){using(var fill=new SolidBrush(!Enabled?PremiumTheme.Canvas:Checked?PremiumTheme.Surface:hover?PremiumTheme.Soft:(Parent==null?PremiumTheme.Canvas:Parent.BackColor)))g.FillPath(fill,path);if(Checked)using(var pen=new Pen(PremiumTheme.Line,Math.Max(1,k)))g.DrawPath(pen,path);if(Focused&&ShowFocusCues)using(var focus=new Pen(PremiumTheme.Accent,Math.Max(2,1.8f*k)))g.DrawPath(focus,path);}TextRenderer.DrawText(g,Text,Font,ClientRectangle,!Enabled?Color.FromArgb(106,119,135):Checked?PremiumTheme.AccentDeep:PremiumTheme.Muted,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.NoPrefix);}
 protected override void OnMouseEnter(EventArgs e){hover=true;base.OnMouseEnter(e);Invalidate();}protected override void OnMouseLeave(EventArgs e){hover=false;base.OnMouseLeave(e);Invalidate();}protected override void OnCheckedChanged(EventArgs e){base.OnCheckedChanged(e);Invalidate();}protected override void OnGotFocus(EventArgs e){base.OnGotFocus(e);Invalidate();}protected override void OnLostFocus(EventArgs e){base.OnLostFocus(e);Invalidate();}
}
internal sealed class PremiumField:RoundedPanel {
 public PremiumField(){ControlAdded+=(a,b)=>{b.Control.Enter+=(s,e)=>Invalidate();b.Control.Leave+=(s,e)=>Invalidate();b.Control.EnabledChanged+=(s,e)=>{Invalidate();};};}
 protected override void OnPaintBackground(PaintEventArgs e){base.OnPaintBackground(e);if(SystemInformation.HighContrast||!ContainsFocus||Width<5||Height<5)return;float scale=e.Graphics.DpiX/96f;using(var path=VisualShape.Round(new RectangleF(1,1,Width-3,Height-3),Math.Min(14*scale,Height/2f)))using(var pen=new Pen(PremiumTheme.Accent,Math.Max(1.5f,1.5f*scale)))e.Graphics.DrawPath(pen,path);}
}
internal sealed class PremiumToolTip:ToolTip {
 readonly Font font=new Font("Segoe UI",10);
 public PremiumToolTip(){InitialDelay=600;ReshowDelay=150;AutoPopDelay=7000;ShowAlways=false;OwnerDraw=!SystemInformation.HighContrast;Popup+=(s,e)=>{if(!OwnerDraw)return;Size size=TextRenderer.MeasureText(GetToolTip(e.AssociatedControl),font,new Size(340,0),TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix);e.ToolTipSize=new Size(size.Width+20,size.Height+14);};Draw+=(s,e)=>{using(var brush=new SolidBrush(PremiumTheme.Surface))e.Graphics.FillRectangle(brush,e.Bounds);using(var p=new Pen(PremiumTheme.Line))e.Graphics.DrawRectangle(p,0,0,e.Bounds.Width-1,e.Bounds.Height-1);TextRenderer.DrawText(e.Graphics,e.ToolTipText,font,Rectangle.Inflate(e.Bounds,-10,-7),PremiumTheme.Ink,TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix);};}
 protected override void Dispose(bool disposing){if(disposing)font.Dispose();base.Dispose(disposing);}
}
internal sealed class PremiumTimePicker:Panel {
 readonly RoundedPanel housing;readonly TextBox input;readonly PillButton arrow;readonly ToolTip help=new PremiumToolTip();
 Form popup;ListBox options;DateTime committed=DateTime.Today.AddHours(7);bool updating;string lastAcceptedText="07:00";bool rejectedEdit;readonly Font menuFont;
 public PremiumTimePicker(Font valueFont,Font captionFont){
  BackColor=PremiumTheme.Background(PremiumTheme.Surface);AccessibleName="Heure de synchronisation automatique";AccessibleRole=AccessibleRole.Grouping;TabStop=false;
  menuFont=captionFont;housing=new PremiumField{BackColor=PremiumTheme.Background(PremiumTheme.Canvas)};
  input=new TextBox{BorderStyle=BorderStyle.None,Font=valueFont,TextAlign=HorizontalAlignment.Center,MaxLength=0,BackColor=PremiumTheme.Background(PremiumTheme.Canvas),ForeColor=PremiumTheme.Text(PremiumTheme.Ink),AccessibleName="Heure de synchronisation au format HH:mm",AccessibleDescription="Saisissez une heure complète, par exemple 07:30. Alt et flèche bas ouvre les horaires proposés."};
  arrow=new PillButton{Chevron=true,Text="⌄",Font=valueFont,AccessibleName="Afficher les horaires proposés"};arrow.AccessibleDescription="Liste des horaires par demi-heure ; vous pouvez saisir une heure précise.";
  Controls.Add(housing);housing.Controls.AddRange(new Control[]{input,arrow});input.TabIndex=0;arrow.TabIndex=1;help.SetToolTip(arrow,arrow.AccessibleDescription);
  arrow.Click+=(a,b)=>{if(popup!=null)ClosePopup();else OpenPopup();};
  input.KeyPress+=(a,b)=>{if(!Char.IsControl(b.KeyChar)&&b.KeyChar!=':'&&(b.KeyChar<'0'||b.KeyChar>'9')){b.Handled=true;rejectedEdit=true;input.AccessibleDescription="Heure invalide. Utilisez le format HH:mm.";if(ValidityChanged!=null)ValidityChanged(this,EventArgs.Empty);}};
  input.KeyDown+=(a,b)=>{if((b.Alt&&b.KeyCode==Keys.Down)||b.KeyCode==Keys.F4){OpenPopup();b.Handled=true;b.SuppressKeyPress=true;}else if(b.KeyCode==Keys.Up||b.KeyCode==Keys.Down){Commit();Value=committed.AddMinutes(b.KeyCode==Keys.Up?15:-15);input.SelectAll();b.Handled=true;b.SuppressKeyPress=true;}};
  input.TextChanged+=(a,b)=>{if(updating)return;string text=input.Text;if(!Regex.IsMatch(text,@"^(?:[0-2]?|(?:[01][0-9]|2[0-3])(?::(?:[0-5](?:[0-9])?)?)?)$")){int caret=Math.Max(0,input.SelectionStart-1);updating=true;input.Text=lastAcceptedText;input.SelectionStart=Math.Min(caret,input.TextLength);input.SelectionLength=0;updating=false;rejectedEdit=true;}else{lastAcceptedText=text;rejectedEdit=false;}DateTime parsed;bool valid=TryTime(input.Text,out parsed);input.ForeColor=PremiumTheme.Text(valid?PremiumTheme.Ink:PremiumTheme.Error);input.AccessibleDescription=rejectedEdit?"Saisie refusée : seules les heures de 00:00 à 23:59 sont autorisées.":valid?"Heure valide.":"Saisissez une heure complète au format HH:mm.";if(ValidityChanged!=null)ValidityChanged(this,EventArgs.Empty);};
  input.Leave+=(a,b)=>{if(IsValid)Commit();};input.Enter+=(a,b)=>input.SelectAll();
  Resize+=(a,b)=>Arrange();EnabledChanged+=(a,b)=>{if(!Enabled){ClosePopup();Commit();}housing.BackColor=input.BackColor=PremiumTheme.Background(Enabled?PremiumTheme.Canvas:Color.FromArgb(234,238,244));housing.Invalidate();arrow.Invalidate();};
  Value=committed;
 }
 static bool TryTime(string text,out DateTime parsed){return DateTime.TryParseExact(text,"HH:mm",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out parsed);}
 void Arrange(){housing.Bounds=ClientRectangle;int w=Math.Max(30,Math.Min(Width/3,Height));arrow.SetBounds(Width-w-6,5,w,Height-10);input.SetBounds(10,Math.Max(2,(Height-input.PreferredHeight)/2),Math.Max(25,Width-w-18),input.PreferredHeight);}
 void Commit(){DateTime parsed;if(TryTime(input.Text,out parsed))committed=DateTime.Today.Add(parsed.TimeOfDay);SetValue(committed);}
 void SetValue(DateTime value){committed=DateTime.Today.Add(value.TimeOfDay);updating=true;input.Text=committed.ToString("HH:mm",System.Globalization.CultureInfo.InvariantCulture);lastAcceptedText=input.Text;rejectedEdit=false;input.ForeColor=PremiumTheme.Text(PremiumTheme.Ink);updating=false;if(ValidityChanged!=null)ValidityChanged(this,EventArgs.Empty);}
 public void SetPreviewText(string text){input.Text=text;} public bool RejectedEdit{get{return rejectedEdit;}} public bool IsValid{get{DateTime parsed;return TryTime(input.Text,out parsed);}} public event EventHandler ValidityChanged;public void FocusInput(){input.Focus();input.SelectAll();} public DateTime Value{get{Commit();return committed;}set{SetValue(value);}}
 void ClosePopup(){if(popup==null)return;Form old=popup;popup=null;options=null;old.Close();old.Dispose();}
 public Form OpenPopup(){
  if(!Enabled)return null;if(popup!=null)return popup;Commit();
  var values=new List<string>();for(int i=0;i<48;i++)values.Add(DateTime.Today.AddMinutes(i*30).ToString("HH:mm"));string current=committed.ToString("HH:mm");if(!values.Contains(current))values.Add(current);values.Sort(StringComparer.Ordinal);
  int rowHeight=Math.Max(25,Height*3/4),width=Math.Max(Width,100),height=rowHeight*6+4;
  popup=new Form{FormBorderStyle=FormBorderStyle.None,ControlBox=false,ShowInTaskbar=false,StartPosition=FormStartPosition.Manual,BackColor=PremiumTheme.Background(PremiumTheme.Line),Padding=new Padding(1),AutoScaleMode=AutoScaleMode.None,ClientSize=new Size(width,height)};if(!SystemInformation.HighContrast)using(var outline=VisualShape.Round(new RectangleF(0,0,width,height),Math.Max(5,Height/6f)))popup.Region=new Region(outline);
  options=new ListBox{Dock=DockStyle.Fill,Font=menuFont,DrawMode=DrawMode.OwnerDrawFixed,ItemHeight=rowHeight,BorderStyle=BorderStyle.None,IntegralHeight=false,BackColor=PremiumTheme.Background(PremiumTheme.Surface),ForeColor=PremiumTheme.Text(PremiumTheme.Ink),AccessibleName="Horaires proposés",AccessibleDescription="Utilisez les flèches et Entrée ou cliquez sur un horaire."};
  options.Items.AddRange(values.ToArray());options.DrawItem+=(a,b)=>{if(b.Index<0)return;bool selected=(b.State&DrawItemState.Selected)!=0;Color bg=SystemInformation.HighContrast?(selected?SystemColors.Highlight:SystemColors.Window):(selected?PremiumTheme.Soft:PremiumTheme.Surface);Color fg=SystemInformation.HighContrast?(selected?SystemColors.HighlightText:SystemColors.WindowText):(selected?PremiumTheme.AccentDeep:PremiumTheme.Ink);using(var brush=new SolidBrush(bg))b.Graphics.FillRectangle(brush,b.Bounds);TextRenderer.DrawText(b.Graphics,Convert.ToString(options.Items[b.Index]),menuFont,b.Bounds,fg,TextFormatFlags.VerticalCenter|TextFormatFlags.HorizontalCenter);if((b.State&DrawItemState.Focus)!=0)ControlPaint.DrawFocusRectangle(b.Graphics,Rectangle.Inflate(b.Bounds,-2,-2));};
  Action select=()=>{if(options!=null&&options.SelectedItem!=null){DateTime parsed;if(TryTime(Convert.ToString(options.SelectedItem),out parsed))Value=parsed;ClosePopup();input.Focus();}};
  options.MouseClick+=(a,b)=>{int i=options.IndexFromPoint(b.Location);if(i>=0){options.SelectedIndex=i;select();}};
  options.KeyDown+=(a,b)=>{if(b.KeyCode==Keys.Enter){b.Handled=true;b.SuppressKeyPress=true;select();}else if(b.KeyCode==Keys.Escape){b.Handled=true;b.SuppressKeyPress=true;ClosePopup();input.Focus();}};
  popup.Controls.Add(options);options.SelectedIndex=values.IndexOf(current);options.TopIndex=Math.Max(0,options.SelectedIndex-2);
  Rectangle work=Screen.FromControl(this).WorkingArea;Point bottom=PointToScreen(new Point(0,Height)),top=PointToScreen(Point.Empty);Form parentForm=FindForm();Rectangle available=parentForm==null?work:Rectangle.Intersect(work,parentForm.RectangleToScreen(parentForm.ClientRectangle));if(parentForm!=null){int footer=Math.Max(64,(int)(Height*1.6));available.Height=Math.Max(1,available.Height-footer);}if(available.Height<popup.Height)available=work;int x=Math.Max(available.Left,Math.Min(bottom.X+Width-popup.Width,available.Right-popup.Width)),y=bottom.Y+3;if(y+popup.Height>available.Bottom&&top.Y-popup.Height-3>=available.Top)y=top.Y-popup.Height-3;y=Math.Max(available.Top,Math.Min(y,available.Bottom-popup.Height));popup.Location=new Point(x,y);
  popup.Deactivate+=(a,b)=>ClosePopup();Form owner=FindForm();if(owner!=null)popup.Show(owner);else popup.Show();if(popup!=null){int actualX=Math.Max(available.Left,Math.Min(bottom.X+Width-popup.Width,available.Right-popup.Width));popup.Location=new Point(actualX,y);options.Focus();options.TopIndex=Math.Max(0,options.SelectedIndex-2);}return popup;
 }
 protected override void Dispose(bool disposing){if(disposing){ClosePopup();help.Dispose();}base.Dispose(disposing);}
}
internal sealed class ConnectionBadge:Label {
 bool verifiedIcon;
 public bool VerifiedIcon { get{return verifiedIcon;} set{if(verifiedIcon==value)return;verifiedIcon=value;Invalidate();} }
 public ConnectionBadge(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.ResizeRedraw,true);AccessibleRole=AccessibleRole.StaticText;}
 protected override void OnPaint(PaintEventArgs e){
  if(!verifiedIcon){base.OnPaint(e);return;}
  var g=e.Graphics;var old=g.SmoothingMode;g.SmoothingMode=SmoothingMode.AntiAlias;
  try{
   float side=Math.Max(1f,Math.Min(ClientSize.Width,ClientSize.Height)*0.82f),x=(ClientSize.Width-side)/2f,y=(ClientSize.Height-side)/2f;
   var circle=new RectangleF(x,y,side,side);bool hc=SystemInformation.HighContrast;
   using(var fill=new SolidBrush(hc?SystemColors.Highlight:Color.FromArgb(229,246,236)))g.FillEllipse(fill,circle);
   using(var rim=new Pen(hc?SystemColors.WindowText:Color.FromArgb(198,231,211),Math.Max(1f,side/34f)))g.DrawEllipse(rim,circle);
   using(var pen=new Pen(hc?SystemColors.HighlightText:PremiumTheme.Success,Math.Max(1.7f,side*.075f))){pen.StartCap=LineCap.Round;pen.EndCap=LineCap.Round;pen.LineJoin=LineJoin.Round;g.DrawLines(pen,new[]{new PointF(x+side*.30f,y+side*.51f),new PointF(x+side*.44f,y+side*.65f),new PointF(x+side*.71f,y+side*.35f)});}
  }finally{g.SmoothingMode=old;}
 }
}
internal sealed class ServiceTile:Control {
 readonly string mark;readonly Color accent;
 public ServiceTile(string value,Color color){mark=value;accent=color;SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);TabStop=false;AccessibleRole=AccessibleRole.Graphic;AccessibleName=value=="A"?"Planning AGATT":value=="G"?"Google Agenda":"Dendreo";}
 protected override void OnPaint(PaintEventArgs e){
  var g=e.Graphics;g.Clear(Parent==null?PremiumTheme.Surface:Parent.BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;if(Width<4||Height<4)return;
  Color bg=SystemInformation.HighContrast?SystemColors.Highlight:mark=="A"?Color.FromArgb(232,238,249):mark=="G"?Color.FromArgb(228,242,252):Color.FromArgb(251,241,226);
  using(var p=VisualShape.Round(new RectangleF(0,0,Width-1,Height-1),Width*.24f))using(var b=new SolidBrush(bg))g.FillPath(b,p);
  Color fg=SystemInformation.HighContrast?SystemColors.HighlightText:accent;
  float k=Width/48f;var state=g.Save();g.ScaleTransform(k,k);
  using(var p=new Pen(fg,1.9f)){p.StartCap=LineCap.Round;p.EndCap=LineCap.Round;p.LineJoin=LineJoin.Round;
   if(mark=="A"){g.DrawEllipse(p,12,12,24,24);g.DrawLine(p,24,24,24,16);g.DrawLine(p,24,24,30,27);g.DrawLine(p,21,8,27,8);}
   else if(mark=="G"){using(var path=VisualShape.Round(new RectangleF(12,13,24,24),4))g.DrawPath(p,path);g.DrawLine(p,12,21,36,21);g.DrawLine(p,18,10,18,17);g.DrawLine(p,30,10,30,17);g.DrawLine(p,19,28,21,28);g.DrawLine(p,27,28,29,28);g.DrawLine(p,19,32,21,32);}
   else {using(var path=VisualShape.Round(new RectangleF(13,11,22,28),4))g.DrawPath(p,path);g.DrawLine(p,18,19,30,19);g.DrawLine(p,18,25,30,25);g.DrawLine(p,18,31,26,31);}
  }g.Restore(state);
 }
}
internal sealed class PremiumProgressBar:Control {
 int value,min,max=100,phase;ProgressBarStyle style=ProgressBarStyle.Continuous;readonly Timer animation=new Timer();
 public PremiumProgressBar(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);TabStop=false;AccessibleRole=AccessibleRole.ProgressBar;animation.Interval=45;animation.Tick+=(s,e)=>{phase=(phase+3)%100;Invalidate();};}
 public int Minimum{get{return min;}set{min=value;Invalidate();}}
 public int Maximum{get{return max;}set{max=value;Invalidate();}}
 public int Value{get{return value;}set{this.value=Math.Max(min,Math.Min(max,value));Invalidate();AccessibilityNotifyClients(AccessibleEvents.ValueChange,-1);}}
 public ProgressBarStyle Style{get{return style;}set{style=value;RefreshMotion();Invalidate();}}
 void RefreshMotion(){animation.Enabled=Visible&&style==ProgressBarStyle.Marquee&&PremiumTheme.AnimationsEnabled;}
 protected override void OnVisibleChanged(EventArgs e){base.OnVisibleChanged(e);RefreshMotion();}
 protected override AccessibleObject CreateAccessibilityInstance(){return new ProgressAccessibility(this);}
 sealed class ProgressAccessibility:ControlAccessibleObject{
  readonly PremiumProgressBar bar;public ProgressAccessibility(PremiumProgressBar bar):base(bar){this.bar=bar;}
  public override AccessibleRole Role{get{return AccessibleRole.ProgressBar;}}
  public override string Value{get{return bar.style==ProgressBarStyle.Marquee?"En cours":bar.Value+" %";}set{}}
 }
 protected override void OnPaint(PaintEventArgs e){
  var g=e.Graphics;g.Clear(Parent==null?PremiumTheme.Surface:Parent.BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;if(Width<3||Height<2)return;
  var track=new RectangleF(0,0,Width,Height);
  using(var path=VisualShape.Round(track,Height/2f))using(var b=new SolidBrush(PremiumTheme.Background(Color.FromArgb(209,222,244)))){
   g.FillPath(b,path);var state=g.Save();g.SetClip(path);
   float fraction=max==min?0:(float)(value-min)/(max-min);float x=0,w=Width*fraction;
   if(style==ProgressBarStyle.Marquee){w=Width*.24f;x=(Width+w)*phase/100f-w;}
   if(w>0){var fillBounds=new RectangleF(x,0,w,Height);if(SystemInformation.HighContrast||w<2){using(var fill=new SolidBrush(SystemInformation.HighContrast?SystemColors.Highlight:PremiumTheme.Accent))g.FillRectangle(fill,fillBounds);}else{using(var fill=new LinearGradientBrush(fillBounds,PremiumTheme.AccentDeep,Color.FromArgb(40,119,226),LinearGradientMode.Horizontal))using(var rounded=VisualShape.Round(fillBounds,Height/2f))g.FillPath(fill,rounded);}}
   g.Restore(state);
  }
 }
 protected override void Dispose(bool disposing){if(disposing)animation.Dispose();base.Dispose(disposing);}
}
internal sealed class MainForm:Form {
 readonly Label status=new Label(),summary=new Label(),lastCheck=new Label(),buildInfo=new Label(),lastRun=new Label(),upcoming=new Label(); readonly ListBox historyList=new ListBox();
 readonly Label googleBadge=new ConnectionBadge(),agattBadge=new ConnectionBadge(),dendreoBadge=new ConnectionBadge();
 readonly List<Button> buttons=new List<Button>();
 readonly CheckBox reposCheck=new PremiumCheckBox();
 readonly Panel reposCard=new RoundedPanel(); Panel googleCard,agattCard,dendreoCard; Button syncButton; string syncMode="google-dendreo",agattUrl="https://agatt-prod.sdis14.fr/register/index.php?a=gardeExercice",dendreoBaseUrl="https://formation.pompiers-14.org/"; bool profileCompatible=true,setupPrompted,setupPending,monthlyPlanningStatus,supportReports; string supportContact=""; string autoSyncMode="daily",autoSyncTime="07:00";
 bool updatingRepos;
 readonly JavaScriptSerializer json=new JavaScriptSerializer();
 readonly Panel busyPanel=new RoundedPanel();
 readonly Label busySpinner=new Label(),busyText=new Label(),progressDetail=new Label(),progressCounters=new Label(),progressDuration=new Label();
 readonly PremiumProgressBar syncProgress=new PremiumProgressBar();
 readonly Panel calendarPreview=new RoundedPanel(); bool planningScreenActive;



 readonly Timer busyTimer=new Timer();
 readonly Timer progressTimer=new Timer();
 readonly Timer deferredStatusTimer=new Timer(); int deferredStatusAttempts,agattRetryAttempts; bool deferredStatusPending;
 DateTime syncStartedAt;
 bool busy; int actionEpoch;
 Process activeRequest;
 bool syncProgressMode; bool syncCloseAttempted;
 bool updateProgressMode;
 int displayedSyncProgress;
 int targetSyncProgress;
 static readonly Color Ink=PremiumTheme.Ink,Muted=PremiumTheme.Muted,Canvas=PremiumTheme.Canvas,SurfaceColor=PremiumTheme.Surface,Line=PremiumTheme.Line,Accent=PremiumTheme.Accent;
  Panel header,reportCard,heroCard,homeModePanel; Label homeModeTitle; SettingsSegment[] homeModes; bool updatingHomeMode; static readonly string[] HomeModeValues={"google-only","dendreo-only","google-dendreo"}; Button settingsButton,historyButton,resultDetailsButton;string resultDetails="",resultDiagnostics=""; Label modeCaption,sectionTitle,reportTitle,reportSubtitle,heroTitle,heroCaption,heroEyebrow,headerTitle,upcomingHeading,scheduleHeading,detailHeading; PictureBox brandLogo;
 readonly ToolTip help=new PremiumToolTip(); bool layoutInProgress; float layoutScale=1f; public static float PreviewScale=1f; public static bool SyntheticDpi=false;static float fontFactor=1f;
 int D(float n){return Math.Max(0,(int)Math.Round(n*layoutScale));}
 int L(int pixels){return (int)Math.Round(pixels/layoutScale);}
 void B(Control c,int x,int y,int w,int h){c.SetBounds(D(x),D(y),Math.Max(1,D(w)),Math.Max(1,D(h)));}
 int TextHeight(Label c,int width,int minimum){var size=TextRenderer.MeasureText(c.Text.Length==0?" ":c.Text,c.Font,new Size(Math.Max(10,D(width)),10000),TextFormatFlags.WordBreak|TextFormatFlags.NoPadding|TextFormatFlags.NoPrefix|TextFormatFlags.TextBoxControl);return Math.Max(minimum,L(size.Height)+5);}
 int ChoiceHeight(ButtonBase c,int width,int minimum){var size=TextRenderer.MeasureText(c.Text,c.Font,new Size(Math.Max(10,D(width-40)),10000),TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix);return Math.Max(minimum,L(size.Height)+8);}
 void FlowText(Label c){c.AutoEllipsis=false;c.TextAlign=ContentAlignment.TopLeft;}
 static Font Ui(float size,FontStyle style=FontStyle.Regular){return new Font("Segoe UI",size*fontFactor,style);}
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
  using(var g=Graphics.FromHwnd(IntPtr.Zero)){float physical=g.DpiX/96f;layoutScale=SyntheticDpi?PreviewScale:physical;fontFactor=SyntheticDpi?PreviewScale/physical:1f;}int availableHeight=Math.Max(220,Screen.PrimaryScreen.WorkingArea.Height-45),targetHeight=Math.Min(D(730),availableHeight);
  Text="Assistant Planning";AutoScaleMode=AutoScaleMode.None;ClientSize=new Size(Math.Min(D(1040),Screen.PrimaryScreen.WorkingArea.Width-36),targetHeight);MinimumSize=new Size(Math.Min(D(580),Screen.PrimaryScreen.WorkingArea.Width-12),Math.Min(D(470),Screen.PrimaryScreen.WorkingArea.Height-12));AutoScroll=false;DoubleBuffered=true;
  try{string iconPath=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"assets","assistant-planning.ico");if(File.Exists(iconPath))Icon=new Icon(iconPath);}catch{}
  StartPosition=FormStartPosition.CenterScreen;Font=Ui(11);BackColor=UiCanvas;ForeColor=UiInk;
  header=new Panel{Bounds=new Rectangle(0,0,840,91),Anchor=AnchorStyles.Top|AnchorStyles.Left|AnchorStyles.Right,BackColor=UiSurface};Controls.Add(header);
  brandLogo=new PictureBox{Bounds=new Rectangle(24,22,51,49),SizeMode=PictureBoxSizeMode.Zoom,BackColor=Color.Transparent,AccessibleName="Flamme UDSP 14 Formation"};
  try{brandLogo.Image=Image.FromFile(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"assets","assistant-planning-flame.png"));}catch{}header.Controls.Add(brandLogo);
  headerTitle=TextLabel("Assistant Planning",16,FontStyle.Bold);headerTitle.SetBounds(76,12,370,30);header.Controls.Add(headerTitle);
  modeCaption=TextLabel("UDSP 14",10,FontStyle.Regular,true);modeCaption.SetBounds(95,54,390,23);header.Controls.Add(modeCaption);
  settingsButton=new PillButton{Text="Paramètres",Glyph="settings",Subtle=true,Bounds=new Rectangle(684,28,132,36),Anchor=AnchorStyles.Top|AnchorStyles.Right};StyleButton(settingsButton);settingsButton.Click+=(o,e)=>ShowSettings(false);settingsButton.AccessibleDescription="Modifier les services et adresses enregistrés";help.SetToolTip(settingsButton,"Paramètres (Ctrl+,)");buttons.Add(settingsButton);header.Controls.Add(settingsButton);
    sectionTitle=TextLabel("Connexions",19,FontStyle.Bold);Controls.Add(sectionTitle);
    homeModePanel=new RoundedPanel{BackColor=UiCanvas,Name="homeModePanel",AccessibleName="Choix des destinations de synchronisation",AccessibleRole=AccessibleRole.Grouping};Controls.Add(homeModePanel);
    homeModeTitle=TextLabel("AGATT obligatoire · choisissez un agenda ou les deux",10,FontStyle.Bold,true);homeModeTitle.Name="homeModeTitle";FlowText(homeModeTitle);homeModePanel.Controls.Add(homeModeTitle);
    homeModes=new SettingsSegment[3];string[] homeModeLabels={"Google Agenda","Dendreo","Les deux"};for(int n=0;n<3;n++){int index=n;homeModes[n]=new SettingsSegment{Text=homeModeLabels[n],Font=Ui(10,FontStyle.Bold),Name="homeMode"+n,AccessibleName="Synchroniser vers "+homeModeLabels[n],TabIndex=n};homeModePanel.Controls.Add(homeModes[n]);homeModes[n].CheckedChanged+=(a,b)=>{if(!updatingHomeMode&&homeModes[index].Checked)SaveHomeMode(HomeModeValues[index]);};}SyncHomeMode();
    heroCard=new RoundedPanel{BackColor=PremiumTheme.Background(PremiumTheme.Hero),AccessibleName="Votre planning"};Controls.Add(heroCard);
  heroEyebrow=TextLabel("SYNCHRONISATION",8,FontStyle.Bold,true);heroEyebrow.ForeColor=PremiumTheme.Text(PremiumTheme.HeroMuted);heroEyebrow.BackColor=Color.Transparent;heroCard.Controls.Add(heroEyebrow);
  heroTitle=TextLabel("Votre planning",25,FontStyle.Bold);heroTitle.ForeColor=PremiumTheme.Text(PremiumTheme.HeroText);heroTitle.BackColor=Color.Transparent;heroCard.Controls.Add(heroTitle);
  heroCaption=TextLabel("AGATT → Google Agenda + Dendreo",11,FontStyle.Bold,true);heroCaption.ForeColor=PremiumTheme.Text(PremiumTheme.HeroMuted);heroCaption.BackColor=Color.Transparent;heroCard.Controls.Add(heroCaption);FlowText(heroCaption);
  summary.Text="Connexions en attente de vérification";summary.Font=Ui(10,FontStyle.Bold);summary.ForeColor=PremiumTheme.Text(PremiumTheme.HeroMuted);summary.BackColor=Color.Transparent;FlowText(summary);heroCard.Controls.Add(summary);
  AddService("AGATT",agattBadge,"Connecter","open-agatt","A",Color.FromArgb(55,64,78),0);
  AddService("Google Agenda",googleBadge,"Connecter","google","G",Color.FromArgb(0,94,196),0);
  AddService("Dendreo",dendreoBadge,"Connecter","open-dendreo","D",Color.FromArgb(171,81,0),0);
  reposCard.BackColor=UiSurface;Controls.Add(reposCard);
  reposCheck.Text="Bloquer le repos après une garde dans Dendreo";reposCheck.Font=Ui(10);reposCheck.AutoEllipsis=true;reposCheck.ForeColor=UiInk;reposCheck.AccessibleName=reposCheck.Text;reposCheck.CheckedChanged+=(s,e)=>{if(!updatingRepos)SaveRepos(reposCheck.Checked);};reposCard.Controls.Add(reposCheck);
  syncButton=new PillButton{Text="Synchroniser maintenant",Inverse=true,Glyph="sync"};StyleButton(syncButton,true);syncButton.Click+=(s,e)=>Call("synchronize");syncButton.AccessibleDescription="Synchronise les services sélectionnés";buttons.Add(syncButton);heroCard.Controls.Add(syncButton);syncButton.TabIndex=0;
  historyButton=new PillButton{Text="Historique",Subtle=true,Glyph="history"};StyleButton(historyButton);historyButton.Click+=(o,e)=>ShowHistory();buttons.Add(historyButton);Controls.Add(historyButton);
  reportCard=new RoundedPanel{BackColor=UiSurface};Controls.Add(reportCard);reportCard.Paint+=(sender,args)=>{if(SystemInformation.HighContrast)return;using(var pen=new Pen(PremiumTheme.Line)){foreach(Label label in new[]{upcomingHeading,scheduleHeading,detailHeading})if(label!=null&&label.Visible)args.Graphics.DrawLine(pen,D(18),label.Top-D(4),reportCard.Width-D(18),label.Top-D(4));}};resultDetailsButton=new PillButton{Text="D\u00e9tails",Subtle=true,Glyph="list",AccessibleName="D\u00e9tails du dernier r\u00e9sultat"};StyleButton(resultDetailsButton);resultDetailsButton.AccessibleName="D\u00e9tails du dernier r\u00e9sultat";resultDetailsButton.Click+=(a,b)=>{if(!String.IsNullOrWhiteSpace(resultDetails))ShowNotice("Dernier r\u00e9sultat",resultDetails,PremiumTheme.Ink,null,resultDiagnostics);};buttons.Add(resultDetailsButton);reportCard.Controls.Add(resultDetailsButton);  reportTitle=TextLabel("Activité récente",18,FontStyle.Bold);reportCard.Controls.Add(reportTitle);
  reportSubtitle=TextLabel("Derni\u00e8re synchronisation",9,FontStyle.Bold,true);reportCard.Controls.Add(reportSubtitle); upcomingHeading=TextLabel("Prochaines occupations",9,FontStyle.Bold,true);reportCard.Controls.Add(upcomingHeading);scheduleHeading=TextLabel("Planification automatique",9,FontStyle.Bold,true);reportCard.Controls.Add(scheduleHeading);detailHeading=TextLabel("R\u00e9sum\u00e9",9,FontStyle.Bold,true);reportCard.Controls.Add(detailHeading);
  lastRun.Text="Pas encore de synchronisation";lastRun.Font=Ui(14,FontStyle.Bold);lastRun.ForeColor=UiInk;FlowText(lastRun);reportCard.Controls.Add(lastRun);
  upcoming.Text="En attente du premier planning.";upcoming.Font=Ui(10);upcoming.ForeColor=UiMuted;FlowText(upcoming);reportCard.Controls.Add(upcoming);
  lastCheck.Text="07:00 chaque jour\nConnexion à vérifier.";lastCheck.Font=Ui(9);lastCheck.ForeColor=UiMuted;FlowText(lastCheck);reportCard.Controls.Add(lastCheck);
  status.Font=Ui(10);status.AutoSize=false;status.ForeColor=UiInk;status.AutoEllipsis=false;status.Text="Connectez les services nécessaires pour commencer.";reportCard.Controls.Add(status);status.AccessibleName="Résultat de la dernière opération";FlowText(status);status.TextChanged+=(a,b)=>{if(IsHandleCreated)LayoutDashboard();};
  buildInfo.Text=BuildLabel();buildInfo.ForeColor=UiMuted;buildInfo.Font=Ui(9);FlowText(buildInfo);Controls.Add(buildInfo);
  calendarPreview.BackColor=UiSurface;calendarPreview.Visible=false;Controls.Add(calendarPreview);
  busyPanel.BackColor=PremiumTheme.Background(PremiumTheme.Soft);busyPanel.Visible=false;busyPanel.AccessibleName="Progression";
  busySpinner.Font=Ui(24);busySpinner.ForeColor=Accent;busySpinner.TextAlign=ContentAlignment.MiddleCenter;
  busyText.Font=Ui(15,FontStyle.Bold);busyText.ForeColor=UiInk;FlowText(busyText);
  syncProgress.Minimum=0;syncProgress.Maximum=100;syncProgress.Style=ProgressBarStyle.Continuous;syncProgress.AccessibleName="Progression de la synchronisation";
  progressDetail.Font=Ui(11);progressDetail.ForeColor=UiInk;FlowText(progressDetail);
  progressCounters.Font=Ui(10);progressCounters.ForeColor=UiMuted;FlowText(progressCounters);
  progressDuration.Font=Ui(10);progressDuration.ForeColor=UiMuted;FlowText(progressDuration);
  busyPanel.Controls.AddRange(new Control[]{busySpinner,busyText,syncProgress,progressDetail,progressCounters,progressDuration});Controls.Add(busyPanel);busyPanel.BringToFront();
  Resize+=(s,e)=>LayoutDashboard();DpiChanged+=(a,b)=>{if(!SyntheticDpi){layoutScale=b.DeviceDpiNew/96f;LayoutDashboard();}};
    KeyPreview=true;KeyDown+=(s,e)=>{if(planningScreenActive){if(e.KeyCode==Keys.Escape){e.SuppressKeyPress=true;BackToDashboard();}return;}if(e.Control&&e.KeyCode==Keys.Oemcomma&&!busy){e.SuppressKeyPress=true;ShowSettings(false);}else if(e.Control&&e.KeyCode==Keys.S&&!busy&&syncButton.Enabled){e.SuppressKeyPress=true;Call("synchronize");}else if(e.Control&&e.KeyCode==Keys.H&&!busy){e.SuppressKeyPress=true;ShowHistory();}else if(e.Control&&e.KeyCode==Keys.R&&!busy){e.SuppressKeyPress=true;Call("status");}};
  header.TabIndex=0;settingsButton.TabIndex=0;heroCard.TabIndex=1;syncButton.TabIndex=0;homeModePanel.TabIndex=2;agattCard.TabIndex=3;googleCard.TabIndex=4;dendreoCard.TabIndex=5;reposCard.TabIndex=6;reposCheck.TabIndex=0;reportCard.TabIndex=7;historyButton.TabIndex=0;help.SetToolTip(syncButton,"Synchroniser (Ctrl+S)");help.SetToolTip(historyButton,"Historique (Ctrl+H)");
  LayoutDashboard();busyTimer.Interval=160;busyTimer.Tick+=(s,e)=>{if(!syncProgressMode&&busy)progressDuration.Text="Temps écoulé : "+(DateTime.Now-syncStartedAt).TotalSeconds.ToString("0")+" s";};
   progressTimer.Interval=100;progressTimer.Tick+=(s,e)=>PollProgress();
   deferredStatusTimer.Interval=5000;deferredStatusTimer.Tick+=(s,e)=>{if(IsDisposed||Disposing){deferredStatusTimer.Stop();return;}if(busy||!Enabled)return;deferredStatusTimer.Stop();if(deferredStatusPending){if(deferredStatusAttempts++<24)Call("status");}else if(agattRetryAttempts++<2)Call("status");};
  // Vérification native au démarrage (aucune action en aperçu).
  Shown+=(s,e)=>{WindowState=FormWindowState.Normal;Show();Activate();BringToFront();if(!previewOnly)InitializeDashboard(skipUpdate);};
  FormClosing+=(s,e)=>{if(e.CloseReason==CloseReason.UserClosing&&updateProgressMode){e.Cancel=true;return;}if(e.CloseReason==CloseReason.UserClosing&&busy&&syncProgressMode){e.Cancel=true;syncCloseAttempted=true;progressDuration.Text="Attendez la fin de la synchronisation pour fermer.";RefreshBusyLayout();return;}busy=false;busyTimer.Stop();progressTimer.Stop();deferredStatusTimer.Stop();deferredStatusTimer.Dispose();try{if(activeRequest!=null&&!activeRequest.HasExited)activeRequest.Kill();}catch{}};
 }
 [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd,int attr,ref int value,int size);
 static int ColorRef(Color c){return c.R|(c.G<<8)|(c.B<<16);}
 protected override void OnHandleCreated(EventArgs e){base.OnHandleCreated(e);if(SystemInformation.HighContrast)return;try{int color=ColorRef(PremiumTheme.Surface),text=ColorRef(PremiumTheme.Ink),border=ColorRef(PremiumTheme.Line);DwmSetWindowAttribute(Handle,35,ref color,4);DwmSetWindowAttribute(Handle,36,ref text,4);DwmSetWindowAttribute(Handle,34,ref border,4);}catch{}}
 void UpdateConnectionAction(Label badge,bool connected,string caption=null,string description=null){
  foreach(Button b in buttons)if(Object.ReferenceEquals(b.Tag,badge)){
   b.Visible=!connected&&!planningScreenActive;b.Text=caption??(connected?"Se connecter":(badge.Text.IndexOf("expirée",StringComparison.OrdinalIgnoreCase)>=0||badge.Text.IndexOf("reconnecter",StringComparison.OrdinalIgnoreCase)>=0||badge.Text.IndexOf("différent",StringComparison.OrdinalIgnoreCase)>=0)?"Reconnecter":"Se connecter");b.AccessibleDescription=description??(connected?"Connexion déjà vérifiée":"Ouvrir la connexion au service");b.AccessibleName=caption??(b.Text+" "+(badge==agattBadge?"AGATT":badge==googleBadge?"Google Agenda":"Dendreo"));break;
  }
 }
 public void ApplyDemo(string mode){
  ApplyDeployment(new Dictionary<string,object>{{"syncMode",mode},{"agattUrl",agattUrl},{"dendreoBaseUrl",dendreoBaseUrl},{"compatible",true}});
  modeCaption.Text="Aperçu · données fictives";
  summary.Text="Une connexion reste à vérifier";
  googleBadge.Text="Connecté";googleBadge.ForeColor=PremiumTheme.Success;
  agattBadge.Text="Connecté";agattBadge.ForeColor=PremiumTheme.Success;
  dendreoBadge.Text="Connexion à vérifier";dendreoBadge.ForeColor=UiMuted;
  SetConnectionState(googleBadge,ConnectionVisualState.Verified);SetConnectionState(agattBadge,ConnectionVisualState.Verified);SetConnectionState(dendreoBadge,ConnectionVisualState.Pending);UpdateConnectionSummary();UpdateConnectionAction(googleBadge,true);UpdateConnectionAction(agattBadge,true);UpdateConnectionAction(dendreoBadge,false);
  lastRun.Text="Dernière synchronisation : réussie · 07:00";lastRun.ForeColor=PremiumTheme.Success;
  upcoming.Text="Prochaines gardes : 12/01 à 08:00 · 16/01 à 08:00";
  lastCheck.Text="Prochaine ex\u00e9cution : "+ScheduleSummary();
  status.Text="18 gardes analysées · 1 ajout · 1 retrait";
  LayoutDashboard();
 }
 public void PreviewDesign(string scenario){
  ApplyDemo(scenario=="google-only"?"google-only":scenario=="dendreo-only"?"dendreo-only":"google-dendreo");
  var ok=new Dictionary<string,object>{{"connected",true},{"configured",true}};
  var expired=new Dictionary<string,object>{{"connected",false},{"reconnect",true}};
  var off=new Dictionary<string,object>{{"connected",false}};
  var history=new ArrayList();
  var data=new Dictionary<string,object>{{"ok",true},{"googleStatus",ok},{"agattStatus",ok},{"dendreoStatus",ok},{"history",history},{"dashboard",new Dictionary<string,object>{{"upcoming",new ArrayList()}}}};
  var last=new Dictionary<string,object>{{"time",DateTime.Now.AddHours(-2).ToString("o")},{"ok",true},{"status","success"},{"message","18 gardes analysées · 1 ajout · 1 retrait."}};
  if(scenario=="partial"){data["dendreoStatus"]=expired;last["ok"]=false;last["status"]="partial";last["message"]="Google Agenda : synchronisé (1 ajout, 1 retrait).\nDendreo : session expirée. Reconnectez Dendreo puis relancez. Les événements existants sont conservés.";}
  else if(scenario=="error"){data["agattStatus"]=expired;last["ok"]=false;last["status"]="error";last["message"]="AGATT : connexion expirée.\nAucun agenda n’a été modifié. Reconnectez AGATT puis relancez.";}
  else if(scenario=="empty"){data["agattStatus"]=off;data["googleStatus"]=off;data["dendreoStatus"]=off;last=null;}
  else if(scenario=="disabled"){profileCompatible=false;agattCard.Enabled=false;googleCard.Enabled=false;dendreoCard.Enabled=false;syncButton.Enabled=false;last=null;}
  if(scenario=="conflict"){
   last["ok"]=false;last["status"]="partial";last["message"]="Conflit de planning fictif";
   last["services"]=new Dictionary<string,object>{{"agatt",new Dictionary<string,object>{{"status","ok"}}},{"google",new Dictionary<string,object>{{"status","ok"}}},{"dendreo",new Dictionary<string,object>{{"status","partial"},{"stage","Conflits Dendreo"},{"message","Conflit fictif"}}},{"mail",new Dictionary<string,object>{{"status","ok"}}}};
   last["summary"]=new Dictionary<string,object>{{"guardsAnalyzed",20},{"googleAdded",0},{"googleUpdated",0},{"googleRemoved",0},{"added",0},{"removed",0}};
   last["changes"]=new ArrayList{new Dictionary<string,object>{{"service","Dendreo"},{"operation","conflict"},{"date","2027-01-16"}}};
  }else if(scenario=="source-blocked"){
   data["agattStatus"]=new Dictionary<string,object>{{"connected",false},{"reconnect",true},{"reason","session_expired"}};last["ok"]=false;last["status"]="error";
   last["services"]=new Dictionary<string,object>{{"agatt",new Dictionary<string,object>{{"status","error"},{"message","AGATT : planning non connecte. Reconnectez AGATT."}}},{"google",new Dictionary<string,object>{{"status","blocked"}}},{"dendreo",new Dictionary<string,object>{{"status","blocked"}}},{"mail",new Dictionary<string,object>{{"status","ok"}}}};
   data["dashboard"]=new Dictionary<string,object>{{"time",DateTime.Now.AddHours(-4).ToString("o")},{"upcoming",new ArrayList{new Dictionary<string,object>{{"date",DateTime.Today.AddDays(1).ToString("yyyy-MM-dd")},{"code","Garde"},{"start","08:00"}}}}};
  }
  if(last!=null){data["lastRun"]=last;history.Add(last);if(scenario=="partial"){last["services"]=new Dictionary<string,object>{{"google",new Dictionary<string,object>{{"status","ok"},{"message","1 ajout, 1 retrait"}}},{"dendreo",new Dictionary<string,object>{{"status","error"},{"message","Session expirée"},{"action","Reconnectez Dendreo puis relancez."}}}};last["changes"]=new ArrayList{new Dictionary<string,object>{{"service","Google Agenda"},{"operation","added"},{"date","2027-01-12"}},new Dictionary<string,object>{{"service","Google Agenda"},{"operation","removed"},{"date","2027-01-16"}}};}}
  if(scenario=="source-blocked")history.Add(new Dictionary<string,object>{{"time",DateTime.Now.AddHours(-4).ToString("o")},{"ok",true},{"status","success"},{"message","Planning pr\u00e9c\u00e9dent v\u00e9rifi\u00e9"}});
  ApplyStatus(data);if(scenario!="empty"&&scenario!="disabled"&&scenario!="source-blocked")upcoming.Text="12/01 · Garde 24 h, 08:00\n16/01 · Stage, 09:00";
  if(scenario=="update"){SetBusy(true,"Mise \u00e0 jour",true,true);ApplyUpdateProgress(new Dictionary<string,object>{{"stage","Contr\u00f4le du d\u00e9marrage avant remplacement"},{"version","1.0.73"},{"percent",77}});progressTimer.Stop();busyTimer.Stop();}
  if(scenario=="busy"){SetBusy(true,"Synchronisation en cours",true);syncProgress.Value=62;progressDetail.Text="Contrôle des événements Google Agenda";progressCounters.Text="62 % · 18 gardes analysées";progressDuration.Text="Temps écoulé : 14 s";progressTimer.Stop();busyTimer.Stop();RefreshBusyLayout();}
  modeCaption.Text="Aperçu · données fictives";LayoutDashboard();if(scenario=="calendar"){DateTime start=DateTime.Today;var rows=new ArrayList();rows.Add(new Dictionary<string,object>{{"dates",new string[]{start.AddDays(1).ToString("yyyy-MM-dd")}},{"text","Formation PSC · Salle 2"},{"startTime","09:00"},{"endTime","16:30"},{"indispo",false}});rows.Add(new Dictionary<string,object>{{"dates",new string[]{start.AddDays(1).ToString("yyyy-MM-dd"),start.AddDays(5).ToString("yyyy-MM-dd")}},{"text","[SDIS-BOT] Garde SDIS"},{"startTime","08:00"},{"endTime","08:00"},{"indispo",true}});rows.Add(new Dictionary<string,object>{{"dates",new string[]{start.AddDays(10).ToString("yyyy-MM-dd")}},{"text","Formation SST · Réunion pédagogique"},{"startTime","08:30"},{"endTime","17:00"},{"indispo",false}});ShowDendreoCalendarScreen(new Dictionary<string,object>{{"ok",true},{"from",start.ToString("yyyy-MM-dd")},{"to",start.AddDays(27).ToString("yyyy-MM-dd")},{"events",rows},{"conflictDates",new string[]{start.AddDays(1).ToString("yyyy-MM-dd")}}});}
 } string BuildLabel(){
  string version="1.0.0",stamp="";
  try{
   string file=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app-version.json");
   Dictionary<string,object> data=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file,Encoding.UTF8));
   if(data!=null&&data.ContainsKey("version"))version=Convert.ToString(data["version"]);
   if(data!=null&&data.ContainsKey("build"))stamp=Convert.ToString(data["build"]);
  }catch{}
  DateTimeOffset parsed;
  string formatted=DateTimeOffset.TryParse(stamp,out parsed)?parsed.ToLocalTime().ToString("dd/MM/yyyy HH:mm"):"inconnue";
  return "Version "+version+" · "+formatted;
 }
 void AddService(string name,Label badge,string caption,string action,string mark,Color accent,int y){
  Panel card=new RoundedPanel{BackColor=UiSurface,AccessibleName=name};Controls.Add(card);
  if(action=="google")googleCard=card;else if(action=="open-agatt")agattCard=card;else if(action=="open-dendreo")dendreoCard=card;
  var icon=new ServiceTile(mark,accent){Name="serviceIcon"};card.Controls.Add(icon);
  var nameLabel=TextLabel(name,12,FontStyle.Bold);nameLabel.Name="serviceName";card.Controls.Add(nameLabel);
  var role=TextLabel(action=="open-agatt"?"Source obligatoire":action=="google"?"Agenda personnel · facultatif":"Agenda formateur · facultatif",8,FontStyle.Regular,true);role.Name="serviceRole";card.Controls.Add(role);
  card.Paint+=(sender,args)=>{if(SystemInformation.HighContrast||!badge.Visible||ConnectionState(badge)==ConnectionVisualState.Verified)return;using(var b=new SolidBrush(badge.ForeColor))args.Graphics.FillEllipse(b,badge.Left-D(12),badge.Top+D(6),D(6),D(6));};
  badge.Text="Non vérifié";badge.Name="serviceBadge";badge.Font=Ui(10);badge.ForeColor=UiMuted;badge.AutoEllipsis=false;badge.TextAlign=ContentAlignment.TopLeft;badge.AccessibleName=name+" : état de connexion";card.Controls.Add(badge);
  Button button=new PillButton{Text="Se connecter",Name="serviceAction",Subtle=true};StyleButton(button);button.AccessibleName="Connecter "+name;button.Tag=badge;button.Click+=(s,e)=>{if(action=="open-agatt"&&button.Text=="Vérifier"){agattRetryAttempts=0;Call("status");}else Call(action);};buttons.Add(button);card.Controls.Add(button);

 }
 void LayoutService(Panel card,int width,int height){
  B(card.Controls["serviceIcon"],15,(height-48)/2,48,48);
  Label badge=(Label)card.Controls["serviceBadge"];bool showAction=ConnectionState(badge)!=ConnectionVisualState.Verified;int buttonWidth=width<380?112:124,buttonLeft=showAction?width-buttonWidth-14:width-12;card.Controls["serviceAction"].Visible=showAction&&!planningScreenActive;
  if(!showAction){
   int badgeLeft=width-55,cy=(height-42)/2;
   B(card.Controls["serviceName"],76,cy,Math.Max(60,badgeLeft-86),24);
   B(card.Controls["serviceRole"],76,cy+24,Math.Max(60,badgeLeft-86),18);
   B(card.Controls["serviceBadge"],badgeLeft,cy,40,40);
  }else{
   B(card.Controls["serviceName"],76,8,Math.Max(72,buttonLeft-86),24);B(card.Controls["serviceRole"],76,32,Math.Max(72,buttonLeft-86),18);
   B(card.Controls["serviceBadge"],88,53,Math.Max(60,buttonLeft-98),height-57);
  }
  bool d=false;
  B(card.Controls["serviceAction"],buttonLeft,d?7:(height-38)/2,buttonWidth,d?34:38);

 }
 int BusyHeight(int width){int inner=width-44;int title=TextHeight(busyText,inner,29),detail=TextHeight(progressDetail,inner,25);bool narrow=inner<570;int counters=String.IsNullOrWhiteSpace(progressCounters.Text)?0:TextHeight(progressCounters,narrow?inner:(inner-16)/2,21),duration=TextHeight(progressDuration,narrow?inner:(inner-16)/2,21);return Math.Max(113,12+title+5+detail+9+10+8+(narrow?counters+duration:Math.Max(counters,duration))+12);}
 void ArrangeBusy(int width){int inner=width-44,y=12;B(busySpinner,0,0,1,1);int h=TextHeight(busyText,inner,29);B(busyText,22,y,inner,h);y+=h+5;h=TextHeight(progressDetail,inner,25);B(progressDetail,22,y,inner,h);y+=h+9;B(syncProgress,22,y,inner,10);y+=18;bool narrow=inner<570;int column=narrow?inner:(inner-16)/2;int c=String.IsNullOrWhiteSpace(progressCounters.Text)?0:TextHeight(progressCounters,column,21),d=TextHeight(progressDuration,column,21);progressCounters.Visible=c>0;B(progressCounters,22,y,column,Math.Max(1,c));B(progressDuration,narrow||c==0?22:22+column+16,narrow?y+c:y,c==0?inner:column,d);}
 void RefreshBusyLayout(){if(!busy||busyPanel.Width<=0)return;int width=L(busyPanel.Width);if(Math.Abs(D(BusyHeight(width))-busyPanel.Height)>1)LayoutDashboard();else ArrangeBusy(width);}
 void LayoutDashboard(){
  if(IsDisposed||Disposing||header==null||syncButton==null||reportCard==null||heroCard==null||layoutInProgress)return;
  layoutInProgress=true;SuspendLayout();
  try{
   int oldScroll=-AutoScrollPosition.Y;AutoScrollPosition=new Point(0,0);
   int w=L(ClientSize.Width),h=L(ClientSize.Height),m=w<700?20:28;
   // Reserve scroll-bar width at smaller heights, preventing horizontal jitter.
   int cw=Math.Max(300,Math.Min(1180,w-m*2-18)); int x=Math.Max(m,(w-cw)/2);bool wide=cw>=700,compact=wide&&h<660;
   B(header,0,0,w,compact?56:62);B(brandLogo,x,compact?10:13,34,34);B(headerTitle,x+46,compact?3:6,Math.Max(160,cw-230),27);B(modeCaption,x+46,compact?29:32,Math.Max(160,cw-230),20);B(settingsButton,x+cw-136,compact?10:13,136,36);
   if(planningScreenActive){foreach(Control control in Controls)if(control!=calendarPreview&&control!=header)control.Visible=false;settingsButton.Visible=false;AutoScroll=false;AutoScrollMinSize=Size.Empty;int calendarTop=compact?64:72;B(calendarPreview,x,calendarTop,cw,Math.Max(330,h-calendarTop-10));return;}
   int heroY=compact?66:74,heroH=busy?BusyHeight(cw):(wide?(compact?104:122):174);
   B(heroCard,x,heroY,cw,heroH);
   int heroTextW=wide?cw-290:cw-48;
   heroEyebrow.Visible=true;B(heroEyebrow,24,compact?5:10,heroTextW,18);B(heroTitle,22,compact?20:28,heroTextW,38);B(heroCaption,24,compact?58:68,heroTextW,21);B(summary,24,compact?79:94,heroTextW,22);
   B(syncButton,wide?cw-266:24,wide?(compact?29:37):124,wide?242:cw-48,44);
   int y=heroY+heroH+(compact?8:12);
   if(!planningScreenActive){heroCard.Visible=!busy;busyPanel.Visible=busy;}
   if(busy){B(busyPanel,x,heroY,cw,heroH);ArrangeBusy(cw);busyPanel.BringToFront();}
   int left=wide?(int)((cw-20)*.50):cw,right=wide?cw-left-20:cw,rx=wide?x+left+20:x;
   B(sectionTitle,x,y,left,28);sectionTitle.Text="Connexions";
   int top=y+(compact?30:34);int modeTextH=TextHeight(homeModeTitle,left-20,20);int modeH=modeTextH+46;B(homeModePanel,x,top,left,modeH);B(homeModeTitle,9,2,left-18,modeTextH);int optionWidth=(left-12)/3;for(int n=0;n<3;n++)B(homeModes[n],6+n*optionWidth,modeTextH+5,optionWidth,35);homeModePanel.Visible=!planningScreenActive;homeModePanel.Enabled=!busy;int cy=top+modeH+5;
   foreach(Panel card in new Panel[]{agattCard,googleCard,dendreoCard}){
    if(card==null)continue;bool active=card==agattCard||(card==googleCard&&syncMode!="dendreo-only")||(card==dendreoCard&&syncMode!="google-only");
    if(active){int bw=left<380?112:124;Label serviceBadge=(Label)card.Controls["serviceBadge"];int badgeW=Math.Max(72,left-(ConnectionState(serviceBadge)==ConnectionVisualState.Verified?0:bw)-100);int ch=ConnectionState(serviceBadge)==ConnectionVisualState.Verified?(compact?66:78):Math.Max(84,57+TextHeight(serviceBadge,Math.Max(60,badgeW-12),23));B(card,x,cy,left,ch);LayoutService(card,left,ch);cy+=ch+(compact?7:10);}
    if(!planningScreenActive)card.Visible=active;
   }
   if(!busy&&syncMode!="google-only"){B(reposCard,x,cy,left,compact?48:56);B(reposCheck,16,compact?4:8,left-32,40);cy+=compact?53:66;}
   if(!planningScreenActive)reposCard.Visible=!busy&&syncMode!="google-only";
   int ry=wide?top:cy+18;
   int inner=right-40,py=12;
   B(reportTitle,20,py,inner,30);py+=compact?30:32;
   B(reportSubtitle,20,py,inner,18);py+=18;
   int lh=TextHeight(lastRun,inner,21);B(lastRun,18,py,inner,lh);py+=lh+(compact?7:10);
   B(upcomingHeading,20,py,inner,18);py+=18;
   int uh=TextHeight(upcoming,inner,22);B(upcoming,18,py,inner,uh);py+=uh+(compact?7:10);
   B(scheduleHeading,20,py,inner,18);py+=18;
   int sh=TextHeight(lastCheck,inner,22);B(lastCheck,18,py,inner,sh);py+=sh+(compact?7:10);
   B(detailHeading,20,py,inner,18);py+=18;
   int dh=TextHeight(status,inner,23);B(status,18,py,inner,dh);py+=dh+7;
   if(historyButton.Parent!=reportCard)reportCard.Controls.Add(historyButton);
   bool hasDetails=!String.IsNullOrWhiteSpace(resultDetails);resultDetailsButton.Visible=hasDetails&&!planningScreenActive;int historyW=hasDetails?(inner-10)/2:inner;B(historyButton,18,py,historyW,36);if(hasDetails)B(resultDetailsButton,18+historyW+10,py,inner-historyW-10,36);py+=compact?40:44;historyButton.BringToFront();resultDetailsButton.BringToFront();
   B(reportCard,rx,ry,right,py);
   int reportBottom=Math.Max(wide?cy+24:cy,ry+py);
   int footerY=wide?cy+1:reportBottom+7,footerW=wide?left:cw,footerH=TextHeight(buildInfo,footerW,34);B(buildInfo,x,footerY,footerW,footerH);
   int contentBottom=Math.Max(reportBottom+(wide?10:34),footerY+footerH+7);AutoScrollMinSize=new Size(0,D(contentBottom));AutoScroll=!planningScreenActive&&D(contentBottom)>ClientSize.Height;
   if(AutoScroll&&oldScroll>0)AutoScrollPosition=new Point(0,Math.Min(oldScroll,Math.Max(0,D(contentBottom)-ClientSize.Height)));
   if(planningScreenActive){int calendarTop=compact?64:72;B(calendarPreview,x,calendarTop,cw,Math.Max(330,h-calendarTop-10));}
  }finally{ResumeLayout(false);layoutInProgress=false;}
 }
 static Dictionary<string,object> ReadDendreoLoginFile(string path){
  byte[] encrypted=null,plain=null;
  try{
   var file=new FileInfo(path);if(!file.Exists||file.Length<1||file.Length>32768)return null;
   // Same DPAPI CurrentUser envelope as SDIS-Collegues-Bridge; never return it via process stdout.
   encrypted=Convert.FromBase64String(File.ReadAllText(file.FullName,Encoding.UTF8));
   plain=ProtectedData.Unprotect(encrypted,null,DataProtectionScope.CurrentUser);
   var saved=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(Encoding.UTF8.GetString(plain));
   string account=Field(saved,"username"),password=Field(saved,"password");
   if(account.Length>254||!Regex.IsMatch(account,@"^[^\s@]+@[^\s@]+$")||password.Length<1||password.Length>2048)return null;
   return saved;
  }catch{return null;}
  finally{if(encrypted!=null)Array.Clear(encrypted,0,encrypted.Length);if(plain!=null)Array.Clear(plain,0,plain.Length);}
 }
 static Dictionary<string,object> SavedDendreoLogin(){
  string root=Path.GetDirectoryName(typeof(MainForm).Assembly.Location).TrimEnd(Path.DirectorySeparatorChar);
  string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
  // A development/preview build must never open the user's real credentials.
  string test=Environment.GetEnvironmentVariable("SDIS_COLLEAGUES_TEST_DIR");
  if(!String.IsNullOrEmpty(test)){
   try{string fixture=Path.GetFullPath(test);if(File.Exists(Path.Combine(root,"DEV_ONLY"))&&fixture.StartsWith(root+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)&&File.Exists(Path.Combine(fixture,"FIXTURE_ONLY")))return ReadDendreoLoginFile(Path.Combine(fixture,"secrets","dendreo-login.dpapi"));}catch{}
   return null;
  }
  if(File.Exists(Path.Combine(root,"DEV_ONLY"))||!String.Equals(root,Path.Combine(local,"Assistant Planning"),StringComparison.OrdinalIgnoreCase))return null;
  return ReadDendreoLoginFile(Path.Combine(local,"SDIS-Bot-Collegues","secrets","dendreo-login.dpapi"));
 }
 async void ConfigureDendreo(string previewPath=null,IWin32Window owner=null){
  if(busy)return;var saved=previewPath==null?SavedDendreoLogin():new Dictionary<string,object>{{"username","formateur@example.test"},{"password","Exemple-fictif-2027"}};
  using(var form=new Form{Text="Identifiants Dendreo",ClientSize=new Size(D(510),D(364)),StartPosition=FormStartPosition.CenterParent,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,ShowInTaskbar=false,Font=Ui(10),BackColor=UiCanvas,AutoScaleMode=AutoScaleMode.None,Icon=Icon}){
   var title=TextLabel("Connexion à Dendreo",19,FontStyle.Bold);var info=TextLabel("Identifiants conservés chiffrés sur ce compte Windows.",10,FontStyle.Regular,true);
   var panel=new RoundedPanel{BackColor=UiSurface};var ul=TextLabel("Adresse e-mail de votre extranet formateur",10,FontStyle.Bold);var pl=TextLabel("Mot de passe",10,FontStyle.Bold);
   var user=new TextBox{Font=Ui(11),BorderStyle=BorderStyle.None,BackColor=UiCanvas,ForeColor=UiInk,AccessibleName="Adresse e-mail Dendreo"};
   var pass=new TextBox{Font=Ui(11),BorderStyle=BorderStyle.None,BackColor=UiCanvas,ForeColor=UiInk,UseSystemPasswordChar=true,MaxLength=2048,AccessibleName="Mot de passe Dendreo"};
   var showPassword=new CheckBox{Text="Afficher le mot de passe",AutoSize=false,Font=Ui(10),ForeColor=UiInk,BackColor=UiSurface,AccessibleName="Afficher le mot de passe Dendreo",Checked=false};var save=new PillButton{Text="Enregistrer"};StyleButton(save,true);
   var cancel=new PillButton{Text="Annuler",DialogResult=DialogResult.Cancel};StyleButton(cancel);
   var validation=TextLabel("Saisissez les deux informations pour continuer.",10,FontStyle.Regular,true);form.Controls.AddRange(new Control[]{title,info,panel,validation,cancel,save});var userBox=new PremiumField{BackColor=UiCanvas};var passBox=new PremiumField{BackColor=UiCanvas};userBox.Controls.Add(user);passBox.Controls.Add(pass);panel.Controls.AddRange(new Control[]{ul,userBox,pl,passBox,showPassword});B(user,9,5,414,21);B(pass,9,5,414,21);
   B(title,22,17,466,32);B(info,22,53,466,26);B(panel,22,88,466,181);B(ul,16,12,434,23);B(userBox,16,39,434,30);B(pl,16,80,434,22);B(passBox,16,106,434,30);B(showPassword,16,142,434,26);
   B(validation,23,274,464,27);B(cancel,248,310,110,38);B(save,370,310,118,38);form.AcceptButton=save;form.CancelButton=cancel;showPassword.CheckedChanged+=(s,e)=>{pass.UseSystemPasswordChar=!showPassword.Checked;};form.Deactivate+=(s,e)=>{showPassword.Checked=false;};
   Action validate=()=>{bool emailValid=Regex.IsMatch(user.Text.Trim(),@"^[^\s@]+@[^\s@]+$");bool complete=emailValid&&pass.Text.Length>0;bool unchanged=complete&&saved!=null&&user.Text.Trim()==Field(saved,"username")&&pass.Text==Field(saved,"password");save.Enabled=complete&&!unchanged;validation.Text=unchanged?"Identifiants d\u00e9j\u00e0 enregistr\u00e9s.":complete?"Informations prêtes à être enregistrées.":user.Text.Length>0&&!emailValid?"Adresse e-mail incorrecte.": "Saisissez les deux informations pour continuer.";validation.ForeColor=PremiumTheme.Text(complete?PremiumTheme.Success:user.Text.Length>0&&!emailValid?PremiumTheme.Error:UiMuted);};user.TextChanged+=(s,e)=>validate();pass.TextChanged+=(s,e)=>validate();validate();save.Click+=(s,e)=>{if(save.Enabled)form.DialogResult=DialogResult.OK;};
   if(previewPath!=null){user.Text="formateur@example.test";pass.Text="Exemple-fictif-2027";form.Show();save.Focus();user.SelectionLength=0;Application.DoEvents();using(Bitmap preview=new Bitmap(form.Width,form.Height)){form.DrawToBitmap(preview,new Rectangle(0,0,form.Width,form.Height));preview.Save(previewPath,System.Drawing.Imaging.ImageFormat.Png);}form.Close();return;}
   if(saved!=null){user.Text=Field(saved,"username");pass.Text=Field(saved,"password");}if(form.ShowDialog(owner??(IWin32Window)this)!=DialogResult.OK){pass.Clear();return;}if(saved!=null&&user.Text.Trim()==Field(saved,"username")&&pass.Text==Field(saved,"password")){pass.Clear();return;}Control ownerControl=owner as Control;Action<string,string,Color> notify=(titleText,bodyText,tone)=>{if(ownerControl!=null&&!ownerControl.IsDisposed)ownerControl.Enabled=true;using(Form notice=BuildNoticeDialog(titleText,bodyText,tone,null,Screen.FromControl(this).WorkingArea.Size))notice.ShowDialog(owner??(IWin32Window)this);};if(ownerControl!=null)ownerControl.Enabled=false;
   try{
    string account=user.Text.Trim(),password=pass.Text;SetBusy(true,"Enregistrement sécurisé",false);var response=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","save-dendreo-login"},{"username",account},{"password",password}}));
    notify(Flag(response,"ok")?"Identifiants enregistrés":"Enregistrement impossible",Flag(response,"ok")?"Vos identifiants sont conservés chiffrés sur ce compte Windows.":"Les identifiants n'ont pas été enregistrés. Vérifiez vos informations.",Flag(response,"ok")?PremiumTheme.Success:PremiumTheme.Error);
   }catch{notify("Enregistrement impossible","Les identifiants n'ont pas été enregistrés. Réessayez.",PremiumTheme.Error);}
   finally{if(ownerControl!=null&&!ownerControl.IsDisposed)ownerControl.Enabled=true;pass.Clear();SetBusy(false,"",false);}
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
  if(Field(request,"action")=="startup"||Field(request,"action")=="update-install"){request["interactiveUpdate"]=true;using(var ui=Process.GetCurrentProcess()){info.EnvironmentVariables["SDIS_ASSISTANT_UI_PID"]=ui.Id.ToString();info.EnvironmentVariables["SDIS_ASSISTANT_UI_START_TICKS"]=ui.StartTime.ToUniversalTime().Ticks.ToString();}}
  using(Process process=Process.Start(info)){
   activeRequest=process;
   try{
   Task<string> output=process.StandardOutput.ReadToEndAsync();
   Task<string> errors=process.StandardError.ReadToEndAsync();
   using(StreamWriter input=new StreamWriter(process.StandardInput.BaseStream,new UTF8Encoding(false))){
    input.Write(json.Serialize(request));
   }
   int timeout=Field(request,"action")=="open-agatt"||Field(request,"action")=="open-dendreo"?300000:1800000;if(!process.WaitForExit(timeout)){process.Kill();throw new Exception("Délai dépassé.");}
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
 enum ConnectionVisualState { Pending, Verified, Attention, Error }
 readonly Dictionary<Label,ConnectionVisualState> connectionStates=new Dictionary<Label,ConnectionVisualState>(); readonly Dictionary<Label,DateTime> lastVerifiedAt=new Dictionary<Label,DateTime>(); bool FreshConnection(Label label){DateTime at;return ConnectionState(label)==ConnectionVisualState.Verified&&lastVerifiedAt.TryGetValue(label,out at)&&DateTime.UtcNow-at<=TimeSpan.FromMinutes(5); }
 ConnectionVisualState ConnectionState(Label label){ConnectionVisualState value;return connectionStates.TryGetValue(label,out value)?value:ConnectionVisualState.Pending;}
 void SetConnectionState(Label label,ConnectionVisualState state){connectionStates[label]=state;if(state==ConnectionVisualState.Verified)lastVerifiedAt[label]=DateTime.UtcNow;else lastVerifiedAt.Remove(label);var badge=label as ConnectionBadge;if(badge!=null){badge.VerifiedIcon=state==ConnectionVisualState.Verified;help.SetToolTip(badge,badge.VerifiedIcon?"Connect\u00e9 et v\u00e9rifi\u00e9":label.Text);}if(label.Parent!=null)label.Parent.Invalidate();}
 bool RequiredConnectionsVerified(){return ConnectionState(agattBadge)==ConnectionVisualState.Verified&&(syncMode=="dendreo-only"||ConnectionState(googleBadge)==ConnectionVisualState.Verified)&&(syncMode=="google-only"||ConnectionState(dendreoBadge)==ConnectionVisualState.Verified);}
 void UpdateConnectionSummary(){
  Label[] required=syncMode=="google-only"?new[]{agattBadge,googleBadge}:syncMode=="dendreo-only"?new[]{agattBadge,dendreoBadge}:new[]{agattBadge,googleBadge,dendreoBadge};
  int connected=0;bool error=false;
  foreach(Label badge in required){ConnectionVisualState state=ConnectionState(badge);if(state==ConnectionVisualState.Verified)connected++;else if(state==ConnectionVisualState.Error)error=true;}
  if(!profileCompatible){summary.Text="Adresse à valider avant connexion";summary.ForeColor=PremiumTheme.Text(PremiumTheme.HeroError);}
  else if(connected==required.Length){summary.Text="Connexions nécessaires vérifiées";summary.ForeColor=PremiumTheme.Text(PremiumTheme.HeroGreen);}
  else if(ConnectionState(agattBadge)!=ConnectionVisualState.Verified){summary.Text="AGATT à vérifier : source indispensable";summary.ForeColor=PremiumTheme.Text(error?PremiumTheme.HeroError:PremiumTheme.HeroAmber);}
  else if(syncMode=="google-dendreo"&&ConnectionState(googleBadge)==ConnectionVisualState.Verified){summary.Text="Google Agenda prêt · Dendreo à vérifier";summary.ForeColor=PremiumTheme.Text(PremiumTheme.HeroAmber);}
  else if(syncMode=="google-dendreo"&&ConnectionState(dendreoBadge)==ConnectionVisualState.Verified){summary.Text="Dendreo prêt · Google Agenda à vérifier";summary.ForeColor=PremiumTheme.Text(PremiumTheme.HeroAmber);}
  else{summary.Text=syncMode=="google-dendreo"?"Connectez au moins un agenda":syncMode=="google-only"?"Google Agenda à vérifier":"Dendreo à vérifier";summary.ForeColor=PremiumTheme.Text(PremiumTheme.HeroAmber);}
  summary.AccessibleDescription=summary.Text;
  if(syncButton!=null&&!busy){bool partial=syncMode=="google-dendreo"&&ConnectionState(agattBadge)==ConnectionVisualState.Verified&&((ConnectionState(googleBadge)==ConnectionVisualState.Verified)!=(ConnectionState(dendreoBadge)==ConnectionVisualState.Verified));syncButton.Text=partial?"Synchroniser":"Synchroniser maintenant";syncButton.AccessibleDescription=partial?"Synchronise le service prêt, puis signale le service à vérifier.":"Synchronise les services sélectionnés";help.SetToolTip(syncButton,partial?"Le service disponible sera synchronisé. L’autre restera à vérifier.":"Synchroniser (Ctrl+S)");}
 }
 Label ConnectionLabel(string action){return action=="open-agatt"?agattBadge:action=="google"?googleBadge:dendreoBadge;}
 void MarkConnectionVerified(string action){Label label=ConnectionLabel(action);if(label==agattBadge){agattRetryAttempts=0;if(!deferredStatusPending)deferredStatusTimer.Stop();}label.Text="Connecté et vérifié";label.ForeColor=PremiumTheme.Text(PremiumTheme.Success);label.AccessibleDescription=label.Text;SetConnectionState(label,ConnectionVisualState.Verified);UpdateConnectionAction(label,true);UpdateConnectionSummary();}
 void MarkConnectionUnverified(string action,Dictionary<string,object> response){Label label=ConnectionLabel(action);var state=Child(response,"status");if(state!=null){Badge(label,action,state);}else{label.Text="Connexion à vérifier";label.ForeColor=PremiumTheme.Text(UiMuted);label.AccessibleDescription=label.Text;SetConnectionState(label,ConnectionVisualState.Pending);UpdateConnectionAction(label,false);}UpdateConnectionSummary();}
 Dictionary<string,object> LoginWindowBounds(){Rectangle parent=Bounds,work=Screen.FromControl(this).WorkingArea;return new Dictionary<string,object>{{"x",parent.X},{"y",parent.Y},{"width",parent.Width},{"height",parent.Height},{"scale",DeviceDpi/96.0},{"work",new Dictionary<string,object>{{"x",work.X},{"y",work.Y},{"width",work.Width},{"height",work.Height}}}};}
 void ReportClientException(string action,string message){
  // Deliberately local UI only. Never pass exception text or other private data to a child process.
 }

  async void OpenHistoryCalendar(){
  if(busy||syncMode=="google-only"||IsDisposed||Disposing)return;actionEpoch++;SetBusy(true,"Ouverture du calendrier",false);
  try{
   var result=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","dendreo-calendar"},{"allowOpen",true}}));
   if(IsDisposed||Disposing)return;
   if(Flag(result,"ok"))ShowDendreoCalendarScreen(result);
   else ShowNotice("Calendrier indisponible","La lecture de Dendreo n’a pas abouti. Vérifiez la connexion puis réessayez. Aucune synchronisation n’a été lancée.",PremiumTheme.Warning);
  }catch{if(!IsDisposed&&!Disposing)ShowNotice("Calendrier indisponible","La lecture de Dendreo n’a pas abouti. Réessayez.",PremiumTheme.Warning);}
  finally{if(!IsDisposed&&!Disposing)SetBusy(false,"",false);}
 }
 async void InitializeDashboard(bool skipUpdate){
  if(busy||IsDisposed||Disposing)return;actionEpoch++;
  foreach(Label badge in new[]{agattBadge,googleBadge,dendreoBadge})badge.Text="Vérification…";SetBusy(true,"Chargement de votre activité",false);
  try{
   var local=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","activity"}}));
   if(IsDisposed||Disposing)return;
   if(Flag(local,"ok")){ApplyActivity(local,true);lastCheck.Text=ScheduleSummary()+"\nVérification des connexions en cours.";}
   else lastRun.Text="Activité locale indisponible.";
  }catch{if(!IsDisposed&&!Disposing)lastRun.Text="Activité locale indisponible.";}
  finally{if(!IsDisposed&&!Disposing)SetBusy(false,"",false);}
  if(IsDisposed||Disposing)return;
  // Do not discard the only initial refresh when the first user action increments actionEpoch.
  // Keep the controls busy until the startup check and current-session verification are finished.
  if(skipUpdate)Call("status");else Call("startup");
 }
 async Task RestoreActivityNow(){
  try{
   var local=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","activity"}}));
   if(!IsDisposed&&!Disposing&&Flag(local,"ok"))ApplyActivity(local,true);
  }catch{/* Preserve the last visible activity when the local read is temporarily unavailable. */}
 }
 async Task VerifyConnectionsNow(){
  if(IsDisposed||Disposing)return;
  SetBusy(true,"Vérification des connexions.",false);
  try{
   var verified=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","status"}}));
   if(IsDisposed||Disposing)return;
   if(Flag(verified,"ok"))ApplyStatus(verified);
   else lastCheck.Text=ScheduleSummary()+"\nVérification des connexions indisponible.";
  }catch{if(!IsDisposed&&!Disposing)lastCheck.Text=ScheduleSummary()+"\nVérification des connexions indisponible.";}
 }
 async void Call(string action){
  if(busy)return;if(action=="synchronize")CancelPendingStatusChecks();actionEpoch++;SetBusy(true,action=="startup"||action=="update-check"?"Recherche de mise \u00e0 jour...":BusyMessage(action),action=="synchronize",action=="startup"||action=="update-check"||action=="update-install");
  status.ForeColor=UiInk;
  status.Text=action=="startup"?"Recherche de mise à jour.":(action=="google"?"Ouverture de Google... Terminez la connexion dans votre navigateur.":(action=="synchronize"?"Synchronisation en cours...":"Vérification en cours."));
  try{
   var request=new Dictionary<string,object>{{"action",action}};
   if(action=="google"||action=="open-agatt"||action=="open-dendreo")request["windowBounds"]=LoginWindowBounds();
   var response=await Task.Run(()=>Request(request));if(IsDisposed||Disposing)return;
   if(action=="synchronize"){
    await RestoreActivityNow();if(IsDisposed||Disposing)return;
    var notice=BuildSyncNotice(response);string detail=FormatSyncResult(response);
    SetBusy(false,"",false);SetDashboardResult(response,notice.Item2+"\n\n"+detail);
    UpdateResultConnections(response);ShowSyncResultScreen(response);return;
   }
   if(!Flag(response,"ok")){
    if(action=="simulate"){
     var current=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","status"}}));
     if(Flag(current,"ok"))ApplyStatus(current);
    }
    if(action=="google"||action=="open-agatt"||action=="open-dendreo")MarkConnectionUnverified(action,response);
    ShowError(Field(response,"message"));return;
   }
   if(action=="startup"){
    if(Flag(response,"updated")){status.Text="Mise a jour d'Assistant Planning...";Application.Exit();return;}
    await VerifyConnectionsNow();if(IsDisposed||Disposing)return;
    if(Flag(response,"warning")){string detail=Field(response,"message");ShowError(String.IsNullOrWhiteSpace(detail)?"Mise à jour impossible. Consultez le journal.":detail);}
   }else if(action=="status")ApplyStatus(response);
   else if(action=="update-check"){
    if(Flag(response,"available")){status.Text="Nouvelle version détectée : préparation de la mise à jour...";var installed=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","update-install"}}));if(Flag(installed,"ok")){status.Text="Mise à jour en cours. La fenêtre de suivi prend le relais.";Application.Exit();}else ShowError(Convert.ToString(installed["message"]));}
    else status.Text=Convert.ToString(response["message"]);
   }
   else if(action=="google"||action=="simulate"||action=="open-agatt"||action=="open-dendreo"){
    if(action=="google"||action=="open-agatt"||action=="open-dendreo"){MarkConnectionVerified(action);status.Text=Field(response,"message");status.ForeColor=PremiumTheme.Text(PremiumTheme.Success);if(RequiredConnectionsVerified())lastCheck.Text=ScheduleSummary()+"\nConnexions vérifiées le "+DateTime.Now.ToString("dd/MM à HH:mm");SetBusy(false,"",false);return;}
    {
     var refreshed=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","status"}}));
     if(Flag(refreshed,"ok"))ApplyStatus(refreshed);
     else ShowError(Field(refreshed,"message"));
     status.Text=Field(response,"message");
    }
   }else status.Text="Terminez la connexion dans votre navigateur.";
  }catch(Exception error){if(IsDisposed||Disposing)return;ReportClientException(action,error.Message);ShowError(action=="google"?"Connexion impossible : vérifiez votre connexion Internet puis réessayez.":((action=="open-agatt"||action=="open-dendreo")?"Connexion impossible : la fenêtre de connexion n'a pas pu être vérifiée. Réessayez.":"La vérification est indisponible. Relancez Assistant Planning puis réessayez."));}
  finally{if(!IsDisposed&&!Disposing)SetBusy(false,"",false);}
 }
void RefreshStatusInBackground(bool preserveVerified=false){int epoch=actionEpoch;var request=new Dictionary<string,object>{{"action","status"}};if(preserveVerified&&profileCompatible){var skip=new List<string>();if(ConnectionState(agattBadge)==ConnectionVisualState.Verified)skip.Add("agatt");if(syncMode!="dendreo-only"&&ConnectionState(googleBadge)==ConnectionVisualState.Verified)skip.Add("google");if(syncMode!="google-only"&&ConnectionState(dendreoBadge)==ConnectionVisualState.Verified)skip.Add("dendreo");if(skip.Count==(syncMode=="google-dendreo"?3:2)){UpdateConnectionSummary();return;}request["skipVerified"]=skip.ToArray();}
   Task.Run(()=>Request(request)).ContinueWith(t=>{
    if(t.Status!=TaskStatus.RanToCompletion||IsDisposed||!IsHandleCreated)return;
    try{BeginInvoke((Action)(()=>{if(epoch==actionEpoch&&Flag(t.Result,"ok"))ApplyStatus(t.Result);}));}catch{}
   },TaskScheduler.Default);
   }
   void SaveRepos(bool value){
   if(busy)return;
   SetBusy(true,"Enregistrement du repos compensatoire...",false);
   status.ForeColor=UiInk;
   status.Text=value?"Activation du repos compensatoire...":"D\u00e9sactivation du repos compensatoire...";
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
 static string ModeLabel(string mode){return mode=="google-only"?"AGATT → Google Agenda":mode=="dendreo-only"?"AGATT → Dendreo":"AGATT → Google Agenda + Dendreo";}
 string ResultMode(Dictionary<string,object> report){string mode=Field(report,"syncMode");if(mode=="google-only"||mode=="dendreo-only"||mode=="google-dendreo")return ModeLabel(mode);var services=Child(report,"services");if(services!=null){bool g=Child(services,"google")!=null&&Field(Child(services,"google"),"status")!="disabled",d=Child(services,"dendreo")!=null&&Field(Child(services,"dendreo"),"status")!="disabled";if(g||d)return ModeLabel(g&&d?"google-dendreo":g?"google-only":"dendreo-only");}return "Mode non renseigné";}
 static bool ResultIncludes(Dictionary<string,object> report,string key){var services=Child(report,"services");if(services!=null&&services.Count>0){string state=Field(Child(services,key),"status");return state!=""&&state!="disabled";}string mode=Field(report,"syncMode");return key=="google"?(mode=="google-only"||mode=="google-dendreo"):(mode=="dendreo-only"||mode=="google-dendreo");}
 static string FriendlyDiagnostic(string message){string result=message??"";string[] old={"Planning verifie","Agenda verifie","journee(s) TMJ ignoree(s)","evenements existants conserves","blocs existants conserves, nettoyage reporte","Verifiez les occupations signalees","les evenements non confirmes ont ete conserves","Mail envoye via Google","Alerte identique deja traitee : mail ignore","Synchronisation terminee","Connexion expiree","authentification expiree"};string[] clean={"Planning vérifié","Agenda vérifié","journée(s) TMJ ignorée(s)","événements existants conservés","blocs existants conservés, nettoyage reporté","Vérifiez les occupations signalées","les événements non confirmés ont été conservés","Mail envoyé via Google","Alerte identique déjà traitée : mail non renvoyé","Synchronisation terminée","Connexion expirée","authentification expirée"};for(int i=0;i<old.Length;i++)result=result.Replace(old[i],clean[i]);return Regex.Replace(result,@"(\d+) journée\(s\) TMJ ignorée\(s\)",m=>m.Groups[1].Value+(m.Groups[1].Value=="1"?" journée TMJ ignorée":" journées TMJ ignorées"));}
 static string Quantity(string value,string singular,string plural){int count;return value+" "+(Int32.TryParse(value,out count)&&count<=1?singular:plural);}
 static string FriendlyDate(string value){DateTime d;return DateTime.TryParseExact(value,"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out d)?d.ToString("dd/MM/yyyy"):value;}
 static string FriendlyMonth(string value){DateTime d;return DateTime.TryParseExact(value,"yyyy-MM",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out d)?d.ToString("MMMM yyyy",System.Globalization.CultureInfo.GetCultureInfo("fr-FR")):value;}
 static bool HasReview(Dictionary<string,object> report){if(report==null)return false;if(report.ContainsKey("changes")){var rows=report["changes"] as IEnumerable;if(rows!=null)foreach(var row in rows)if(Field(row as Dictionary<string,object>,"operation")=="review")return true;}if(report.ContainsKey("results")){var rows=report["results"] as IEnumerable;if(rows!=null)foreach(var row in rows)if(HasReview(row as Dictionary<string,object>))return true;}return false;}
 static bool OnlyConflict(Dictionary<string,object> response){
  if(Field(response,"status")!="partial")return false;var services=Child(response,"services");if(services==null||Field(Child(services,"agatt"),"status")!="ok"||Field(Child(services,"dendreo"),"status")!="partial"||Field(Child(services,"dendreo"),"stage")!="Conflits Dendreo"||DendreoConflictDates(response).Length==0||HasReview(response))return false;
  foreach(var pair in services){if(pair.Key=="dendreo")continue;string state=Field(pair.Value as Dictionary<string,object>,"status");if(state!="ok"&&state!="disabled"&&state!="skipped")return false;}return true;
 }
 static string ResultShort(Dictionary<string,object> response){return Flag(response,"ok")?"Réussie":OnlyConflict(response)?"Avec conflit":Field(response,"status")=="partial"?"Partielle":"Interrompue";}
 static bool ValidResultCalendar(Dictionary<string,object> calendar){DateTime first,last;return Flag(calendar,"ok")&&DateTime.TryParseExact(Field(calendar,"from"),"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out first)&&DateTime.TryParseExact(Field(calendar,"to"),"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out last)&&(last-first).Days==27&&calendar.ContainsKey("events")&&calendar["events"] is IEnumerable&&!(calendar["events"] is string);}
 void CancelPendingStatusChecks(){deferredStatusTimer.Stop();deferredStatusPending=false;deferredStatusAttempts=0;agattRetryAttempts=0;}
 void UpdateResultConnections(Dictionary<string,object> report){
  CancelPendingStatusChecks();var services=Child(report,"services");if(services==null){lastCheck.Text=ScheduleSummary()+"\nConnexions non v\u00e9rifi\u00e9es lors de cette synchronisation.";return;}
  foreach(string key in new[]{"agatt","google","dendreo"}){var service=Child(services,key);string state=Field(service,"status"),action=key=="agatt"?"open-agatt":key=="google"?"google":"open-dendreo";if(state=="disabled"||state=="")continue;
   if(state=="blocked"){Badge(ConnectionLabel(action),key,new Dictionary<string,object>{{"connected",false},{"temporary",true},{"reason","not_checked"}});continue;}
   if(state=="ok"||(key=="dendreo"&&Field(service,"stage")=="Conflits Dendreo"&&ValidResultCalendar(Child(report,"calendar")))){MarkConnectionVerified(action);}
   else{string reason=Fold(Field(service,"message"));bool auth=reason.Contains("session expiree")||reason.Contains("non connecte")||reason.Contains("non authentifie")||reason.Contains("reconnexion necessaire");Badge(ConnectionLabel(action),key,new Dictionary<string,object>{{"connected",false},{"temporary",!auth},{"reconnect",auth},{"reason",auth?"auth_page":"temporary_error"}});}
  }
  UpdateConnectionSummary();if(RequiredConnectionsVerified())lastCheck.Text=ScheduleSummary()+"\nConnexions vérifiées le "+DateTime.Now.ToString("dd/MM à HH:mm");else lastCheck.Text=ScheduleSummary()+"\nContr\u00f4le lors de la synchronisation le "+DateTime.Now.ToString("dd/MM \u00e0 HH:mm");
 }
 void ShowSyncResultScreen(Dictionary<string,object> report){var calendar=Child(report,"calendarView");if(!ValidResultCalendar(calendar))calendar=null;ShowPlanningScreen(calendar,report);}
 void ShowDendreoCalendarScreen(Dictionary<string,object> response){if(!ValidResultCalendar(response))return;var calendar=new Dictionary<string,object>(response);calendar["source"]="dendreo";if(!calendar.ContainsKey("conflictDates"))calendar["conflictDates"]=new string[0];ShowPlanningScreen(calendar,null);}
 void ShowPlanningScreen(Dictionary<string,object> calendar,Dictionary<string,object> report){
  planningScreenActive=true;AutoScrollPosition=new Point(0,0);calendarPreview.SuspendLayout();foreach(Control control in Controls)if(control!=calendarPreview&&control!=header)control.Visible=false;
  while(calendarPreview.Controls.Count>0)calendarPreview.Controls[0].Dispose();
  AutoScroll=false;B(calendarPreview,20,83,L(ClientSize.Width)-40,L(ClientSize.Height)-98);calendarPreview.Anchor=AnchorStyles.Top|AnchorStyles.Bottom|AnchorStyles.Left|AnchorStyles.Right;calendarPreview.Padding=new Padding(D(12));
  bool result=report!=null;Panel heading=new Panel{Dock=DockStyle.Top,BackColor=UiSurface,Name="resultHeading"};
  var backButton=new PillButton{Text="Retour"};StyleButton(backButton);backButton.AccessibleName="Retour au tableau de bord";backButton.Click+=(o,e)=>BackToDashboard();heading.Controls.Add(backButton);
  string source=Field(calendar,"source");string sourceTitle=source=="google"?"Google Agenda · occupations synchronisées":source=="agatt"?(report!=null&&(Field(Child(Child(report,"services"),"google"),"status")=="ok"||Field(Child(Child(report,"services"),"dendreo"),"status")=="ok")?"AGATT · vue source (agenda de destination non affiché)":"AGATT · planning source non synchronisé"):"Dendreo · agenda vérifié";
  if(Flag(calendar,"agattConflictOverlay"))sourceTitle+=" + occupation AGATT non confirm\u00e9e";var notice=result?BuildSyncNotice(report):null;string titleText=result?notice.Item1:"Dendreo · 28 prochains jours";
  var title=TextLabel(titleText,15,FontStyle.Bold);title.Name="resultTitle";title.ForeColor=PremiumTheme.Text(result?(Flag(report,"ok")?PremiumTheme.Success:Field(report,"status")=="partial"?PremiumTheme.Warning:PremiumTheme.Error):UiInk);FlowText(title);heading.Controls.Add(title);
  var details=new PillButton{Text="Détails",Subtle=true};StyleButton(details);details.Name="resultDetails";details.Visible=result;details.Click+=(a,b)=>{if(result)ShowNotice(notice.Item1,notice.Item2,title.ForeColor,null,FormatSyncResult(report));};heading.Controls.Add(details);
  var mode=TextLabel(result?ResultMode(report):"",11,FontStyle.Bold);mode.Name="resultMode";FlowText(mode);heading.Controls.Add(mode);
  var summaryLabel=TextLabel(result?BuildDashboardSummary(report).Replace("\n","  ·  "):"",9,FontStyle.Regular,true);summaryLabel.Name="resultSummary";FlowText(summaryLabel);heading.Controls.Add(summaryLabel);
  string range="";if(calendar!=null){DateTime first=DateTime.ParseExact(Field(calendar,"from"),"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture),last=DateTime.ParseExact(Field(calendar,"to"),"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture);range=sourceTitle+" · "+first.ToString("dd/MM")+" au "+last.ToString("dd/MM");}else{DateTimeOffset dt;string previous=DateTimeOffset.TryParse(Field(report,"lastPlanningAt"),out dt)?dt.ToLocalTime().ToString("dd/MM à HH:mm"):"non disponible";range="Aucun agenda actuel vérifié. Dernier planning enregistré : "+previous+".";}
  var date=TextLabel(range,10,FontStyle.Bold,true);date.Name="resultAgendaSource";FlowText(date);heading.Controls.Add(date);
  Action layout=()=>{int width=L(heading.ClientSize.Width),inner=Math.Max(100,width-8),right=result?190:104;int th=TextHeight(title,Math.Max(90,width-right-6),28);B(title,2,0,Math.Max(90,width-right-6),th);B(backButton,width-98,0,96,34);if(result)B(details,width-190,0,86,34);int y=Math.Max(36,th+4);if(result){int mh=TextHeight(mode,inner,23);B(mode,2,y,inner,mh);y+=mh;int sh=TextHeight(summaryLabel,inner,26);B(summaryLabel,2,y,inner,sh);y+=sh+4;}int dh=TextHeight(date,inner,24);B(date,2,y,inner,dh);y+=dh+3;if(heading.Height!=D(y))heading.Height=D(y);};heading.Resize+=(a,b)=>layout();
  if(calendar!=null){var agenda=new Planning28Agenda(calendar,layoutScale,fontFactor);agenda.Name="resultAgenda";agenda.Dock=DockStyle.Fill;calendarPreview.Controls.Add(agenda);}
  else{var body=new TextBox{ReadOnly=true,Multiline=true,WordWrap=true,Dock=DockStyle.Fill,BackColor=UiCanvas,ForeColor=UiInk,Font=Ui(11),BorderStyle=BorderStyle.None,ScrollBars=ScrollBars.None,Text=notice==null?"Aucun calendrier vérifié.":notice.Item2.Replace("\r\n","\n").Replace("\n",Environment.NewLine),Name="resultUnavailable",AccessibleName="Bilan et action nécessaire"};body.SelectionStart=0;body.SelectionLength=0;Action measureBody=()=>{int width=Math.Max(1,body.ClientSize.Width-D(8));int measured=TextRenderer.MeasureText(body.Text,body.Font,new Size(width,100000),TextFormatFlags.WordBreak|TextFormatFlags.TextBoxControl|TextFormatFlags.NoPrefix).Height;var needed=measured+D(8)>body.ClientSize.Height?ScrollBars.Vertical:ScrollBars.None;if(body.ScrollBars!=needed)body.ScrollBars=needed;};body.Resize+=(a,b)=>{if(body.IsHandleCreated&&!body.IsDisposed)body.BeginInvoke((Action)(()=>{if(!body.IsDisposed)measureBody();}));};calendarPreview.Controls.Add(body);body.SelectionStart=0;body.SelectionLength=0;}
  calendarPreview.Controls.Add(heading);calendarPreview.Visible=true;settingsButton.Visible=false;calendarPreview.BringToFront();calendarPreview.ResumeLayout(true);LayoutDashboard();layout();if(calendar==null)backButton.Select();var motionPanel=calendarPreview as RoundedPanel;if(motionPanel!=null)motionPanel.Reveal();
 }
 void BackToDashboard(){planningScreenActive=false;calendarPreview.Visible=false;foreach(Control c in Controls)if(c!=calendarPreview&&c!=busyPanel)c.Visible=true;ApplyDeployment(new Dictionary<string,object>{{"syncMode",syncMode},{"agattUrl",agattUrl},{"dendreoBaseUrl",dendreoBaseUrl},{"compatible",profileCompatible}});SetBusy(false,"",false);var motionPanel=reportCard as RoundedPanel;if(motionPanel!=null)motionPanel.Reveal();}
 public void PreviewCalendar(string file){ShowDendreoCalendarScreen(json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file,Encoding.UTF8)));}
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
 static Dictionary<string,object> Child(Dictionary<string,object> d,string key){return d!=null&&d.ContainsKey(key)?d[key] as Dictionary<string,object>:null;}
 static string Field(Dictionary<string,object> d,string key){return d!=null&&d.ContainsKey(key)?Convert.ToString(d[key]):"";}
 static string Fold(string value){var text=new StringBuilder();foreach(char c in (value??"").Normalize(NormalizationForm.FormD)){if(System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c)!=System.Globalization.UnicodeCategory.NonSpacingMark)text.Append(Char.ToLowerInvariant(c));}return text.ToString();}
 static void AddConflictDates(Dictionary<string,object> report,SortedSet<DateTime> dates){
  if(report==null||!report.ContainsKey("changes"))return;var changes=report["changes"] as IEnumerable;if(changes==null)return;
  foreach(var item in changes){var change=item as Dictionary<string,object>;DateTime day;if(Field(change,"service")=="Dendreo"&&Field(change,"operation")=="conflict"&&DateTime.TryParseExact(Field(change,"date"),"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out day))dates.Add(day);}
 }
 static string DendreoConflictDates(Dictionary<string,object> report){
  var dates=new SortedSet<DateTime>();AddConflictDates(report,dates);if(report!=null&&report.ContainsKey("results")){var rows=report["results"] as IEnumerable;if(rows!=null)foreach(var row in rows)AddConflictDates(row as Dictionary<string,object>,dates);}
  var labels=new List<string>();foreach(DateTime day in dates)labels.Add(day.ToString("dd/MM/yyyy"));
  return String.Join(", ",labels.ToArray());
 }
 Tuple<string,string> BuildSyncNotice(Dictionary<string,object> response){
  var services=Child(response,"services");var raw=Field(response,"message");bool partial=Field(response,"status")=="partial";var lines=new List<string>();string title=Flag(response,"ok")?"Synchronisation terminée":OnlyConflict(response)?"Terminée avec conflit":partial?"Synchronisation partielle":"Synchronisation interrompue";
  if(services==null||services.Count==0){string plain=Fold(raw);if(plain.Contains("synchronisation")&&plain.Contains("deja en cours"))return Tuple.Create("Action à vérifier","Une synchronisation est déjà en cours. Attendez sa fin avant de réessayer.");if(plain.Contains("parametres")&&plain.Contains("en cours"))return Tuple.Create("Action à vérifier","Une connexion ou un réglage est en cours. Attendez sa fin avant de relancer.");return Tuple.Create(title,"La synchronisation n’a pas pu démarrer ou son résultat n’a pas été confirmé. Consultez les détails avant de réessayer.");}
  var agatt=Child(services,"agatt");string agattState=Field(agatt,"status"),agattReason=Fold(Field(agatt,"message"));bool expired=agattState=="error"&&(agattReason.Contains("planning non connecte")||agattReason.Contains("session expiree"));
  if(expired){title="Connexion AGATT à rétablir";lines.Add("Votre session AGATT n’est plus connectée. Reconnectez-vous à AGATT dans Assistant Planning, puis cliquez sur Synchroniser maintenant.");}
  else if(agattState=="error"){if(agattReason.Contains("autre agent"))lines.Add("Le planning affiché ne correspond pas à votre compte. Ouvrez votre planning personnel AGATT, puis relancez.");else if(agattReason.Contains("temporairement indisponible"))lines.Add("AGATT est temporairement indisponible. Réessayez lorsque le service sera de nouveau accessible.");else lines.Add("Le planning AGATT n’a pas pu être vérifié. Contrôlez la connexion et les détails avant de relancer.");}
  else if(agattState=="partial")lines.Add("Certaines occupations AGATT n’ont pas pu être confirmées. Vérifiez les dates signalées dans l’historique.");
  int tmjIgnored;if(Int32.TryParse(Field(agatt,"tmjIgnored"),out tmjIgnored)&&tmjIgnored>0)lines.Add(tmjIgnored+(tmjIgnored==1?" journée TMJ ignorée.":" journées TMJ ignorées.")+" Les événements concernés sont conservés.");
  var blocked=new List<string>();var m=Child(response,"summary");
  foreach(string key in new[]{"google","dendreo"}){var service=Child(services,key);string state=Field(service,"status"),name=key=="google"?"Google Agenda":"Dendreo";if(state=="disabled"||state=="")continue;
   if(state=="blocked"){blocked.Add(name);continue;}
   if(state=="ok"){string counts="";if(m!=null){string a=key=="google"?"googleAdded":"added",u=key=="google"?"googleUpdated":"",d=key=="google"?"googleRemoved":"removed";if(m.ContainsKey(a)&&m.ContainsKey(d)){counts=" ("+Quantity(Metric(m,a),"ajout","ajouts")+(u.Length>0&&m.ContainsKey(u)?", "+Quantity(Metric(m,u),"modification","modifications"):"")+", "+Quantity(Metric(m,d),"retrait","retraits")+")";}}lines.Add(name+" : synchronisation terminée"+counts+".");}
   else if(state=="partial"||state=="error"){string reason=Fold(Field(service,"message"));string conflicts=key=="dendreo"?DendreoConflictDates(response):"";if(conflicts.Length>0){lines.Add("Dendreo : conflit de planning le "+conflicts+". Les créneaux concernés ont été conservés. Vérifiez la formation et la garde avant de relancer.");if(Field(service,"stage")=="Conflits Dendreo"){lines.Add("Le nettoyage a été reporté par sécurité.");continue;}}bool reconnect=reason.Contains("session expiree")||reason.Contains("connexion requise")||reason.Contains("connexion a preparer")||reason.Contains("non connecte")||reason.Contains("reconnexion necessaire");lines.Add(name+" : "+(state=="partial"?"synchronisation partielle.":"synchronisation non confirmée.")+(reconnect?" Reconnectez-vous à "+name+", puis relancez.":" Consultez les détails avant de relancer."));if(reason.Contains("sans confirmation")||reason.Contains("ecriture manuelle"))lines.Add("Des modifications peuvent avoir été reçues sans confirmation. Ne les refaites pas manuellement.");}
   else if(state=="pending")lines.Add(name+" : résultat non confirmé.");
  }
  if(blocked.Count>0)lines.Add(String.Join(" et ",blocked.ToArray())+(blocked.Count==1?" n’a pas été modifié.":" n’ont pas été modifiés."));
  string mailState=Field(Child(services,"mail"),"status");var mailStatus=Child(response,"mailStatus");if(mailState=="ok"&&(mailStatus==null||Field(mailStatus,"status")=="sent"))lines.Add("Le compte rendu a été envoyé par e-mail.");else if(mailState=="error"||mailState=="blocked")lines.Add("L’envoi du compte rendu par e-mail n’a pas été confirmé.");else if(mailState=="skipped")lines.Add("Aucun nouvel e-mail n’a été envoyé pour cette exécution.");
  if(Field(Child(services,"local"),"status")=="error")lines.Add("Le compte rendu local n’a pas pu être enregistré.");if(lines.Count==0)lines.Add("Le résultat de la synchronisation n’a pas été confirmé. Consultez les détails.");return Tuple.Create(title,String.Join("\n\n",lines.ToArray()));
 }
 string BuildDashboardSummary(Dictionary<string,object> report){
  var services=Child(report,"services");if(services==null||services.Count==0){string text=Field(report,"message");if(String.IsNullOrWhiteSpace(text))text=Field(report,"error");if(String.IsNullOrWhiteSpace(text))return "Consultez les d\u00e9tails du dernier r\u00e9sultat.";text=Regex.Replace(text,@"\s+"," ").Trim();return text.Length<=140?text:text.Substring(0,137).TrimEnd()+"\u2026";}
  var rows=new List<string>();var summaryData=Child(report,"summary");var agatt=Child(services,"agatt");string source=Field(agatt,"status"),reason=Fold(Field(agatt,"message"));if(source=="error")rows.Add("AGATT : "+(reason.Contains("planning non connecte")||reason.Contains("session expiree")||reason.Contains("non connecte")?"reconnectez-vous":reason.Contains("autre agent")?"compte \u00e0 v\u00e9rifier":reason.Contains("temporairement indisponible")?"planning temporairement indisponible":"planning non v\u00e9rifi\u00e9"));else if(source=="partial")rows.Add("AGATT : occupations \u00e0 v\u00e9rifier");else if(source=="ok")rows.Add(summaryData!=null&&summaryData.ContainsKey("guardsAnalyzed")?"AGATT : "+Metric(summaryData,"guardsAnalyzed")+(Metric(summaryData,"guardsAnalyzed")=="1"?" garde v\u00e9rifi\u00e9e":" gardes v\u00e9rifi\u00e9es"):"AGATT : planning v\u00e9rifi\u00e9");
  var blocked=new List<string>();foreach(string key in new[]{"google","dendreo"}){var service=Child(services,key);string state=Field(service,"status"),name=key=="google"?"Google Agenda":"Dendreo";if(state=="disabled"||state=="")continue;if(state=="blocked"){blocked.Add(name);continue;}string conflicts=key=="dendreo"?DendreoConflictDates(report):"";if(conflicts.Length>0&&(state=="partial"||state=="error")){string[] dates=conflicts.Split(',');rows.Add(name+" : conflit "+dates[0].Trim()+(dates.Length>1?" +"+(dates.Length-1):"")+" (inchang\u00e9)");if(state=="partial"&&Field(service,"stage")=="Conflits Dendreo")continue;}if(state=="ok"){string counts="";string added=key=="google"?"googleAdded":"added",removed=key=="google"?"googleRemoved":"removed";if(summaryData!=null&&summaryData.ContainsKey(added)&&summaryData.ContainsKey(removed)){string a=Metric(summaryData,added),r=Metric(summaryData,removed),u=key=="google"?Metric(summaryData,"googleUpdated"):"0";if(a=="0"&&r=="0"&&u=="0"){rows.Add(name+" : \u00e0 jour (aucun changement)");continue;}counts=" (+"+a+(key=="google"?", "+u+" mod.":"")+", -"+r+")";}rows.Add(name+" : synchronis\u00e9"+counts);}else{string why=Fold(Field(service,"message"));rows.Add(name+" : "+(why.Contains("session expiree")||why.Contains("non connecte")||why.Contains("connexion requise")||why.Contains("reconnexion necessaire")?"reconnectez-vous":state=="partial"?"partiel":"non confirm\u00e9"));}}
  if(blocked.Count>0)rows.Add(String.Join(" et ",blocked.ToArray())+" : non modifi\u00e9"+(blocked.Count>1?"s":""));
  string mail=Field(Child(services,"mail"),"status");var mailStatus=Child(report,"mailStatus");if(mail=="ok"&&(mailStatus==null||Field(mailStatus,"status")=="sent"))rows.Add("Compte rendu : envoy\u00e9");else if(mail=="error"||mail=="blocked"||mail=="ok")rows.Add("Compte rendu : envoi non confirm\u00e9");else if(mail=="skipped")rows.Add("Compte rendu : pas de nouvel envoi");
  if(Field(Child(services,"local"),"status")=="error")rows.Add("Enregistrement local non confirm\u00e9");return rows.Count==0?"Consultez les d\u00e9tails du dernier r\u00e9sultat.":String.Join("\n",rows.ToArray());
 }
 void SetDashboardResult(Dictionary<string,object> report,string details){var services=Child(report,"services");if(services!=null&&services.Count>0){var notice=BuildSyncNotice(report);resultDetails="Mode exécuté : "+ResultMode(report)+"\n\n"+notice.Item1+"\n\n"+notice.Item2;resultDiagnostics=FormatSyncResult(report);}else{resultDetails=String.IsNullOrWhiteSpace(details)?Field(report,"message"):details;resultDiagnostics="";}status.Text=ResultMode(report)+"\n"+BuildDashboardSummary(report);status.AccessibleDescription=status.Text;status.ForeColor=UiInk;LayoutDashboard();}
 string FormatSyncResult(Dictionary<string,object> response){
  string text=FriendlyDiagnostic(Field(response,"message"));
  var lines=new List<string>();lines.Add("Mode exécuté : "+ResultMode(response));
  var m=Child(response,"summary");var services=Child(response,"services");
  if(m!=null){
   if(m.ContainsKey("guardsAnalyzed"))lines.Add(Metric(m,"guardsAnalyzed")+(Metric(m,"guardsAnalyzed")=="1"?" garde analysée":" gardes analysées"));
   if(ResultIncludes(response,"google")&&Field(Child(services,"google"),"status")!="blocked"&&m.ContainsKey("googleAdded")&&m.ContainsKey("googleRemoved"))lines.Add("Google Agenda : "+Quantity(Metric(m,"googleAdded"),"ajout","ajouts")+", "+Quantity(Metric(m,"googleUpdated"),"modification","modifications")+", "+Quantity(Metric(m,"googleRemoved"),"retrait","retraits"));
   if(ResultIncludes(response,"dendreo")&&Field(Child(services,"dendreo"),"status")!="blocked"&&m.ContainsKey("added")&&m.ContainsKey("removed"))lines.Add("Dendreo : "+Quantity(Metric(m,"added"),"ajout","ajouts")+", "+Quantity(Metric(m,"removed"),"retrait","retraits")+", "+Metric(m,"alreadyUpToDate")+" à jour");
  }
  if(response.ContainsKey("durationMs")&&response["durationMs"]!=null)lines.Add("Durée : "+(Convert.ToDouble(response["durationMs"])/1000.0).ToString("0.0")+" s");
  if(!String.IsNullOrWhiteSpace(text))lines.Add(text);
  return String.Join("\n",lines.ToArray());
 }
 string BusyMessage(string action){if(action=="startup")return "Recherche de mise à jour…";if(action=="google")return "Connexion à Google…";if(action=="open-agatt")return "Connexion à AGATT…";if(action=="open-dendreo")return "Connexion à Dendreo…";if(action=="synchronize")return "Synchronisation en cours...";return "Vérification en cours…";}
 void ApplyUpdateProgress(Dictionary<string,object> p){
  string stage=Field(p,"stage"),error=Field(p,"error");bool failed=!String.IsNullOrWhiteSpace(error),done=!failed&&Fold(stage).IndexOf("mise a jour validee",StringComparison.OrdinalIgnoreCase)>=0;
  busyText.Text=failed?"Mise \u00e0 jour interrompue":done?"Mise \u00e0 jour termin\u00e9e":"Mise \u00e0 jour en cours"+(String.IsNullOrWhiteSpace(Field(p,"version"))?"":" \u00b7 v"+Field(p,"version"));
  if(!String.IsNullOrWhiteSpace(stage))progressDetail.Text=stage;
  double downloaded=0,total=0,percent=0;bool haveBytes=Double.TryParse(Field(p,"downloaded"),out downloaded)&&Double.TryParse(Field(p,"total"),out total)&&total>0&&downloaded>=0&&!Double.IsNaN(downloaded)&&!Double.IsInfinity(downloaded)&&!Double.IsInfinity(total);
  bool havePercent=Double.TryParse(Field(p,"percent"),out percent)&&!Double.IsNaN(percent)&&!Double.IsInfinity(percent);
  if(failed){syncProgress.Visible=false;progressCounters.Text="";}
  else{syncProgress.Visible=true;if(haveBytes||havePercent){syncProgress.Style=ProgressBarStyle.Continuous;syncProgress.Value=(int)Math.Max(0,Math.Min(100,haveBytes?downloaded*100/total:percent));progressCounters.Text=haveBytes?(downloaded/1048576).ToString("0.0")+" Mo / "+(total/1048576).ToString("0.0")+" Mo \u00b7 "+syncProgress.Value+" %":syncProgress.Value+" %";}else{syncProgress.Style=PremiumTheme.AnimationsEnabled?ProgressBarStyle.Marquee:ProgressBarStyle.Continuous;progressCounters.Text=downloaded>0?(downloaded/1048576).ToString("0.0")+" Mo t\u00e9l\u00e9charg\u00e9s":"En attente d'une estimation";}}
  progressDuration.Text=failed?"Consultez le message ci-dessus.":done?"Validation locale termin\u00e9e.":"Patientez, ne fermez pas le logiciel.";RefreshBusyLayout();
 }
 void PollUpdateProgress(){try{string file=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SDIS-Bot-Collegues","update-progress.json");if(!File.Exists(file))return;var p=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file,Encoding.UTF8));DateTime updated;if(p==null||!p.ContainsKey("updatedAt")||!DateTime.TryParse(Convert.ToString(p["updatedAt"]),out updated)||updated.ToUniversalTime()<syncStartedAt.ToUniversalTime().AddSeconds(-1))return;ApplyUpdateProgress(p);}catch{}}
 bool ApplyTerminalProgress(Dictionary<string,object> p){string phase=Field(p,"phase");if(phase!="complete"&&phase!="partial"&&phase!="error")return false;busyText.Text=phase=="complete"?"Synchronisation terminée":phase=="partial"?"Synchronisation partielle":"Synchronisation interrompue";progressDetail.Text="Le bilan est en cours de préparation.";progressCounters.Text="";syncProgress.Visible=phase=="complete";if(phase=="complete")syncProgress.Value=100;RefreshBusyLayout();return true;}
 void PollProgress(){if(updateProgressMode){PollUpdateProgress();return;}if(!syncProgressMode)return;try{string file=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SDIS-Bot-Collegues","sync-progress.json");if(File.Exists(file)){var p=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file,Encoding.UTF8));DateTime written;if(p!=null&&String.Equals(Convert.ToString(p.ContainsKey("mode")?p["mode"]:""),"sync",StringComparison.OrdinalIgnoreCase)&&p.ContainsKey("at")&&DateTime.TryParse(Convert.ToString(p["at"]),out written)&&written.ToUniversalTime()>=syncStartedAt.ToUniversalTime().AddSeconds(-1)){if(ApplyTerminalProgress(p))return;if(p.ContainsKey("percent")){int n=Math.Max(0,Math.Min(100,Convert.ToInt32(p["percent"])));targetSyncProgress=Math.Max(targetSyncProgress,n);}if(p.ContainsKey("message")&&!String.IsNullOrWhiteSpace(Convert.ToString(p["message"])))progressDetail.Text=Convert.ToString(p["message"]);if(p.ContainsKey("detail")){string detail=Convert.ToString(p["detail"]);progressCounters.Text=String.Equals(detail.Trim(),progressDetail.Text.Trim(),StringComparison.OrdinalIgnoreCase)?"":detail;}}}if(displayedSyncProgress<targetSyncProgress)displayedSyncProgress=!PremiumTheme.AnimationsEnabled?targetSyncProgress:Math.Min(targetSyncProgress,displayedSyncProgress+Math.Max(1,(targetSyncProgress-displayedSyncProgress+3)/4));syncProgress.Value=displayedSyncProgress;busyText.Text="Synchronisation en cours — "+displayedSyncProgress+" %";if(syncStartedAt!=DateTime.MinValue)progressDuration.Text="Durée : "+(DateTime.Now-syncStartedAt).TotalSeconds.ToString("0.0")+" secondes"+(syncCloseAttempted?" · Attendez la fin pour fermer.":"");RefreshBusyLayout();}catch{}}
 void SetBusy(bool value,string message,bool showProgress,bool update=false){if(IsDisposed||Disposing)return;busy=value;syncCloseAttempted=false;updateProgressMode=value&&update;syncProgressMode=value&&(showProgress||update);syncProgress.Style=update&&PremiumTheme.AnimationsEnabled?ProgressBarStyle.Marquee:ProgressBarStyle.Continuous;busyText.Text=message;busyPanel.Visible=value;syncProgress.Visible=value;progressDetail.Visible=value;progressCounters.Visible=value;progressDuration.Visible=value;if(value){if(!syncProgressMode)syncProgress.Style=PremiumTheme.AnimationsEnabled?ProgressBarStyle.Marquee:ProgressBarStyle.Continuous;syncStartedAt=DateTime.Now;displayedSyncProgress=0;targetSyncProgress=0;syncProgress.Value=0;progressDetail.Text=showProgress?"Lecture du planning et contrôle des services.":"Cette opération peut prendre quelques instants.";progressCounters.Text="";progressDuration.Text="";busyTimer.Tag=0;busySpinner.Text="";busyTimer.Start();if(syncProgressMode){progressTimer.Start();busyPanel.BringToFront();}}else{busyTimer.Stop();progressTimer.Stop();busyPanel.Visible=false;}foreach(Button b in buttons){Label connection=b.Tag as Label;b.Visible=!planningScreenActive&&(connection==null||ConnectionState(connection)!=ConnectionVisualState.Verified);b.Enabled=!value;}reposCard.Visible=!value&&!planningScreenActive&&syncMode!="google-only";reposCheck.Visible=!planningScreenActive&&syncMode!="google-only";reposCheck.Enabled=!value; if(syncButton!=null)syncButton.Enabled=!value&&profileCompatible;syncButton.Text=value?(showProgress?"Synchronisation…":"Patientez…"):"Synchroniser maintenant";if(!value)UpdateConnectionSummary();LayoutDashboard();if(!value)MaybeShowSetup();}
 static string OperationLabel(string op){return op=="added"?"Ajout":op=="updated"?"Modification":op=="removed"?"Retrait":op=="conflict"?"Conflit":op=="review"?"À vérifier":op;}
 string ScheduleSummary(){if(autoSyncMode=="manual")return "Manuelle";if(autoSyncMode=="startup")return "Ouverture de session";if(autoSyncMode=="both")return autoSyncTime+" + ouverture de session";return autoSyncTime+" chaque jour";} void ApplyDeployment(Dictionary<string,object> data){
  if(data==null)return;
  string previousMode=syncMode;syncMode=Convert.ToString(data["syncMode"]);if(heroCaption!=null)heroCaption.Text=ModeLabel(syncMode);SyncHomeMode();if(previousMode!=syncMode){if(previousMode=="google-only"&&syncMode!="google-only"&&!FreshConnection(dendreoBadge)){dendreoBadge.Text="À vérifier";SetConnectionState(dendreoBadge,ConnectionVisualState.Pending);}if(previousMode=="dendreo-only"&&syncMode!="dendreo-only"&&!FreshConnection(googleBadge)){googleBadge.Text="À vérifier";SetConnectionState(googleBadge,ConnectionVisualState.Pending);}}agattUrl=Convert.ToString(data["agattUrl"]);dendreoBaseUrl=Convert.ToString(data["dendreoBaseUrl"]);profileCompatible=Flag(data,"compatible"); if(data.ContainsKey("monthlyPlanningStatus"))monthlyPlanningStatus=Flag(data,"monthlyPlanningStatus");if(data.ContainsKey("supportReports"))supportReports=Flag(data,"supportReports");if(data.ContainsKey("supportContact"))supportContact=Convert.ToString(data["supportContact"]);if(data.ContainsKey("autoSyncMode"))autoSyncMode=Convert.ToString(data["autoSyncMode"]);if(data.ContainsKey("autoSyncTime"))autoSyncTime=Convert.ToString(data["autoSyncTime"]);if(lastCheck!=null&&!String.IsNullOrEmpty(lastCheck.Text)){int lf=lastCheck.Text.IndexOf('\n');lastCheck.Text=ScheduleSummary()+(lf>=0?lastCheck.Text.Substring(lf):"");}
  if(!planningScreenActive){
   googleCard.Visible=syncMode!="dendreo-only";dendreoCard.Visible=syncMode!="google-only";reposCard.Visible=syncMode!="google-only";
   LayoutDashboard();
  }
  googleCard.Enabled=profileCompatible;agattCard.Enabled=profileCompatible;dendreoCard.Enabled=profileCompatible;
  if(syncButton!=null)syncButton.Enabled=!busy&&profileCompatible;UpdateConnectionSummary();
 }
 void SyncHomeMode(){if(homeModes==null||homeModes.Length!=3||homeModes[2]==null)return;updatingHomeMode=true;try{for(int j=0;j<3;j++)homeModes[j].Checked=HomeModeValues[j]==syncMode;}finally{updatingHomeMode=false;}}
 async void SaveHomeMode(string mode){
  if(updatingHomeMode)return;if(busy||mode==syncMode){SyncHomeMode();return;}
  CancelPendingStatusChecks();int epoch=++actionEpoch;bool saved=false;string failure=null;
  SetBusy(true,"Enregistrement du mode…",false);
  progressDetail.Text="Une vérification déjà en cours se termine d’abord.";RefreshBusyLayout();
  try{
   var result=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","save-profile"},{"syncMode",mode},{"agattUrl",agattUrl},{"dendreoBaseUrl",dendreoBaseUrl},{"autoSyncMode",autoSyncMode},{"autoSyncTime",autoSyncTime}}));
   if(IsDisposed||Disposing)return;
   if(!Flag(result,"ok")||Child(result,"profile")==null){
    failure=Field(result,"message");if(String.IsNullOrWhiteSpace(failure))failure="Impossible d’enregistrer le mode.";
   }else{ApplyDeployment(Child(result,"profile"));setupPrompted=true;saved=true;}
  }catch{failure="Impossible d’enregistrer le mode.";}
  finally{if(!IsDisposed&&!Disposing){SyncHomeMode();SetBusy(false,"",false);UpdateConnectionSummary();}}
  if(IsDisposed||Disposing)return;
  if(!saved){ShowNotice("Mode non modifié",failure+"\nLe choix précédent est conservé.",PremiumTheme.Warning);return;}
  // Let rapid successive selections settle before starting a new status request.
  await Task.Delay(900);
  if(!IsDisposed&&!Disposing&&!busy&&epoch==actionEpoch)RefreshStatusInBackground(true);
 }
 public void PreviewSettings(string output){ShowSettings(output.IndexOf("initial",StringComparison.OrdinalIgnoreCase)>=0,output);}
 async void ShowSettings(bool first,string previewPath=null){
  if(busy)return;
  using(Form dialog=new Form{Text=first?"Configuration initiale":"Paramètres Assistant Planning",StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(Math.Min(D(720),Screen.PrimaryScreen.WorkingArea.Width-36),Math.Min(D(610),Screen.PrimaryScreen.WorkingArea.Height-50)),MinimumSize=new Size(Math.Min(D(510),Screen.PrimaryScreen.WorkingArea.Width-12),Math.Min(D(420),Screen.PrimaryScreen.WorkingArea.Height-12)),FormBorderStyle=FormBorderStyle.Sizable,MaximizeBox=true,MinimizeBox=false,BackColor=UiCanvas,Font=Ui(10),AutoScaleMode=AutoScaleMode.None,ShowInTaskbar=false}){
   dialog.Icon=Icon;
   Panel top=new Panel{Dock=DockStyle.Top,Height=D(76),BackColor=UiSurface};
   var title=TextLabel(first?"Bienvenue dans Assistant Planning":"Paramètres",20,FontStyle.Bold);var subtitle=TextLabel("Choisissez vos services et le moment de la synchronisation.",10,FontStyle.Regular,true);
   top.Controls.Add(title);top.Controls.Add(subtitle);
   top.Resize+=(a,b)=>{B(title,22,10,L(top.ClientSize.Width)-44,31);B(subtitle,23,43,L(top.ClientSize.Width)-46,23);};
   Panel footer=new Panel{Dock=DockStyle.Bottom,Height=D(66),BackColor=UiSurface};
   var defaults=new PillButton{Text="Liens par défaut"};StyleButton(defaults);defaults.AccessibleDescription="Rétablir les adresses SDIS14 et UDSP14";
   var cancel=new PillButton{Text="Annuler",DialogResult=DialogResult.Cancel};StyleButton(cancel);
   var save=new PillButton{Text="Enregistrer",DialogResult=DialogResult.OK};StyleButton(save,true);
   footer.Controls.AddRange(new Control[]{defaults,cancel,save});
   footer.Resize+=(a,b)=>{int width=L(footer.ClientSize.Width);B(defaults,17,13,142,38);B(cancel,width-244,13,100,38);B(save,width-134,13,117,38);};
   var tabs=new Panel{Dock=DockStyle.Fill,BackColor=UiCanvas};
   var nav=new RoundedPanel{Dock=DockStyle.Top,Height=D(50),BackColor=UiCanvas,AccessibleName="Sections des param\u00e8tres",AccessibleRole=AccessibleRole.Grouping};
   var pageHost=new Panel{Dock=DockStyle.Fill,BackColor=UiCanvas};
   var servicesPage=new Panel{Dock=DockStyle.Fill,BackColor=UiCanvas};var timingPage=new Panel{Dock=DockStyle.Fill,BackColor=UiCanvas};var advancedPage=new Panel{Dock=DockStyle.Fill,BackColor=UiCanvas};
   Panel[] pages={servicesPage,timingPage,advancedPage};string[] names={"Services","Planification","Avanc\u00e9"};var segments=new SettingsSegment[3];int selectedIndex=0;Action advancedFooter=()=>{};
   Action<int> selectTab=index=>{selectedIndex=index;for(int n=0;n<3;n++)pages[n].Visible=n==index;pages[index].BringToFront();segments[index].Checked=true;advancedFooter();};
   for(int n=0;n<3;n++){int index=n;segments[n]=new SettingsSegment{Text=names[n],Font=Ui(10,FontStyle.Bold),AccessibleName="Section "+names[n],TabIndex=n};nav.Controls.Add(segments[n]);pageHost.Controls.Add(pages[n]);segments[n].CheckedChanged+=(a,b)=>{if(segments[index].Checked&&selectedIndex!=index)selectTab(index);};}
   nav.Resize+=(a,b)=>{int width=Math.Max(1,(L(nav.ClientSize.Width)-40)/3);for(int n=0;n<3;n++)B(segments[n],20+n*width,6,width,38);};
   tabs.Controls.Add(pageHost);tabs.Controls.Add(nav);selectTab(0);dialog.KeyPreview=true;dialog.KeyDown+=(a,b)=>{if(b.Control&&b.KeyCode==Keys.Tab){selectTab((selectedIndex+(b.Shift?2:1))%3);segments[selectedIndex].Focus();b.Handled=true;b.SuppressKeyPress=true;}};
   var advancedScroll=new Panel{Dock=DockStyle.Fill,AutoScroll=true,BackColor=UiCanvas};advancedPage.Controls.Add(advancedScroll);
   var advancedTitle=TextLabel("Compte et maintenance",15,FontStyle.Bold);var credentialsCard=new RoundedPanel{BackColor=UiSurface,AccessibleName="Compte Dendreo"};var credentialsTitle=TextLabel("Identifiants Dendreo",12,FontStyle.Bold);var credentialsDescription=TextLabel("Modifier les identifiants enregistrés.",10,FontStyle.Regular,true);var credentialsButton=new PillButton{Text="Modifier",Subtle=true,AccessibleName="Modifier les identifiants Dendreo"};StyleButton(credentialsButton);credentialsButton.AccessibleName="Modifier les identifiants Dendreo";credentialsButton.Click+=(a,b)=>{if(previewPath==null)ConfigureDendreo(null,dialog);};credentialsCard.Controls.AddRange(new Control[]{credentialsTitle,credentialsDescription,credentialsButton});advancedScroll.Controls.Add(credentialsCard);
   var supportCard=new RoundedPanel{BackColor=UiSurface,AccessibleName="Confidentialité et rapports d’erreur"};
   var supportTitle=TextLabel("Rapports d’erreur",12,FontStyle.Bold);
   var supportToggle=new PremiumCheckBox{Name="supportReports",Text="Envoyer les rapports d’erreur",Font=Ui(10),Checked=supportReports,AccessibleName="Autoriser l’envoi automatique de rapports d’erreur au développeur"};
   var supportNote=TextLabel("Avec votre accord, les erreurs techniques sont transmises au d\u00e9veloppeur via Sentry (Allemagne) : version, mode, service, \u00e9tape, code, date et identifiant al\u00e9atoire. Aucun planning ni mot de passe. E-mail facultatif pour vous recontacter. Conservation : 30 jours (jusqu\u2019\u00e0 90 jours pendant un essai). D\u00e9cochez pour arr\u00eater les envois. Pour vos droits, contactez le d\u00e9veloppeur.",10,FontStyle.Regular,true);FlowText(supportNote);
   var supportEmailLabel=TextLabel("E-mail de contact (facultatif)",10,FontStyle.Regular,true);
   var supportInputHost=new PremiumField{BackColor=UiCanvas,AccessibleName="Adresse de contact"};
   var supportInput=new TextBox{Name="supportContact",Text=supportContact,Font=Ui(10),MaxLength=254,BorderStyle=BorderStyle.None,BackColor=UiCanvas,ForeColor=UiInk,Enabled=supportToggle.Checked,AccessibleName="Adresse e-mail facultative pour être recontacté"};
   supportInputHost.Controls.Add(supportInput);supportToggle.CheckedChanged+=(a,b)=>{supportInput.Enabled=supportToggle.Checked;supportEmailLabel.Enabled=supportToggle.Checked;};supportEmailLabel.Enabled=supportToggle.Checked;
   supportCard.Controls.AddRange(new Control[]{supportTitle,supportToggle,supportNote,supportEmailLabel,supportInputHost});advancedScroll.Controls.Add(supportCard);
   var uninstallCard=new RoundedPanel{BackColor=UiSurface,AccessibleName="Désinstallation du logiciel"};
   var uninstallTitle=TextLabel("Désinstaller Assistant Planning",12,FontStyle.Bold);
   var uninstallInfo=TextLabel("Retirez le logiciel et son démarrage automatique de ce compte Windows. Vos réglages et sauvegardes sont conservés par défaut.",10,FontStyle.Regular,true);FlowText(uninstallInfo);
   var uninstallNote=TextLabel("Les agendas Google Agenda et Dendreo ne seront jamais modifiés.",10,FontStyle.Regular,true);FlowText(uninstallNote);
   var uninstallButton=new PillButton{Text="Désinstaller…",AccessibleName="Ouvrir la confirmation de désinstallation"};StyleButton(uninstallButton);uninstallButton.ForeColor=PremiumTheme.Text(PremiumTheme.Error);
   uninstallCard.Controls.AddRange(new Control[]{uninstallTitle,uninstallInfo,uninstallNote,uninstallButton});advancedScroll.Controls.AddRange(new Control[]{advancedTitle,uninstallCard});
   Action advancedLayout=()=>{int w=Math.Max(300,L(advancedScroll.ClientSize.Width)-56);B(advancedTitle,20,12,w,28);bool showCredentials=syncMode!="google-only";credentialsCard.Visible=showCredentials;int supportTop=showCredentials?132:46;int uninstallTop=supportTop;if(showCredentials){B(credentialsCard,20,46,w,76);B(credentialsTitle,16,10,w-160,26);B(credentialsDescription,16,38,w-160,26);B(credentialsButton,w-122,19,106,38);}int sy=12;B(supportTitle,16,sy,w-32,29);sy+=35;B(supportToggle,16,sy,w-32,32);sy+=38;int sh=TextHeight(supportNote,w-32,44);B(supportNote,16,sy,w-32,sh);sy+=sh+12;B(supportEmailLabel,16,sy,w-32,23);sy+=27;B(supportInputHost,16,sy,w-32,39);B(supportInput,10,10,w-52,22);sy+=52;B(supportCard,20,supportTop,w,sy);uninstallTop=supportTop+sy+12;int y=12;B(uninstallTitle,16,y,w-32,29);y+=36;int h=TextHeight(uninstallInfo,w-32,33);B(uninstallInfo,16,y,w-32,h);y+=h+10;h=TextHeight(uninstallNote,w-32,29);B(uninstallNote,16,y,w-32,h);y+=h+10;B(uninstallButton,16,y,150,37);y+=50;B(uninstallCard,20,uninstallTop,w,y);advancedScroll.AutoScrollMinSize=new Size(0,D(uninstallTop+y+18));};
   advancedScroll.Resize+=(a,b)=>advancedLayout();
   advancedFooter=()=>{int width=L(footer.ClientSize.Width);defaults.Visible=selectedIndex==0;save.Visible=true;cancel.Text="Annuler";cancel.AccessibleName=cancel.Text;dialog.AcceptButton=save;B(cancel,width-244,13,100,38);};footer.Resize+=(a,b)=>advancedFooter();
   uninstallButton.Click+=(a,b)=>{if(previewPath!=null)return;if(ShowUninstallDialog()){dialog.Close();Application.Exit();}};
   var servicesScroll=new Panel{Dock=DockStyle.Fill,AutoScroll=true,BackColor=UiCanvas};servicesPage.Controls.Add(servicesScroll);
   var serviceHeading=TextLabel("Destinations de synchronisation",15,FontStyle.Bold);servicesScroll.Controls.Add(serviceHeading);
   var modeGroup=new RoundedPanel{BackColor=UiSurface,AccessibleName="Mode de synchronisation"};servicesScroll.Controls.Add(modeGroup);
   var googleMode=new PremiumRadioButton{Text="Google Agenda uniquement",Font=Ui(11),AccessibleDescription="AGATT vers Google Agenda, sans Dendreo"};
   var dendreoMode=new PremiumRadioButton{Text="Dendreo uniquement",Font=Ui(11),AccessibleDescription="AGATT vers Dendreo, sans compte Gmail"};
   var bothMode=new PremiumRadioButton{Text="Google Agenda et Dendreo",Font=Ui(11),AccessibleDescription="AGATT vers les deux agendas"};
   modeGroup.Controls.AddRange(new Control[]{googleMode,dendreoMode,bothMode});
   var subMode=TextLabel("AGATT : source obligatoire",10,FontStyle.Bold);modeGroup.Controls.Add(subMode);FlowText(subMode);var modeHelp=TextLabel("Choisissez un agenda ou les deux, puis enregistrez.",9,FontStyle.Regular,true);modeGroup.Controls.Add(modeHelp);FlowText(modeHelp);
   googleMode.Checked=syncMode=="google-only";dendreoMode.Checked=syncMode=="dendreo-only";bothMode.Checked=!googleMode.Checked&&!dendreoMode.Checked;
   var statusConsent=new PremiumCheckBox{Text="Indiquer le statut mensuel dans Dendreo",Font=Ui(10),Checked=monthlyPlanningStatus,AccessibleName="Indiquer le statut mensuel dans Dendreo"};
   var statusInfo=TextLabel("Consulte uniquement le statut du planning collectif AGATT ; aucune garde de collègue n’est enregistrée.",9,FontStyle.Regular,true);FlowText(statusInfo);modeGroup.Controls.AddRange(new Control[]{statusConsent,statusInfo});statusConsent.Enabled=!googleMode.Checked;googleMode.CheckedChanged+=(a,b)=>{statusConsent.Enabled=!googleMode.Checked;statusInfo.Enabled=!googleMode.Checked;};modeHelp.Visible=false;
   var addressHeading=TextLabel("Adresses des portails",15,FontStyle.Bold);servicesScroll.Controls.Add(addressHeading);
   var addresses=new RoundedPanel{BackColor=UiSurface,AccessibleName="Adresses des portails"};servicesScroll.Controls.Add(addresses);
   var agLabel=TextLabel("AGATT · SDIS",11,FontStyle.Bold);var deLabel=TextLabel("Dendreo · organisme de formation",11,FontStyle.Bold);
   var ag=new TextBox{AccessibleName="Adresse AGATT du SDIS",Text=agattUrl,Font=Ui(10),BorderStyle=BorderStyle.None,BackColor=UiCanvas,ForeColor=UiInk};
   var de=new TextBox{AccessibleName="Adresse Dendreo",Text=dendreoBaseUrl,Font=Ui(10),BorderStyle=BorderStyle.None,BackColor=UiCanvas,ForeColor=UiInk,Enabled=!googleMode.Checked};
   var note=TextLabel("Les autres portails doivent être validés avant leur première connexion.",10,FontStyle.Regular,true);FlowText(note);
   var agBox=new PremiumField{BackColor=UiCanvas};var deBox=new PremiumField{BackColor=UiCanvas};agBox.Controls.Add(ag);deBox.Controls.Add(de);addresses.Controls.AddRange(new Control[]{agLabel,agBox,deLabel,deBox,note});agBox.Resize+=(a,b)=>B(ag,9,6,L(agBox.ClientSize.Width)-18,20);deBox.Resize+=(a,b)=>B(de,9,6,L(deBox.ClientSize.Width)-18,20);
   googleMode.CheckedChanged+=(a,b)=>de.Enabled=!googleMode.Checked;
   defaults.Click+=(a,b)=>{ag.Text="https://agatt-prod.sdis14.fr/register/index.php?a=gardeExercice";de.Text="https://formation.pompiers-14.org/";};
   Action layoutServices=()=>{int w=Math.Max(300,L(servicesScroll.ClientSize.Width)-56);int m=20;int y=-L(servicesScroll.AutoScrollPosition.Y);B(serviceHeading,m,8-y,w,27);int statusH=TextHeight(statusInfo,w-40,25);int groupH=151+statusH;B(modeGroup,m,40-y,w,groupH);B(subMode,18,8,w-36,23);B(googleMode,16,33,w-32,27);B(dendreoMode,16,60,w-32,27);B(bothMode,16,87,w-32,27);B(statusConsent,16,115,w-32,28);B(statusInfo,18,143,w-40,statusH);int addrY=40+groupH+8;B(addressHeading,m,addrY-y,w,28);int noteH=TextHeight(note,w-32,24);B(addresses,m,addrY+33-y,w,145+noteH+8);B(agLabel,16,11,w-32,23);B(agBox,16,38,w-32,30);B(deLabel,16,77,w-32,23);B(deBox,16,104,w-32,30);B(note,16,141,w-32,noteH);servicesScroll.AutoScrollMinSize=new Size(0,D(addrY+33+145+noteH+12));};
   servicesScroll.Resize+=(a,b)=>layoutServices();
   var timingScroll=new Panel{Dock=DockStyle.Fill,AutoScroll=true,BackColor=UiCanvas};timingPage.Controls.Add(timingScroll);
   var timingHeading=TextLabel("Synchronisation automatique",15,FontStyle.Bold);timingScroll.Controls.Add(timingHeading);
   var schedulePanel=new RoundedPanel{BackColor=UiSurface,AccessibleName="Fréquence de synchronisation"};timingScroll.Controls.Add(schedulePanel);
   var daily=new PremiumRadioButton{Text="Tous les jours",AccessibleName="Tous les jours à une heure précise",Font=Ui(11)};
   var startup=new PremiumRadioButton{Text="À l’ouverture de session Windows",AccessibleName="À chaque ouverture de session Windows",Font=Ui(11)};
   var both=new PremiumRadioButton{Text="Ouverture de session + heure choisie",Font=Ui(11)};
   var manual=new PremiumRadioButton{Text="Manuellement uniquement",Font=Ui(11)};
   schedulePanel.Controls.AddRange(new Control[]{daily,startup,both,manual});
   var hour=new PremiumTimePicker(Ui(14,FontStyle.Bold),Ui(10,FontStyle.Regular));
   DateTime parsed;hour.Value=DateTime.Today.Add(DateTime.TryParseExact(autoSyncTime,"HH:mm",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out parsed)?parsed.TimeOfDay:TimeSpan.FromHours(7));
   schedulePanel.Controls.Add(hour);
   var hourLabel=TextLabel("Heure de synchronisation",10,FontStyle.Bold,true);schedulePanel.Controls.Add(hourLabel);var hourHelp=TextLabel("",9,FontStyle.Regular,true);schedulePanel.Controls.Add(hourHelp);Action timeValidity=()=>{bool valid=!hour.Enabled||hour.IsValid;hourHelp.Text=hour.RejectedEdit?"Saisie refusée · 00:00 à 23:59":valid?"":"Saisissez une heure entre 00:00 et 23:59";hourHelp.ForeColor=valid&&!hour.RejectedEdit?UiMuted:PremiumTheme.Text(PremiumTheme.Error);save.Enabled=valid;};hour.ValidityChanged+=(a,b)=>timeValidity();hour.EnabledChanged+=(a,b)=>timeValidity();
   var timingNote=new RoundedPanel{BackColor=PremiumTheme.Background(PremiumTheme.Soft),AccessibleName="Conditions de lancement"};timingScroll.Controls.Add(timingNote);
   var conditionsTitle=TextLabel("À savoir",12,FontStyle.Bold);timingNote.Controls.Add(conditionsTitle);
   var scheduleNote=TextLabel("",10,FontStyle.Regular,true);FlowText(scheduleNote);timingNote.Controls.Add(scheduleNote);
   var windowsNote=TextLabel("Le PC doit être actif et une session Windows ouverte. Un réveil depuis la veille n’est pas garanti. Vos réglages sont mémorisés pour ce compte.",10,FontStyle.Regular,true);FlowText(windowsNote);timingNote.Controls.Add(windowsNote);
   Action updateSchedule=()=>{hour.Enabled=daily.Checked||both.Checked;if(startup.Checked)scheduleNote.Text="Lancement à chaque ouverture de session, pas au déverrouillage.";
    else if(both.Checked)scheduleNote.Text="Deux déclencheurs. Les synchronisations rapprochées sont regroupées.";
    else if(manual.Checked)scheduleNote.Text="Aucun déclenchement automatique : lancez depuis le tableau de bord.";
    else scheduleNote.Text="Une synchronisation quotidienne. Un lancement manqué peut être rattrapé.";}
   ;
   foreach(var rb in new RadioButton[]{daily,startup,both,manual})rb.CheckedChanged+=(a,b)=>{if(((RadioButton)a).Checked)updateSchedule();};
   daily.Checked=autoSyncMode=="daily";startup.Checked=autoSyncMode=="startup";both.Checked=autoSyncMode=="both";manual.Checked=autoSyncMode=="manual";if(!startup.Checked&&!both.Checked&&!manual.Checked)daily.Checked=true;updateSchedule();
   Action layoutTiming=()=>{int w=Math.Max(300,L(timingScroll.ClientSize.Width)-56),m=20,y=-L(timingScroll.AutoScrollPosition.Y);B(timingHeading,m,12-y,w,27);B(schedulePanel,m,46-y,w,200);B(daily,16,9,w-32,30);B(startup,16,41,w-32,30);B(both,16,73,w-32,30);B(manual,16,105,w-32,30);B(hourLabel,18,144,w-180,25);B(hourHelp,18,169,w-180,21);B(hour,w-160,143,142,46);int noteY=42;B(conditionsTitle,16,10,w-32,27);int sh=TextHeight(scheduleNote,w-32,29);B(scheduleNote,16,noteY,w-32,sh);noteY+=sh+8;int wh=TextHeight(windowsNote,w-32,35);B(windowsNote,16,noteY,w-32,wh);noteY+=wh+13;B(timingNote,m,259-y,w,noteY);timingScroll.AutoScrollMinSize=new Size(0,D(259+noteY+15));};
   timingScroll.Resize+=(a,b)=>layoutTiming();scheduleNote.TextChanged+=(a,b)=>layoutTiming();
   dialog.Controls.Add(tabs);dialog.Controls.Add(footer);dialog.Controls.Add(top);
   dialog.AcceptButton=save;dialog.CancelButton=cancel;
   dialog.Shown+=(a,b)=>{layoutServices();layoutTiming();advancedLayout();advancedFooter();};
   if(previewPath!=null){if(previewPath.IndexOf("advanced",StringComparison.OrdinalIgnoreCase)>=0){selectTab(2);}if(previewPath.IndexOf("planification",StringComparison.OrdinalIgnoreCase)>=0){selectTab(1);if(previewPath.IndexOf("disabled",StringComparison.OrdinalIgnoreCase)>=0)manual.Checked=true;if(previewPath.IndexOf("custom",StringComparison.OrdinalIgnoreCase)>=0)hour.Value=DateTime.Today.AddHours(18).AddMinutes(35);if(previewPath.IndexOf("invalid",StringComparison.OrdinalIgnoreCase)>=0)hour.SetPreviewText("25:80");}dialog.Show();Application.DoEvents();Form menu=previewPath.IndexOf("open",StringComparison.OrdinalIgnoreCase)>=0?hour.OpenPopup():null;Application.DoEvents();using(Bitmap preview=new Bitmap(dialog.Width,dialog.Height)){dialog.DrawToBitmap(preview,new Rectangle(0,0,dialog.Width,dialog.Height));if(menu!=null){using(Bitmap m=new Bitmap(menu.Width,menu.Height)){menu.DrawToBitmap(m,new Rectangle(0,0,m.Width,m.Height));using(Graphics g=Graphics.FromImage(preview))g.DrawImageUnscaled(m,menu.Left-dialog.Left,menu.Top-dialog.Top);}}preview.Save(previewPath,System.Drawing.Imaging.ImageFormat.Png);}dialog.Close();return;}
   if(dialog.ShowDialog(this)!=DialogResult.OK)return;
   string selected=googleMode.Checked?"google-only":dendreoMode.Checked?"dendreo-only":"google-dendreo";
   string selectedSchedule=startup.Checked?"startup":both.Checked?"both":manual.Checked?"manual":"daily";
   string selectedTime=hour.Value.ToString("HH:mm",System.Globalization.CultureInfo.InvariantCulture);
   if(!first&&selected==syncMode&&selectedSchedule==autoSyncMode&&selectedTime==autoSyncTime&&statusConsent.Checked==monthlyPlanningStatus&&supportToggle.Checked==supportReports&&(!supportToggle.Checked||supportInput.Text.Trim()==supportContact)&&ag.Text.Trim()==agattUrl&&de.Text.Trim()==dendreoBaseUrl)return;
   SetBusy(true,"Enregistrement des paramètres...",false);
   try{var result=await Task.Run(()=>Request(new Dictionary<string,object>{{"action","save-profile"},{"syncMode",selected},{"agattUrl",ag.Text.Trim()},{"dendreoBaseUrl",de.Text.Trim()},{"autoSyncMode",selectedSchedule},{"autoSyncTime",selectedTime},{"monthlyPlanningStatus",statusConsent.Checked},{"supportReports",supportToggle.Checked},{"supportContact",supportToggle.Checked?supportInput.Text.Trim():""}}));if(!Flag(result,"ok")){ShowError(Convert.ToString(result["message"]));return;}bool sameAddresses=String.Equals(agattUrl,ag.Text.Trim(),StringComparison.OrdinalIgnoreCase)&&String.Equals(dendreoBaseUrl,de.Text.Trim(),StringComparison.OrdinalIgnoreCase);if(result.ContainsKey("profile"))ApplyDeployment(result["profile"] as Dictionary<string,object>);status.Text=Convert.ToString(result["message"]);setupPrompted=true;RefreshStatusInBackground(sameAddresses);}catch(Exception){ShowError("Impossible d’enregistrer les paramètres.");}finally{if(!IsDisposed&&!Disposing)SetBusy(false,"",false);}
  }
 }
 public bool ShowUninstallDialog(string previewPath=null){
  if(busy&&previewPath==null){ShowNotice("Opération en cours","Attendez la fin de la synchronisation ou de la mise à jour avant de désinstaller.",PremiumTheme.Warning);return false;}
  using(var dialog=new Form{Text="Désinstaller Assistant Planning",StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(Math.Min(D(580),Screen.PrimaryScreen.WorkingArea.Width-36),Math.Min(D(520),Screen.PrimaryScreen.WorkingArea.Height-50)),MinimumSize=new Size(Math.Min(D(475),Screen.PrimaryScreen.WorkingArea.Width-12),Math.Min(D(410),Screen.PrimaryScreen.WorkingArea.Height-12)),BackColor=UiCanvas,Font=Ui(10),ShowInTaskbar=false,AutoScaleMode=AutoScaleMode.None,FormBorderStyle=FormBorderStyle.Sizable,MinimizeBox=false,MaximizeBox=false}){
   dialog.Icon=Icon;
   var top=new Panel{Dock=DockStyle.Top,Height=D(72),BackColor=UiSurface};var title=TextLabel("Désinstaller Assistant Planning",18,FontStyle.Bold);var sub=TextLabel("Vous pouvez réinstaller le logiciel par la suite.",10,FontStyle.Regular,true);top.Controls.AddRange(new Control[]{title,sub});top.Resize+=(a,b)=>{B(title,20,9,L(top.ClientSize.Width)-40,31);B(sub,20,42,L(top.ClientSize.Width)-40,24);};
   var body=new Panel{Dock=DockStyle.Fill,BackColor=UiCanvas,AutoScroll=true};
   var card=new RoundedPanel{BackColor=UiSurface};body.Controls.Add(card);
   var heading=TextLabel("Que souhaitez-vous conserver ?",12,FontStyle.Bold);
   var keep=new PremiumRadioButton{Text="Conserver mes réglages et connexions (recommandé)",Checked=true,Font=Ui(10),AccessibleName="Conserver les données locales"};
   var remove=new PremiumRadioButton{Text="Supprimer aussi mes données locales",Font=Ui(10),AccessibleName="Supprimer les réglages, identifiants et historiques locaux"};
   var removeHelp=TextLabel("Les identifiants, préférences et historiques locaux seront supprimés. Les agendas en ligne restent intacts.",10,FontStyle.Regular,true);FlowText(removeHelp);
   var backup=new PremiumCheckBox{Text="Supprimer aussi la sauvegarde vérifiée",Checked=false,Font=Ui(10),AccessibleName="Supprimer la sauvegarde de version vérifiée"};
   var backupHelp=TextLabel("Les autres sauvegardes sont toujours conservées. Si aucune sauvegarde vérifiée ne peut être identifiée, cette option sera refusée.",9,FontStyle.Regular,true);FlowText(backupHelp);
   var guard=TextLabel("La désinstallation sera refusée si une opération ou une récupération est en cours, ou si les fichiers ne sont pas reconnus.",10,FontStyle.Bold,true);FlowText(guard);
   card.Controls.AddRange(new Control[]{heading,keep,remove,removeHelp,backup,backupHelp,guard});
   var bottom=new Panel{Dock=DockStyle.Bottom,Height=D(66),BackColor=UiSurface};var cancel=new PillButton{Text="Annuler",DialogResult=DialogResult.Cancel};StyleButton(cancel);var action=new PillButton{Text="Désinstaller",DialogResult=DialogResult.OK};StyleButton(action);action.ForeColor=PremiumTheme.Text(PremiumTheme.Error);bottom.Controls.AddRange(new Control[]{cancel,action});bottom.Resize+=(a,b)=>{int w=L(bottom.ClientSize.Width);B(cancel,w-246,13,105,38);B(action,w-131,13,114,38);};
   Action layout=()=>{int w=Math.Max(300,L(body.ClientSize.Width)-44),y=10;B(heading,16,y,w-32,29);y+=36;int h=ChoiceHeight(keep,w-32,34);B(keep,16,y,w-32,h);y+=h+5;h=ChoiceHeight(remove,w-32,31);B(remove,16,y,w-32,h);y+=h+3;h=TextHeight(removeHelp,w-50,36);B(removeHelp,34,y,w-50,h);y+=h+8;h=ChoiceHeight(backup,w-32,34);B(backup,16,y,w-32,h);y+=h+3;h=TextHeight(backupHelp,w-50,38);B(backupHelp,34,y,w-50,h);y+=h+10;h=TextHeight(guard,w-32,44);B(guard,16,y,w-32,h);y+=h+14;B(card,16,12,w,y);body.AutoScrollMinSize=new Size(0,D(y+24));};body.Resize+=(a,b)=>layout();
   dialog.Controls.Add(body);dialog.Controls.Add(bottom);dialog.Controls.Add(top);dialog.CancelButton=cancel;dialog.AcceptButton=cancel;dialog.Shown+=(a,b)=>{layout();cancel.Focus();};
   if(previewPath!=null){if(previewPath.IndexOf("purge",StringComparison.OrdinalIgnoreCase)>=0){remove.Checked=true;backup.Checked=true;}dialog.Show();Application.DoEvents();using(Bitmap bmp=new Bitmap(dialog.Width,dialog.Height)){dialog.DrawToBitmap(bmp,new Rectangle(0,0,bmp.Width,bmp.Height));bmp.Save(previewPath,System.Drawing.Imaging.ImageFormat.Png);}File.WriteAllText(previewPath+".metrics.txt","keep="+keep.Checked+";removeData="+remove.Checked+";removeBackup="+backup.Checked+";cancelDefault="+(dialog.AcceptButton==cancel));dialog.Close();return false;}
   if(dialog.ShowDialog(this)!=DialogResult.OK)return false;
   if((remove.Checked||backup.Checked)&&MessageBox.Show(this,"Les données locales et/ou la sauvegarde sélectionnées seront supprimées définitivement. Les agendas en ligne ne seront pas modifiés. Confirmez-vous ?","Confirmer la suppression locale",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return false;
   return LaunchUninstall(remove.Checked,backup.Checked);
  }
 }
 bool WriteUninstallDecision(string work,string nonce,string decision){
  try{string final=Path.Combine(work,"decision.json"),temp=Path.Combine(work,"decision-"+nonce+".tmp");byte[] bytes=Encoding.UTF8.GetBytes(json.Serialize(new Dictionary<string,object>{{"nonce",nonce},{"parentPid",Process.GetCurrentProcess().Id},{"decision",decision}}));using(var f=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){f.Write(bytes,0,bytes.Length);f.Flush(true);}File.Move(temp,final);return true;}catch{return false;}
 }
 bool LaunchUninstall(bool deleteData,bool deleteBackup){
  string root=Path.GetDirectoryName(typeof(MainForm).Assembly.Location).TrimEnd(Path.DirectorySeparatorChar);string expected=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Assistant Planning");
  if(File.Exists(Path.Combine(root,"DEV_ONLY"))||!String.Equals(root,expected,StringComparison.OrdinalIgnoreCase)){ShowNotice("Désinstallation indisponible","Cette copie de test ne peut pas désinstaller un logiciel.",PremiumTheme.Error);return false;}
  string nonce=Guid.NewGuid().ToString("N");string work=Path.Combine(Path.GetTempPath(),"assistant-planning-uninstall-"+nonce);Process worker=null;bool ready=false;
  try{
   if(Directory.Exists(work))throw new IOException();Directory.CreateDirectory(work);
   foreach(string file in new[]{"uninstall-assistant.ps1","recover-update.ps1"})File.Copy(Path.Combine(root,file),Path.Combine(work,file),false);
   string ps=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"System32","WindowsPowerShell","v1.0","powershell.exe");
   string args="-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File \""+Path.Combine(work,"uninstall-assistant.ps1")+"\" -InstallRoot \""+root+"\" -WorkRoot \""+work+"\" -Nonce "+nonce+" -ParentId "+Process.GetCurrentProcess().Id+(deleteData?" -DeleteData":"")+(deleteBackup?" -DeleteBackup":"");
   worker=Process.Start(new ProcessStartInfo(ps,args){WorkingDirectory=work,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden});
   using(var wait=new Form{Text="Vérification de la désinstallation",StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(D(440),D(126)),BackColor=UiSurface,Font=Ui(10),ShowInTaskbar=false,FormBorderStyle=FormBorderStyle.FixedDialog,ControlBox=false}){
    var note=TextLabel("Vérification des fichiers et opérations en cours…",11,FontStyle.Bold);var bar=new ProgressBar{Style=ProgressBarStyle.Marquee,MarqueeAnimationSpeed=24};B(note,20,20,400,40);B(bar,20,72,400,14);wait.Controls.AddRange(new Control[]{note,bar});
    var watch=Stopwatch.StartNew();var timer=new Timer{Interval=200};timer.Tick+=(a,b)=>{try{if(worker.HasExited||watch.ElapsedMilliseconds>=180000){WriteUninstallDecision(work,nonce,"cancel");timer.Stop();wait.Close();return;}string statusFile=Path.Combine(work,"status.json");if(File.Exists(statusFile)){var response=json.Deserialize<Dictionary<string,object>>(File.ReadAllText(statusFile,Encoding.UTF8));string state=Convert.ToString(response["state"]);if(state=="ready"||state=="failed"){ready=state=="ready"&&WriteUninstallDecision(work,nonce,"proceed");if(!ready)WriteUninstallDecision(work,nonce,"cancel");timer.Stop();wait.Close();return;}}}catch{}};
    wait.Shown+=(a,b)=>timer.Start();wait.ShowDialog(this);timer.Dispose();
   }
   if(!ready){ShowNotice("Désinstallation interrompue","La vérification n'a pas confirmé une désinstallation sûre. Le logiciel est conservé. Vérifiez les opérations en cours ou contactez l'assistance.",PremiumTheme.Warning);return false;}
   return true;
  }catch{ShowNotice("Désinstallation impossible","Aucun retrait confirmé. Vérifiez l'installation ou contactez l'assistance.",PremiumTheme.Error);return false;}finally{if(worker!=null)worker.Dispose();}
 }
 void MaybeShowSetup(){if(setupPending&&!setupPrompted&&!busy&&!IsDisposed){setupPending=false;setupPrompted=true;status.Text="Choisissez votre agenda, puis connectez AGATT et les services souhaités.";}} void ShowHistory(string previewPath=null){
  using(Form dialog=new Form{Text="Historique des synchronisations",StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(Math.Min(D(720),Screen.PrimaryScreen.WorkingArea.Width-36),Math.Min(D(540),Screen.PrimaryScreen.WorkingArea.Height-50)),MinimumSize=new Size(Math.Min(D(460),Screen.PrimaryScreen.WorkingArea.Width-12),Math.Min(D(320),Screen.PrimaryScreen.WorkingArea.Height-12)),BackColor=UiCanvas,Font=Ui(10),AutoScaleMode=AutoScaleMode.None,ShowInTaskbar=false}){
   dialog.Icon=Icon;
   var top=new Panel{Dock=DockStyle.Top,Height=D(76),BackColor=UiSurface};var title=TextLabel("Historique",19,FontStyle.Bold);var desc=TextLabel("Synchronisations, changements confirmés et actions à effectuer.",10,FontStyle.Regular,true);top.Controls.Add(title);top.Controls.Add(desc);
   top.Resize+=(a,b)=>{B(title,20,10,L(top.ClientSize.Width)-40,31);B(desc,21,43,L(top.ClientSize.Width)-42,26);};
   var content=new TextBox{Dock=DockStyle.Fill,Multiline=true,ReadOnly=true,BorderStyle=BorderStyle.None,Font=Ui(11),BackColor=UiSurface,ForeColor=UiInk,WordWrap=true,AccessibleName="Historique détaillé des synchronisations",ScrollBars=ScrollBars.Vertical};
   var lines=new List<string>();
   if(historyList.Items.Count<=1)lines.Add("Aucune synchronisation enregistrée. Les prochains résultats apparaîtront ici.");
   else foreach(var row in historyList.Items){
    string line=Convert.ToString(row).Replace("\a","·");
    if(line=="HISTORIQUE"&&lines.Count==0)continue;if(!line.StartsWith(" ")&&lines.Count>0)lines.Add("");
    lines.Add(line);
   }
   content.Lines=lines.ToArray();content.SelectionStart=0;content.SelectionLength=0;Action measureHistory=()=>{int width=Math.Max(1,content.ClientSize.Width-D(8));int measured=TextRenderer.MeasureText(content.Text,content.Font,new Size(width,100000),TextFormatFlags.WordBreak|TextFormatFlags.TextBoxControl|TextFormatFlags.NoPrefix).Height;content.ScrollBars=measured+D(8)>content.ClientSize.Height?ScrollBars.Vertical:ScrollBars.None;};content.Resize+=(a,b)=>measureHistory();dialog.Shown+=(a,b)=>measureHistory();
   var contentHost=new Panel{Dock=DockStyle.Fill,Padding=new Padding(D(20),D(14),D(20),D(14)),BackColor=UiCanvas};var historyCard=new RoundedPanel{Dock=DockStyle.Fill,BackColor=UiSurface,Padding=new Padding(D(18),D(20),D(18),D(12))};historyCard.Controls.Add(content);contentHost.Controls.Add(historyCard);
      var bottom=new Panel{Dock=DockStyle.Bottom,Height=D(62),BackColor=UiSurface};var close=new PillButton{Text="Fermer",DialogResult=DialogResult.OK};StyleButton(close,true);bottom.Controls.Add(close);var calendarButton=new PillButton{Text="Voir le calendrier Dendreo",Glyph="calendar",Subtle=true,AccessibleName="Consulter le calendrier Dendreo sans synchroniser"};StyleButton(calendarButton);calendarButton.AccessibleName="Consulter le calendrier Dendreo sans synchroniser";calendarButton.Visible=syncMode!="google-only";bottom.Controls.Add(calendarButton);calendarButton.Click+=(a,b)=>{if(previewPath!=null)return;dialog.Close();BeginInvoke((Action)OpenHistoryCalendar);};bottom.Resize+=(a,b)=>{B(close,L(bottom.ClientSize.Width)-136,12,116,38);B(calendarButton,20,12,Math.Min(235,L(bottom.ClientSize.Width)-170),38);};
   dialog.Controls.Add(contentHost);dialog.Controls.Add(bottom);dialog.Controls.Add(top);dialog.AcceptButton=close;dialog.CancelButton=close;
   if(previewPath!=null){dialog.Show();Application.DoEvents();using(Bitmap preview=new Bitmap(dialog.Width,dialog.Height)){dialog.DrawToBitmap(preview,new Rectangle(0,0,dialog.Width,dialog.Height));preview.Save(previewPath,System.Drawing.Imaging.ImageFormat.Png);}dialog.Close();return;}
   dialog.ShowDialog(this);
  }
 }
 Form BuildNoticeDialog(string title,string message,Color tone,string diagnostics,Size work){
  message=(message??"").Replace("\r\n","\n").Replace("\n",Environment.NewLine);title=title??"Assistant Planning";
  int width=Math.Min(D(message.Length>180?520:440),Math.Max(200,work.Width-36));
  var dialog=new Form{Text="Assistant Planning",StartPosition=FormStartPosition.CenterParent,BackColor=UiCanvas,Font=Ui(10),AutoScaleMode=AutoScaleMode.None,ShowInTaskbar=false,FormBorderStyle=FormBorderStyle.FixedDialog,MinimizeBox=false,MaximizeBox=false,Icon=Icon};
  var headerPanel=new Panel{Dock=DockStyle.Top,BackColor=UiSurface};var label=TextLabel(title,16,FontStyle.Bold);label.Name="noticeTitle";label.AutoEllipsis=false;label.ForeColor=PremiumTheme.Text(tone);
  int inset=D(18),textWidth=Math.Max(1,width-inset*2-D(8));var flags=TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix|TextFormatFlags.TextBoxControl;
  int titleHeight=TextRenderer.MeasureText(title,label.Font,new Size(textWidth,100000),flags).Height;
  int headerHeight=Math.Max(D(49),titleHeight+D(24));headerPanel.Height=headerHeight;label.SetBounds(inset,D(10),width-2*inset,headerHeight-D(20));headerPanel.Controls.Add(label);
  var detailBox=new TextBox{Name="noticeBody",Dock=DockStyle.Fill,Multiline=true,ReadOnly=true,BorderStyle=BorderStyle.None,BackColor=UiCanvas,ForeColor=UiInk,Font=Ui(11),WordWrap=true,Text=message,AccessibleName="Détails et prochaine action",TabStop=true,TabIndex=0};
  int footerHeight=D(57),paddingY=D(14),paddingBottom=D(12);int measured=TextRenderer.MeasureText(message.Length==0?" ":message,detailBox.Font,new Size(textWidth,100000),flags).Height+D(8);
  int available=Math.Max(32,work.Height-64-headerHeight-footerHeight-paddingY-paddingBottom);int bodyHeight=Math.Max(D(23),Math.Min(measured,available));bodyHeight=Math.Min(bodyHeight,available);
  detailBox.ScrollBars=measured>available?ScrollBars.Vertical:ScrollBars.None;
  var bottom=new Panel{Dock=DockStyle.Bottom,Height=footerHeight,BackColor=UiSurface};var close=new PillButton{Name="noticeClose",Text="Compris",DialogResult=DialogResult.OK,TabIndex=2};StyleButton(close,true);bottom.Controls.Add(close);int buttonWidth=Math.Min(D(116),Math.Max(88,width/3));close.SetBounds(width-inset-buttonWidth,D(10),buttonWidth,D(37));
  if(!String.IsNullOrWhiteSpace(diagnostics)){var details=new PillButton{Name="noticeDetails",Text="Diagnostic",TabIndex=1};StyleButton(details);details.SetBounds(inset,D(10),Math.Min(D(105),buttonWidth),D(37));details.Click+=(a,b)=>{using(Form more=BuildNoticeDialog("Détails de la synchronisation",diagnostics,PremiumTheme.Ink,null,work)){more.ShowDialog(dialog);}};bottom.Controls.Add(details);}
  var detailHost=new Panel{Dock=DockStyle.Fill,Padding=new Padding(inset,paddingY,inset,paddingBottom),BackColor=UiCanvas};detailHost.Controls.Add(detailBox);dialog.Controls.Add(detailHost);dialog.Controls.Add(bottom);dialog.Controls.Add(headerPanel);dialog.ClientSize=new Size(width,headerHeight+footerHeight+paddingY+paddingBottom+bodyHeight);dialog.AcceptButton=close;dialog.CancelButton=close;
  dialog.Shown+=(a,b)=>{close.Focus();detailBox.SelectionLength=0;detailBox.SelectionStart=0;};return dialog;
 }
 void ShowNotice(string title,string message,Color tone,string previewPath=null,string diagnostics=null){
  using(Form dialog=BuildNoticeDialog(title,message,tone,diagnostics,Screen.FromControl(this).WorkingArea.Size)){
   if(previewPath!=null){dialog.Show();Application.DoEvents();using(Bitmap preview=new Bitmap(dialog.Width,dialog.Height)){dialog.DrawToBitmap(preview,new Rectangle(0,0,dialog.Width,dialog.Height));preview.Save(previewPath,System.Drawing.Imaging.ImageFormat.Png);}var body=dialog.Controls.Find("noticeBody",true)[0] as TextBox;File.WriteAllText(previewPath+".metrics.txt","width="+dialog.Width+";height="+dialog.Height+";scroll="+body.ScrollBars+";body="+body.Height+";accept="+(dialog.AcceptButton!=null));dialog.Close();return;}
   dialog.ShowDialog(this);
  }
 }
 void ShowError(string message){
  status.ForeColor=PremiumTheme.Text(PremiumTheme.Error);status.Text=message;
  ShowNotice("Action à vérifier",message,PremiumTheme.Error);
 }
 public void PreviewSecondary(string name,string output){
  PreviewDesign("partial");if(name=="history")ShowHistory(output);else if(name=="credentials")ConfigureDendreo(output);else if(name=="notice-short")ShowNotice("Action à vérifier","Une synchronisation est déjà en cours.",PremiumTheme.Warning,output);else if(name=="notice-long")ShowNotice("Détails de la synchronisation",String.Join("\n\n",new string[]{"Google Agenda : synchronisation terminée.","Dendreo : connexion expirée. Reconnectez-vous depuis l’accueil.",String.Concat(System.Linq.Enumerable.Repeat("Le planning doit être vérifié avant de relancer. Les informations disponibles sont conservées.\n\n",22))}),PremiumTheme.Warning,output);else ShowNotice("Synchronisation partielle","Google Agenda : synchronisé (1 ajout, 1 retrait).\n\nDendreo : connexion expirée. Reconnectez-vous à Dendreo depuis l’accueil, puis relancez.",PremiumTheme.Warning,output,"Google Agenda : OK\nDendreo : connexion expirée.");
 }
 static bool Flag(Dictionary<string,object> value,string key){return value!=null&&value.ContainsKey(key)&&Convert.ToBoolean(value[key]);}
 bool Badge(Label label,string name,Dictionary<string,object> state){
  if(Flag(state,"skipped"))return ConnectionState(label)==ConnectionVisualState.Verified;
  bool gmailMissing=state!=null&&state.ContainsKey("reason")&&Convert.ToString(state["reason"])=="gmail_scope_required";
  bool connected=Flag(state,"connected")&&!Flag(state,"temporary")&&!gmailMissing;
  bool badConfiguration=state!=null&&state.ContainsKey("configured")&&!Flag(state,"configured");
  string reason=state!=null&&state.ContainsKey("reason")?Convert.ToString(state["reason"]):"";
  bool wrongIdentity=reason=="wrong_agent"||reason=="wrong_agenda"||reason=="account_mismatch";
  bool temporary=Flag(state,"temporary");bool reconnect=Flag(state,"reconnect")&&!temporary&&!String.IsNullOrEmpty(reason);
  ConnectionVisualState visual=badConfiguration||wrongIdentity?ConnectionVisualState.Error:connected?ConnectionVisualState.Verified:gmailMissing||reconnect?ConnectionVisualState.Attention:ConnectionVisualState.Pending;
  label.Text=badConfiguration?"Configuration indisponible":connected?"Connect\u00e9 et v\u00e9rifi\u00e9":gmailMissing?"Agenda OK - Gmail \u00e0 reconnecter":reason=="wrong_agent"?"Compte AGATT diff\u00e9rent":reason=="wrong_agenda"?"Agenda Dendreo diff\u00e9rent":reason=="account_mismatch"?"Compte Google diff\u00e9rent":reason=="account_unverified"?"Compte Google non confirm\u00e9":reason=="connection_interrupted"?"Connexion Google interrompue":reason=="operation_in_progress"?"V\u00e9rification en attente":temporary&&label==agattBadge?(reason=="agatt_page_missing"?"Planning non affich\u00e9":reason=="saved_session_unverified"?"Session non v\u00e9rifi\u00e9e":reason=="planning_unavailable"?"Planning temporairement indisponible":"Planning non v\u00e9rifi\u00e9"):temporary?"Service \u00e0 v\u00e9rifier":reconnect?"Session \u00e0 reconnecter":"Connexion n\u00e9cessaire";
  label.ForeColor=PremiumTheme.Text(visual==ConnectionVisualState.Error?PremiumTheme.Error:visual==ConnectionVisualState.Verified?PremiumTheme.Success:visual==ConnectionVisualState.Attention?PremiumTheme.Warning:UiMuted);
  SetConnectionState(label,visual);label.AccessibleDescription=label.Text;if(label==agattBadge&&!connected&&temporary)UpdateConnectionAction(label,false,"Vérifier","Vérifier AGATT automatiquement sans ouvrir une nouvelle fenêtre ni demander de connexion.");else if(label==agattBadge&&!connected&&wrongIdentity)UpdateConnectionAction(label,false,"Ouvrir AGATT","Ouvrir votre planning personnel AGATT.");else UpdateConnectionAction(label,connected);return connected;
 }
 void ApplyStatus(Dictionary<string,object> response){
  if(response.ContainsKey("profile"))ApplyDeployment(response["profile"] as Dictionary<string,object>); bool google=syncMode=="dendreo-only"||Badge(googleBadge,"Google",response["googleStatus"] as Dictionary<string,object>);
  bool agatt=Badge(agattBadge,"AGATT",response["agattStatus"] as Dictionary<string,object>);
  bool dendreo=syncMode=="google-only"||Badge(dendreoBadge,"Dendreo",response["dendreoStatus"] as Dictionary<string,object>);
  UpdateConnectionSummary();if(!profileCompatible){SetConnectionState(agattBadge,ConnectionVisualState.Pending);SetConnectionState(googleBadge,ConnectionVisualState.Pending);SetConnectionState(dendreoBadge,ConnectionVisualState.Pending);agattBadge.Text="Adresse à valider";googleBadge.Text="Non vérifié";dendreoBadge.Text="Non vérifié";reposCard.Enabled=false;}else reposCard.Enabled=true;
  bool targeted=Flag(Child(response,"agattStatus"),"skipped")||Flag(Child(response,"googleStatus"),"skipped")||Flag(Child(response,"dendreoStatus"),"skipped");lastCheck.Text=ScheduleSummary()+"\n"+(targeted?"Contrôle des services ajoutés le ":(google&&agatt&&dendreo?"Connexions vérifiées le ":"Contrôle le "))+DateTime.Now.ToString("dd/MM à HH:mm");
  deferredStatusPending=Flag(response,"statusDeferred");deferredStatusTimer.Stop();if(deferredStatusPending){lastCheck.Text=ScheduleSummary()+"\nVérification en attente d'une opération en cours.";if(deferredStatusAttempts<24)deferredStatusTimer.Start();}else{deferredStatusAttempts=0;var agattState=Child(response,"agattStatus");if(agatt)agattRetryAttempts=0;else if(profileCompatible&&Flag(agattState,"temporary")&&agattRetryAttempts<2){lastCheck.Text=ScheduleSummary()+"\nNouvelle vérification automatique d'AGATT.";deferredStatusTimer.Start();}}
  ApplyActivity(response,false);
  if(Flag(response,"setupRequired")&&!setupPrompted)setupPending=true;MaybeShowSetup();LayoutDashboard();
 }
 void ApplyActivity(Dictionary<string,object> response,bool restoreProfile){
  if(restoreProfile&&response.ContainsKey("profile"))ApplyDeployment(response["profile"] as Dictionary<string,object>);
  resultDetails="";resultDiagnostics="";status.Text="";
  var last=response.ContainsKey("lastRun")?response["lastRun"] as Dictionary<string,object>:null;
  if(last!=null){
   DateTimeOffset dt;string when=DateTimeOffset.TryParse(Field(last,"time"),out dt)?dt.ToLocalTime().ToString("dd/MM HH:mm"):"inconnue";
   bool partial=last.ContainsKey("status")&&Convert.ToString(last["status"])=="partial";
   lastRun.Text=ResultShort(last)+" · "+when;
   lastRun.ForeColor=PremiumTheme.Text(Flag(last,"ok")?PremiumTheme.Success:partial?PremiumTheme.Warning:PremiumTheme.Error);
   if(Child(last,"services")!=null&&Child(last,"services").Count>0)SetDashboardResult(last,BuildSyncNotice(last).Item2+"\n\n"+FormatSyncResult(last));else if(last.ContainsKey("message")&&!String.IsNullOrWhiteSpace(Convert.ToString(last["message"])))SetDashboardResult(last,Convert.ToString(last["message"]));
   else if(!Flag(last,"ok")&&last.ContainsKey("error"))status.Text="Blocage : "+Convert.ToString(last["error"]);
   else if(last.ContainsKey("summary")){var m=last["summary"] as Dictionary<string,object>;if(m!=null&&m.ContainsKey("guardsAnalyzed"))status.Text=Convert.ToString(m["guardsAnalyzed"])+" gardes analys\u00e9es";}
   status.ForeColor=String.IsNullOrWhiteSpace(resultDetails)?lastRun.ForeColor:UiInk;
  }
  if(last==null){resultDetails="";resultDiagnostics="";
   bool unavailable=Flag(response,"activityUnavailable");
   lastRun.Text=unavailable?"Dernier rapport local indisponible":"Pas encore de synchronisation";lastRun.ForeColor=UiMuted;
   status.Text=unavailable?"L’activité locale ne peut pas être entièrement relue. Les informations disponibles sont conservées.":profileCompatible?(RequiredConnectionsVerified()?"Lancez votre première synchronisation.":"Connectez les services nécessaires, puis lancez votre première synchronisation."):"Ouvrez Paramètres et corrigez le portail avant toute synchronisation.";
   status.ForeColor=UiMuted;
  }
  var dashboard=response.ContainsKey("dashboard")?response["dashboard"] as Dictionary<string,object>:null;
  var upcomingLines=new List<string>();
  if(dashboard!=null&&dashboard.ContainsKey("upcoming")){var rows=dashboard["upcoming"] as IEnumerable;if(rows!=null)foreach(var row in rows){var d=row as Dictionary<string,object>;if(d==null)continue;DateTime day;if(!DateTime.TryParse(Field(d,"date"),out day)||day.Date<DateTime.Today)continue;upcomingLines.Add(day.ToString("dd/MM")+" "+Field(d,"code")+" "+Field(d,"start"));if(upcomingLines.Count==3)break;}}
  if(upcomingLines.Count>0)upcoming.Text=String.Join("  ·  ",upcomingLines.ToArray());
  else if(dashboard!=null&&dashboard.ContainsKey("upcoming"))upcoming.Text="Aucune occupation à venir dans le planning conservé.";
  else upcoming.Text=last!=null||Flag(response,"activityUnavailable")?"Planning local indisponible.":"En attente du premier planning.";
  DateTimeOffset planningTime,reportTime;if(dashboard!=null&&DateTimeOffset.TryParse(Field(dashboard,"time"),out planningTime)&&last!=null&&DateTimeOffset.TryParse(Field(last,"time"),out reportTime)&&planningTime<reportTime.AddSeconds(-1))upcoming.Text+="\nDernier planning vérifié le "+planningTime.ToLocalTime().ToString("dd/MM à HH:mm")+".";
  historyList.Items.Clear(); if(dashboard!=null&&dashboard.ContainsKey("monthly")){var rows=dashboard["monthly"] as IEnumerable; if(rows!=null){historyList.Items.Add("BILAN DES GARDES PLANIFIÉES (période synchronisée)");foreach(var m in rows){var d=m as Dictionary<string,object>;if(d!=null&&d.ContainsKey("plannedMinutes")&&d.ContainsKey("month")&&d.ContainsKey("guards"))historyList.Items.Add("   "+FriendlyMonth(Field(d,"month"))+" : "+Field(d,"guards")+" gardes • "+(Convert.ToDouble(d["plannedMinutes"])/60).ToString("0.#")+" h prévues");}}} if(dashboard!=null&&dashboard.ContainsKey("uncertainDates")){var uncertain=dashboard["uncertainDates"] as IEnumerable;if(uncertain!=null){int count=0;foreach(var x in uncertain){if(count==0)historyList.Items.Add("OCCUPATIONS NON IMPORTÉES (codes ou horaires non confirmés)");historyList.Items.Add("   "+Convert.ToString(x));count++;}}} historyList.Items.Add("HISTORIQUE");var records=response.ContainsKey("history")?response["history"] as IEnumerable:null;
  if(records!=null)foreach(var row in records){var h=row as Dictionary<string,object>;if(h==null)continue;DateTimeOffset dt;var when=DateTimeOffset.TryParse(Field(h,"time"),out dt)?dt.ToLocalTime().ToString("dd/MM HH:mm"):"Date inconnue";historyList.Items.Add(when+" \u2022 "+ResultShort(h)+" · "+ResultMode(h));var serviceRows=h.ContainsKey("services")?h["services"] as Dictionary<string,object>:null;if(serviceRows!=null)foreach(var pair in serviceRows){var val=pair.Value as Dictionary<string,object>;if(val!=null&&val.ContainsKey("status")&&Convert.ToString(val["status"])!="disabled"){historyList.Items.Add("   "+ServiceName(pair.Key)+" : "+ServiceState(Convert.ToString(val["status"]))+(val.ContainsKey("message")?" · "+FriendlyDiagnostic(Convert.ToString(val["message"])):""));if(val.ContainsKey("action"))historyList.Items.Add("       "+FriendlyDiagnostic(Convert.ToString(val["action"])));}}var changes=h.ContainsKey("changes")?h["changes"] as IEnumerable:null;if(changes!=null){var conflicts=new Dictionary<string,int>();foreach(var change in changes){var c=change as Dictionary<string,object>;if(c==null)continue;string line="   "+Field(c,"service")+" : "+OperationLabel(Field(c,"operation"))+" • "+FriendlyDate(Field(c,"date"));if(Field(c,"operation")=="conflict"){if(!conflicts.ContainsKey(line))conflicts[line]=0;conflicts[line]++;}else historyList.Items.Add(line);}foreach(var conflict in conflicts)historyList.Items.Add(conflict.Key+(conflict.Value>1?" ("+conflict.Value+" signalements)":""));}}
  updatingRepos=true;reposCheck.Checked=Flag(response,"reposCompensatoire");updatingRepos=false; LayoutDashboard();
 }
}
internal sealed class Planning28Agenda:UserControl {
 sealed class Entry {public DateTime Day;public string Title,Hours,Start;public bool Unavailable,SourceOnly,Managed;public Rectangle Bounds;}
  sealed class Surface:Panel {
  public Surface(){DoubleBuffered=true;ResizeRedraw=true;SetStyle(ControlStyles.Selectable,true);TabStop=true;AccessibleName="Calendrier des 28 prochains jours";AccessibleDescription="Utilisez les flèches pour parcourir les jours et lire les événements.";}
  protected override bool IsInputKey(Keys keyData){Keys k=keyData&Keys.KeyCode;return k==Keys.Left||k==Keys.Right||k==Keys.Up||k==Keys.Down||k==Keys.Home||k==Keys.End||base.IsInputKey(keyData);}
 }
 readonly Surface canvas=new Surface();
 readonly TextBox detail=new TextBox();
 readonly ToolTip tooltip=new PremiumToolTip();
 readonly List<Entry> entries=new List<Entry>();
 readonly Rectangle[] days=new Rectangle[28];readonly Dictionary<DateTime,List<Entry>> dayEntries=new Dictionary<DateTime,List<Entry>>();readonly List<Entry> noEntries=new List<Entry>();
 readonly System.Globalization.CultureInfo french=System.Globalization.CultureInfo.GetCultureInfo("fr-FR");
 readonly DateTime first;readonly float scale,fonts;readonly HashSet<DateTime> conflictDays=new HashSet<DateTime>(),unverifiedDays=new HashSet<DateTime>(),ignoredDays=new HashSet<DateTime>();readonly bool explicitConflicts;readonly string source;readonly Dictionary<string,object> monthlyStatuses;int P(float n){return Math.Max(1,(int)Math.Round(n*scale));}Font F(float n,FontStyle style=FontStyle.Regular){return new Font("Segoe UI",n*fonts,style);}
 Entry selected;DateTime selectedDay=DateTime.MinValue;
 static string ManagedCalendarTitle(string title,bool managed){
  if(!managed)return title;
  string raw=(title??"").Trim();
  var m=Regex.Match(raw,@"^\u274c(?:\ufe0f)?\s*\[SDIS-BOT\]\s+([^\r\n]+) \(Congé payé\)\r?\n[^\r\n]{1,120}$");
  return m.Success?m.Groups[1].Value:Regex.Replace(raw,@"^(?:\u274c(?:\ufe0f)?\s*)?\[SDIS-BOT\]\s*","").Trim();
 }
 static string CompactCalendarTitle(string title,bool managed){string visual=Regex.Replace(title??"",@"\s+"," ").Trim();return managed?Regex.Replace(visual,@"^(Garde SDIS(?:[^-]*?)) - (?:Prévisionnelle|Planning validé|Mois en cours|Réalisé non validé|Réalisé validé)$","$1"):visual;}
 static string FormatHours(string start,string end,string title,bool fromAgatt){if(String.IsNullOrEmpty(start)||String.IsNullOrEmpty(end))return "Horaire non renseigné";if(start=="00:00"&&end=="00:00")return "Toute la journée";bool garde=(title??"").IndexOf("Garde",StringComparison.OrdinalIgnoreCase)>=0;bool overnight=(garde&&Regex.IsMatch(title??"",@"\b24\s*h\b",RegexOptions.IgnoreCase)&&start==end)||((fromAgatt||garde)&&String.CompareOrdinal(start,end)>0);return start+" – "+end+(overnight?" (lendemain)":"");}
 static string OverflowLabel(int hidden,bool wide){return "+ "+hidden+(wide?(hidden==1?" événement":" événements"):"");}
 public Planning28Agenda(Dictionary<string,object> response):this(response,1f,1f){} public Planning28Agenda(Dictionary<string,object> response,float dpi,float fontScale){scale=dpi;fonts=fontScale;
  Font=F(10);BackColor=PremiumTheme.Background(PremiumTheme.Surface);
  first=DateTime.ParseExact(Value(response,"from"),"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture);source=Value(response,"source");monthlyStatuses=response.ContainsKey("monthlyStatuses")?response["monthlyStatuses"] as Dictionary<string,object>:null;explicitConflicts=response.ContainsKey("conflictDates")||source.Length>0;foreach(var pair in new[]{Tuple.Create("conflictDates",conflictDays),Tuple.Create("unverifiedDates",unverifiedDays),Tuple.Create("ignoredDates",ignoredDays)})if(response.ContainsKey(pair.Item1))foreach(var v in Items(response[pair.Item1])){DateTime d;if(DateTime.TryParseExact(Convert.ToString(v),"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out d))pair.Item2.Add(d);}
  foreach(object item in Items(response.ContainsKey("events")?response["events"]:null)){
   var ev=item as Dictionary<string,object>;if(ev==null)continue;
   bool managed=ev.ContainsKey("botOwned")&&Convert.ToBoolean(ev["botOwned"])&&ev.ContainsKey("indispo")&&Convert.ToBoolean(ev["indispo"]);string start=Value(ev,"startTime"),end=Value(ev,"endTime"),title=ManagedCalendarTitle(Value(ev,"text"),managed);
   foreach(object raw in Items(ev.ContainsKey("dates")?ev["dates"]:null)){
    DateTime day;if(!DateTime.TryParseExact(Convert.ToString(raw),"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out day))continue;
    if(day<first||day>=first.AddDays(28))continue;
    entries.Add(new Entry{Day=day,Title=String.IsNullOrWhiteSpace(title)?"Événement sans intitulé":title,Start=start,Hours=FormatHours(start,end,title,source=="agatt"||(ev.ContainsKey("sourceOnly")&&Convert.ToBoolean(ev["sourceOnly"]))),Managed=managed,Unavailable=ev.ContainsKey("indispo")&&Convert.ToBoolean(ev["indispo"]),SourceOnly=ev.ContainsKey("sourceOnly")&&Convert.ToBoolean(ev["sourceOnly"])});
   }
  }
  entries.Sort((a,b)=>{int day=a.Day.CompareTo(b.Day);return day!=0?day:a.SourceOnly!=b.SourceOnly?(a.SourceOnly?-1:1):String.CompareOrdinal(a.Start,b.Start);});foreach(var e in entries){List<Entry> list;if(!dayEntries.TryGetValue(e.Day,out list)){list=new List<Entry>();dayEntries.Add(e.Day,list);}list.Add(e);}
  detail.Dock=DockStyle.Bottom;detail.Height=P(86);detail.Multiline=true;detail.ReadOnly=true;detail.ScrollBars=ScrollBars.Vertical;detail.BackColor=PremiumTheme.Background(PremiumTheme.Canvas);detail.BorderStyle=BorderStyle.None;detail.ForeColor=PremiumTheme.Text(PremiumTheme.Ink);detail.AccessibleName="D\u00e9tails du jour s\u00e9lectionn\u00e9";detail.TabStop=true;detail.Font=F(10);
  detail.Text="Cliquez sur un événement pour lire son intitulé complet, ou sur une date pour voir tout ce qui est prévu ce jour-là.";
  canvas.Dock=DockStyle.Fill;canvas.BackColor=PremiumTheme.Background(PremiumTheme.Surface);canvas.Paint+=PaintPlanning;canvas.MouseClick+=SelectEntry;canvas.MouseMove+=HoverEntry;
  var detailHost=new RoundedPanel{Dock=DockStyle.Bottom,Height=P(70),BackColor=PremiumTheme.Background(PremiumTheme.Canvas),Padding=new Padding(P(10),P(8),P(10),P(8))};detail.Dock=DockStyle.Fill;detailHost.Controls.Add(detail);Controls.Add(canvas);Controls.Add(detailHost);bool measuringDetail=false;Action measureDetail=()=>{if(measuringDetail||!detailHost.IsHandleCreated)return;measuringDetail=true;try{int width=Math.Max(1,detailHost.ClientSize.Width-detailHost.Padding.Horizontal-P(6));int needed=TextRenderer.MeasureText(detail.Text,detail.Font,new Size(width,100000),TextFormatFlags.WordBreak|TextFormatFlags.TextBoxControl|TextFormatFlags.NoPrefix).Height+detailHost.Padding.Vertical+P(8);int cap=Math.Max(P(70),Math.Min(P(126),ClientSize.Height/3));int height=Math.Max(P(54),Math.Min(cap,needed));if(detailHost.Height!=height)detailHost.Height=height;var bars=needed>height?ScrollBars.Vertical:ScrollBars.None;if(detail.ScrollBars!=bars)detail.ScrollBars=bars;}finally{measuringDetail=false;}};detail.TextChanged+=(a,b)=>measureDetail();detail.Resize+=(a,b)=>measureDetail();Resize+=(a,b)=>measureDetail();detailHost.HandleCreated+=(a,b)=>measureDetail();
    canvas.Resize+=(s,e)=>LayoutPlanning();
  canvas.Enter+=(s,e)=>{if(selectedDay==DateTime.MinValue)SelectDay(first);canvas.Invalidate();};
  canvas.Leave+=(s,e)=>canvas.Invalidate();
  canvas.KeyDown+=(s,e)=>{
   int n=selectedDay==DateTime.MinValue?0:(int)(selectedDay-first).TotalDays;
   if(e.KeyCode==Keys.Left)n--;else if(e.KeyCode==Keys.Right)n++;else if(e.KeyCode==Keys.Up)n-=7;else if(e.KeyCode==Keys.Down)n+=7;else if(e.KeyCode==Keys.Home)n=0;else if(e.KeyCode==Keys.End)n=27;else return;
   e.Handled=true;e.SuppressKeyPress=true;SelectDay(first.AddDays(Math.Max(0,Math.Min(27,n))));
  };
  LayoutPlanning();DateTime firstConflict=DateTime.MaxValue;foreach(DateTime day in conflictDays)if(day>=first&&day<first.AddDays(28)&&day<firstConflict)firstConflict=day;if(firstConflict==DateTime.MaxValue)foreach(DateTime day in unverifiedDays)if(day>=first&&day<first.AddDays(28)&&day<firstConflict)firstConflict=day;if(firstConflict!=DateTime.MaxValue)SelectDay(firstConflict);
 }
 static string Value(Dictionary<string,object> data,string key){return data.ContainsKey(key)?Convert.ToString(data[key]):"";}
 static IEnumerable Items(object value){return value as IEnumerable??new object[0];}
 List<Entry> ForDay(DateTime day){List<Entry> list;return dayEntries.TryGetValue(day,out list)?list:noEntries;}
 bool HasConflict(DateTime day){if(explicitConflicts)return conflictDays.Contains(day);var events=ForDay(day);return events.Exists(entry=>entry.Unavailable)&&events.Exists(entry=>!entry.Unavailable);}
 string MonthStatusText(DateTime day){
  if(monthlyStatuses==null)return "";string code=Value(monthlyStatuses,day.ToString("yyyy-MM",System.Globalization.CultureInfo.InvariantCulture));
  switch(code){case "previsionnelNonValide":return "AGATT : prévisionnel non validé";case "previsionnelValide":return "AGATT : prévisionnel validé";case "moisEnCours":return "AGATT : mois en cours";case "realiseNonValide":return "AGATT : réalisé non validé";case "realiseValide":return "AGATT : réalisé validé";default:return "";}
 }
 string ReviewText(DateTime day){return unverifiedDays.Contains(day)?(source=="dendreo"?"Créneau Dendreo à vérifier.":"Date non vérifiée."):"";}
 string ConflictText(DateTime day){return HasConflict(day)?"CONFLIT : date signalée par le bilan de synchronisation."+Environment.NewLine:String.IsNullOrEmpty(ReviewText(day))?"":ReviewText(day)+Environment.NewLine;}
 void LayoutPlanning(){
  foreach(var entry in entries)entry.Bounds=Rectangle.Empty;
  for(int index=0;index<28;index++){
   int col=index%7,row=index/7;
   int x=col*canvas.ClientSize.Width/7,y=row*canvas.ClientSize.Height/4;
   int right=(col+1)*canvas.ClientSize.Width/7,bottom=(row+1)*canvas.ClientSize.Height/4;
   Rectangle cell=new Rectangle(x+2,y+2,Math.Max(1,right-x-4),Math.Max(1,bottom-y-4));days[index]=cell;
   var events=ForDay(first.AddDays(index));
   int contentTop=HasConflict(first.AddDays(index))||unverifiedDays.Contains(first.AddDays(index))?P(42):P(27);
   int available=Math.Max(0,cell.Height-contentTop-3),count=Math.Min(events.Count,available/P(21));
   int reserved=count<events.Count?P(16):0;while(count>0&&(available-reserved)/count<P(21)){count--;reserved=P(16);}
   if(count==0&&events.Count>0&&events[0].SourceOnly&&available>=P(17)){count=1;reserved=0;}int cardHeight=count>0?Math.Min(P(100),(available-reserved)/count):0;
   for(int i=0;i<count;i++)events[i].Bounds=new Rectangle(cell.X+4,cell.Y+contentTop+i*cardHeight,Math.Max(1,cell.Width-8),Math.Max(1,cardHeight-3));
  }
  canvas.Invalidate();
 }
 void PaintPlanning(object sender,PaintEventArgs args){
  Graphics g=args.Graphics;g.Clear(PremiumTheme.Background(PremiumTheme.Surface));
  using(Font dayFont=F(9,FontStyle.Bold))using(Font eventFont=F(9))using(Font badgeFont=F(8,FontStyle.Bold))using(Font hoursFont=F(8)){
   for(int index=0;index<28;index++){
    Rectangle cell=days[index];DateTime date=first.AddDays(index);bool conflict=HasConflict(date);
    bool weekend=date.DayOfWeek==DayOfWeek.Saturday||date.DayOfWeek==DayOfWeek.Sunday;
    using(var brush=new SolidBrush(PremiumTheme.Background(conflict?Color.FromArgb(255,248,235):(weekend?PremiumTheme.Canvas:PremiumTheme.Surface))))g.FillRectangle(brush,cell);
    using(var outline=VisualShape.Round(new RectangleF(cell.X,cell.Y,cell.Width,cell.Height),6))using(var border=new Pen(Color.FromArgb(224,227,234)))g.DrawPath(border,outline);
    Rectangle heading=new Rectangle(cell.X+1,cell.Y+1,cell.Width-2,Math.Min(P(27),cell.Height-2));
    using(var brush=new SolidBrush(PremiumTheme.Background(date==DateTime.Today?Color.FromArgb(232,240,254):Color.FromArgb(245,247,249))))g.FillRectangle(brush,heading);
    TextRenderer.DrawText(g,(TextRenderer.MeasureText(date.ToString("ddd dd/MM",french),dayFont).Width>heading.Width-P(8)?date.ToString("dd/MM",french):date.ToString("ddd dd/MM",french)),dayFont,new Rectangle(heading.X+P(4),heading.Y+P(2),Math.Max(1,heading.Width-P(8)),P(24)),PremiumTheme.Text(date==DateTime.Today?PremiumTheme.AccentDeep:PremiumTheme.Ink),TextFormatFlags.NoPrefix|TextFormatFlags.EndEllipsis);
    if(conflict){
     TextRenderer.DrawText(g,"! CONFLIT",badgeFont,new Rectangle(cell.X+P(3),cell.Y+P(27),Math.Max(1,cell.Width-P(6)),P(17)),PremiumTheme.Text(PremiumTheme.Warning),TextFormatFlags.NoPrefix|TextFormatFlags.HorizontalCenter);
    }
    if(date==selectedDay)using(Pen pen=new Pen(SystemInformation.HighContrast?SystemColors.Highlight:Color.FromArgb(0,94,196),canvas.Focused?2:1)){Rectangle outline=cell;outline.Inflate(-3,-3);g.DrawRectangle(pen,outline);}
    var events=ForDay(date);int visible=0;
    foreach(var entry in events){
     if(entry.Bounds.IsEmpty)continue;visible++;
     Color color=PremiumTheme.Background(entry.SourceOnly?Color.FromArgb(255,235,199):entry.Unavailable?Color.FromArgb(252,232,230):PremiumTheme.Soft);
     using(var brush=new SolidBrush(color))using(var shape=VisualShape.Round(entry.Bounds,5))g.FillPath(brush,shape);
     using(var brush=new SolidBrush(entry.SourceOnly?Color.FromArgb(188,108,0):entry.Unavailable?Color.FromArgb(217,48,37):Color.FromArgb(26,115,232)))g.FillRectangle(brush,entry.Bounds.X,entry.Bounds.Y,3,entry.Bounds.Height);
     if(entry==selected)using(Pen pen=new Pen(SystemInformation.HighContrast?SystemColors.Highlight:Color.FromArgb(26,115,232),2))g.DrawRectangle(pen,entry.Bounds);
     Rectangle text=new Rectangle(entry.Bounds.X+P(5),entry.Bounds.Y+P(2),Math.Max(1,entry.Bounds.Width-P(9)),Math.Max(1,entry.Bounds.Height-P(4)));
     string hours=entry.Hours.Replace(" – ","–");if(TextRenderer.MeasureText(hours,hoursFont).Width>text.Width&&!String.IsNullOrWhiteSpace(entry.Start))hours=entry.Start;
     string visual=CompactCalendarTitle(entry.Title,entry.Managed);
     if(text.Height<P(31)){if(entry.SourceOnly){bool showHiddenInCard=events.Count>1&&!events.Exists(x=>x!=entry&&!x.Bounds.IsEmpty)&&entry.Bounds.Bottom>=cell.Bottom-P(16);string occupation=entry.Title.StartsWith("Repos",StringComparison.Ordinal)?"Repos":"Garde";string compact=occupation+" AGATT"+(showHiddenInCard?" +"+(events.Count-1):"");visual=TextRenderer.MeasureText(compact,eventFont).Width<=text.Width?compact:showHiddenInCard?occupation+" +"+(events.Count-1):occupation;}TextRenderer.DrawText(g,visual,eventFont,text,PremiumTheme.Text(PremiumTheme.Ink),TextFormatFlags.SingleLine|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix|TextFormatFlags.VerticalCenter);}
     else{TextRenderer.DrawText(g,hours,hoursFont,new Rectangle(text.X,text.Y,text.Width,P(15)),PremiumTheme.Text(PremiumTheme.Ink),TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix);Rectangle titleRect=new Rectangle(text.X,text.Y+P(15),text.Width,Math.Max(1,text.Height-P(15)));int line=TextRenderer.MeasureText("Ag",eventFont,Size.Empty,TextFormatFlags.SingleLine|TextFormatFlags.NoPadding).Height;TextFormatFlags titleFlags=TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix|(titleRect.Height<line*2?TextFormatFlags.SingleLine:TextFormatFlags.WordBreak);TextRenderer.DrawText(g,visual,eventFont,titleRect,PremiumTheme.Text(PremiumTheme.Ink),titleFlags);}
    }
    if(!conflict&&unverifiedDays.Contains(date))TextRenderer.DrawText(g,"À vérifier",badgeFont,new Rectangle(cell.X+P(3),cell.Y+P(27),Math.Max(1,cell.Width-P(6)),P(17)),PremiumTheme.Text(PremiumTheme.Warning),TextFormatFlags.NoPrefix);if(events.Count==0&&cell.Height>=P(54)&&!unverifiedDays.Contains(date))TextRenderer.DrawText(g,ignoredDays.Contains(date)?"TMJ ignorée":source=="google"||source=="agatt"?"Aucun suivi":"Libre",eventFont,new Rectangle(cell.X+P(5),cell.Y+P(34),Math.Max(1,cell.Width-P(10)),P(20)),Color.FromArgb(82,82,89),TextFormatFlags.NoPrefix);
    if(conflict)using(Pen pen=new Pen(Color.FromArgb(234,134,0),2))g.DrawRectangle(pen,cell);
    if(visible<events.Count&&cell.Height>=P(45)&&!(visible==1&&events[0].SourceOnly&&events[0].Bounds.Bottom>=cell.Bottom-P(16)))TextRenderer.DrawText(g,OverflowLabel(events.Count-visible,cell.Width>=P(115)),eventFont,new Rectangle(cell.X+P(4),Math.Max(cell.Y+P(27),cell.Bottom-P(20)),Math.Max(1,cell.Width-P(8)),P(18)),PremiumTheme.Text(PremiumTheme.AccentDeep),TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix);
   }
  }
 }
 void SelectEntry(object sender,MouseEventArgs args){canvas.Focus();
  foreach(var entry in entries)if(!entry.Bounds.IsEmpty&&entry.Bounds.Contains(args.Location)){
   selected=entry;selectedDay=entry.Day;detail.Text=ConflictText(entry.Day)+entry.Day.ToString("dddd dd MMMM yyyy",french)+(String.IsNullOrEmpty(MonthStatusText(entry.Day))?"":Environment.NewLine+MonthStatusText(entry.Day))+"  •  "+entry.Hours+Environment.NewLine+(entry.SourceOnly?"Source AGATT : ":entry.Unavailable?"Indisponibilit\u00e9 : ":"\u00c9v\u00e9nement : ")+entry.Title;canvas.AccessibleDescription=detail.Text;canvas.Invalidate();return;
  }
  for(int index=0;index<28;index++)if(days[index].Contains(args.Location)){SelectDay(first.AddDays(index));return;}
 }
 void SelectDay(DateTime day){
  selected=null;selectedDay=day;
  var text=new StringBuilder(selectedDay.ToString("dddd dd MMMM yyyy",french)+(HasConflict(selectedDay)?"  \u00b7  CONFLIT":""));
  var events=ForDay(selectedDay);var stateText=MonthStatusText(selectedDay);if(stateText.Length>0)text.Append(Environment.NewLine+stateText);
  if(unverifiedDays.Contains(selectedDay))text.Append(Environment.NewLine+ReviewText(selectedDay));if(ignoredDays.Contains(selectedDay))text.Append(Environment.NewLine+"TMJ ignorée.");if(events.Count==0&&!unverifiedDays.Contains(selectedDay)&&!ignoredDays.Contains(selectedDay))text.Append(Environment.NewLine+(source=="google"||source=="agatt"?"Aucune occupation suivie.":"Aucun événement prévu."));
  foreach(var entry in events)text.Append(entry.SourceOnly?Environment.NewLine+"Source AGATT : "+entry.Hours+" \u00b7 "+entry.Title:Environment.NewLine+entry.Hours+" \u00b7 "+(entry.Unavailable?"Indisponibilit\u00e9 : ":"\u00c9v\u00e9nement : ")+entry.Title);
  detail.Text=text.ToString();canvas.AccessibleDescription=text.ToString();canvas.Invalidate();
 }
 string hovered="";
 void HoverEntry(object sender,MouseEventArgs args){
  string text="";
  foreach(var entry in entries)if(!entry.Bounds.IsEmpty&&entry.Bounds.Contains(args.Location)){text=ConflictText(entry.Day)+entry.Hours+Environment.NewLine+(entry.SourceOnly?"Source AGATT : ":entry.Unavailable?"Indisponibilit\u00e9 : ":"\u00c9v\u00e9nement : ")+entry.Title;break;}
  if(String.IsNullOrEmpty(text))for(int index=0;index<28;index++)if(days[index].Contains(args.Location)&&HasConflict(first.AddDays(index))){text=ConflictText(first.AddDays(index))+"Cliquez sur la date pour voir tous les événements.";break;}
  if(text!=hovered){hovered=text;tooltip.SetToolTip(canvas,text);canvas.Cursor=String.IsNullOrEmpty(text)?Cursors.Default:Cursors.Hand;}
 }
 protected override void Dispose(bool disposing){if(disposing)tooltip.Dispose();base.Dispose(disposing);}
}
