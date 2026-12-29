# Signing the installers

The released installers are unsigned, which is why the first launch asks on
each system (SmartScreen on Windows, Gatekeeper on macOS). Signing removes the
asks. For a certificate and for Apple, electron-builder picks the credentials
up from the environment — no config changes. Azure Trusted Signing needs the
small config block shown below.

## Windows: a code certificate

Set the PFX of an Authenticode certificate and its password:

```sh
CSC_LINK=<path to the .pfx, or its base64>
CSC_KEY_PASSWORD=<password>
```

electron-builder then signs every executable and installer it emits. After
that, set `$Publisher` in [scripts/verify-windows.ps1](../scripts/verify-windows.ps1)
to the certificate’s subject name, so the release check enforces it instead of
skipping.

## Windows: Azure Trusted Signing

With an Azure Trusted Signing account, electron-builder signs through it
instead. It cannot be combined with `CSC_LINK`, and it authenticates with
Entra ID environment variables — for example a service principal’s
`AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET`.

Add this to the `"win"` section of the `build` field in package.json:

```json
"azureSignOptions": {
  "endpoint": "https://<account>.trustedsigning.net",
  "codeSigningAccountName": "<account>",
  "certificateProfileName": "<profile>"
}
```

## macOS: Developer ID and notarization

Set your Apple ID credentials and team:

```sh
APPLE_ID=<email>
APPLE_APP_SPECIFIC_PASSWORD=<app-specific password>
APPLE_TEAM_ID=<team id>
```

The build already sets `hardenedRuntime` and the microphone entitlement, so
electron-builder signs, notarizes and staples automatically. Once releases are
signed, re-enable the `codesign --verify` and `stapler validate` steps in
[.github/workflows/verify-downloads.yml](../.github/workflows/verify-downloads.yml)
and the signing checks in [scripts/verify-mac.sh](../scripts/verify-mac.sh) to
make them enforce on every release.

## Linux

AppImages and tarballs ship unsigned today; nothing to configure.