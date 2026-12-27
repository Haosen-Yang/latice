// Windows .NET Framework 4.7.2+, no NuGet dependencies. See scripts/package-harmony.mjs.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Tablet
{
    const string DefaultHap = @"entry\build\default\outputs\default\entry-default-signed.hap";
    internal const string Guide = "https://developer.huawei.com/consumer/cn/deveco-studio/";
    internal static string Project;
    internal static string Studio;
    internal static string OverrideHap;
    internal static string OverrideHdc;

    // Never extract over a project that may now contain a developer's signing settings.
    static string OpenProject(string testRoot)
    {
        var self = Assembly.GetExecutingAssembly();
        var resource = self.GetManifestResourceNames().SingleOrDefault(n => n.StartsWith("project-"));
        if (resource == null)
        {
            var root = AppDomain.CurrentDomain.BaseDirectory;
            if (File.Exists(Path.Combine(root, "build-profile.json5"))) return root;
            return Path.Combine(root, "harmony");
        }

        string parent = testRoot ?? Path.Combine(Environment.GetFolderPath(
            Environment.SpecialFolder.LocalApplicationData), @"latice\Huawei");
        string dir = Path.Combine(Path.GetFullPath(parent), resource);
        if (!Directory.Exists(dir))
        {
            string stage = dir + "-" + Guid.NewGuid().ToString("N").Substring(0, 8);
            using (var stream = self.GetManifestResourceStream(resource))
            using (var zip = new ZipArchive(stream, ZipArchiveMode.Read))
                zip.ExtractToDirectory(stage);
            try { Directory.Move(stage, dir); }
            catch (IOException) { if (!Directory.Exists(dir)) throw; }
        }
        return Path.Combine(dir, "harmony");
    }

    static bool ReadyProject(string folder)
    {
        return new[] { "build-profile.json5", @"AppScope\app.json5", @"entry\src\main\module.json5",
            @"entry\src\main\resources\rawfile\www\index.html" }.All(p => File.Exists(Path.Combine(folder, p)));
    }

    static string StudioIn(string root)
    {
        if (String.IsNullOrWhiteSpace(root)) return null;
        foreach (string exe in new[] { "devecostudio64.exe", "devecostudio.exe" })
        {
            var bin = Path.Combine(root.Trim('"'), "bin", exe);
            if (File.Exists(bin)) return bin;
        }
        return null;
    }

    internal static string FindStudio()
    {
        string home = StudioIn(Environment.GetEnvironmentVariable("DEVECO_STUDIO_HOME"));
        if (home != null) return home;
        foreach (var folder in new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86,
            Environment.SpecialFolder.LocalApplicationData })
        {
            var found = StudioIn(Path.Combine(Environment.GetFolderPath(folder), @"Huawei\DevEco Studio"));
            if (found != null) return found;
        }
        foreach (var hive in new[] { Registry.CurrentUser, Registry.LocalMachine })
        using (var list = hive.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"))
        {
            if (list == null) continue;
            foreach (string name in list.GetSubKeyNames().Where(s => s.IndexOf("DevEco", StringComparison.OrdinalIgnoreCase) >= 0))
            using (var item = list.OpenSubKey(name))
            {
                if (item == null) continue;
                string found = StudioIn(item.GetValue("InstallLocation") as string);
                if (found != null) return found;
            }
        }
        return null;
    }

    static string HdcPath()
    {
        if (OverrideHdc != null) return OverrideHdc;
        var sdk = Environment.GetEnvironmentVariable("DEVECO_SDK_HOME");
        var bundled = Studio == null ? null : Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(Studio)), "sdk");
        foreach (string root in new[] { bundled, sdk })
        {
            if (String.IsNullOrWhiteSpace(root)) continue;
            foreach (string suffix in new[] { @"default\openharmony\toolchains\hdc.exe", @"openharmony\toolchains\hdc.exe" })
            {
                var file = Path.Combine(root, suffix);
                if (File.Exists(file)) return file;
            }
        }
        return null;
    }

    // Structural check only. The real device verifies the signature, profile and device authorization.
    static bool HasSigningBlock(Stream file)
    {
        var tail = new byte[(int)Math.Min(file.Length, 65557)];
        file.Position = file.Length - tail.Length;
        new BinaryReader(file).Read(tail, 0, tail.Length);
        for (int i = tail.Length - 22; i >= 0; i--)
        {
            if (BitConverter.ToUInt32(tail, i) != 0x06054b50 || i + 22 + BitConverter.ToUInt16(tail, i + 20) != tail.Length) continue;
            long central = BitConverter.ToUInt32(tail, i + 16);
            if (central < 32 || central >= file.Length) return false;
            file.Position = central - 32;
            var r = new BinaryReader(file);
            int count = r.ReadInt32();
            long bytes = r.ReadInt64();
            var magic = Encoding.ASCII.GetString(r.ReadBytes(16));
            int version = r.ReadInt32();
            return count > 0 && bytes >= 32 + count * 12L && bytes <= central &&
                ((version == 3 && magic == "<hap sign block>") || (version == 2 && magic == "HAP Sig Block 42"));
        }
        return false;
    }

    public class AppInfo { public string bundleName { get; set; } }
    public class ModuleInfo { public string mainElement { get; set; } public string[] deviceTypes { get; set; } }
    public class Package { public AppInfo app { get; set; } public ModuleInfo module { get; set; } }

    internal static string Inspect(Stream file)
    {
        using (var zip = new ZipArchive(file, ZipArchiveMode.Read, true))
        {
            var required = new[] { "module.json", "ets/modules.abc", "resources.index", "resources/rawfile/www/index.html" };
            foreach (var name in required)
                if (zip.Entries.Count(e => e.FullName == name) != 1 || zip.GetEntry(name).Length < 1)
                    throw new InvalidDataException("缺少阅读资源或有重复文件，请重新构建。");
            var entry = zip.GetEntry("module.json");
            if (entry.Length > 1048576) throw new InvalidDataException("应用清单过大。");
            using (var reader = new StreamReader(entry.Open()))
            {
                var info = new JavaScriptSerializer().Deserialize<Package>(reader.ReadToEnd());
                if (info == null || info.app == null || info.app.bundleName != "com.moyu.tabletreader" ||
                    info.module == null || info.module.mainElement != "EntryAbility" ||
                    info.module.deviceTypes == null || !info.module.deviceTypes.Contains("tablet"))
                    throw new InvalidDataException("请选择 latice 平板工程生成的签名包。");
            }
        }
        if (!HasSigningBlock(file)) throw new InvalidDataException("未找到有效的签名块结构。请在 DevEco Studio 完成签名并重新构建。");
        file.Position = 0;
        using (var hash = SHA256.Create()) return Convert.ToBase64String(hash.ComputeHash(file));
    }

    static string Hdc(string exe, string args, int timeout)
    {
        var start = new ProcessStartInfo(exe, args) {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true,
            WorkingDirectory = Path.GetDirectoryName(exe)
        };
        using (var p = Process.Start(start))
        {
            var output = p.StandardOutput.ReadToEndAsync();
            var errors = p.StandardError.ReadToEndAsync();
            if (!p.WaitForExit(timeout) || !output.Wait(3000) || !errors.Wait(3000))
                throw new IOException("设备响应超时。请先检查平板上的状态，再重试。");
            if (p.ExitCode != 0) throw new IOException("hdc 返回错误。请检查授权、系统版本和设备签名。");
            return output.Result + "\n" + errors.Result;
        }
    }

    internal class State
    {
        internal string Hap, Hdc, Target, Digest;
        internal string DeviceStatus, PackageStatus;
        internal bool Ready { get { return Digest != null && Target != null; } }
    }

    static string[] Targets(string hdc)
    {
        return Hdc(hdc, "list targets", 12000).Split('\n').Select(s => s.Trim())
            .Where(s => Regex.IsMatch(s, @"^[A-Za-z0-9_][A-Za-z0-9_.:-]*$")).Distinct().ToArray();
    }

    internal static State Check()
    {
        var s = new State { Hdc = HdcPath(), Hap = OverrideHap ?? Path.Combine(Project, DefaultHap) };
        if (!File.Exists(s.Hap)) s.PackageStatus = "未找到签名包。首次安装请用 DevEco Studio。";
        else try
        {
            using (var f = File.OpenRead(s.Hap)) s.Digest = Inspect(f);
            s.PackageStatus = "已核对应用、离线资源和签名块。证书由平板验证。";
        }
        catch (InvalidDataException e) { s.PackageStatus = e.Message; }
        catch (Exception) { s.PackageStatus = "无法读取 HAP，请等待构建结束并选择完整的文件。"; }
        if (!File.Exists(s.Hdc)) s.DeviceStatus = "未找到 hdc。请选择华为官方开发工具。";
        else try
        {
            var devices = Targets(s.Hdc);
            s.DeviceStatus = String.Format("检测到 {0} 台设备。", devices.Length);
            if (devices.Length == 1) s.Target = devices[0];
            else s.DeviceStatus += "请只连接目标平板，开启 USB 调试并授权。";
        }
        catch (Exception) { s.DeviceStatus = "无法读取设备列表。请在 DevEco Studio 检查连接。"; }
        return s;
    }

    static bool Success(string output)
    {
        return Regex.IsMatch(output, @"\bsuccess(?:ful(?:ly)?)?\b", RegexOptions.IgnoreCase)
            && !Regex.IsMatch(output, @"fail|error|denied|not\s+success", RegexOptions.IgnoreCase);
    }

    internal static string Install(State s)
    {
        if (!s.Ready) throw new InvalidOperationException("请先检查签名包和设备。");
        using (var f = File.OpenRead(s.Hap))
        {
            if (Inspect(f) != s.Digest || !Targets(s.Hdc).SequenceEqual(new[] { s.Target }))
                throw new IOException("设备或安装包已经更换。请重新检查后确认。");
            string target = "-t " + s.Target;
            if (!Success(Hdc(s.Hdc, target + " install -r \"" + s.Hap + "\"", 180000)))
                throw new IOException("平板未确认安装成功。请核对华为签名、授权设备和系统版本。");
            try
            {
                if (Success(Hdc(s.Hdc, target + " shell aa start -a EntryAbility -b com.moyu.tabletreader", 20000)))
                    return "安装完成，已请求平板启动 latice。";
            }
            catch (Exception) { /* Installation succeeded. Do not offer a second installation. */ }
            return "安装完成。未确认自动启动，请在平板桌面打开 latice。";
        }
    }

    internal const string Confirmation = "将通过 USB 在唯一连接的设备上安装 latice。若已安装，将尝试覆盖更新。\n请先备份书库并确认目标平板与安装包来源。助手不会主动卸载。";

    [STAThread]
    internal static int Main(string[] args)
    {
        try
        {
            if (args.Length == 2 && args[0] == "--extract-to")
                return ReadyProject(OpenProject(args[1])) ? 0 : 1;
            if (args.Length == 4 && (args[0] == "--check" || args[0] == "--install"))
            {
                if (Console.IsOutputRedirected)
                    Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true });
                Project = Path.GetFullPath(args[1]);
                OverrideHap = args[2] == "-" ? null : Path.GetFullPath(args[2]);
                OverrideHdc = args[3] == "-" ? null : Path.GetFullPath(args[3]);
                Studio = FindStudio();
                var result = Check();
                Console.WriteLine(result.PackageStatus);
                Console.WriteLine(result.DeviceStatus);
                if (args[0] == "--check")
                {
                    bool noBuild = !File.Exists(result.Hap) && OverrideHap == null;
                    return (noBuild || result.Digest != null) && (OverrideHdc == null || File.Exists(result.Hdc)) ? 0 : 1;
                }
                if (!result.Ready) return 1;
                Console.WriteLine(Confirmation + "\n确认请输入 INSTALL，然后按回车。其他输入取消。");
                if (Console.ReadLine() != "INSTALL") return 2;
                Console.WriteLine(Install(result));
                return 0;
            }
            if (args.Length != 0) return 2;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Project = OpenProject(null);
            if (!ReadyProject(Project)) throw new IOException("未找到完整工程。请完整解压开发工程或使用独立安装助手。");
            Studio = FindStudio();
            Application.Run(new Wizard());
            return 0;
        }
        catch (Exception e)
        {
            if (args.Length != 0) Console.Error.WriteLine(e.Message);
            else MessageBox.Show(e.Message, "latice · 无法打开安装助手", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 1;
        }
    }
}

