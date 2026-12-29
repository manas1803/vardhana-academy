// Tauri restores the standalone EXE after it signs the NSIS payload.
const {execFileSync} = require("node:child_process");
const {resolve} = require("node:path");
const {productName, version, bundle} = require("./src-tauri/tauri.conf.json");
const release = resolve(__dirname, "src-tauri/target/release");
const thumbprint = bundle.windows.certificateThumbprint;
if (!/^[A-F0-9]{40}$/i.test(thumbprint)) throw Error("Invalid signing certificate ID");
execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", String.raw`
$ErrorActionPreference = "Stop"
$cert = Get-Item -LiteralPath "Cert:\CurrentUser\My\$env:SIGNING_ID"
if (!$cert.HasPrivateKey -or $cert.NotAfter -le (Get-Date)) { throw "A current signing key is required." }
$tool = Get-ChildItem "$([Environment]::GetFolderPath('ProgramFilesX86'))\Windows Kits\10\bin\*\x64\signtool.exe" |
    Sort-Object { [version]$_.Directory.Parent.Name } | Select-Object -Last 1
if (!$tool) { throw "Install the Windows SDK signing tools." }
$exe = "vardhana-desktop.exe"
if ((Get-AuthenticodeSignature -LiteralPath $exe).Status -eq "NotSigned") {
    & $tool.FullName sign /sha1 $cert.Thumbprint /fd SHA256 $exe
    if ($LASTEXITCODE) { throw "Standalone EXE signing failed." }
}
foreach ($file in @($exe, $env:SETUP_FILE)) {
    $sig = Get-AuthenticodeSignature -LiteralPath $file
    if ($sig.SignerCertificate.Thumbprint -ne $cert.Thumbprint -or $sig.Status -eq "HashMismatch") {
        throw "Missing, unexpected or altered signature on $file"
    }
    Write-Output "$file signed by $($sig.SignerCertificate.Subject)"
    if ($sig.Status -ne "Valid") { Write-Warning $sig.StatusMessage }
}
Export-Certificate -Cert $cert -FilePath "Manas-Pant-public.cer" -Type CERT | Out-Null
`], {
  cwd: release,
  stdio: "inherit",
  env: {...process.env, SIGNING_ID: thumbprint,
    SETUP_FILE: resolve(release, "bundle/nsis", productName + "_" + version + "_x64-setup.exe")}
});
