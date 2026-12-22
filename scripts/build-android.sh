#!/bin/bash
set -e

echo "=========================================================="
echo "  Génération des fichiers Release Android Irigo Angers   "
echo "  - Fichier .apk (installation et test immédiat)         "
echo "  - Fichier .aab (Google Play Store Bundle signé)        "
echo "=========================================================="

KEYSTORE_FILE="android.keystore"
KEY_ALIAS="irigo-release"
KEY_PASS="IrigoAngers2026!"

# Configuration AdMob Officielle
export ADMOB_APP_ID="ca-app-pub-6135462090354385~1356486600"
export ADMOB_BANNER_ID="ca-app-pub-6135462090354385/5111898789"

# 1. Vérification / Création du Keystore de signature
if [ ! -f "$KEYSTORE_FILE" ]; then
    echo ">> Génération du Keystore de signature Android..."
    keytool -genkeypair \
        -v \
        -keystore "$KEYSTORE_FILE" \
        -alias "$KEY_ALIAS" \
        -keyalg RSA \
        -keysize 2048 \
        -validity 10000 \
        -storepass "$KEY_PASS" \
        -keypass "$KEY_PASS" \
        -dname "CN=Irigo Angers, OU=Mobile, O=Irigo, L=Angers, ST=Maine-et-Loire, C=FR"
    echo ">> Keystore '$KEYSTORE_FILE' généré avec succès !"
else
    echo ">> Keystore existant trouvé : $KEYSTORE_FILE"
fi

# 2. Construction du projet Android TWA avec Bubblewrap
echo ">> Initialisation et compilation du package Android..."
npx --yes @bubblewrap/cli build \
    --manifest=./twa-manifest.json \
    --signingKeyPath="./$KEYSTORE_FILE" \
    --signingKeyAlias="$KEY_ALIAS"

echo "=========================================================="
echo "  Compilation terminée avec succès !                      "
echo "  - Fichier APK : ./app-release-signed.apk                "
echo "  - Fichier AAB : ./app-release-bundle.aab                "
echo "=========================================================="
