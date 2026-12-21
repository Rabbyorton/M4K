@echo off
rem M4K Remote Android manual APK build for Windows (no Gradle):
rem aapt2 + javac + d8 + zipalign + apksigner.
rem Needs: JDK 17 (JAVA_HOME) + Android SDK platform 34 / build-tools 34.0.0
rem (ANDROID_HOME). See ..\..\BUILD-REQUIREMENTS.md
setlocal
cd /d "%~dp0"

if "%ANDROID_HOME%"=="" set ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk
set BT=%ANDROID_HOME%\build-tools\34.0.0
set AJAR=%ANDROID_HOME%\platforms\android-34\android.jar
if "%JAVA_HOME%"=="" (
  echo JAVA_HOME is not set - point it at JDK 17. & exit /b 1
)
set PATH=%JAVA_HOME%\bin;%PATH%

if not exist "%BT%\aapt2.exe" (
  echo Android build-tools 34.0.0 not found under %ANDROID_HOME%
  echo Install: sdkmanager "platforms;android-34" "build-tools;34.0.0"
  exit /b 1
)

if not exist ..\dist mkdir ..\dist
if exist build rmdir /s /q build
mkdir build\classes build\dex build\gen

echo == resources ==
"%BT%\aapt2.exe" compile --dir res -o build\res.zip || exit /b 1
"%BT%\aapt2.exe" link -o build\base.apk -I "%AJAR%" --manifest AndroidManifest.xml --java build\gen build\res.zip || exit /b 1

echo == javac ==
dir /s /b src\*.java build\gen\*.java > build\sources.txt
javac -source 8 -target 8 -encoding UTF-8 -cp "%AJAR%" -d build\classes @build\sources.txt || exit /b 1

echo == d8 ==
for /r build\classes %%f in (*.class) do echo %%f>> build\classes.txt
"%BT%\d8.bat" --min-api 26 --lib "%AJAR%" --output build\dex @build\classes.txt || exit /b 1

echo == package ==
copy /y build\base.apk build\app-unsigned.apk >nul
rem Append dex into the apk zip (jar tool ships with the JDK)
"%JAVA_HOME%\bin\jar.exe" uf build\app-unsigned.apk -C build\dex classes.dex || exit /b 1
"%BT%\zipalign.exe" -f -p 4 build\app-unsigned.apk build\app-aligned.apk || exit /b 1

if not defined M4K_KEYSTORE_PASS set /p "M4K_KEYSTORE_PASS=Enter M4K keystore password: "
if not defined M4K_KEYSTORE_PASS (echo M4K_KEYSTORE_PASS is required. & exit /b 1)
echo == sign ==
if not exist m4kremote.keystore (
  keytool -genkeypair -keystore m4kremote.keystore -alias m4kremote -keyalg RSA -keysize 2048 -validity 10000 -storepass "%M4K_KEYSTORE_PASS%" -keypass "%M4K_KEYSTORE_PASS%" -dname "CN=M4K Remote, O=Rabby Bhai, C=BD" || exit /b 1
)
"%BT%\apksigner.bat" sign --ks m4kremote.keystore --ks-pass env:M4K_KEYSTORE_PASS --key-pass env:M4K_KEYSTORE_PASS --out ..\dist\M4K-Remote-v2.2.apk build\app-aligned.apk || exit /b 1
"%BT%\apksigner.bat" verify --print-certs ..\dist\M4K-Remote-v2.2.apk || exit /b 1
"%BT%\aapt2.exe" dump badging ..\dist\M4K-Remote-v2.2.apk | findstr /b "package"
dir ..\dist\M4K-Remote-v2.2.apk
echo APK_BUILD_DONE
endlocal
