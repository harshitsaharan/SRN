# Android APK signing

The GitHub Actions workflow publishes an installable update APK only when the
four persistent signing secrets below are configured. Keep the keystore and its
passwords backed up privately. Never commit them to GitHub.

## Create a permanent key

If you already have the keystore used to sign the installed app, reuse that
keystore. Otherwise create a new one and keep it for every future release:

```powershell
keytool -genkeypair -v -keystore srn-release.p12 -storetype PKCS12 -alias srn-release -keyalg RSA -keysize 2048 -validity 10000
```

If the installed APK was signed with a different key, Android cannot update it
with this new key. Switching keys requires uninstalling the old APK once, which
can erase its local app data. Export or back up anything important first.

## Add GitHub Actions secrets

In the repository, open **Settings → Secrets and variables → Actions → New
repository secret** and add:

| Secret name | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64 encoding of the `.p12` file, without quotes or JSON field name |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | `srn-release` (or the alias you chose) |
| `ANDROID_KEY_PASSWORD` | Key password |

To get the Base64 value in PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path .\srn-release.p12)))
```

After all four secrets are saved, pushes to `main` build and publish a
versioned release APK. The debug APK remains available as a separate artifact.