internal sealed class Wizard : Form
{
    Label tools, device, package, detail;
    Button primary;
    Tablet.State state;

    Label Line(string title, int top, int height, float size, bool bold)
    {
        var line = new Label { Text = title, Left = 27, Top = top, Width = 548, Height = height,
            Font = new Font(Font.FontFamily, size, bold ? FontStyle.Bold : FontStyle.Regular),
            ForeColor = bold ? Color.FromArgb(30, 34, 39) : Color.FromArgb(70, 77, 86), UseMnemonic = false,
            AutoEllipsis = true };
        Controls.Add(line);
        return line;
    }

    Button ActionButton(string title, int left, int top, int width, EventHandler action)
    {
        var button = new Button { Text = title, Left = left, Top = top, Width = width, Height = 39,
            UseVisualStyleBackColor = true };
        button.Click += action;
        Controls.Add(button);
        return button;
    }

    internal Wizard()
    {
        Text = "latice  ·  华为平板安装助手";
        Font = new Font("Microsoft YaHei UI", 10);
        AutoScaleMode = AutoScaleMode.Dpi;
        AutoScaleDimensions = new SizeF(96, 96);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        BackColor = Color.White;
        ClientSize = new Size(600, 505);
        StartPosition = FormStartPosition.CenterScreen;
        Line("将 latice 装到华为平板", 21, 43, 18, true);
        Line("适用于 HarmonyOS 5.0 及以上。安装完成后可以拔线，独立阅读。", 68, 30, 10, false);
        tools = Line("", 111, 28, 10, true);
        device = Line("", 142, 28, 10, false);
        package = Line("", 173, 49, 10, false);
        Line("首次安装", 231, 29, 11, true);
        Line("1.  连接平板，打开 USB 调试并在平板上确认授权。\n2.  打开工程，进入 Project Structure → Signing Configs，\n      勾选 Automatically generate signature，按华为提示登录。\n3.  在 DevEco Studio 选中平板，点 Run ▶ 即可安装。", 264, 106, 10, false);
        var path = Line(Tablet.Project, 370, 30, 9, false);
        new ToolTip().SetToolTip(path, Tablet.Project);
        ActionButton("工程目录", 27, 407, 91, delegate { Open(Tablet.Project, ""); });
        ActionButton("选择工具", 122, 407, 91, delegate { Choose(false); });
        ActionButton("选择 HAP", 217, 407, 91, delegate { Choose(true); });
        ActionButton("刷新", 312, 407, 70, delegate { RefreshState(); });
        primary = ActionButton("", 391, 407, 181, delegate { Proceed(); });
        detail = Line("正在检查本机工具和设备…", 460, 37, 9, false);
        Shown += delegate { RefreshState(); };
    }

