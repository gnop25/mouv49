@echo off
echo ==========================================================
echo   Generation des fichiers Release Android Irigo Angers   
echo   - Fichier .apk (installation et test immediat)         
echo   - Fichier .aab (Google Play Store Bundle signe)        
echo ==========================================================

set KEYSTORE_FILE=android.keystore
set KEY_ALIAS=irigo-release
set KEY_PASS=IrigoAngers2026!

if not exist %KEYSTORE_FILE% (
    echo [1/2] Generation du Keystore de signature Android...
    keytool -genkeypair -v -keystore %KEYSTORE_FILE% -alias %KEY_ALIAS% -keyalg RSA -keysize 2048 -validity 10000 -storepass %KEY_PASS% -keypass %KEY_PASS% -dname "CN=Irigo Angers, OU=Mobile, O=Irigo, L=Angers, ST=Maine-et-Loire, C=FR"
) else (
    echo [1/2] Keystore existant trouve : %KEYSTORE_FILE%
)

echo [2/2] Construction du projet Android TWA avec Bubblewrap...
npx --yes @bubblewrap/cli build --manifest=./twa-manifest.json --signingKeyPath="./%KEYSTORE_FILE%" --signingKeyAlias="%KEY_ALIAS%"

echo ==========================================================
echo   Compilation terminee !
echo   - APK : ./app-release-signed.apk
echo   - AAB : ./app-release-bundle.aab
echo ==========================================================
pause
