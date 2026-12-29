param([string]$Case="",[string]$NodeExe="",[string]$DependencyRoot="")
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
if(!(Test-Path "$root\DEV_ONLY")){throw 'Isolated checkout required'}
$fixture=Join-Path $root ('.startup-native-fixture-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($fixture);Set-Content "$fixture\DEV_ONLY" 'Synthetic startup native only'
New-Item -ItemType Directory -Force "$fixture\runtime\node","$fixture\tests\fixtures","$fixture\data\profiles\agatt","$fixture\data\profiles\dendreo","$fixture\assets"|Out-Null
Set-Content "$fixture\data\FIXTURE_ONLY" 'Synthetic data only'
# Copy only executable source and public assets, never user configuration or secrets.
Get-ChildItem $root -File -Filter '*.js'|ForEach-Object{Copy-Item -LiteralPath $_.FullName -Destination "$fixture\$($_.Name)"}
foreach($n in @('app-version.json')){Copy-Item "$root\$n" "$fixture\$n"}
Copy-Item "$root\tests\fixtures\startup-activity-preload.cjs" "$fixture\tests\fixtures\startup-activity-preload.cjs"
Copy-Item "$root\tests\fixtures\sync-mail-preload.cjs" "$fixture\tests\fixtures\sync-mail-preload.cjs"
Get-ChildItem "$root\assets" -File|ForEach-Object{Copy-Item -LiteralPath $_.FullName -Destination "$fixture\assets\$($_.Name)"}
$node=if($NodeExe){$NodeExe}else{Join-Path $root 'runtime\node\node.exe'}
Copy-Item -LiteralPath $node -Destination "$fixture\runtime\node\node.exe"
$env:NODE_PATH=if($DependencyRoot){$DependencyRoot}else{Join-Path $root 'node_modules'}
$env:SDIS_COLLEAGUES_TEST_DIR="$fixture\data"
$env:SDIS_DIAGNOSTIC_NO_WORKER='1';$env:SDIS_COMBINED_MAIL='1'
$utf8=New-Object Text.UTF8Encoding($false)
$cfg=@{agentId='p1';dendreoUrl='https://formation.pompiers-14.org/formateurs/42/agenda';profileConfigured=$true;syncMode='google-dendreo';autoSyncMode='manual'}
[IO.File]::WriteAllText("$fixture\data\colleague-config.json",($cfg|ConvertTo-Json -Compress),$utf8)
$stamp=[DateTime]::UtcNow.AddMinutes(-60).ToString('o')
$services=@{agatt=@{status='ok';tmjIgnored=14};google=@{status='ok'};dendreo=@{status='partial';message='Conflits Dendreo'};mail=@{status='ok'}}
$report=@{time=$stamp;dryRun=$false;ok=$false;status='partial';summary=@{guardsAnalyzed=12;googleUpdated=19};services=$services;results=@(@{changes=@(@{service='Dendreo';operation='conflict';date='2027-01-20'})})}
[IO.File]::WriteAllText("$fixture\data\last-real-sync.json",($report|ConvertTo-Json -Depth 8 -Compress),$utf8)
$history=@(@{time=$stamp;ok=$false;status='partial';services=$services;changes=@(@{service='Dendreo';operation='conflict';date='2027-01-20'})})
[IO.File]::WriteAllText("$fixture\data\sync-history.json",(ConvertTo-Json -InputObject $history -Depth 8 -Compress),$utf8)
$dashboard=@{time=$stamp;upcoming=@(@{date=[DateTime]::Today.AddDays(1).ToString('yyyy-MM-dd');code='G';start='08:00'});monthly=@();uncertainDates=@()}
[IO.File]::WriteAllText("$fixture\data\planning-dashboard.json",($dashboard|ConvertTo-Json -Depth 8 -Compress),$utf8)
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /reference:System.Security.dll /reference:Microsoft.CSharp.dll /out:"$fixture\SDIS-Collegues.exe" "$root\SDIS-Collegues.cs" "$root\ShortcutRepair.cs"
if($LASTEXITCODE){throw 'UI compile failed'}
$env:AP_NATIVE_RESULT_CASE=$Case
$code=@'
using System;using System.IO;using System.Reflection;using System.Windows.Forms;using System.Threading;using System.Diagnostics;using System.Drawing;
class StartupHarness{
 static Type type;static BindingFlags flags=BindingFlags.Instance|BindingFlags.NonPublic;static string root,data;
 static T F<T>(Form f,string n){return (T)type.GetField(n,flags).GetValue(f);}
 static string T(Form f,string n){return F<Label>(f,n).Text;}
 static bool Idle(Form f){return !F<bool>(f,"busy")&&F<Process>(f,"activeRequest")==null;}
 static void Pump(int ms){DateTime until=DateTime.UtcNow.AddMilliseconds(ms);while(DateTime.UtcNow<until){Application.DoEvents();Thread.Sleep(30);}}
 static void Until(Func<bool> cond,int ms,string name){DateTime end=DateTime.UtcNow.AddMilliseconds(ms);while(DateTime.UtcNow<end){Application.DoEvents();if(cond())return;Thread.Sleep(40);}throw new Exception("Timeout "+name);}
 static void Check(bool value,string name){if(!value)throw new Exception(name);}
 static bool Report(Form f){return T(f,"lastRun").StartsWith("Partielle")&&!T(f,"upcoming").Contains("premier planning")&&F<ListBox>(f,"historyList").Items.Count>1;}
 static bool Green(Form f,string key){return T(f,key)=="Connect\u00e9 et v\u00e9rifi\u00e9";}
 static void UseStartup(string state,int delay){Environment.SetEnvironmentVariable("NODE_OPTIONS","--require \""+Path.Combine(root,"tests","fixtures","startup-activity-preload.cjs").Replace("\\","/")+"\"");Environment.SetEnvironmentVariable("AP_STARTUP_STATE",state);Environment.SetEnvironmentVariable("AP_STARTUP_DELAY",delay.ToString());Environment.SetEnvironmentVariable("AP_STARTUP_COOKIE","1");}
 static void UseSync(){Environment.SetEnvironmentVariable("NODE_OPTIONS","--require \""+Path.Combine(root,"tests","fixtures","sync-mail-preload.cjs").Replace("\\","/")+"\"");Environment.SetEnvironmentVariable("SDIS_FIXTURE_MODE","success");Environment.SetEnvironmentVariable("SDIS_FIXTURE_PROFILE","google-dendreo");Environment.SetEnvironmentVariable("SDIS_AUDIT_FAULTS","{\"dendreo.conflict\":\"fixture conflict\"}");Environment.SetEnvironmentVariable("SDIS_AUDIT_WRITES","1");}
 static Form Open(bool skip){SynchronizationContext.SetSynchronizationContext(new WindowsFormsSynchronizationContext());var f=(Form)Activator.CreateInstance(type,new object[]{skip,false});f.Opacity=0;f.Show();return f;}
 static void StartupChecks(){
  UseStartup("success",1200);
  using(Form f=Open(false)){
   Until(()=>Report(f),12000,"local activity before network");
   Check(!Green(f,"dendreoBadge"),"Report was not restored before live check");Check(F<bool>(f,"busy"),"Controls not guarded during first load");
   Console.WriteLine("PASS native Shown restores persisted activity before slow live check");
   Until(()=>Idle(f)&&Green(f,"agattBadge")&&Green(f,"googleBadge")&&Green(f,"dendreoBadge"),40000,"three verified");
      Check(T(f,"lastCheck").Contains("Connexions v\u00E9rifi\u00E9es")&&Report(f),"Verified state/report lost");
   var oldText=T(f,"lastCheck");var profile=new System.Collections.Generic.Dictionary<string,object>{{"syncMode","google-dendreo"},{"agattUrl","https://agatt-prod.sdis14.fr/"},{"dendreoBaseUrl","https://formation.pompiers-14.org/"},{"compatible",true},{"autoSyncMode","startup"},{"autoSyncTime","07:00"}};
   type.GetMethod("ApplyDeployment",flags).Invoke(f,new object[]{profile});
   Check(T(f,"lastCheck").StartsWith("Ouverture de session\n")&&T(f,"lastCheck").Substring(T(f,"lastCheck").IndexOf('\n'))==oldText.Substring(oldText.IndexOf('\n')),"Schedule display delayed or live verification timestamp lost");
   Console.WriteLine("PASS saved schedule displayed immediately without network recheck");
   f.Close();Pump(300);
  }
  UseStartup("dendreo-expired",0);
  using(Form f=Open(true)){
   Until(()=>Idle(f)&&Green(f,"agattBadge")&&Green(f,"googleBadge")&&T(f,"dendreoBadge").Contains("reconnecter"),40000,"expired Dendreo");
   var action=(Button)F<Control>(f,"dendreoCard").Controls.Find("serviceAction",true)[0];
   Check(action.Text=="Reconnecter"&&Report(f),"Expired destination action/activity incorrect");
   Console.WriteLine("PASS native restart: expired Dendreo not green, Reconnecter explicit, other two verified, activity retained");
   f.Close();Pump(300);
  }
 }
 static void AgattRetryChecks(){
  UseStartup("agatt-retry-after-startup",0);File.WriteAllText(Path.Combine(data,"startup-calls"),"");
  using(Form f=Open(true)){
   Until(()=>Idle(f)&&!Green(f,"agattBadge")&&Green(f,"dendreoBadge"),40000,"initial temporary AGATT");
   var button=(Button)F<Control>(f,"agattCard").Controls["serviceAction"];
   Check(button.Visible&&button.Text=="V\u00e9rifier","Temporary AGATT offers the wrong action");
   Until(()=>Idle(f)&&Green(f,"agattBadge"),40000,"automatic second AGATT check");
   Check(!button.Visible&&Report(f),"AGATT verified or activity lost after automatic retry");
   Check(File.ReadAllText(Path.Combine(data,"startup-calls")).Split(new[]{"headless.agatt"},StringSplitOptions.None).Length==3,"AGATT must recover on exactly one automatic recheck");
   Console.WriteLine("PASS native slow AGATT initially unverified -> automatic retry -> verified, no visible login and activity retained");
   f.Close();Pump(300);
  }
 }
 static void CalendarChecks(){
  UseStartup("agatt-planning-stale",0);
  using(Form f=Open(true)){
   Until(()=>Idle(f)&&Green(f,"agattBadge")&&Green(f,"dendreoBadge"),40000,"retry planning on startup");
   Check(!F<Control>(f,"agattCard").Controls["serviceAction"].Visible&&!F<Control>(f,"dendreoCard").Controls["serviceAction"].Visible,"verified actions still visible");
   bool clicked=false;var timer=new System.Windows.Forms.Timer{Interval=100};
   timer.Tick+=(a,b)=>{foreach(Form other in Application.OpenForms)if(other!=f&&other.Text.Contains("Historique")){other.Opacity=0;var button=FindButton(other,"Consulter le calendrier Dendreo sans synchroniser");if(button==null){other.Close();break;}clicked=true;button.PerformClick();break;}};
   timer.Start();
   try{
    F<Button>(f,"historyButton").PerformClick();
    Until(()=>clicked&&Idle(f)&&F<Panel>(f,"calendarPreview").Visible,40000,"calendar click");
    Check(File.ReadAllText(Path.Combine(data,"startup-calls")).Contains("calendar.read"),"calendar read missing");
    Check(!File.Exists(Path.Combine(data,"sync.lock")),"calendar lock not released");
    Console.WriteLine("PASS native History -> Calendar button -> guarded read-only Dendreo -> visible 28-day calendar");
    type.GetMethod("BackToDashboard",flags).Invoke(f,null);
    Check(!F<Control>(f,"agattCard").Controls["serviceAction"].Visible,"verified action reappeared after calendar");
   }finally{timer.Stop();timer.Dispose();f.Close();Pump(300);}
  }
 }
 static Button FindButton(Control control,string accessible){foreach(Control child in control.Controls){Button button=child as Button;if(button!=null&&button.AccessibleName==accessible)return button;Button nested=FindButton(child,accessible);if(nested!=null)return nested;}return null;}
 static void SetProfile(string profile){
  string location=Path.Combine(data,"colleague-config.json");
  var json=new System.Web.Script.Serialization.JavaScriptSerializer();
  var cfg=json.Deserialize<System.Collections.Generic.Dictionary<string,object>>(File.ReadAllText(location));cfg["syncMode"]=profile;File.WriteAllText(location,json.Serialize(cfg));
 }
 static System.Collections.Generic.Dictionary<string,object> ReadProfile(){return new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<System.Collections.Generic.Dictionary<string,object>>(File.ReadAllText(Path.Combine(data,"colleague-config.json")));}
 static void HomeModeChecks(){
  SetProfile("google-dendreo");UseStartup("success",0);
  using(Form f=Open(true)){
   Until(()=>Idle(f)&&Green(f,"agattBadge")&&Green(f,"googleBadge")&&Green(f,"dendreoBadge"),40000,"initial connections");
   var choices=F<RadioButton[]>(f,"homeModes");Check(choices.Length==3&&choices[2].Checked,"Initial mode not visible");
   string beforeCalls=File.ReadAllText(Path.Combine(data,"startup-calls"));string[] modes={"google-only","dendreo-only","google-dendreo"};
   for(int i=0;i<3;i++){
    string mode=modes[i];choices[i].Checked=true;
    Until(()=>Idle(f)&&F<string>(f,"syncMode")==mode&&Green(f,"agattBadge")&&(mode=="dendreo-only"||Green(f,"googleBadge"))&&(mode=="google-only"||Green(f,"dendreoBadge")),40000,"saved mode "+mode);
    var cfg=ReadProfile();Check((string)cfg["syncMode"]==mode&&(string)cfg["agentId"]=="p1"&&(string)cfg["autoSyncMode"]=="manual"&&(string)cfg["dendreoUrl"]=="https://formation.pompiers-14.org/formateurs/42/agenda","Mode choice did not persist or changed existing settings");
    Check(choices[i].Checked&&F<Control>(f,"googleCard").Visible==(mode!="dendreo-only")&&F<Control>(f,"dendreoCard").Visible==(mode!="google-only"),"UI mode mismatches saved profile");
    Check(!File.Exists(Path.Combine(data,"sync.lock")),"Save lock not released");Console.WriteLine("PASS direct home choice persisted with unchanged existing settings: "+mode);
   }
   Check(File.ReadAllText(Path.Combine(data,"startup-calls"))==beforeCalls,"Mode changes rechecked sessions already verified");Console.WriteLine("PASS switching all three modes without reconnecting or rechecking verified sessions");
   choices[0].Checked=true;Until(()=>Idle(f)&&F<string>(f,"syncMode")=="google-only",40000,"google-only selected");
   var timestamps=F<System.Collections.Generic.Dictionary<Label,DateTime>>(f,"lastVerifiedAt");timestamps[F<Label>(f,"dendreoBadge")]=DateTime.UtcNow.AddMinutes(-6);
   File.WriteAllText(Path.Combine(data,"startup-calls"),"");choices[2].Checked=true;
   Until(()=>Idle(f)&&F<string>(f,"syncMode")=="google-dendreo"&&Green(f,"dendreoBadge")&&File.ReadAllText(Path.Combine(data,"startup-calls")).Contains("status.dendreo"),40000,"stale newly enabled Dendreo verified");
   var calls=File.ReadAllText(Path.Combine(data,"startup-calls"));Check(!calls.Contains("agatt")&&!calls.Contains("google")&&Green(f,"agattBadge")&&Green(f,"googleBadge"),"Newly added service rechecked unchanged services");Console.WriteLine("PASS stale re-enabled service verified alone; unchanged AGATT and Google preserved");
   choices[0].Checked=true;Until(()=>Idle(f)&&F<string>(f,"syncMode")=="google-only",10000,"rapid setup");
   timestamps[F<Label>(f,"dendreoBadge")]=DateTime.UtcNow.AddMinutes(-6);
   UseStartup("success",1800);choices[2].Checked=true;
   Until(()=>Idle(f)&&F<string>(f,"syncMode")=="google-dendreo",12000,"new mode saved before status");
   Until(()=>{try{using(var stream=new FileStream(Path.Combine(data,"sync.lock"),FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete))using(var reader=new StreamReader(stream))return reader.ReadToEnd().Contains("\"type\":\"status\"");}catch{return false;}},10000,"slow real status lock");
   bool unexpectedModal=false;var rapidTimer=new System.Windows.Forms.Timer{Interval=80};rapidTimer.Tick+=(a,b)=>{foreach(Form other in Application.OpenForms)if(other!=f){unexpectedModal=true;other.Opacity=0;other.DialogResult=DialogResult.Cancel;other.Close();break;}};rapidTimer.Start();
   try{
    choices[1].Checked=true;
    Until(()=>Idle(f)&&F<string>(f,"syncMode")=="dendreo-only",30000,"rapid second choice during slow status");
    Check(!unexpectedModal&&((string)ReadProfile()["syncMode"])=="dendreo-only"&&Report(f),"Rapid selection error or historic result lost");
    for(int k=0;k<6;k++){int pick=(k+2)%3;string target=modes[pick];choices[pick].Checked=true;Until(()=>Idle(f)&&F<string>(f,"syncMode")==target,30000,"rapid follow-up "+target);Check(!unexpectedModal&&((string)ReadProfile()["syncMode"])==target,"Rapid choice not persisted");}
    Console.WriteLine("PASS actual native mode controls: second choice during active slow verification, six further changes, no error dialog, exactly persisted mode and preserved report");
   }finally{rapidTimer.Stop();rapidTimer.Dispose();}
   Environment.Exit(0);
  }
 }
 static void FirstLaunchChecks(){
  File.WriteAllText(Path.Combine(data,"colleague-config.json"),"{}");UseStartup("success",0);
  using(Form f=Open(false)){
   Until(()=>Idle(f)&&F<Panel>(f,"homeModePanel").Visible,40000,"first launch home");Pump(800);
   Check(Application.OpenForms.Count==1,"First launch unexpectedly covers home with a modal");
   var choices=F<RadioButton[]>(f,"homeModes");Check(choices[2].Checked&&choices[0].Enabled&&choices[1].Enabled,"First launch destinations not usable");
   choices[0].Checked=true;Until(()=>Idle(f)&&F<string>(f,"syncMode")=="google-only",40000,"first-time Google choice");Check((string)ReadProfile()["syncMode"]=="google-only","First-time choice not saved");Check(!F<Control>(f,"dendreoCard").Visible,"Optional Dendreo still displayed");Console.WriteLine("PASS fresh installation: direct first launch choice without intrusive modal, mode saved");Environment.Exit(0);
  }
 }
 static void ResultCheck(string profile,string faults,string expectedSource,string expectedTitle){
  SetProfile(profile);UseStartup("success",0);
  using(Form f=Open(true)){
   Until(()=>Idle(f)&&Green(f,"agattBadge")&&(profile=="dendreo-only"||Green(f,"googleBadge"))&&(profile=="google-only"||Green(f,"dendreoBadge")),40000,"initial connection "+profile);
   UseSync();Environment.SetEnvironmentVariable("SDIS_FIXTURE_PROFILE",profile);Environment.SetEnvironmentVariable("SDIS_AUDIT_FAULTS",faults);
   bool modal=false;var timer=new System.Windows.Forms.Timer{Interval=100};timer.Tick+=(a,b)=>{foreach(Form other in Application.OpenForms)if(other!=f){modal=true;other.Opacity=0;other.DialogResult=DialogResult.Cancel;other.Close();break;}};timer.Start();
   try{
    type.GetField("deferredStatusPending",flags).SetValue(f,true);
    F<System.Windows.Forms.Timer>(f,"deferredStatusTimer").Start();
    F<Button>(f,"syncButton").PerformClick();
    Until(()=>Idle(f)&&F<Panel>(f,"calendarPreview").Visible,80000,"automatic result screen "+profile+" "+faults);Check(!modal,"Unexpected modal instead of direct agenda");
    var panel=F<Panel>(f,"calendarPreview");var title=(Label)panel.Controls.Find("resultTitle",true)[0];var mode=(Label)panel.Controls.Find("resultMode",true)[0];var source=(Label)panel.Controls.Find("resultAgendaSource",true)[0];
    Check(title.Text==expectedTitle,"Wrong outcome "+title.Text+" expected "+expectedTitle);
    Check(source.Text.StartsWith(expectedSource),"Wrong calendar source "+source.Text);
    Check(mode.Text.StartsWith("AGATT")&&(profile=="google-only"?!mode.Text.Contains("Dendreo"):profile=="dendreo-only"?!mode.Text.Contains("Google"):mode.Text.Contains("Dendreo")&&mode.Text.Contains("Google")),"Wrong selected mode");
    Check(expectedSource.StartsWith("Aucun")?panel.Controls.Find("resultUnavailable",true).Length==1&&panel.Controls.Find("resultAgenda",true).Length==0:panel.Controls.Find("resultAgenda",true).Length==1,"Calendar availability mismatch");
    Check(T(f,"lastRun").Contains(" \u00b7 "),"Actual summary/history unavailable");Check(!File.Exists(Path.Combine(data,"sync.lock")),"Sync lock was not released");
    // A settings/startup retry may have been queued before a sync. A result must cancel it.
    Check(!F<System.Windows.Forms.Timer>(f,"deferredStatusTimer").Enabled&&!F<bool>(f,"deferredStatusPending"),"Deferred status refresh not cancelled by sync completion");
    UseStartup("success",0);
    File.WriteAllText(Path.Combine(data,"startup-calls"),"");
    type.GetMethod("BackToDashboard",flags).Invoke(f,null);
    Pump(6300);
    Check(Idle(f),"Automatic connection check started on return to dashboard");
    Check(File.ReadAllText(Path.Combine(data,"startup-calls")).Length==0,"Network connection recheck occurred after synchronization");
    Check(!F<System.Windows.Forms.Timer>(f,"deferredStatusTimer").Enabled,"Automatic retry timer started after result");
    if(expectedTitle=="Termin\u00e9e avec conflit"){Check(Green(f,"agattBadge")&&Green(f,"dendreoBadge"),"A business conflict should preserve verified connections");}
    foreach(string service in new[]{"agatt","google","dendreo"}){
     var b=F<Label>(f,service+"Badge");
     bool icon=(bool)b.GetType().GetProperty("VerifiedIcon").GetValue(b,null);
     Check(icon==Green(f,service+"Badge"),"Icon state does not match verified status "+service);
     if(icon&&b.Visible)Check(b.AccessibleDescription.Contains("v\u00e9rifi\u00e9")&&b.Width<=100,"Status icon lacks accessible text or compact layout");
    }
    if(faults.Contains("Google session expiree"))Check(!Green(f,"googleBadge"),"Expired Google falsely green");
    if(faults.Contains("Dendreo non authentifie"))Check(!Green(f,"dendreoBadge"),"Expired Dendreo falsely green");
    if(faults.Contains("agatt.preflight"))Check(!Green(f,"agattBadge"),"Unverified AGATT falsely green");
    Console.WriteLine("PASS return to dashboard without network recheck, correct connection badges "+profile+" "+expectedTitle);
    Console.WriteLine("PASS native Synchroniser -> direct result "+profile+" / "+expectedTitle+" / "+expectedSource+" ("+faults+")");if(!String.IsNullOrEmpty(Environment.GetEnvironmentVariable("AP_NATIVE_RESULT_CASE")))Environment.Exit(0);
   }finally{timer.Stop();timer.Dispose();f.Close();Pump(300);}
  }
 }
 static void SyncChecks(){
  ResultCheck("google-dendreo","{\"dendreo.conflict\":\"fixture conflict\"}","Dendreo","Termin\u00e9e avec conflit");
  ResultCheck("google-only","{}","Google Agenda","Synchronisation termin\u00e9e");
  ResultCheck("dendreo-only","{}","Dendreo","Synchronisation termin\u00e9e");
  ResultCheck("google-dendreo","{\"google.preflight\":\"Google session expiree\"}","Dendreo","Synchronisation partielle");
  ResultCheck("google-dendreo","{\"dendreo.preflight\":\"Dendreo non authentifie\"}","Google Agenda","Synchronisation partielle");
  ResultCheck("google-dendreo","{\"google.preflight\":\"Google session expiree\",\"dendreo.preflight\":\"Dendreo non authentifie\"}","AGATT","Synchronisation interrompue");
  ResultCheck("google-dendreo","{\"agatt.preflight\":\"AGATT : planning temporairement indisponible\"}","Aucun agenda actuel","Synchronisation interrompue");
  ResultCheck("dendreo-only","{\"dendreo.conflict\":\"fixture conflict\"}","Dendreo","Termin\u00e9e avec conflit");
  SetProfile("google-dendreo");UseStartup("success",0);using(Form f=Open(true)){Until(()=>Idle(f)&&Green(f,"agattBadge")&&Green(f,"dendreoBadge"),40000,"reopen after actual runner");Check(T(f,"lastRun").Contains(" \u00b7 ")&&T(f,"lastCheck").Contains("Connexions v\u00e9rifi\u00e9es"),"Post-sync report lost after restart");Console.WriteLine("PASS native close/reopen after result: real local report retained");Environment.Exit(0);}
 }
 [STAThread]static int Main(){Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);root=AppDomain.CurrentDomain.BaseDirectory;data=Environment.GetEnvironmentVariable("SDIS_COLLEAGUES_TEST_DIR");if(!File.Exists(Path.Combine(root,"DEV_ONLY"))||!File.Exists(Path.Combine(data,"FIXTURE_ONLY")))return 9;type=Assembly.LoadFile(Path.Combine(root,"SDIS-Collegues.exe")).GetType("MainForm");try{string testCase=Environment.GetEnvironmentVariable("AP_NATIVE_RESULT_CASE");if(testCase=="home-mode")HomeModeChecks();else if(testCase=="first-launch")FirstLaunchChecks();else if(testCase=="google-expired")ResultCheck("google-dendreo","{\"google.preflight\":\"Google session expiree\"}","Dendreo","Synchronisation partielle");else if(testCase=="dendreo-expired")ResultCheck("google-dendreo","{\"dendreo.preflight\":\"Dendreo non authentifie\"}","Google Agenda","Synchronisation partielle");else if(testCase=="google-success")ResultCheck("google-only","{}","Google Agenda","Synchronisation termin\u00e9e");else if(testCase=="dendreo-success")ResultCheck("dendreo-only","{}","Dendreo","Synchronisation termin\u00e9e");else if(testCase=="both-conflict")ResultCheck("google-dendreo","{\"dendreo.conflict\":\"fixture conflict\"}","Dendreo","Termin\u00e9e avec conflit");else if(testCase=="both")ResultCheck("google-dendreo","{\"google.preflight\":\"Google session expiree\",\"dendreo.preflight\":\"Dendreo non authentifie\"}","AGATT","Synchronisation interrompue");else if(testCase=="agatt")ResultCheck("google-dendreo","{\"agatt.preflight\":\"AGATT : planning temporairement indisponible\"}","Aucun agenda actuel","Synchronisation interrompue");else if(testCase=="conflict-single")ResultCheck("dendreo-only","{\"dendreo.conflict\":\"fixture conflict\"}","Dendreo","Termin\u00e9e avec conflit");else{StartupChecks();AgattRetryChecks();CalendarChecks();SyncChecks();}Environment.Exit(0);return 0;}catch(Exception e){Console.Error.WriteLine(e);Environment.Exit(1);return 1;}}
}
'@
[IO.File]::WriteAllText("$fixture\harness.cs",$code,$utf8)
& $compiler /nologo /target:exe /platform:x64 /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /out:"$fixture\startup-harness.exe" "$fixture\harness.cs"
if($LASTEXITCODE){throw 'Harness compile failed'}
& "$fixture\startup-harness.exe";if($LASTEXITCODE){throw ('Startup harness failed: '+$fixture)}
"PASS native startup, expired destination, partial click, restart. Fixture: $fixture"
