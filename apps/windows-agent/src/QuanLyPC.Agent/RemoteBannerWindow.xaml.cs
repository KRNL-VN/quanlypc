using System.Windows;
using QuanLyPC.Agent.Services;

namespace QuanLyPC.Agent;

public partial class RemoteBannerWindow : Window
{
    private readonly AgentWorkerService _worker;

    public RemoteBannerWindow(AgentWorkerService worker)
    {
        InitializeComponent();
        _worker = worker;
        Left = (SystemParameters.PrimaryScreenWidth - Width) / 2;
        Top = 8;
    }

    private async void BtnDisconnect_Click(object sender, RoutedEventArgs e)
    {
        await _worker.EndRemoteSessionFromPcAsync();
        Hide();
    }
}
