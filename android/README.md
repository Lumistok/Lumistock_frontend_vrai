# Lumistok pour Android

[app.lumistok.com](https://app.lumistok.com) en plein écran dans une application (Trusted Web Activity, moteur de Chrome). Internet est nécessaire ; l'écran est toujours à jour, sans nouvelle version de l'APK.

- Android 8 et plus récent, avec Chrome à jour.
- Publier : pousser un tag `android-vX.Y.Z`. Le workflow `android.yml` signe l'APK et crée la version.
- La clé de signature est dans les secrets `ANDROID_KEYSTORE` et `ANDROID_KEYSTORE_PASSWORD`. Son empreinte est dans `public/.well-known/assetlinks.json` : sans elle, Chrome affiche une barre d'adresse.
