# Windows Packaging & Store Distribution (`v0.5.1`)

Ready-to-use Windows distribution assets for **Microsoft Store (MSIX)**, **Microsoft Winget**, and **Scoop**.

## 0. Microsoft Store (MSIX — $0 Free Signing & Zero SmartScreen)

See [docs/packaging/msix/README.md](msix/README.md) for the complete $0 Microsoft Store submission guide, MSIX runtime audit, and `scripts/build-msix.ps1` build command.

## 1. Microsoft Winget (`docs/packaging/winget/`)

Targets the per-user Windows 11 x64 NSIS installer (`Shiftline_0.5.1_x64-setup.exe`, zero admin rights required).

- `tol8901.Shiftline.yaml` (version manifest)
- `tol8901.Shiftline.installer.yaml` (installer manifest with verified SHA-256)
- `tol8901.Shiftline.locale.en-US.yaml` (default locale metadata)

### How to Submit to `microsoft/winget-pkgs`

1. Validate locally with Winget CLI:
   ```powershell
   winget validate --manifest docs\packaging\winget
   ```
2. Fork `microsoft/winget-pkgs`, copy the 3 YAML files to:
   ```text
   manifests/t/tol8901/Shiftline/0.5.1/
   ```
3. Open a PR targeting `microsoft/winget-pkgs` (`master`) — ideally right after SignPath Foundation Windows Authenticode signing is active so Winget users get zero SmartScreen prompts.

## 2. Scoop (`docs/packaging/scoop/shiftline.json`)

Targets the standalone portable Windows x64 executable (`shiftline.exe`), including `checkver` and `autoupdate` wired directly to GitHub Releases and `SHA256SUMS`.

### How to Test Locally with Scoop

```powershell
scoop install .\docs\packaging\scoop\shiftline.json
```
