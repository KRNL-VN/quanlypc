using System.ComponentModel;
using System.Windows;
using System.Windows.Media;
using QuanLyPC.Agent.Services;
using MediaColor = System.Windows.Media.Color;

namespace QuanLyPC.Agent;

public partial class MainWindow : Window
{
    private readonly AgentWorkerService _worker;

    public MainWindow(AgentWorkerService worker)
    {
        InitializeComponent();
        _worker = worker;

        TxtVersion.Text = $"Phiên bản {AgentWorkerService.AgentVersion} (.NET 10)";
        InputServerUrl.Text = _worker.Config.ServerUrl;
        ChkAutoStart.IsChecked = StartupManager.IsEnabled();

        _worker.OnLog += msg => Dispatcher.Invoke(() =>
        {
            ListLogs.Items.Insert(0, msg);
            if (ListLogs.Items.Count > 200) ListLogs.Items.RemoveAt(ListLogs.Items.Count - 1);
        });

        _worker.OnStateChanged += () => Dispatcher.Invoke(RefreshUi);
        RefreshUi();
    }

    protected override void OnClosing(CancelEventArgs e)
    {
        // Minimize to System Tray instead of killing monitoring
        e.Cancel = true;
        Hide();
    }

    private void RefreshUi()
    {
        TxtDeviceName.Text = _worker.Config.DeviceName ?? Environment.MachineName;
        TxtAccount.Text = _worker.IsPaired ? (_worker.Config.LinkedAccount ?? "Đã liên kết") : "Chưa liên kết";
        TxtLastSync.Text = _worker.LastSyncAt?.ToString("dd/MM/yyyy HH:mm:ss") ?? "Chưa đồng bộ";

        PanelPairing.Visibility = _worker.IsPaired ? Visibility.Collapsed : Visibility.Visible;
        BtnUnlink.IsEnabled = _worker.IsPaired;
        BtnTest.IsEnabled = _worker.IsPaired;
        BtnPause.Content = _worker.IsMonitoringPaused ? "Tiếp tục giám sát" : "Dừng giám sát";

        if (!_worker.IsPaired)
        {
            TxtStatus.Text = "Chưa liên kết";
            BadgeStatus.Background = new SolidColorBrush(MediaColor.FromRgb(241, 245, 249));
            TxtStatus.Foreground = new SolidColorBrush(MediaColor.FromRgb(71, 85, 105));
        }
        else if (_worker.IsMonitoringPaused)
        {
            TxtStatus.Text = "Đã tạm dừng";
            BadgeStatus.Background = new SolidColorBrush(MediaColor.FromRgb(254, 243, 199));
            TxtStatus.Foreground = new SolidColorBrush(MediaColor.FromRgb(146, 64, 14));
        }
        else if (_worker.IsConnected)
        {
            TxtStatus.Text = "Đang trực tuyến";
            BadgeStatus.Background = new SolidColorBrush(MediaColor.FromRgb(209, 250, 229));
            TxtStatus.Foreground = new SolidColorBrush(MediaColor.FromRgb(6, 95, 70));
        }
        else
        {
            TxtStatus.Text = "Đang kết nối lại...";
            BadgeStatus.Background = new SolidColorBrush(MediaColor.FromRgb(254, 226, 226));
            TxtStatus.Foreground = new SolidColorBrush(MediaColor.FromRgb(153, 27, 27));
        }
    }

    private async void BtnPair_Click(object sender, RoutedEventArgs e)
    {
        BtnPair.IsEnabled = false;
        try
        {
            var (ok, msg) = await _worker.PairAsync(InputServerUrl.Text, InputPairCode.Text);
            if (!ok)
            {
                System.Windows.MessageBox.Show(msg, "Liên kết thất bại", MessageBoxButton.OK, MessageBoxImage.Warning);
            }
            else
            {
                InputPairCode.Text = "";
            }
        }
        finally
        {
            BtnPair.IsEnabled = true;
            RefreshUi();
        }
    }

    private async void BtnTest_Click(object sender, RoutedEventArgs e)
    {
        BtnTest.IsEnabled = false;
        var ok = await _worker.TestConnectionAsync();
        BtnTest.IsEnabled = true;
        System.Windows.MessageBox.Show(
            ok ? "Kết nối máy chủ QuanLyPC ổn định!" : "Không thể kết nối tới máy chủ.",
            "Kiểm tra kết nối",
            MessageBoxButton.OK,
            ok ? MessageBoxImage.Information : MessageBoxImage.Warning);
    }

    private void BtnPause_Click(object sender, RoutedEventArgs e)
    {
        _worker.TogglePause();
    }

    private void BtnUnlink_Click(object sender, RoutedEventArgs e)
    {
        var confirm = System.Windows.MessageBox.Show(
            "Bạn có chắc muốn ngắt liên kết máy tính này khỏi tài khoản QuanLyPC?",
            "Xác nhận ngắt liên kết",
            MessageBoxButton.YesNo,
            MessageBoxImage.Question);

        if (confirm == MessageBoxResult.Yes)
        {
            _worker.Unlink();
        }
    }

    private void ChkAutoStart_Changed(object sender, RoutedEventArgs e)
    {
        StartupManager.SetEnabled(ChkAutoStart.IsChecked == true);
    }
}