    void Open(string file, string args)
    {
        try { Process.Start(new ProcessStartInfo(file, args) { UseShellExecute = true }); }
        catch (Exception) { MessageBox.Show(this, "无法打开。请检查程序路径，或在官方工具中手动打开工程。"); }
    }

    void Choose(bool hap)
    {
        using (var picker = new OpenFileDialog())
        {
            picker.Title = hap ? "选择自己构建的 latice 签名包" : "请选择华为官方安装目录中的 DevEco Studio 或 hdc";
            picker.Filter = hap ? "应用安装包|*.hap" : "DevEco Studio 或 hdc|devecostudio64.exe;devecostudio.exe;hdc.exe";
            if (picker.ShowDialog(this) != DialogResult.OK) return;
            if (hap) Tablet.OverrideHap = picker.FileName;
            else if (Path.GetFileName(picker.FileName).Equals("hdc.exe", StringComparison.OrdinalIgnoreCase))
                Tablet.OverrideHdc = picker.FileName;
            else
            {
                Tablet.Studio = picker.FileName;
                Tablet.OverrideHdc = null;
            }
            RefreshState();
        }
    }

    void RefreshState()
    {
        if (Tablet.Studio == null) Tablet.Studio = Tablet.FindStudio();
        Enabled = false;
        detail.Text = "正在检查签名包和设备…";
        ThreadPool.QueueUserWorkItem(delegate
        {
            var current = Tablet.Check();
            if (!IsDisposed) BeginInvoke((Action)delegate
            {
                state = current;
                tools.Text = Tablet.Studio != null ? "已找到 DevEco Studio" : "尚未找到 DevEco Studio";
                device.Text = state.DeviceStatus;
                package.Text = state.PackageStatus;
                primary.Text = state.Ready ? "安装到平板…" : Tablet.Studio != null ? "打开 DevEco 工程" : "前往华为官网下载";
                detail.Text = state.Ready ? "请核对平板和安装包来源，下一步将请求确认。" : "若已在 DevEco Studio 安装成功，无需再次安装。";
                Enabled = true;
            });
        });
    }

    void Proceed()
    {
        if (!state.Ready)
        {
            if (Tablet.Studio != null) Open(Tablet.Studio, "\"" + Tablet.Project.TrimEnd('\\') + "\"");
            else Open(Tablet.Guide, "");
            return;
        }
        if (MessageBox.Show(this, Tablet.Confirmation + "\n\n" + state.Hap + "\n\n确认开始安装？", Text,
            MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
        Enabled = false;
        detail.Text = "正在安装。请保持平板连接，留意授权提示。";
        ThreadPool.QueueUserWorkItem(delegate
        {
            string result;
            try { result = Tablet.Install(state); }
            catch (Exception e) { result = e.Message; }
            if (!IsDisposed) BeginInvoke((Action)delegate
            {
                Enabled = true;
                MessageBox.Show(this, result, Text);
                RefreshState();
            });
        });
    }
}
