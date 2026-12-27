using System;
using System.Diagnostics;
using System.IO;
using System.Drawing;
using System.Net;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyProduct("latice")]
[assembly: AssemblyDescription("latice 本机阅读服务")]
[assembly: AssemblyTitle("latice")]
[assembly: AssemblyVersion("0.1.0.0")]

internal static class Latice
{
    private const string RootUrl = "http://localhost:4173/";
    private static Process host;
    private static bool lan, checking;
    private static NotifyIcon tray;
    private static ToolStripMenuItem network;
    private static readonly string root = AppDomain.CurrentDomain.BaseDirectory;

    private static void Open(string page)
    {
        Process.Start(new ProcessStartInfo(RootUrl + page) { UseShellExecute = true });
    }

    private static string Start(bool share)
    {
        string node = Path.Combine(root, "runtime", "node.exe");
        string args = "server/desktop.mjs" + (checking ? " --verify" : share ? " --lan" : "");
        var config = new ProcessStartInfo(node, args) {
            WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true
        };
        config.EnvironmentVariables.Remove("NODE_OPTIONS");
        config.EnvironmentVariables.Remove("NODE_PATH");
        host = Process.Start(config);
        var read = host.StandardOutput.ReadLineAsync();
        if (!read.Wait(18000)) throw new TimeoutException("服务启动超时，请退出旧版后重试。");
        var line = read.Result ?? "";
        if (line == "OCCUPIED")
            throw new IOException("4173 端口已被其他程序或旧版占用。请退出原来的阅读服务，再打开 latice。");
        if (line.StartsWith("READY ")) {
            lan = share;
            return line.Substring(6);
        }
        if (line == "EXISTING" && !checking) return null;
        throw new IOException("本机阅读服务未能启动。请检查安装目录与可用空间。" + line);
    }

    private static void Stop()
    {
        if (host == null) return;
        using (var child = host) {
            host = null;
            if (!child.HasExited) {
                child.StandardInput.Close();
                child.WaitForExit(6000);
            }
        }
    }

    private static void UpdateMenu()
    {
        network.Text = lan ? "关闭局域网访问" : "开启局域网访问…";
        tray.Text = lan ? "latice · 已开启局域网" : "latice · 仅本机";
    }

    private static void SwitchNetwork(object sender, EventArgs args)
    {
        if (!lan && MessageBox.Show("只在可信 Wi-Fi 下开启。其他设备可以连接阅读服务。\n\n开启后，重新打开书架菜单里的「手机、平板与笔记备份」获取二维码。退出应用将关闭共享。", "允许局域网访问？", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
        try {
            bool requested = !lan;
            Stop();
            if (Start(requested) == null) { Application.Exit(); return; }
            UpdateMenu();
            Open("");
        } catch (Exception error) {
            MessageBox.Show(error.Message,"latice");
            Application.Exit();
        }
    }

    private static int Verify(string port)
    {
        using (var client = new WebClient()) {
            client.Proxy = null;
            var url = "http://127.0.0.1:" + port + "/";
            if (port == null || !client.DownloadString(url).Contains("<title>latice</title>")) return 12;
            if (!client.DownloadString(url + "api/network").Contains("\"localOnly\":true")) return 13;
            if (!client.DownloadString(url + "reader-sw.js").Contains("reader-pdf-")) return 14;
        }
        return 0;
    }

    [STAThread]
    private static int Main(string[] args)
    {
        checking = Array.IndexOf(args, "--verify") >= 0;
        try {
            string port = Start(false);
            if (checking) return Verify(port);
            Open(Array.IndexOf(args, "--note") >= 0 ? "?quick=note" : "");
            if (port == null) return 0;
            Application.EnableVisualStyles();
            using (tray = new NotifyIcon())
            using (var menu = new ContextMenuStrip())
            using (var timer = new Timer()) {
                tray.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                tray.DoubleClick += delegate { Open(""); };
                menu.Items.Add("打开 latice", null, delegate { Open(""); });
                menu.Items.Add("写随手记", null, delegate { Open("?quick=note"); });
                menu.Items.Add("查看书签笔记", null, delegate { Open("?quick=marks"); });
                menu.Items.Add(new ToolStripSeparator());
                network = (ToolStripMenuItem)menu.Items.Add("", null, SwitchNetwork);
                menu.Items.Add("退出 latice", null, delegate { Application.Exit(); });
                UpdateMenu();
                tray.ContextMenuStrip = menu;
                tray.Visible = true;
                timer.Interval = 2500;
                timer.Tick += delegate {
                    if (host == null || !host.HasExited) return;
                    timer.Stop();
                    MessageBox.Show("阅读服务已停止。请重新打开 latice。","latice");
                    Application.Exit();
                };
                timer.Start();
                Application.Run();
                tray.Visible = false;
            }
            return 0;
        } catch (Exception error) {
            if (!checking) MessageBox.Show(error.Message, "latice", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 11;
        } finally { Stop(); }
    }
}
