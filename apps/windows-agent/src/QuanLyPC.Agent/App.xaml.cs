using System.Drawing;
using System.Windows;
using QuanLyPC.Agent.Services;
using Forms = System.Windows.Forms;

namespace QuanLyPC.Agent;

public partial class App : System.Windows.Application
{
    private Mutex? _singleInstanceMutex;
    private Forms.NotifyIcon? _trayIcon;
    private AgentWorkerService? _worker;
    private MainWindow? _mainWindow;
    private RemoteBannerWindow? _remoteBanner;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        _singleInstanceMutex = new Mutex(true, "Global\\QuanLyPC.Agent.SingleInstance", out var isNew);
        if (!isNew)
        {
            System.Windows.MessageBox.Show(
                "QuanLyPC Agent đang chạy trong khay hệ thống (System Tray).",
                "QuanLyPC Agent",
                MessageBoxButton.OK,
                MessageBoxImage.Information);
            Shutdown();
            return;
        }

        _worker = new AgentWorkerService();
        _mainWindow = new MainWindow(_worker);

        _worker.OnRemoteSessionChanged += session =>
        {
            Dispatcher.Invoke(() =>
            {
                if (session != null)
                {
                    _remoteBanner ??= new RemoteBannerWindow(_worker);
                    _remoteBanner.Show();
                }
                else
                {
                    _remoteBanner?.Hide();
                }
            });
        };

        SetupTrayIcon();
        _worker.Start();

        var startMinimized = e.Args.Contains("--minimized", StringComparer.OrdinalIgnoreCase);
        if (!startMinimized)
        {
            _mainWindow.Show();
        }
    }

    private void SetupTrayIcon()
    {
        var menu = new Forms.ContextMenuStrip();
        menu.Items.Add("Mở QuanLyPC Agent", null, (_, _) => ShowMainWindow());
        menu.Items.Add("Kiểm tra kết nối", null, async (_, _) =>
        {
            if (_worker != null) await _worker.TestConnectionAsync();
        });
        menu.Items.Add("Tạm dừng / Tiếp tục giám sát", null, (_, _) => _worker?.TogglePause());
        menu.Items.Add(new Forms.ToolStripSeparator());
        menu.Items.Add("Thoát hoàn toàn", null, (_, _) => ExitApp());

        _trayIcon = new Forms.NotifyIcon
        {
            Text = "QuanLyPC Agent",
            Icon = SystemIcons.Application,
            Visible = true,
            ContextMenuStrip = menu
        };
        _trayIcon.DoubleClick += (_, _) => ShowMainWindow();
    }

    private void ShowMainWindow()
    {
        if (_mainWindow == null) return;
        _mainWindow.Show();
        _mainWindow.WindowState = WindowState.Normal;
        _mainWindow.Activate();
    }

    private void ExitApp()
    {
        _trayIcon?.Dispose();
        _remoteBanner?.Close();
        _worker?.Dispose();
        _singleInstanceMutex?.ReleaseMutex();
        _singleInstanceMutex?.Dispose();
        Shutdown();
    }
}
