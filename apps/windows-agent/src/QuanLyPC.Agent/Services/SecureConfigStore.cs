using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace QuanLyPC.Agent.Services;

public sealed class AgentConfig
{
    public string ServerUrl { get; set; } = "https://quanlypc.vercel.app";
    public string? DeviceId { get; set; }
    public string? EncryptedTokenBase64 { get; set; }
    public string? LinkedAccount { get; set; }
    public string? DeviceName { get; set; }
    public bool AutoStartWithWindows { get; set; } = true;
}

/// <summary>
/// Persists Agent configuration and protects the per-device Bearer token using Windows DPAPI.
/// </summary>
public sealed class SecureConfigStore
{
    private static readonly string ConfigDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "QuanLyPC");

    private static readonly string ConfigPath = Path.Combine(ConfigDir, "agent.config.json");
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("QuanLyPC.Agent.DPAPI.v1");

    public AgentConfig Load()
    {
        try
        {
            if (!File.Exists(ConfigPath))
            {
                return new AgentConfig();
            }
            var json = File.ReadAllText(ConfigPath, Encoding.UTF8);
            return JsonSerializer.Deserialize<AgentConfig>(json) ?? new AgentConfig();
        }
        catch
        {
            return new AgentConfig();
        }
    }

    public void Save(AgentConfig config)
    {
        Directory.CreateDirectory(ConfigDir);
        var json = JsonSerializer.Serialize(config, new JsonSerializerOptions { WriteIndented = true });
        File.WriteAllText(ConfigPath, json, Encoding.UTF8);
    }

    public string? GetDecryptedToken(AgentConfig config)
    {
        if (string.IsNullOrWhiteSpace(config.EncryptedTokenBase64))
        {
            return null;
        }
        try
        {
            var encrypted = Convert.FromBase64String(config.EncryptedTokenBase64);
            var raw = ProtectedData.Unprotect(encrypted, Entropy, DataProtectionScope.CurrentUser);
            return Encoding.UTF8.GetString(raw);
        }
        catch
        {
            return null;
        }
    }

    public void SetEncryptedToken(AgentConfig config, string plainToken)
    {
        var raw = Encoding.UTF8.GetBytes(plainToken);
        var encrypted = ProtectedData.Protect(raw, Entropy, DataProtectionScope.CurrentUser);
        config.EncryptedTokenBase64 = Convert.ToBase64String(encrypted);
    }

    public void ClearPairing(AgentConfig config)
    {
        config.DeviceId = null;
        config.EncryptedTokenBase64 = null;
        config.LinkedAccount = null;
        config.DeviceName = null;
        Save(config);
    }
}
