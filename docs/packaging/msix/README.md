# Microsoft Store Packaging Guide (MSIX — $0 Free Distribution & Signing)

Publishing Shiftline to the **Microsoft Store** as an **MSIX** package gives Windows 10/11 users:
- **Zero Windows SmartScreen warnings from day 1** (Microsoft automatically re-signs your uploaded unsigned `.msix` with Microsoft's trusted Store certificate).
- **Automatic background updates** delivered by the Microsoft Store — while Shiftline itself remains **100% local-only with zero network connections**.
- **$0 developer cost** (Microsoft waived the individual developer registration fee globally).

---

## MSIX Runtime Compatibility Audit (Already Handled in Code)

Shiftline's Rust backend and UI are already MSIX-aware:
1. **Local Storage (`%LOCALAPPDATA%\Shiftline`):** Inside MSIX, Windows automatically redirects writes to `%LOCALAPPDATA%\Packages\<PackageFamilyName>\LocalCache\Local\Shiftline`. Atomic `MoveFileExW` saves, automatic shift backups, and WebView2's `EBWebView` cache all operate cleanly inside this writable container.
2. **Open Data / Backup Folder (`explorer.exe`):** Because `explorer.exe` runs outside the MSIX container, `win_platform::open_folder_in_file_manager` detects the active `PackageFamilyName` via `GetCurrentPackageFamilyName` and opens the real host-visible `LocalCache\Local\...` path when the target directory is virtualized (while opening user-chosen folders like `Documents` or `OneDrive` directly).
3. **Microsoft Store Policy 10.2.5 Compliance:** When running inside an MSIX package (`StorageInfo.isPackagedMsix === true`), Shiftline hides the external GitHub **Check for updates ↗** button in Settings and displays *"Updates managed by Microsoft Store"*, and blocks `open_releases_page` on the backend. Standalone Windows (`.exe`/NSIS), macOS, and Linux builds keep the manual GitHub link unchanged.
4. **Minimal Capabilities:** `AppxManifest.template.xml` declares **only** `runFullTrust` (standard for Win32/Tauri Desktop Bridge apps) — **zero** `internetClient`, `broadFileSystemAccess`, or `unvirtualizedResources` capabilities.
5. **WebView2 & Windows Credential Manager:** Windows 11 includes Microsoft Edge WebView2 inbox, and `keyring` (Windows Credential Manager) + native Win32 save/open dialogs (`tauri-plugin-dialog`) + local notifications (`Shell_NotifyIconW`) all run normally under `runFullTrust`.

---

## Step-by-Step Microsoft Store Submission Checklist

### 1. Register a Free Individual Developer Account ($0)
1. Go to **https://storedeveloper.microsoft.com** and sign in with your personal Microsoft account.
2. Choose **Individual developer (Free)** and complete the quick government ID + selfie verification (no credit card required).

### 2. Reserve the App Name & Copy Partner Center Identity
1. Open [Microsoft Partner Center](https://partner.microsoft.com/) → **Apps and games** → **New product** → **MSIX or PWA app**.
2. Reserve **`Shiftline`** (or `Shiftline Notepad` if already taken).
3. Open **Product management → Product identity** and copy these exact 3 fields:
   - **`Package/Identity/Name`** (e.g., `12345tol8901.Shiftline`)
   - **`Package/Identity/Publisher`** (e.g., `CN=XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX`)
   - **`PublisherDisplayName`** (exactly as shown in Partner Center)

### 3. Build the Upload-Ready Unsigned `.msix`
On Windows 11 with the Windows 10/11 SDK installed:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-msix.ps1 -Store `
  -PackageName "<Package/Identity/Name>" `
  -Publisher "<Package/Identity/Publisher>" `
  -PublisherDisplayName "<PublisherDisplayName>"
```

Output: `src-tauri\target\msix\Shiftline_<version>.0_x64_store.msix`

> **Important:** Leave this `.msix` **unsigned** before uploading to Partner Center. Microsoft signs it automatically with Microsoft's Store certificate during certification.

### 4. Fill Out Partner Center Submission Fields

- **Packages:** Upload `Shiftline_<version>.0_x64_store.msix` (Architecture: `x64`).
- **Properties → Category:** `Productivity` (Subcategory: `Other` or `Task management`).
- **Properties → Privacy policy URL:** `https://github.com/tol8901/shiftline/blob/main/PRIVACY.md`
- **Properties → Website:** `https://tol8901.github.io/shiftline/`
- **Properties → Support contact:** `https://github.com/tol8901/shiftline/issues`
- **Store listings → Screenshots:** Upload `docs/assets/shiftline-dark.png` and `docs/assets/shiftline-light.png` (plus modal screenshots from `docs/assets/usage-*.png`).
- **Submission options → Notes for certification (REQUIRED for `runFullTrust`):**

```text
Shiftline is a strictly local-only, open-source desktop shift notepad for IT operations and MSP engineers built with Rust and Tauri 2 (Win32 + WebView2).

Why `runFullTrust` is required:
1. Tauri 2 desktop applications run a native Win32 executable hosting Edge WebView2 (`Windows.FullTrustApplication`).
2. Users choose local folders via native Windows file/folder pickers to export and restore optional encrypted (.slbak) or JSON (.json) backups, and open their local data/backup folders in File Explorer.
3. Optional scheduled encrypted backups store the user's backup passphrase locally in Windows Credential Manager.

Shiftline makes zero network connections, collects zero telemetry, requests no `internetClient` capability, and delegates all updates strictly to the Microsoft Store when packaged as MSIX.
```

### 5. Local Self-Test on Your Windows Machine (Optional Sideloading)

Before registering with Partner Center or uploading to the Microsoft Store, you can test the exact MSIX container behavior locally on your own Windows 11 machine using a temporary local self-signed certificate:

> **Important:** Only use a self-signed certificate for **local dev testing** (`*_dev.msix`). Never sign the `*_store.msix` file you upload to Microsoft Partner Center.

#### A. Build, Sign & Install Locally (Run in an Elevated PowerShell Window)

```powershell
# 1. Build the local dev MSIX (rebuilds release shiftline.exe + visual assets + resources.pri)
powershell -ExecutionPolicy Bypass -File scripts\build-msix.ps1

# 2. Create a temporary self-signed code-signing cert matching AppxManifest Publisher (CN=tol8901)
$cert = New-SelfSignedCertificate `
  -Type Custom `
  -Subject "CN=tol8901" `
  -KeyUsage DigitalSignature `
  -FriendlyName "Shiftline Local MSIX Dev Test" `
  -CertStoreLocation "Cert:\CurrentUser\My" `
  -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.3", "2.5.29.19={text}")

# 3. Temporarily trust the cert on this machine so Windows allows local sideloading
$cerPath = "src-tauri\target\msix\shiftline-dev-test.cer"
Export-Certificate -Cert $cert -FilePath $cerPath | Out-Null
Import-Certificate -FilePath $cerPath -CertStoreLocation "Cert:\LocalMachine\TrustedPeople" | Out-Null

# 4. Sign the dev .msix with signtool.exe from the installed Windows SDK
$signtool = (Get-ChildItem "C:\Program Files (x86)\Windows Kits\10\bin\*\x64\signtool.exe" |
  Sort-Object FullName -Descending | Select-Object -First 1).FullName
$msix = (Get-Item "src-tauri\target\msix\Shiftline_*_x64_dev.msix" |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
& $signtool sign /fd SHA256 /sha1 $cert.Thumbprint $msix

# 5. Install and launch Shiftline from Start Menu
Add-AppxPackage -Path $msix
```

#### B. What to Verify During Local MSIX Self-Testing

1. **Launch & Icon:** Open **Shiftline** from the Start menu — verify crisp taskbar/Start icon (unplated, no colored tile box) and clean WebView2 rendering in Light & Dark themes.
2. **Store Policy 10.2.5 Compliance:** Open **Settings** (`⚙`) → confirm the external **Check for updates ↗** button is **hidden** and replaced by *"Updates managed by Microsoft Store"*.
3. **VFS Explorer Resolution:** Click **Open folder** next to *Data file location* → confirm Windows File Explorer opens `...\AppData\Local\Packages\tol8901.Shiftline.Dev_...\LocalCache\Local\Shiftline` showing your live `data.json` (not an empty unvirtualized folder).
4. **Full Feature Pass:** Test Paste & Reconcile, Handover (`H`), follow-up desktop notification, manual `.slbak` & `.json` export/restore to `Documents`, and opt-in encrypted scheduled backups (Windows Credential Manager).

#### C. Clean Up After Local Self-Testing (Uninstall Dev Package & Remove Temp Cert)

```powershell
# Uninstall the dev MSIX package
Get-AppxPackage -Name "tol8901.Shiftline.Dev" | Remove-AppxPackage

# Remove temporary self-signed dev cert from both stores
Get-ChildItem "Cert:\CurrentUser\My" | Where-Object { $_.FriendlyName -eq "Shiftline Local MSIX Dev Test" } | Remove-Item
Get-ChildItem "Cert:\LocalMachine\TrustedPeople" | Where-Object { $_.Subject -eq "CN=tol8901" } | Remove-Item
```

### 6. Optional: Windows App Certification Kit (WACK)

While the local dev MSIX is installed, you can also run Microsoft's official **Windows App Certification Kit** (`C:\Program Files (x86)\Windows Kits\10\App Certification Kit\appcertui.exe` → *Validate Store App* → select *Shiftline*) to confirm local certification compliance before uploading the unsigned Store `.msix` to Partner Center.

